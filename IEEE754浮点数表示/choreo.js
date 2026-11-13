/**
 * IEEE754 单精度演示的视觉编排（纯函数，不碰 DOM，界面与单测共用）。
 * 输入：当前步、步内进度 p（0–1）与上一步；输出：舞台上每个元素此刻该画成什么样。
 * 一步约 3 秒：0–0.2 引导（外环指向本步的区域，动作条换字）；0.2–0.6 主动作（芯片飞行、
 * 小数点滑动、位逐位显影）；0.6–0.85 回执（数字与说明）；0.85–1 停留。
 * 阶码的移码单独成章：指数 E 单独放进一个框，与偏移量 127 飞进移码框得到 129，转成 8 位二进制，
 * 再逐位飞进下方的阶码格；尾数的有效位也从有效位行慢慢飞进下方的尾数格。飞行的起点与终点都在画面上，
 * 用户能看到下方每个格子里的数是从哪里来的。
 * 所有画面只由 (步, 进度) 与两步的快照算出，因此拖动、倒退、暂停都能精确重绘。
 */
// 动效选用：A1、B1、C3、D1、E2（引导 A1；主动作 B1、E2；回执 C3、D1）
(function (root) {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const win = (p, a, b) => (b <= a ? (p >= b ? 1 : 0) : clamp((p - a) / (b - a), 0, 1));
  const ease = (k) => {
    const x = clamp(k, 0, 1);
    return x * x * (3 - 2 * x);
  };
  const lerp = (a, b, k) => a + (b - a) * k;
  const minusStr = (v) => String(v).replace('-', '−');

  // 舞台几何（viewBox 1100×500）：顶部章与步的进度条，中间是原数、有效位（或移码的加法式与二进制）与算式，
  // 底部 32 位格与十六进制
  const GEOM = Object.freeze({
    W: 1100,
    H: 500,
    prog: Object.freeze({ x: 40, w: 1020, y: 26, h: 8, gap: 4, chapterY: 12, ruleY: 20, nameY: 46 }),
    title: Object.freeze({ x: 40, y: 88, phaseY: 118, countX: 1060 }),
    act: Object.freeze({ x: 40, y: 132, w: 1020, h: 34, textY: 149 }),
    digitX0: 130,
    rowA: Object.freeze({ y: 200, weightY: 182 }),
    rowB: Object.freeze({ y: 262 }),
    formulaY: 322,
    detailY: 348,
    cell: Object.freeze({ y: 376, h: 36, w: 24, signX: 130, expX: 178, mantX: 420, pitch: 28 }),
    groupLabelY: 368,
    eLabelY: 428,
    nib: Object.freeze({ barY: 444, digitY: 472 }),
    ring: Object.freeze({
      rowA: { x: 124, y: 180, w: 940, h: 40 },
      rowB: { x: 124, y: 246, w: 940, h: 32 },
      bias: { x: 34, y: 212, w: 1032, h: 98 },
      formula: { x: 34, y: 308, w: 1032, h: 30 },
      S: { x: 124, y: 372, w: 34, h: 44 },
      E: { x: 172, y: 372, w: 236, h: 44 },
      M: { x: 414, y: 372, w: 650, h: 44 },
      strip: { x: 124, y: 372, w: 940, h: 44 },
      hex: { x: 118, y: 436, w: 952, h: 52 }
    })
  });

  // 阶码移码章节的几何：加法式（指数 E + 偏移量 127 = 移码）与二进制的 8 个格子
  const EQ = Object.freeze({
    labelY: 226,
    y: 232,
    h: 30,
    E: Object.freeze({ x: 130, w: 110 }),
    B: Object.freeze({ x: 270, w: 110 }),
    C: Object.freeze({ x: 410, w: 150 }),
    plusX: 252,
    equalsX: 392
  });
  const BIN = Object.freeze({ labelY: 268, y: 276, h: 24, x0: 130, w: 56, pitch: 66, sumX: 690, sumY: 288 });

  // 阶码的 8 位飞入阶码格：第 j 位从 0.1 + 0.05j 起飞，飞行 0.4 步
  const EXP_T = Object.freeze({ start: 0.1, stagger: 0.05, dur: 0.4 });
  // 尾数的有效位慢慢飞入尾数格：从 0.4 起飞，逐位错开，每一位飞行 0.35 步，最后一位在 0.9 前落定
  const MANT_T = Object.freeze({ start: 0.4, dur: 0.35, spanEnd: 0.9 });
  const mantStart = (j, n) => {
    const step = Math.min(0.03, (MANT_T.spanEnd - MANT_T.start - MANT_T.dur) / Math.max(1, n - 1));
    return MANT_T.start + j * step;
  };

  // 每一步的焦点外环指向哪里
  const RING_OF = {
    read: 'rowA', normalize: 'rowA', round: 'rowB', sign: 'S',
    'bias-what': 'bias', 'bias-const': 'bias', 'bias-add': 'bias', 'bias-convert': 'bias', exponent: 'E',
    mantissa: 'M', assemble: 'strip', hex: 'hex', decode: 'formula', zero: 'strip'
  };
  const SUPER = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

  // 数字的步距：位数少时用大一点的格子，位数多时收紧，但不小于 12
  const pitchOf = (n) => Math.min(40, Math.max(12, 900 / Math.max(1, n)));

  // 第 i 位在 32 位格里的左边缘与中心
  function cellLeft(i) {
    const c = GEOM.cell;
    if (i === 0) return c.signX;
    return i <= 8 ? c.expX + (i - 1) * c.pitch : c.mantX + (i - 9) * c.pitch;
  }
  const bitCenter = (i) => cellLeft(i) + GEOM.cell.w / 2;

  // 尾数的存储位数：有效位去掉前导 1 之后，最多 23 位
  const storedCount = (s) => (s.sig ? Math.min(23, s.sig.length - 1) : 0);

  // 文字交换：旧字在步首 0–0.2 淡出，新字在 0.2–0.4 淡入，之后保持；两者相同时不动
  function textSwap(prev, cur, p) {
    if (prev === cur) return { text: cur, alpha: 1 };
    if (p < 0.2) return { text: prev, alpha: 1 - ease(p / 0.2) };
    return { text: cur, alpha: ease(win(p, 0.2, 0.4)) };
  }

  // 原数的数字：整数位与小数位连成一行；小数点在两者之间，规格化时移到第一个 1 的后面
  function pointsOf(s) {
    const from = s.ip.length;
    const to = s.zero ? from : (s.ip !== '0' ? 1 : 2 + s.fp.indexOf('1'));
    return { from, to };
  }

  // 第一个 1 所在的数字位置（全零时为 -1）
  function leadIndex(s) {
    if (s.zero) return -1;
    return s.ip !== '0' ? 0 : 1 + s.fp.indexOf('1');
  }

  // 位的权：整数位从右往左是 2⁰、2¹…，小数位从左往右是 2⁻¹、2⁻²…
  function weightOf(s, i) {
    const ipLen = s.ip.length;
    const exp = i < ipLen ? ipLen - 1 - i : -(i - ipLen + 1);
    return `2${String(exp).split('').map((c) => SUPER[c]).join('')}`;
  }

  // 32 位格的第 i 位：0 为符号，1–8 为阶码，9–31 为尾数
  function bitChar(s, i) {
    if (i === 0) return s.show.s ? (s.neg ? '1' : '0') : '';
    if (i <= 8) {
      if (!s.show.e) return '';
      return s.zero ? '0' : s.expo.bits[i - 1];
    }
    if (!s.show.m) return '';
    return s.zero ? '0' : s.mant.bits[i - 9];
  }

  // 32 位格逐位显影：符号 0.2–0.5；阶码的 8 位逐位飞入后落定（指数章节）；尾数的位飞入后落定（尾数步）；
  // 其余的位逐位显影（E2），之后保持
  function cellsView(step, prev, p) {
    const s = step.state;
    const before = prev ? prev.state.show : { s: false, e: false, m: false };
    const n = storedCount(s);
    const out = [];
    for (let i = 0; i < 32; i++) {
      const group = i === 0 ? 's' : (i <= 8 ? 'e' : 'm');
      const count = group === 's' ? 1 : (group === 'e' ? 8 : 23);
      const k = group === 'e' ? i - 1 : (group === 'm' ? i - 9 : 0);
      let alpha = 0;
      if (s.show[group]) {
        if (before[group]) {
          alpha = 1;
        } else if (group === 's') {
          alpha = ease(win(p, 0.2, 0.5));
        } else if (group === 'e' && step.kind === 'exponent') {
          const land = EXP_T.start + k * EXP_T.stagger + EXP_T.dur;
          alpha = ease(win(p, land, land + 0.05));
        } else if (group === 'm' && step.kind === 'mantissa') {
          alpha = k < n
            ? ease(win(p, mantStart(k, n) + MANT_T.dur, mantStart(k, n) + MANT_T.dur + 0.05))
            : ease(win(p, 0.7, 0.95));
        } else {
          alpha = clamp(win(p, 0.2, 0.8) * count - k, 0, 1);
        }
      }
      out.push({ ch: bitChar(s, i), alpha });
    }
    return out;
  }

  // 阶码的权：128 64 32 16 8 4 2 1，阶码写入时一起出现
  function eLabelsView(step, prev, p) {
    const s = step.state;
    const had = !!prev && !!prev.state.expo;
    const alpha = s.expo ? (had ? 1 : ease(win(p, 0.2, 0.5))) : 0;
    return Array.from({ length: 8 }, (_, i) => ({ t: String(2 ** (7 - i)), alpha, x: GEOM.cell.expX + i * GEOM.cell.pitch + GEOM.cell.w / 2 }));
  }

  // 每 4 位一组对应一个十六进制数字，从左到右逐个出现
  function nibblesView(step, prev, p) {
    const s = step.state;
    const had = !!prev && !!prev.state.hex;
    const hexChars = s.hex ? s.hex.split('') : null;
    return Array.from({ length: 8 }, (_, k) => {
      const x = (bitCenter(4 * k) + bitCenter(4 * k + 3)) / 2;
      if (!hexChars) return { ch: '', alpha: 0, x };
      return { ch: hexChars[k], alpha: had ? 1 : clamp(win(p, 0.2, 0.9) * 8 - k, 0, 1), x };
    });
  }

  // 本步新出现的状态在主动作段里渐入（0.2–0.5），之前已有的保持满值
  const rampIn = (has, had, p) => (has ? (had ? 1 : ease(win(p, 0.2, 0.5))) : 0);

  // 有效位行的可见程度：移码章节里让位给加法式与二进制；尾数步里再淡入
  function sigVis(kind, p) {
    switch (kind) {
      case 'bias-what': return 1 - ease(win(p, 0, 0.25));
      case 'bias-const':
      case 'bias-add':
      case 'bias-convert':
      case 'exponent': return 0;
      case 'mantissa': return ease(win(p, 0, 0.25));
      default: return 1;
    }
  }

  // 有效位行：尾数步里，前导 1 变成虚线的隐藏位留在原处，其余的位一个个飞进下方的尾数格，飞走后这一格为空；
  // 舍入步里第 25 位（保护位）渐显强调，其后的位渐淡
  function sigView(step, prev, p) {
    const s = step.state;
    if (!s.sig) return { digits: [], point: { x: 0, alpha: 0 }, vis: 0 };
    const ps = prev ? prev.state : {};
    const vis = sigVis(step.kind, p);
    const base = (ps.sig ? 1 : ease(win(p, 0.2, 0.5))) * vis;
    const pitch = pitchOf(s.ip.length + s.fp.length);
    const n = storedCount(s);
    const gMant = rampIn(!!s.mant, !!ps.mant, p);
    const gRound = rampIn(!!s.round, !!ps.round, p);
    const digits = s.sig.split('').map((ch, i) => {
      let gone = 0;
      if (i >= 1 && i <= n) {
        if (ps.mant) gone = 1;
        else if (step.kind === 'mantissa') gone = ease(win(p, mantStart(i - 1, n), mantStart(i - 1, n) + 0.04));
      }
      return {
        ch,
        x: GEOM.digitX0 + i * pitch + pitch / 2,
        alpha: base * (1 - gone),
        ghost: i === 0 ? gMant : 0,                       // 隐藏的前导 1
        mc: i >= 1 && i < 24 ? gMant : 0,                 // 尾数颜色
        guard: i === 24 ? gRound : 0,                     // 保护位强调
        dim: i > 24 ? gRound : 0                          // 保护位之后的位渐淡
      };
    });
    return { digits, point: { x: GEOM.digitX0 + pitch, alpha: base }, vis };
  }

  // 原数行：数字、位权与小数点。小数点在规格化的主动作段里从原位滑到规格化后的位置
  function rowAView(step, prev, p) {
    const s = step.state;
    const pitch = pitchOf(s.ip.length + s.fp.length);
    const digitsArr = (s.ip + s.fp).split('');
    const alpha = 1;                              // 原数一直可见，不随步渐入
    const lead = leadIndex(s);
    // 规格化步里，第一个 1 先高亮（0–0.2 渐入，0.85–1 渐出），边界处不跳变
    const hotK = step.kind === 'normalize' ? ease(win(p, 0, 0.2)) * (1 - ease(win(p, 0.85, 1))) : 0;
    const digits = digitsArr.map((ch, i) => ({
      ch,
      x: GEOM.digitX0 + i * pitch + pitch / 2,
      alpha,
      hot: i === lead ? hotK : 0
    }));
    const weights = pitch >= 26
      ? digitsArr.map((_, i) => ({ t: weightOf(s, i), x: GEOM.digitX0 + i * pitch + pitch / 2, alpha }))
      : [];
    const pts = pointsOf(s);
    let b;
    if (step.kind === 'normalize') b = lerp(pts.from, pts.to, win(p, 0.2, 0.6));
    else b = s.sig !== null ? pts.to : pts.from;
    return { digits, weights, point: { x: GEOM.digitX0 + b * pitch, alpha } };
  }

  // 移码章节的画面：指数 E 框、偏移量 127 框、移码框（加法式）、二进制的 8 个格子与它的加法式，
  // 以及从格子飞向阶码格的 8 位。非移码章节的步返回全部为 0 的画面
  function chapterView(step, prev, p) {
    const k = step.kind;
    const b = step.state.bias;
    const cy = EQ.y + EQ.h / 2;
    const out = {
      E: { alpha: 0, text: '' },
      B: { alpha: 0, text: '127' },
      C: { alpha: 0, text: '' },
      plus: { alpha: 0 },
      equals: { alpha: 0 },
      bin: { alpha: 0, labelAlpha: 0, text: '', bits: [], sum: { text: '', alpha: 0 } },
      chips: []
    };
    if (!b) return out;
    const eC = { x: EQ.E.x + EQ.E.w / 2, y: cy };
    const bC = { x: EQ.B.x + EQ.B.w / 2, y: cy };
    const cC = { x: EQ.C.x + EQ.C.w / 2, y: cy };
    const cellY = GEOM.cell.y + GEOM.cell.h / 2;
    out.E.text = minusStr(b.E);
    out.C.text = String(b.biased);
    out.bin.text = b.bits;
    const terms = [...b.bits].map((c, i) => (c === '1' ? 2 ** (7 - i) : 0)).filter((v) => v > 0).join(' + ');
    out.bin.sum.text = `${terms} = ${b.biased}`;
    switch (k) {
      case 'bias-what':
        out.E.alpha = ease(win(p, 0, 0.3));
        break;
      case 'bias-const':
        out.E.alpha = 1;
        out.B.alpha = ease(win(p, 0, 0.3));
        out.plus.alpha = out.B.alpha;
        break;
      case 'bias-add': {
        // 指数与偏移量飞进移码框；框里的 129 在飞行结束后出现（回执）
        out.E.alpha = 1;
        out.B.alpha = 1;
        out.plus.alpha = 1;
        out.C.alpha = ease(win(p, 0.6, 0.85));
        out.equals.alpha = out.C.alpha;
        const t = win(p, 0.2, 0.6);
        const fade = ease(win(p, 0.18, 0.24)) * (1 - ease(win(p, 0.6, 0.66)));
        out.chips.push({ text: out.E.text, x: lerp(eC.x, cC.x, t), y: lerp(eC.y, cC.y, t), alpha: fade, kind: 'add' });
        out.chips.push({ text: '127', x: lerp(bC.x, cC.x, t), y: lerp(bC.y, cC.y, t), alpha: fade, kind: 'add' });
        break;
      }
      case 'bias-convert': {
        // 移码 129 写成 8 位：逐位写出，并给出 128 + 1 = 129
        out.E.alpha = 1;
        out.B.alpha = 1;
        out.plus.alpha = 1;
        out.C.alpha = 1;
        out.equals.alpha = 1;
        out.bin.alpha = ease(win(p, 0.2, 0.5));
        out.bin.labelAlpha = out.bin.alpha;
        out.bin.bits = Array.from({ length: 8 }, (_, j) => clamp(win(p, 0.3, 0.8) * 8 - j, 0, 1));
        out.bin.sum.alpha = ease(win(p, 0.6, 0.9));
        break;
      }
      case 'exponent': {
        // 旧的加法式淡出；8 位从二进制格子逐位飞进下方的阶码格，飞走后二进制格子淡去
        const f = 1 - ease(win(p, 0, 0.3));
        out.E.alpha = f;
        out.B.alpha = f;
        out.C.alpha = f;
        out.plus.alpha = f;
        out.equals.alpha = f;
        out.bin.alpha = 1 - ease(win(p, 0.85, 1));
        out.bin.labelAlpha = out.bin.alpha;
        // 每一位离开二进制格子时，格子里的数字同时消失，因此看起来是搬走而不是复制
        out.bin.bits = Array.from({ length: 8 }, (_, j) => {
          const s0 = EXP_T.start + j * EXP_T.stagger;
          return 1 - ease(win(p, s0, s0 + 0.04));
        });
        out.bin.sum.alpha = 1 - ease(win(p, 0, 0.3));
        for (let j = 0; j < 8; j++) {
          const s0 = EXP_T.start + j * EXP_T.stagger;
          const t = win(p, s0, s0 + EXP_T.dur);
          const fade = ease(win(p, s0, s0 + 0.04)) * (1 - ease(win(p, s0 + EXP_T.dur - 0.04, s0 + EXP_T.dur)));
          const from = { x: BIN.x0 + j * BIN.pitch + BIN.w / 2, y: BIN.y + BIN.h / 2 };
          const to = { x: bitCenter(1 + j), y: cellY };
          out.chips.push({ text: b.bits[j], x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), alpha: fade, kind: 'E' });
        }
        break;
      }
      default:
        break;
    }
    return out;
  }

  // 尾数的飞行：有效位行里去掉前导 1 之后的每一位，慢慢飞进下方尾数格里对应的那一格
  function massChips(step, prev, p) {
    if (step.kind !== 'mantissa' || (prev && prev.state.mant)) return [];
    const s = step.state;
    const n = storedCount(s);
    const pitch = pitchOf(s.ip.length + s.fp.length);
    const cellY = GEOM.cell.y + GEOM.cell.h / 2;
    const out = [];
    for (let j = 0; j < n; j++) {
      const s0 = mantStart(j, n);
      const t = win(p, s0, s0 + MANT_T.dur);
      const fade = ease(win(p, s0, s0 + 0.04)) * (1 - ease(win(p, s0 + MANT_T.dur - 0.04, s0 + MANT_T.dur)));
      const from = { x: GEOM.digitX0 + (j + 1) * pitch + pitch / 2, y: GEOM.rowB.y };
      const to = { x: bitCenter(9 + j), y: cellY };
      out.push({ text: s.sig[j + 1], x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), alpha: fade, kind: 'M' });
    }
    return out;
  }

  // 焦点外环：步首淡入、步尾淡出，因此换目标时不跳变
  function ringView(step, p) {
    const key = RING_OF[step.kind];
    const alpha = ease(win(p, 0, 0.2)) * (1 - ease(win(p, 0.85, 1)));
    return { key, alpha };
  }

  // 标题、动作条与说明：变化时交换文字
  function headerView(step, prev, p) {
    if (!prev) {
      return {
        phase: { text: step.phase, alpha: 1 },
        act: { text: step.act, alpha: 1 },
        detail: { text: step.detail, alpha: 1 }
      };
    }
    return {
      phase: textSwap(prev.phase, step.phase, p),
      act: textSwap(prev.act, step.act, p),
      detail: textSwap(prev.detail, step.detail, p)
    };
  }

  // 算式（带颜色段）：本步与上一步不同时，先淡出旧式（0–0.2），再淡入新式（0.2–0.4）
  function formulaView(step, prev, p) {
    if (!prev || JSON.stringify(prev.formula) === JSON.stringify(step.formula)) {
      return { segs: step.formula, alpha: 1 };
    }
    if (p < 0.2) return { segs: prev.formula, alpha: 1 - ease(p / 0.2) };
    return { segs: step.formula, alpha: ease(win(p, 0.2, 0.4)) };
  }

  // 原数行与有效位行的画面、移码章节的画面、芯片与算式，合成一步在进度 p 时的画面。prev 为上一步（首步为 null）
  function frame(step, p, prev = null) {
    const q = clamp(p, 0, 1);
    const chapter = chapterView(step, prev, q);
    return {
      ring: ringView(step, q),
      header: headerView(step, prev, q),
      rowA: rowAView(step, prev, q),
      rowB: sigView(step, prev, q),
      chapter,
      // 只输出仍在飞行中的芯片（透明度为 0 的已经落地或还没出发）
      chips: [...chapter.chips, ...massChips(step, prev, q)].filter((c) => c.alpha > 0.001),
      formula: formulaView(step, prev, q),
      cells: cellsView(step, prev, q),
      eLabels: eLabelsView(step, prev, q),
      nibbles: nibblesView(step, prev, q)
    };
  }

  // 时间 τ（以步为单位）→ 第几步与步内进度；超出末尾时停在末步的终态
  function locate(len, tau) {
    const t = clamp(Number(tau) || 0, 0, len);
    if (t >= len) return { i: len - 1, p: 1 };
    const i = Math.floor(t);
    return { i, p: t - i };
  }

  const api = {
    GEOM, EQ, BIN, EXP_T, MANT_T, RING_OF, frame, locate, bitCenter, bitChar, pitchOf, weightOf, pointsOf,
    leadIndex, sigVis, mantStart, storedCount
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IEEEChoreo = api;
})(typeof window !== 'undefined' ? window : globalThis);
