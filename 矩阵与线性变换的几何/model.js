/**
 * 2×2 实矩阵的纯数学内核：行列式、秩、特征值与特征方向、矩阵作用于向量。
 * 页面状态使用 A = [[a, c], [b, d]]，与画布上的两列 î=(a,b)、ĵ=(c,d) 一致。
 * 不碰 DOM；可在浏览器与 node:test 中复用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LinearModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EPS = 1e-9;
  const SQRT_HALF = Math.SQRT1_2;

  const PRESETS = Object.freeze({
    identity: Object.freeze({ a: 1, b: 0, c: 0, d: 1 }),
    shear: Object.freeze({ a: 1, b: 0, c: 1, d: 1 }),
    rotate: Object.freeze({ a: SQRT_HALF, b: SQRT_HALF, c: -SQRT_HALF, d: SQRT_HALF }),
    flip: Object.freeze({ a: -1, b: 0, c: 0, d: 1 }),
    projection: Object.freeze({ a: 1, b: 0, c: 0, d: 0 })
  });

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function identity() {
    return { a: 1, b: 0, c: 0, d: 1 };
  }

  function copy(A) {
    return { a: A.a, b: A.b, c: A.c, d: A.d };
  }

  function det(A) {
    return A.a * A.d - A.b * A.c;
  }

  function trace(A) {
    return A.a + A.d;
  }

  /** 矩阵作用于列向量：A v = vx·(a,b) + vy·(c,d)。 */
  function apply(A, v) {
    return {
      x: A.a * v.x + A.c * v.y,
      y: A.b * v.x + A.d * v.y
    };
  }

  function columns(A) {
    return {
      i: { x: A.a, y: A.b },
      j: { x: A.c, y: A.d }
    };
  }

  function isIdentity(A, tolerance) {
    const t = tolerance == null ? 5e-3 : tolerance;
    return Math.abs(A.a - 1) < t && Math.abs(A.b) < t && Math.abs(A.c) < t && Math.abs(A.d - 1) < t;
  }

  function rank(A) {
    const scale = Math.max(1, Math.abs(A.a), Math.abs(A.b), Math.abs(A.c), Math.abs(A.d));
    const magnitude = Math.max(Math.abs(A.a), Math.abs(A.b), Math.abs(A.c), Math.abs(A.d));
    if (Math.abs(det(A)) > 1e-8 * scale * scale) return 2;
    return magnitude > 1e-8 * scale ? 1 : 0;
  }

  /** 行空间/零空间里取一个稳定的单位方向；符号规范化，便于标签位置稳定。 */
  function eigenDirection(A, lambda) {
    const row1 = Math.abs(A.a - lambda) + Math.abs(A.c);
    const row2 = Math.abs(A.b) + Math.abs(A.d - lambda);
    let x;
    let y;
    if (row1 >= row2 && row1 > EPS) {
      x = A.c;
      y = lambda - A.a;
    } else if (row2 > EPS) {
      x = A.d - lambda;
      y = -A.b;
    } else {
      x = 1;
      y = 0;
    }
    const length = Math.hypot(x, y);
    if (length < EPS) return { x: 1, y: 0 };
    x /= length;
    y /= length;
    if (x < -EPS || (Math.abs(x) <= EPS && y < 0)) {
      x = -x;
      y = -y;
    }
    return { x, y };
  }

  /**
   * 实 2×2 矩阵的谱：
   * - real：两个不同实特征值，vectors 为各自方向；
   * - repeated：重根，但只有一个特征方向（可能亏损）；
   * - scalar：数量矩阵，所有方向都是特征方向；
   * - complex：共轭复特征值，values 用 {re, im} 表示。
   */
  function eigen(A) {
    const tr = trace(A);
    const d = det(A);
    const disc = tr * tr - 4 * d;
    const scale = Math.max(1, Math.abs(tr), Math.abs(d));
    const eps = 1e-9 * scale * scale;

    if (disc < -eps) {
      const re = tr / 2;
      const im = Math.sqrt(Math.max(0, -disc)) / 2;
      return {
        kind: 'complex',
        disc,
        trace: tr,
        det: d,
        values: [{ re, im }, { re, im: -im }],
        vectors: []
      };
    }

    if (Math.abs(disc) <= eps) {
      const lambda = tr / 2;
      const scalar = Math.abs(A.a - lambda) < 1e-8 * scale
        && Math.abs(A.b) < 1e-8 * scale
        && Math.abs(A.c) < 1e-8 * scale
        && Math.abs(A.d - lambda) < 1e-8 * scale;
      return {
        kind: scalar ? 'scalar' : 'repeated',
        disc,
        trace: tr,
        det: d,
        values: [lambda, lambda],
        vectors: scalar ? [] : [eigenDirection(A, lambda)]
      };
    }

    const root = Math.sqrt(disc);
    const l1 = (tr + root) / 2;
    const l2 = (tr - root) / 2;
    return {
      kind: 'real',
      disc,
      trace: tr,
      det: d,
      values: [l1, l2],
      vectors: [eigenDirection(A, l1), eigenDirection(A, l2)]
    };
  }

  function preset(key) {
    return copy(PRESETS[key] || PRESETS.identity);
  }

  return {
    EPS,
    PRESETS,
    clamp,
    identity,
    copy,
    det,
    trace,
    apply,
    columns,
    isIdentity,
    rank,
    eigen,
    preset
  };
});
