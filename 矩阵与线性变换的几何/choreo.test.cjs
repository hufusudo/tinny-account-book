const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./choreo.js');

const from = { a: 1, b: 0, c: 0, d: 1 };
const to = { a: 0, b: 1, c: 2, d: 3 };

test('smoothstep 端点与中点', () => {
  assert.equal(C.ease(0), 0);
  assert.equal(C.ease(0.5), 0.5);
  assert.equal(C.ease(1), 1);
  assert.equal(C.ease(-1), 0);
  assert.equal(C.ease(2), 1);
});

test('矩阵扫描：起止准确，中点半数，减少动效直达终点', () => {
  assert.deepEqual(C.sampleMatrix(from, to, 0, false), from);
  assert.deepEqual(C.sampleMatrix(from, to, 1, false), to);
  assert.deepEqual(C.sampleMatrix(from, to, 0.4, true), to);
  const mid = C.sampleMatrix(from, to, 0.5, false);
  assert.equal(mid.a, 0.5);
  assert.equal(mid.b, 0.5);
  assert.equal(mid.c, 1);
  assert.equal(mid.d, 2);
});

test('扫描是单调的，不越过终点', () => {
  let last = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const A = C.sampleMatrix(from, to, i / 20, false);
    assert.ok(A.a <= 1 && A.a >= 0);
    assert.ok(A.d >= 1 && A.d <= 3);
    const current = A.a + A.d;
    assert.ok(current >= last - 1e-12);
    last = current;
  }
});
