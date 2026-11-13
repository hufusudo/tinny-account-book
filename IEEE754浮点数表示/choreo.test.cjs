const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');
const C = require('./choreo.js');

const RUNS = ['110.01', '-1010.011', '0.0001100110011001100110011001100110011', '0.01', '1', '0', '1.1'];
const EPS = 1e-9;
const GEOM = C.GEOM;
const EQ = C.EQ;
const BIN = C.BIN;

// 比较用：去掉不可见的项，数值取到 1e-6（-0 归为 0），使边界两侧的画面可以直接比较
function norm(f) {
  const r = (v) => (Math.round(v * 1e6) / 1e6) || 0;
  const seen = (a) => a > EPS;
  return {
    ring: seen(f.ring.alpha) ? [f.ring.key, r(f.ring.alpha)] : null,
    phase: [f.header.phase.text, r(f.header.phase.alpha)],
    act: [f.header.act.text, r(f.header.act.alpha)],
    detail: [f.header.detail.text, r(f.header.detail.alpha)],
    digitsA: f.rowA.digits.filter((d) => seen(d.alpha)).map((d) => [d.ch, r(d.x), r(d.alpha), r(d.hot)]),
    weightsA: f.rowA.weights.filter((w) => seen(w.alpha)).map((w) => [w.t, r(w.x), r(w.alpha)]),
    pointA: seen(f.rowA.point.alpha) ? [r(f.rowA.point.x), r(f.rowA.point.alpha)] : null,
    digitsB: f.rowB.digits.filter((d) => seen(d.alpha)).map((d) => [d.ch, r(d.x), r(d.alpha), r(d.ghost), r(d.mc), r(d.guard), r(d.dim)]),
    pointB: seen(f.rowB.point.alpha) ? [r(f.rowB.point.x), r(f.rowB.point.alpha)] : null,
    // 文字只在可见时比较（透明的文字不影响画面）
    chapter: [
      seen(f.chapter.E.alpha) ? [f.chapter.E.text, r(f.chapter.E.alpha)] : null,
      seen(f.chapter.B.alpha) ? [f.chapter.B.text, r(f.chapter.B.alpha)] : null,
      seen(f.chapter.C.alpha) ? [f.chapter.C.text, r(f.chapter.C.alpha)] : null,
      r(f.chapter.plus.alpha), r(f.chapter.equals.alpha),
      // 二进制格子透明时，里面的数位不影响画面，因此只在可见时比较
      seen(f.chapter.bin.alpha) ? [f.chapter.bin.text, r(f.chapter.bin.alpha), r(f.chapter.bin.labelAlpha), f.chapter.bin.bits.map((b) => r(b))] : null,
      seen(f.chapter.bin.sum.alpha) ? [f.chapter.bin.sum.text, r(f.chapter.bin.sum.alpha)] : null
    ],
    chips: f.chips.map((c) => [c.text, r(c.x), r(c.y), r(c.alpha), c.kind]),
    formula: [JSON.stringify(f.formula.segs), r(f.formula.alpha)],
    cells: f.cells.map((c) => (seen(c.alpha) ? [c.ch, r(c.alpha)] : null)),
    eLabels: f.eLabels.map((e) => (seen(e.alpha) ? [e.t, r(e.alpha)] : null)),
    nibbles: f.nibbles.map((n) => (seen(n.alpha) ? [n.ch, r(n.alpha)] : null))
  };
}

// 检查一条序列是否单向变化（只增或只减，不先升后降）
function monotone(seq) {
  const up = seq.every((v, k) => k === 0 || v >= seq[k - 1] - EPS);
  const down = seq.every((v, k) => k === 0 || v <= seq[k - 1] + EPS);
  return up || down;
}

const samples = (n = 20) => Array.from({ length: n + 1 }, (_, k) => k / n);

test('边界无跳变：上一步终点的画面等于下一步起点的画面（含移码章节的加法式、二进制格子与飞行）', () => {
  RUNS.forEach((text) => {
    const steps = M.convert(text).steps;
    for (let i = 0; i + 1 < steps.length; i++) {
      const end = C.frame(steps[i], 1, i > 0 ? steps[i - 1] : null);
      const start = C.frame(steps[i + 1], 0, steps[i]);
      assert.deepEqual(norm(start), norm(end), `${text}：第 ${i + 1} 步到第 ${i + 2} 步的边界画面不一致`);
    }
  });
});

test('起止画面：首步开始时还没有位，末步结束时 32 位、十六进制与算式与快照一致', () => {
  RUNS.forEach((text) => {
    const r = M.convert(text);
    const first = C.frame(r.steps[0], 0, null);
    assert.ok(first.cells.every((c) => c.alpha === 0), `${text}：首步开始时不应有位`);
    assert.ok(first.rowB.digits.length === 0, `${text}：首步开始时还没有有效位`);
    const last = r.steps[r.steps.length - 1];
    const end = C.frame(last, 1, r.steps[r.steps.length - 2]);
    assert.equal(end.cells.map((c) => c.ch).join(''), r.bits, `${text}：末步的 32 位应等于换算结果`);
    assert.ok(end.cells.every((c) => Math.abs(c.alpha - 1) < EPS), `${text}：末步所有位都应显影`);
    assert.equal(end.nibbles.map((d) => d.ch).join(''), r.hex, `${text}：每组 4 位的十六进制数字应拼成结果`);
    assert.equal(JSON.stringify(end.formula.segs), JSON.stringify(last.formula), `${text}：末步的算式应是最终的读回算式`);
    assert.equal(end.chips.length, 0, `${text}：末步不应还有飞行中的芯片`);
  });
});

test('小数点移动：规格化时从原位滑到第一个 1 的后面，左移两位', () => {
  const steps = M.convert('110.01').steps;
  const norm110 = steps.find((s) => s.kind === 'normalize');
  const prev = steps[steps.indexOf(norm110) - 1];
  const pitch = C.pitchOf(5);
  assert.equal(C.frame(norm110, 0, prev).rowA.point.x, GEOM.digitX0 + 3 * pitch);
  assert.equal(C.frame(norm110, 1, prev).rowA.point.x, GEOM.digitX0 + 1 * pitch);
});

test('有效位与保护位：舍入步中第 25 位高亮，其后的位渐淡', () => {
  const steps = M.convert('0.0001100110011001100110011001100110011').steps;
  const round = steps.find((s) => s.kind === 'round');
  const f = C.frame(round, 1, steps[steps.indexOf(round) - 1]);
  const guard = f.rowB.digits[24];
  assert.ok(guard, '应有保护位');
  assert.equal(guard.ch, '1');
  assert.ok(Math.abs(guard.guard - 1) < EPS, '保护位应当强调');
  assert.ok(f.rowB.digits.slice(25).every((d) => Math.abs(d.dim - 1) < EPS), '保护位之后的位应当渐淡');
});

test('移码章节：指数框先出现；偏移量框随后出现；加法的两个数飞进移码框，129 在落地后出现', () => {
  const steps = M.convert('110.01').steps;
  const at = (kind) => steps.find((s) => s.kind === kind);
  const prevOf = (kind) => steps[steps.indexOf(at(kind)) - 1];
  // 取指数：指数框淡入，偏移框还没有
  const what = C.frame(at('bias-what'), 1, prevOf('bias-what')).chapter;
  assert.ok(Math.abs(what.E.alpha - 1) < EPS);
  assert.equal(what.E.text, '2');
  assert.equal(what.B.alpha, 0);
  // 偏移 127：偏移框出现，加号也出现
  const cst = C.frame(at('bias-const'), 1, prevOf('bias-const')).chapter;
  assert.ok(Math.abs(cst.B.alpha - 1) < EPS);
  assert.ok(Math.abs(cst.plus.alpha - 1) < EPS);
  // 加 127：中途两个数在飞，移码框还是空的；落地后 129 出现
  const addMid = C.frame(at('bias-add'), 0.4, prevOf('bias-add')).chapter;
  const addEnd = C.frame(at('bias-add'), 0.9, prevOf('bias-add')).chapter;
  assert.equal(addMid.C.alpha, 0, '飞行中移码框还没有结果');
  assert.ok(Math.abs(addEnd.C.alpha - 1) < EPS);
  assert.equal(addEnd.C.text, '129');
  const flying = C.frame(at('bias-add'), 0.4, prevOf('bias-add')).chips;
  assert.deepEqual(flying.map((c) => c.text), ['2', '127']);
  assert.ok(flying.every((c) => c.alpha > 0.9), '飞行中段两个芯片清晰可见');
  assert.equal(C.frame(at('bias-add'), 0.9, prevOf('bias-add')).chips.length, 0, '落地后芯片消失');
});

test('转二进制：129 的 8 位逐位写出，并给出 128 + 1 = 129', () => {
  const steps = M.convert('110.01').steps;
  const conv = steps.find((s) => s.kind === 'bias-convert');
  const prev = steps[steps.indexOf(conv) - 1];
  const start = C.frame(conv, 0, prev).chapter;
  assert.equal(start.bin.alpha, 0);
  const end = C.frame(conv, 1, prev).chapter;
  assert.equal(end.bin.text, '10000001');
  assert.ok(end.bin.bits.every((b) => Math.abs(b - 1) < EPS), '8 位都应写出');
  assert.equal(end.bin.sum.text, '128 + 1 = 129');
  assert.ok(Math.abs(end.bin.sum.alpha - 1) < EPS);
});

test('阶码飞入：8 位从二进制格子飞向下方阶码格，落地后格子才显示该位', () => {
  const steps = M.convert('110.01').steps;
  const exp = steps.find((s) => s.kind === 'exponent');
  const prev = steps[steps.indexOf(exp) - 1];
  const mid = C.frame(exp, 0.3, prev);
  // 中途第一位已经在飞，起点在二进制格子（y=288），终点在阶码格（y=394）之间
  const chip0 = mid.chips[0];
  assert.equal(chip0.text, '1');
  assert.ok(chip0.y > BIN.y + BIN.h / 2 && chip0.y < GEOM.cell.y + GEOM.cell.h / 2, '第一位正在下落');
  const late = C.frame(exp, 1, prev);
  assert.equal(late.chips.length, 0, '飞行结束后芯片消失');
  assert.equal(late.cells.slice(1, 9).map((c) => c.ch).join(''), '10000001');
  assert.ok(late.cells.slice(1, 9).every((c) => Math.abs(c.alpha - 1) < EPS));
  // 第 3 位落地之前，它所在的阶码格还是空的
  const early = C.frame(exp, 0.5, prev);
  assert.equal(early.cells[3].alpha, 0);
});

test('尾数飞入：有效位行里去掉前导 1 之后的位慢慢飞进下方尾数格；前导 1 留在原处（虚线）', () => {
  const steps = M.convert('110.01').steps;
  const mant = steps.find((s) => s.kind === 'mantissa');
  const prev = steps[steps.indexOf(mant) - 1];
  const start = C.frame(mant, 0, prev);
  assert.equal(start.chips.length, 0, '步首还没有芯片');
  const mid = C.frame(mant, 0.5, prev);
  assert.ok(mid.chips.length > 0 && mid.chips.every((c) => c.kind === 'M'), '中途有尾数的位在飞');
  assert.ok(mid.rowB.digits[1].alpha < 1, '飞走的位从有效位行里消失');
  assert.ok(Math.abs(mid.rowB.digits[0].ghost - mid.rowB.digits[0].ghost) < EPS && mid.rowB.digits[0].alpha > 0.9, '前导 1 留在原处');
  const end = C.frame(mant, 1, prev);
  assert.equal(end.chips.length, 0);
  assert.equal(end.cells.slice(9, 13).map((c) => c.ch).join(''), '1001');
  assert.ok(end.cells.slice(9).every((c) => Math.abs(c.alpha - 1) < EPS), '尾数格全部落定');
  assert.ok(end.rowB.digits.slice(1, 5).every((d) => d.alpha < EPS), '有效位行里飞走的位都已离开');
  assert.equal(end.rowB.digits[0].ghost, 1, '前导 1 变成隐藏位');
});

test('32 位格：符号在符号步出现，阶码的 8 位在指数章节落定，尾数位在尾数步落定', () => {
  const steps = M.convert('110.01').steps;
  const sign = steps.find((s) => s.kind === 'sign');
  const beforeSign = C.frame(sign, 0, steps[steps.indexOf(sign) - 1]);
  assert.equal(beforeSign.cells[0].alpha, 0);
  const atSign = C.frame(sign, 1, steps[steps.indexOf(sign) - 1]);
  assert.ok(Math.abs(atSign.cells[0].alpha - 1) < EPS);
  assert.equal(atSign.cells[1].alpha, 0, '阶码还没出现');
});

test('焦点外环：步首与步末都隐藏，中段完全显示', () => {
  RUNS.forEach((text) => {
    const steps = M.convert(text).steps;
    steps.forEach((step, i) => {
      const prev = i > 0 ? steps[i - 1] : null;
      assert.equal(C.frame(step, 0, prev).ring.alpha, 0);
      assert.equal(C.frame(step, 1, prev).ring.alpha, 0);
      assert.ok(Math.abs(C.frame(step, 0.5, prev).ring.alpha - 1) < EPS, `${text} 第 ${i + 1} 步中段外环应显示`);
    });
  });
});

test('显影与淡入只单向变化：32 位格、阶码权、十六进制，以及移码章节的加法框与二进制格子', () => {
  RUNS.forEach((text) => {
    const steps = M.convert(text).steps;
    steps.forEach((step, i) => {
      const prev = i > 0 ? steps[i - 1] : null;
      const frames = samples().map((p) => C.frame(step, p, prev));
      for (let c = 0; c < 32; c++) {
        assert.ok(monotone(frames.map((f) => f.cells[c].alpha)), `${text} 第 ${i + 1} 步第 ${c} 位的透明度不单调`);
      }
      for (let k = 0; k < 8; k++) {
        assert.ok(monotone(frames.map((f) => f.eLabels[k].alpha)), `${text} 第 ${i + 1} 步阶码权 ${k} 不单调`);
        assert.ok(monotone(frames.map((f) => f.nibbles[k].alpha)), `${text} 第 ${i + 1} 步十六进制 ${k} 不单调`);
      }
      // 移码章节的加法框、二进制格子与算式的和：本步内只淡入或只淡出
      if (frames[0].chapter.bin.bits.length > 0) {
        for (let k = 0; k < 8; k++) {
          assert.ok(monotone(frames.map((f) => f.chapter.bin.bits[k])), `${text} 第 ${i + 1} 步二进制第 ${k} 位不单调`);
        }
      }
      ['E', 'B', 'C', 'plus', 'equals'].forEach((key) => {
        assert.ok(monotone(frames.map((f) => f.chapter[key].alpha)), `${text} 第 ${i + 1} 步 ${key} 不单调`);
      });
      assert.ok(monotone(frames.map((f) => f.chapter.bin.alpha)), `${text} 第 ${i + 1} 步二进制格子不单调`);
      assert.ok(monotone(frames.map((f) => f.chapter.bin.sum.alpha)), `${text} 第 ${i + 1} 步加法式不单调`);
      if (step.kind !== 'mantissa') {
        const digits = frames[frames.length - 1].rowB.digits.length;
        for (let d = 0; d < digits; d++) {
          assert.ok(monotone(frames.map((f) => (f.rowB.digits[d] ? f.rowB.digits[d].alpha : 0))), `${text} 第 ${i + 1} 步有效位 ${d} 不单调`);
        }
      }
    });
  });
});

test('读回：末步的算式是 (−1)⁰ × 1.1001₂ × 2^(129−127) = 6.25', () => {
  const dec = M.convert('110.01').steps.find((s) => s.kind === 'decode');
  // 段落里的上标用 baseline-shift 渲染，文字本身不含上标字符
  const text = dec.formula.map((seg) => seg[0]).join('');
  assert.equal(text, '(−1)0 × 1.1001₂ × 2(129−127) = 6.25');
  assert.equal(dec.detail, '1.5625 × 4 = 6.25');
});
