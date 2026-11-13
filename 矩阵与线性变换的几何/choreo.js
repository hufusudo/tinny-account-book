// 动效选用：C3、G1、D1
// 本模块是连续拖拽探索，没有播放时间线；这里只把“预设矩阵扫描”写成 (起点, 终点, 进度) 的纯函数。
// C3：HUD 数字与 det 颜色随矩阵插值；G1：预设参数扫描；D1：状态浮标淡入。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LinearChoreo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clamp01(value) {
    return Math.min(1, Math.max(0, value));
  }

  /** 模式库 P5 约定的 smoothstep，不用回弹与过冲。 */
  function ease(value) {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
  }

  function lerp(from, to, t) {
    return from + (to - from) * t;
  }

  /** 输入进度 p ∈ [0,1]，输出此刻的矩阵；减少动效时直接返回终点。 */
  function sampleMatrix(from, to, progress, reduced) {
    if (reduced || progress >= 1) return { a: to.a, b: to.b, c: to.c, d: to.d };
    if (progress <= 0) return { a: from.a, b: from.b, c: from.c, d: from.d };
    const t = ease(progress);
    return {
      a: lerp(from.a, to.a, t),
      b: lerp(from.b, to.b, t),
      c: lerp(from.c, to.c, t),
      d: lerp(from.d, to.d, t)
    };
  }

  return { ease, sampleMatrix };
});
