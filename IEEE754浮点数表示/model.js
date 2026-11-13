/**
 * IEEE754 单精度：从二进制数出发的推演（纯计算，不碰 DOM，界面与单测共用）。
 * 输入是二进制小数（如 110.01），十进制只用来对照。全程 BigInt 精确计算：规格化、舍入、
 * 阶码的移码（E + 127）、尾数截取、拼成 32 位，最后读回验证。
 * 每一步的 state 是到这一步为止的完整快照；formula 是这一步的算式，每段带字段颜色；
 * chapter 是这一步所属的章节（阶码的移码是单独的一章）。
 */
(function (root) {
  'use strict';

  const BIAS = 127;        // 阶码的移码偏移：2⁷ − 1（8 位阶码，全 0、全 1 留给特殊值）
  const SIG = 24;          // 24 位有效位：隐藏的 1 加上 23 个存储位
  const INT_MAX = 24;      // 整数部分的有效位不超过 24 位
  const DIGITS_MAX = 48;   // 输入的总位数上限
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const PHASE = {
    read: '读懂原数', normalize: '规格化', round: '舍入', sign: '符号位',
    'bias-what': '取指数', 'bias-const': '偏移 127', 'bias-add': '加 127', 'bias-convert': '转二进制', exponent: '写入阶码',
    mantissa: '尾数', assemble: '拼成32位', hex: '十六进制', decode: '读回验证', zero: '全零'
  };
  // 章节：阶码的移码单独成章，界面的进度条上会用章名把这几步括起来
  const CHAPTER = {
    norm: '读懂原数并规格化', sign: '符号位', bias: '阶码用移码表示', mant: '尾数',
    asm: '拼成 32 位', dec: '读回验证', zero: '全零'
  };
  const CHAPTER_OF = {
    read: 'norm', normalize: 'norm', round: 'norm', sign: 'sign',
    'bias-what': 'bias', 'bias-const': 'bias', 'bias-add': 'bias', 'bias-convert': 'bias', exponent: 'bias',
    mantissa: 'mant', assemble: 'asm', hex: 'asm', decode: 'dec', zero: 'zero'
  };

  const sup = (n) => String(n).split('').map((c) => SUP[c]).join('');
  const toHex = (bits) => BigInt('0b' + bits).toString(16).toUpperCase().padStart(8, '0');
  const groups4 = (bits) => bits.replace(/(.{4})(?=.)/g, '$1 ');
  const minus = (s) => s.replace('-', '−');

  // 定点数 N / 2^k 的精确十进制写法（k ≥ 0）：N / 2^k = N × 5^k / 10^k
  function decimalOf(N, k) {
    if (k === 0) return N.toString();
    const s = (N * 5n ** BigInt(k)).toString().padStart(k + 1, '0');
    const frac = s.slice(s.length - k).replace(/0+$/, '');
    const int = s.slice(0, s.length - k);
    return frac ? `${int}.${frac}` : int;
  }

  // 二进制文本 → 符号、整数位、小数位。整数位只能是 0，或以 1 开头；允许省略整数位（如 .01）
  function parse(text) {
    const m = /^([+-]?)(0|1[01]*)?(?:\.([01]*))?$/.exec(String(text).trim());
    if (!m) return null;
    if (m[2] === undefined && !m[3]) return null;
    return { neg: m[1] === '-', ip: m[2] || '0', fp: m[3] || '' };
  }

  // 一步：算式与快照。mk 的最后一个参数是这一步对状态的补丁，push 时与前面的状态合并
  function mk(kind, act, caption, formula, detail, patch) {
    const chapter = CHAPTER_OF[kind];
    return { kind, chapter, chapterName: CHAPTER[chapter], phase: PHASE[kind], act, caption, formula, detail, state: patch };
  }

  // 给每一步标上章号（第几章、共几章）
  function numberChapters(steps) {
    const order = [];
    steps.forEach((s) => { if (!order.includes(s.chapter)) order.push(s.chapter); });
    steps.forEach((s) => {
      s.chNo = order.indexOf(s.chapter) + 1;
      s.chTotal = order.length;
    });
    return steps;
  }

  // 完整换算：成功返回 { ok, bits, hex, steps }；格式或范围不对返回 { ok: false, message }
  function convert(text) {
    const p = parse(text);
    if (!p) return { ok: false, message: '请输入二进制小数，例如 110.01 或 -1010.011（只用 0、1 和一个小数点）。' };
    const ipBits = p.ip === '0' ? '' : p.ip;
    if (ipBits.length > INT_MAX) return { ok: false, message: `整数部分超过 ${INT_MAX} 位，本页放不下，请先缩小一些。` };
    if (p.ip.length + p.fp.length > DIGITS_MAX) return { ok: false, message: `位数超过 ${DIGITS_MAX} 位，请缩短输入。` };

    const sign = p.neg ? '1' : '0';
    const bin = p.ip + (p.fp ? '.' + p.fp : '');
    const base = {
      neg: p.neg, bin, ip: p.ip, fp: p.fp, decIn: null, e: null, sig: null, round: null, bias: null, expo: null,
      mant: null, show: { s: false, e: false, m: false }, hex: null, decStored: null, zero: false
    };

    // 全零：没有前导 1，三段全为 0，只有符号位不同（阶码为全 0，不做移码）
    if (!/1/.test(p.ip + p.fp)) {
      const bits = sign + '0'.repeat(31);
      const hex = toHex(bits);
      // 零的三步：状态逐步累积（十六进制与读回都要带上前面的三段）
      const zs = { ...base, zero: true, decIn: p.neg ? '-0' : '0', show: { s: true, e: true, m: true } };
      const hs = { ...zs, hex };
      const ds = { ...hs, decStored: p.neg ? '-0' : '0' };
      return {
        ok: true, bits, hex,
        steps: numberChapters([
          mk('zero', `S = ${sign}，阶码与尾数全为 0`, '0 没有前导 1，所以三段全部用 0 表示；符号位区分正零与负零。',
            [[sign, 'S', false], ['│', 'T', false], ['00000000', 'E', false], ['│', 'T', false], ['0'.repeat(23), 'M', false]],
            '1 + 8 + 23 = 32 位', zs),
          mk('hex', `每 4 位一组 → 0x${hex}`, '全 0 对应十六进制 0x' + hex + '。', [[`0x${hex}`, 'H', false]],
            groups4(bits), hs),
          mk('decode', '读回：全部为 0，还原出的就是 0', '全部为 0，读回的就是 0（符号位为 1 时是 −0）。',
            [[p.neg ? '−0' : '0', 'T', false]], '', ds)
        ])
      };
    }

    // 1. 原数的精确值：整数与小数连在一起看成一个整数 N，再除以 2^k
    const k = p.fp.length;
    const N = BigInt('0b' + p.ip + p.fp);
    const decIn = (p.neg ? '-' : '') + decimalOf(N, k);

    // 2. 规格化：找到第一个 1，指数 e 就是小数点移动的位数（左移为正，右移为负）
    let e;
    let sigFull;
    if (ipBits) {
      e = ipBits.length - 1;
      sigFull = ipBits + p.fp;
    } else {
      const f0 = p.fp.indexOf('1');
      e = -(f0 + 1);
      sigFull = p.fp.slice(f0);
    }
    const sigShow = sigFull.slice(0, 25);     // 行里显示的有效位：24 位加保护位
    const sigFrac = sigShow.slice(1);         // 去掉前导 1 之后的部分

    // 3. 舍入：24 位有效位装不下时，第 25 位（保护位）与后面的位决定要不要进位；恰好一半时凑偶数
    const kept = (sigFull + '0'.repeat(SIG)).slice(0, SIG);
    const guard = sigFull[SIG] || '0';
    const sticky = /1/.test(sigFull.slice(SIG + 1));
    const inexact = guard === '1' || sticky;
    const roundUp = guard === '1' && (sticky || kept[SIG - 1] === '1');
    let mant = BigInt('0b' + kept) + (roundUp ? 1n : 0n);
    const over = mant === 1n << BigInt(SIG);   // 进位把尾数推到 2，阶码加 1
    if (over) mant = 1n << BigInt(SIG - 1);
    const E = over ? e + 1 : e;

    // 4. 阶码的移码：E + 127，写成 8 位无符号二进制；尾数 = 去掉前导 1 后的 23 位
    const biased = E + BIAS;
    const expBits = biased.toString(2).padStart(8, '0');
    const parts = [...expBits].map((b, i) => (b === '1' ? 2 ** (7 - i) : 0)).filter((v) => v > 0).join(' + ');
    const mantBits = mant.toString(2).slice(1).padStart(23, '0');
    const bits = sign + expBits + mantBits;
    const hex = toHex(bits);

    // 5. 读回：把三段还原回一个数，与原数比较
    const Sint = BigInt('0b1' + mantBits);     // 1.M 的 24 位整数形式
    const sh = E - 23;
    const decStored = (p.neg ? '-' : '') + (sh >= 0 ? decimalOf(Sint << BigInt(sh), 0) : decimalOf(Sint, -sh));
    const oneM = decimalOf(Sint, 23);
    const pow = E >= 0 ? String(2 ** E) : decimalOf(1n, -E);
    const exact = decStored === decIn;

    // 算式的颜色段：符号 S、阶码 E、尾数 M
    const oneSegs = sigFrac ? [['1.', 'T', false], [sigFrac, 'M', false]] : [['1', 'T', false]];
    const mantTrim = mantBits.replace(/0+$/, '');
    const oneStored = mantTrim ? [['1.', 'T', false], [mantTrim, 'M', false]] : [['1', 'T', false]];
    const expSeg = (text) => [minus(String(text)), 'E', true];
    const formNorm = [[`${bin}₂ = `, 'T', false], ...oneSegs, ['₂ × 2', 'T', false], [minus(String(e)), 'E', true]];
    const formSign = [['(−1)', 'T', false], [sign, 'S', true], [' × ', 'T', false], ...oneSegs, ['₂ × 2', 'T', false], ['E', 'E', true]];
    const formExp = [['(−1)', 'T', false], [sign, 'S', true], [' × ', 'T', false], ...oneSegs, ['₂ × 2', 'T', false], expSeg(E)];
    const formDecode = [['(−1)', 'T', false], [sign, 'S', true], [' × ', 'T', false], ...oneStored, ['₂ × 2', 'T', false], [`(${biased}−127)`, 'E', true], [' = ', 'T', false], [decStored, 'T', false]];

    const roundText = guard === '0' ? '保护位 0，后面的位直接舍去'
      : sticky ? '保护位 1，后面还有 1，尾数加 1'
        : roundUp ? '恰好一半，末位 1 凑成偶数，尾数加 1'
          : '恰好一半，末位 0 已是偶数，不加 1';
    const roundCaption = over ? '进位后尾数溢出成 2，阶码加 1。'
      : guard === '0' ? '舍去的部分不到一半，直接舍去。'
        : sticky ? '保护位是 1 且后面还有 1，超过一半，进一位。'
          : roundUp ? '恰好一半时凑成偶数：末位是 1，进位后变 0。'
            : '恰好一半，末位已是偶数 0，不进位。';

    // 6. 逐步快照：每一步的 state 都包含前面所有步的内容
    const steps = [];
    let cur = { ...base, decIn };
    const push = (step, patch = {}) => {
      cur = { ...cur, ...step.state, ...patch };
      steps.push({ ...step, state: cur });
    };

    push(mk('read', `${bin}₂ = ${decIn}`,
      '每一位都有权：整数位从右往左是 1、2、4…，小数位是 1/2、1/4…。',
      [[`${bin}₂ = ${decIn}`, 'T', false]], '', {}));

    const normAct = e > 0 ? `小数点左移 ${e} 位：${bin} → 1.${sigFrac}₂ × 2${sup(e)}`
      : e < 0 ? `小数点右移 ${-e} 位：${bin} → 1.${sigFrac}₂ × 2${sup(e)}`
        : `整数位已经是 1：${bin}₂ = 1.${sigFrac}₂ × 2⁰`;
    push(mk('normalize', normAct,
      e > 0 ? '把小数点挪到第一个 1 的后面，挪了几位，指数就是几。'
        : e < 0 ? '第一个 1 在小数点右边，小数点向右挪，指数是负数。'
          : '整数位已经是 1，不用挪，指数为 0。',
      formNorm,
      e > 0 ? `左移 ${e} 位 → 指数 E = ${e}` : e < 0 ? `右移 ${-e} 位 → 指数 E = ${e}` : '指数 E = 0',
      { sig: sigShow }));

    if (inexact) {
      push(mk('round', roundText, roundCaption, formNorm,
        '24 位有效位装不下，第 25 位（保护位）和后面的位决定要不要进位', {}),
      { round: { guard, sticky, up: roundUp, over, text: roundText } });
    }

    push(mk('sign', `S = ${sign}：${p.neg ? '负数' : '正数'}`,
      '符号位：正数记 0，负数记 1。它只管正负，与数的大小无关。',
      formSign,
      `符号 S = ${sign}`,
      { show: { ...cur.show, s: true } }));

    // 阶码用移码表示（单独的一章）：取指数 → 偏移 127 → 加起来 → 转成 8 位二进制 → 写入阶码格
    const minusE = minus(String(E));
    const one = sigFrac ? `1.${sigFrac}` : '1';
    push(mk('bias-what', `取指数 E = ${minusE}：只对它加偏移，原数不动`,
      '只把指数整体上移，原数的各位都不动；指数来自规格化后的 1.xxx × 2ᴱ。',
      [[`${one}₂ × 2`, 'T', false], [minusE, 'E', true], [' → 指数 E = ', 'T', false], [minusE, 'E', false]],
      `规格化后的指数 E = ${minusE}`,
      { bias: { E, biased, bits: expBits } }));

    push(mk('bias-const', '偏移量 127 = 2⁷ − 1',
      '全 0、全 1 留给 0、无穷大等特殊值，规格化指数只能是 −126…+127，所以偏移取 2⁷ − 1。',
      [['2', 'T', false], ['7', 'T', true], [' − 1 = 127 = ', 'T', false], ['0111 1111', 'T', false], ['₂', 'T', false]],
      '2⁷ = 128，128 − 1 = 127，二进制 0111 1111', {}));

    push(mk('bias-add', `E + 127 = ${minusE} + 127 = ${biased}`,
      `指数 ${minusE} 整体上移 127，得到移码 ${biased}。`,
      [['E + 127 = ', 'T', false], [minusE, 'E', false], [' + 127 = ', 'T', false], [String(biased), 'E', false]],
      `${minusE} + 127 = ${biased}`, {}));

    push(mk('bias-convert', `${biased} 写成 8 位二进制：${expBits}`,
      `${biased} = ${parts}：用到的那几位写 1，其余写 0。`,
      [[String(biased), 'E', false], [' = ', 'T', false], [expBits, 'E', false], ['₂ = ', 'T', false], [parts, 'T', false]],
      `${biased} = ${parts} → ${expBits}`, {}));

    push(mk('exponent', `移码 ${expBits} 放入下方的阶码格子`,
      '阶码的 8 位写好了。读回时再减去 127，就还原出指数。',
      [['阶码 = ', 'T', false], [expBits, 'E', false], [' （移码 ', 'T', false], [String(biased), 'E', false], ['）', 'T', false]],
      `读回时减去 127：${biased} − 127 = ${minusE}`,
      { expo: { E, biased, bits: expBits }, show: { ...cur.show, e: true } }));

    push(mk('mantissa', `去掉前导 1，剩下 ${mantTrim || '0'}，补 0 到 23 位`,
      '规格化后整数位永远是 1，不必存，省下的一位用来提高精度。',
      formExp,
      `M = ${mantBits}`,
      { mant: { bits: mantBits }, show: { ...cur.show, m: true } }));

    push(mk('assemble', `S │ E │ M = ${sign} │ ${expBits} │ ${mantBits}`,
      '符号 1 位 + 阶码 8 位 + 尾数 23 位，依次排成 32 位。',
      [[sign, 'S', false], [' │ ', 'T', false], [expBits, 'E', false], [' │ ', 'T', false], [mantBits, 'M', false]],
      '1 + 8 + 23 = 32 位', {}));

    push(mk('hex', `每 4 位一组 → 0x${hex}`,
      '每 4 位写成一个十六进制数字，这就是这个数在计算机里的样子。',
      [[`0x${hex}`, 'H', false]],
      `${groups4(bits)}  →  ${hex.split('').join(' ')}`,
      { hex }));

    push(mk('decode', '从 32 位反推，看能不能还原出原来的数',
      exact ? '还原出的值与原数完全相同：这种存法没有丢失信息。'
        : '还原出的值与原数不同：尾数只能存 23 位，多出的部分被舍掉了。',
      formDecode,
      `${oneM} × ${pow} = ${decStored}`,
      { decStored }));

    return { ok: true, bits, hex, steps: numberChapters(steps) };
  }

  const api = { convert, parse, decimalOf, BIAS, SIG, INT_MAX, sup, PHASE, CHAPTER };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IEEEModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
