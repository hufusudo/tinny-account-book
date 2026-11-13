const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');

// 参考答案：Math.fround 舍入到单精度后的位模式（输入为十进制精确值）
function refHex(decimal) {
  const buf = Buffer.alloc(4);
  buf.writeFloatBE(Math.fround(Number(decimal)));
  return buf.toString('hex').toUpperCase();
}

// 固定种子的伪随机数，保证每次运行的样例相同
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const PRESET_01 = '0.0001100110011001100110011001100110011';   // 0.1 的二进制截取（33 位小数）

test('已知数的 32 位与十六进制', () => {
  assert.equal(M.convert('110.01').hex, '40C80000');
  assert.equal(M.convert('-1010.011').hex, 'C1260000');
  assert.equal(M.convert('1100100').hex, '42C80000');    // 十进制 100 的二进制写法
  assert.equal(M.convert('1').hex, '3F800000');
  assert.equal(M.convert('0.01').hex, '3E800000');
  assert.equal(M.convert('0').hex, '00000000');
  assert.equal(M.convert('-0').hex, '80000000');
  assert.equal(M.convert(PRESET_01).hex, '3DCCCCCD');
  assert.equal(M.convert('110.01').bits, '0' + '10000001' + '10010000000000000000000');
});

test('与 Math.fround 的位模式逐个对照（随机的二进制小数）', () => {
  const rand = rng(20261027);
  for (let i = 0; i < 300; i++) {
    const ipLen = 1 + Math.floor(rand() * 20);
    let ip = '1';
    for (let j = 1; j < ipLen; j++) ip += rand() < 0.5 ? '0' : '1';
    const fpLen = Math.floor(rand() * 24);
    let fp = '';
    for (let j = 0; j < fpLen; j++) fp += rand() < 0.5 ? '0' : '1';
    const text = (rand() < 0.3 ? '-' : '') + ip + (fp ? '.' + fp : '');
    const r = M.convert(text);
    assert.equal(r.ok, true, text);
    assert.equal(r.hex, refHex(r.steps[0].state.decIn), `二进制 ${text} 的十六进制应与 Math.fround 一致`);
  }
});

test('步骤序列：有舍入的数多出一步，无舍入的数不出现舍入步', () => {
  assert.deepEqual(M.convert('110.01').steps.map((s) => s.kind),
    ['read', 'normalize', 'sign', 'bias-what', 'bias-const', 'bias-add', 'bias-convert', 'exponent', 'mantissa', 'assemble', 'hex', 'decode']);
  assert.ok(M.convert(PRESET_01).steps.some((s) => s.kind === 'round'));
  assert.ok(!M.convert('110.01').steps.some((s) => s.kind === 'round'));
});

test('快照单调：三段与有效位按步出现，之后保持；最后一步的读回与原数相同', () => {
  ['110.01', '-1010.011', PRESET_01, '0.01', '1'].forEach((text) => {
    const r = M.convert(text);
    let prev = null;
    r.steps.forEach((step) => {
      const st = step.state;
      if (prev) {
        ['s', 'e', 'm'].forEach((key) => {
          if (prev.show[key]) assert.ok(st.show[key], `${text}：已显影的字段不会消失`);
        });
        if (prev.sig) assert.equal(st.sig, prev.sig, `${text}：有效位不会改变`);
      }
      prev = st;
    });
    const last = r.steps[r.steps.length - 1].state;
    assert.equal(last.hex, r.hex);
    assert.deepEqual(last.show, { s: true, e: true, m: true });
  });
  const dec = M.convert('110.01').steps.find((s) => s.kind === 'decode');
  assert.equal(dec.state.decStored, '6.25');
  assert.equal(dec.state.decStored, dec.state.decIn);
});

test('规格化与三段的数值：110.01 是 1.1001 × 2²，阶码 129 = 2 + 127', () => {
  const steps = M.convert('110.01').steps;
  const norm = steps.find((s) => s.kind === 'normalize');
  assert.equal(norm.act, '小数点左移 2 位：110.01 → 1.1001₂ × 2²');
  assert.equal(norm.state.sig, '11001');
  const exp = steps.find((s) => s.kind === 'exponent');
  assert.equal(exp.state.expo.E, 2);
  assert.equal(exp.state.expo.biased, 129);
  assert.equal(exp.state.expo.bits, '10000001');
  assert.equal(steps.find((s) => s.kind === 'bias-add').detail, '2 + 127 = 129');
  assert.equal(steps.find((s) => s.kind === 'bias-convert').detail, '129 = 128 + 1 → 10000001');
  assert.equal(exp.state.bias.biased, 129);
  const mant = steps.find((s) => s.kind === 'mantissa');
  assert.equal(mant.state.mant.bits, '10010000000000000000000');
});

test('指数为负：0.01 的阶码是 125，右移两位', () => {
  const r = M.convert('0.01');
  const exp = r.steps.find((s) => s.kind === 'exponent');
  assert.equal(exp.state.expo.E, -2);
  assert.equal(exp.state.expo.bits, '01111101');
  assert.equal(r.steps.find((s) => s.kind === 'normalize').state.sig, '1');
});

test('读回：0.1 的二进制截取存下的值与原数不同', () => {
  const dec = M.convert(PRESET_01).steps.find((s) => s.kind === 'decode');
  assert.equal(dec.state.decStored, '0.100000001490116119384765625');
  assert.notEqual(dec.state.decStored, dec.state.decIn);
});

test('零：只有三步，全部位为 0 或只有符号位为 1', () => {
  const r = M.convert('-0');
  assert.deepEqual(r.steps.map((s) => s.kind), ['zero', 'hex', 'decode']);
  assert.equal(r.bits, '1' + '0'.repeat(31));
});

test('格式与范围：拒绝非二进制文本、前导 0 与超出范围的输入', () => {
  assert.equal(M.convert('2').ok, false);
  assert.equal(M.convert('01').ok, false);
  assert.equal(M.convert('1.2').ok, false);
  assert.equal(M.convert('').ok, false);
  assert.equal(M.convert('.').ok, false);
  assert.equal(M.convert('-').ok, false);
  assert.equal(M.convert('1'.repeat(25)).ok, false);                 // 整数部分超过 24 位
  assert.equal(M.convert('1.' + '0'.repeat(47)).ok, true);           // 共 48 位，刚好在上限内
  assert.equal(M.convert('1.' + '0'.repeat(48)).ok, false);          // 共 49 位，超过上限
  assert.equal(M.convert('+110.01').ok, true);
  assert.equal(M.convert('.01').hex, '3E800000');
});

test('阶码的移码章节：取指数 → 偏移 127 → 相加 → 转二进制 → 写入阶码，连续五步且同属一章', () => {
  const steps = M.convert('110.01').steps;
  const bias = steps.filter((s) => s.chapter === 'bias');
  assert.deepEqual(bias.map((s) => s.kind), ['bias-what', 'bias-const', 'bias-add', 'bias-convert', 'exponent']);
  assert.ok(bias.every((s) => s.chapterName === '阶码用移码表示'));
  assert.equal(bias[0].chNo, bias[4].chNo);
  assert.equal(bias[0].state.bias.E, 2);
  assert.equal(bias[0].state.bias.bits, '10000001');
});

test('移码的负指数：0.01 的 E = −2，加 127 得 125，写成 01111101', () => {
  const steps = M.convert('0.01').steps;
  assert.equal(steps.find((s) => s.kind === 'bias-add').detail, '−2 + 127 = 125');
  assert.equal(steps.find((s) => s.kind === 'bias-convert').detail, '125 = 64 + 32 + 16 + 8 + 4 + 1 → 01111101');
});
