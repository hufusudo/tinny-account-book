const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('det / trace / apply：矩阵按列作用于向量', () => {
  const A = { a: 2, b: 1, c: 3, d: 4 };
  close(M.det(A), 5);
  close(M.trace(A), 6);
  assert.deepEqual(M.apply(A, { x: 2, y: -1 }), { x: 1, y: -2 });
  assert.deepEqual(M.columns(A).i, { x: 2, y: 1 });
  assert.deepEqual(M.columns(A).j, { x: 3, y: 4 });
});

test('恒等、剪切与水平翻转的秩与行列式', () => {
  const id = M.preset('identity');
  assert.equal(M.det(id), 1);
  assert.equal(M.rank(id), 2);
  assert.equal(M.isIdentity(id), true);
  const shear = M.preset('shear');
  assert.equal(M.det(shear), 1);
  assert.equal(M.rank(shear), 2);
  const flip = M.preset('flip');
  assert.equal(M.det(flip), -1);
  assert.equal(M.rank(flip), 2);
});

test('剪切的特征值 1 重根，只有一个特征方向 x 轴', () => {
  const e = M.eigen(M.preset('shear'));
  assert.equal(e.kind, 'repeated');
  close(e.values[0], 1);
  assert.equal(e.vectors.length, 1);
  close(Math.abs(e.vectors[0].x), 1);
  close(e.vectors[0].y, 0);
});

test('旋转 45° 无实特征方向，特征值为复数', () => {
  const e = M.eigen(M.preset('rotate'));
  assert.equal(e.kind, 'complex');
  close(e.values[0].re, Math.SQRT1_2);
  close(Math.abs(e.values[0].im), Math.SQRT1_2);
  assert.equal(e.vectors.length, 0);
});

test('投影降维：特征值 1 与 0，方向分别为 x、y 轴', () => {
  const A = M.preset('projection');
  assert.equal(M.det(A), 0);
  assert.equal(M.rank(A), 1);
  const e = M.eigen(A);
  assert.equal(e.kind, 'real');
  close(e.values[0], 1);
  close(e.values[1], 0);
  close(Math.abs(e.vectors[0].x), 1);
  close(e.vectors[0].y, 0);
  close(e.vectors[1].x, 0);
  close(Math.abs(e.vectors[1].y), 1);
});

test('水平翻转：特征值 1（y 轴）与 -1（x 轴）', () => {
  const e = M.eigen(M.preset('flip'));
  assert.equal(e.kind, 'real');
  close(e.values[0], 1);
  close(e.values[1], -1);
  close(e.vectors[0].x, 0);
  close(Math.abs(e.vectors[0].y), 1);
  close(Math.abs(e.vectors[1].x), 1);
  close(e.vectors[1].y, 0);
});

test('数量矩阵所有方向都是特征方向；零矩阵为零变换', () => {
  const scalar = M.eigen({ a: 2, b: 0, c: 0, d: 2 });
  assert.equal(scalar.kind, 'scalar');
  assert.equal(scalar.vectors.length, 0);
  const zero = { a: 0, b: 0, c: 0, d: 0 };
  assert.equal(M.rank(zero), 0);
  assert.equal(M.eigen(zero).kind, 'scalar');
});

test('数值判别边界：接近奇异的矩阵仍按 det 符号给秩', () => {
  const tiny = { a: 1, b: 0, c: 0, d: 1e-10 };
  assert.equal(M.rank(tiny), 1);
  const regular = { a: 1, b: 0, c: 0, d: 0.01 };
  assert.equal(M.rank(regular), 2);
});
