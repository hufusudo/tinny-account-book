/**
 * 矩阵与线性变换的几何：Canvas 2D 连续探索。
 * 状态唯一来源是矩阵 A、探针 v 与三个显示开关；所有绘制都从当前状态直接算出。
 * 预设切换把矩阵当作参数扫描（choreo.js），没有播放时间线，因此不需要播放/暂停控件。
 */
(function () {
  'use strict';

  const M = window.LinearModel;
  const C = window.LinearChoreo;
  if (!M || !C) return;

  const $ = (id) => document.getElementById(id);
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  const canvasBox = $('canvas-box');
  const caption = $('caption');
  const readout = $('probe-readout');
  const legendEigen = $('legend-eigen');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const TAU = Math.PI * 2;

  const COL = {
    paper: '#FCFBF8',
    ink: '#343C38',
    ink2: '#5D655F',
    muted: '#6B7066',
    blue: '#2563EB',
    blueDeep: '#1D4ED8',
    green: '#2D7D62',
    gold: '#BF8C32',
    goldDeep: '#8F6619',
    red: '#B42318',
    eig: '#6D5A8C',
    probe: '#C2410C'
  };
  const FONT_SANS = '-apple-system, "SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const FONT_MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';

  const view = { w: 0, h: 0, cx: 0, cy: 0, scale: 60, dpr: 1 };
  const state = {
    A: M.identity(),
    probe: { x: 1.6, y: 0.9 },
    showEigen: true,
    showProbe: false,
    showRef: true,
    reduced: motionQuery.matches,
    hover: null,
    drag: null,
    activePreset: null,
    transition: null,
    transitionTarget: null
  };

  const entryInputs = {
    a: $('entry-a'),
    b: $('entry-b'),
    c: $('entry-c'),
    d: $('entry-d')
  };
  const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));

  let pendingFrame = 0;

  /* ---------- 基础工具 ---------- */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function fmt(value, digits) {
    const d = digits == null ? 2 : digits;
    if (!Number.isFinite(value)) return '—';
    const eps = 0.5 * Math.pow(10, -d);
    const v = Math.abs(value) < eps ? 0 : value;
    return v.toFixed(d).replace('-', '−');
  }

  function fmtSigned(value, digits) {
    const d = digits == null ? 2 : digits;
    if (Math.abs(value) < 0.5 * Math.pow(10, -d)) return (0).toFixed(d);
    return (value > 0 ? '+' : '−') + Math.abs(value).toFixed(d);
  }

  function fmtInput(value) {
    const v = Math.abs(value) < 0.0005 ? 0 : value;
    return v.toFixed(2);
  }

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function worldToScreen(point) {
    return {
      x: view.cx + point.x * view.scale,
      y: view.cy - point.y * view.scale
    };
  }

  function screenToWorld(point) {
    return {
      x: (point.x - view.cx) / view.scale,
      y: (view.cy - point.y) / view.scale
    };
  }

  function add(a, b) {
    return { x: a.x + b.x, y: a.y + b.y };
  }

  function mul(a, k) {
    return { x: a.x * k, y: a.y * k };
  }

  function length(v) {
    return Math.hypot(v.x, v.y);
  }

  function metrics() {
    const A = state.A;
    const det = M.det(A);
    return { A, det, rank: M.rank(A), trace: M.trace(A), e: M.eigen(A) };
  }

  function probeInfo() {
    const v = state.probe;
    const av = M.apply(state.A, v);
    const lv = length(v);
    const la = length(av);
    const cross = v.x * av.y - v.y * av.x;
    const dot = v.x * av.x + v.y * av.y;
    const denominator = lv * la;
    const parallel = denominator > 1e-7 && Math.abs(cross) / denominator < 0.012;
    const angle = denominator > 1e-7 ? Math.atan2(cross, dot) * 180 / Math.PI : null;
    const scale = lv > 1e-5 ? dot / (lv * lv) : null;
    return { v, av, lv, la, cross, dot, parallel, angle, scale, ratio: lv > 1e-5 ? la / lv : null };
  }

  /* ---------- 画布尺寸与 DPR ---------- */

  function resizeCanvas() {
    const rect = canvasBox.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    view.w = w;
    view.h = h;
    view.dpr = dpr;
    view.cx = w / 2;
    view.cy = h / 2;
    view.scale = clamp(Math.min(w / 12, h / 8), 36, 72);
    draw();
  }

  /* ---------- Canvas 绘制工具 ---------- */

  function roundRectPath(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function chip(text, x, y, opts) {
    const options = opts || {};
    const font = options.font || ('600 11.5px ' + FONT_SANS);
    const height = options.h || 25;
    const padX = options.padX == null ? 9 : options.padX;
    const dot = options.accent ? 7 : 0;
    const gap = options.accent ? 6 : 0;
    ctx.save();
    ctx.font = font;
    const textWidth = ctx.measureText(text).width;
    const width = textWidth + padX * 2 + dot + gap;
    let boxX = options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x;
    let boxY = y - height / 2;
    boxX = clamp(boxX, 8, Math.max(8, view.w - width - 8));
    boxY = clamp(boxY, 8, Math.max(8, view.h - height - 8));
    ctx.fillStyle = options.bg || 'rgba(252,251,248,.95)';
    ctx.strokeStyle = options.border || 'rgba(52,60,56,.13)';
    ctx.lineWidth = 1;
    roundRectPath(boxX, boxY, width, height, 7);
    ctx.fill();
    ctx.stroke();
    let textX = boxX + padX;
    if (options.accent) {
      ctx.fillStyle = options.accent;
      ctx.beginPath();
      ctx.arc(textX + 3.5, boxY + height / 2, 3.5, 0, TAU);
      ctx.fill();
      textX += dot + gap;
    }
    ctx.fillStyle = options.color || COL.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, textX, boxY + height / 2 + 0.5);
    ctx.restore();
    return { x: boxX, y: boxY, w: width, h: height };
  }

  function tinyLabel(text, x, y, color) {
    ctx.save();
    ctx.font = '600 10px ' + FONT_SANS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(252,251,248,.96)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function infiniteLine(direction, color, width, dash) {
    if (length(direction) < 1e-8) return;
    const span = Math.hypot(view.w, view.h) / view.scale * 1.7 + 8;
    const a = worldToScreen(mul(direction, -span));
    const b = worldToScreen(mul(direction, span));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  function lineScreen(a, b, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawReferenceGrid() {
    if (!state.showRef || M.isIdentity(state.A)) return;
    const n = Math.ceil(Math.max(view.w / view.scale, view.h / view.scale)) + 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(52,60,56,.10)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    for (let i = -n; i <= n; i++) {
      const x = view.cx + i * view.scale;
      if (x < -1 || x > view.w + 1) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, view.h);
      const y = view.cy - i * view.scale;
      if (y < -1 || y > view.h + 1) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(view.w, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(52,60,56,.15)';
    ctx.beginPath();
    ctx.moveTo(view.cx, 0);
    ctx.lineTo(view.cx, view.h);
    ctx.moveTo(0, view.cy);
    ctx.lineTo(view.w, view.cy);
    ctx.stroke();
    ctx.restore();
  }

  function drawTransformedGrid() {
    const A = state.A;
    const det = M.det(A);
    const rank = M.rank(A);
    if (rank === 0) return;

    const colI = { x: A.a, y: A.b };
    const colJ = { x: A.c, y: A.d };

    if (rank === 1) {
      const direction = length(colI) >= length(colJ) ? colI : colJ;
      infiniteLine(direction, 'rgba(191,140,50,.16)', 9);
      infiniteLine(direction, 'rgba(191,140,50,.58)', 2.2, [7, 5]);
      infiniteLine(direction, 'rgba(52,60,56,.62)', 1.5);
      return;
    }

    const inv = {
      a: A.d / det,
      b: -A.c / det,
      c: -A.b / det,
      d: A.a / det
    };
    const corners = [
      { x: 0, y: 0 },
      { x: view.w, y: 0 },
      { x: 0, y: view.h },
      { x: view.w, y: view.h }
    ].map((p) => screenToWorld(p));
    const lattice = corners.map((p) => M.apply(inv, p));
    let minX = Math.min.apply(null, lattice.map((p) => p.x)) - 1;
    let maxX = Math.max.apply(null, lattice.map((p) => p.x)) + 1;
    let minY = Math.min.apply(null, lattice.map((p) => p.y)) - 1;
    let maxY = Math.max.apply(null, lattice.map((p) => p.y)) + 1;

    const uLen = length(colI);
    const vLen = length(colJ);
    const screenSpacing = Math.max(0.001, Math.min(uLen, vLen) * view.scale);
    let stride = Math.max(1, Math.ceil(5.5 / screenSpacing));
    const range = Math.max(maxX - minX, maxY - minY);
    if (range / stride > 120) stride = Math.ceil(range / 120);

    let alpha = 0.13 + 0.08 * clamp(Math.abs(det), 0, 1);
    if (stride > 1) alpha *= 0.86;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, view.w, view.h);
    ctx.clip();
    ctx.strokeStyle = 'rgba(52,60,56,' + alpha.toFixed(3) + ')';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();

    const startX = Math.ceil(minX / stride) * stride;
    for (let n = startX; n <= maxX; n += stride) {
      const a = worldToScreen(add(mul(colI, n), mul(colJ, minY)));
      const b = worldToScreen(add(mul(colI, n), mul(colJ, maxY)));
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    const startY = Math.ceil(minY / stride) * stride;
    for (let n = startY; n <= maxY; n += stride) {
      const a = worldToScreen(add(mul(colJ, n), mul(colI, minX)));
      const b = worldToScreen(add(mul(colJ, n), mul(colI, maxX)));
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();

    const fade = 'rgba(52,60,56,.62)';
    infiniteLine(colI, fade, 1.5);
    infiniteLine(colJ, fade, 1.5);
  }

  function drawReferenceSquare() {
    if (!state.showRef || M.isIdentity(state.A)) return;
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 }
    ].map(worldToScreen);
    ctx.save();
    ctx.strokeStyle = 'rgba(52,60,56,.20)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  function edgeT(ux, uy) {
    let t = Infinity;
    const pad = 56;
    if (ux > 1e-6) t = Math.min(t, (view.w - pad - view.cx) / ux);
    if (ux < -1e-6) t = Math.min(t, (pad - view.cx) / ux);
    if (uy > 1e-6) t = Math.min(t, (view.h - pad - view.cy) / uy);
    if (uy < -1e-6) t = Math.min(t, (pad - view.cy) / uy);
    return Math.max(64, t);
  }

  function drawEigen(spec, showLines) {
    if (!showLines || spec.kind === 'complex' || spec.kind === 'scalar') return;
    const vectors = spec.vectors;
    if (!vectors.length) return;
    vectors.forEach((vec) => {
      infiniteLine(vec, 'rgba(109,90,140,.56)', 1.3, [6, 6]);
    });

    vectors.forEach((vec, index) => {
      const direction = index === 1 ? { x: -vec.x, y: -vec.y } : vec;
      const ux = direction.x;
      const uy = -direction.y;
      const magnitude = Math.hypot(ux, uy);
      if (magnitude < 1e-8) return;
      const nx = ux / magnitude;
      const ny = uy / magnitude;
      const t = edgeT(nx, ny);
      const px = view.cx + nx * t * 0.72;
      const py = view.cy + ny * t * 0.72;
      const compact = view.w < 560;
      const label = spec.kind === 'repeated'
        ? (compact ? 'λ' : 'λ = ' + fmt(spec.values[0]))
        : compact
          ? (index === 0 ? 'λ₁' : 'λ₂')
          : (index === 0 ? 'λ₁ = ' + fmt(spec.values[0]) : 'λ₂ = ' + fmt(spec.values[1]));
      chip(label, px, py, {
        align: 'center',
        accent: COL.eig,
        color: '#5F4A78',
        border: 'rgba(109,90,140,.28)',
        font: '600 11px ' + FONT_SANS,
        h: 23,
        padX: 8
      });
    });
  }

  function drawParallelogram(met) {
    const A = met.A;
    const area = Math.abs(met.det);
    const origin = worldToScreen({ x: 0, y: 0 });
    const p1 = worldToScreen({ x: A.a, y: A.b });
    const p2 = worldToScreen({ x: A.a + A.c, y: A.b + A.d });
    const p3 = worldToScreen({ x: A.c, y: A.d });

    if (area > 1e-6) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fillStyle = met.det >= 0 ? 'rgba(191,140,50,.14)' : 'rgba(180,35,24,.10)';
      ctx.fill();
      ctx.strokeStyle = met.det >= 0 ? 'rgba(143,102,25,.62)' : 'rgba(180,35,24,.58)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } else if (met.rank === 1) {
      const end = worldToScreen({ x: A.a + A.c, y: A.b + A.d });
      lineScreen(origin, end, 'rgba(191,140,50,.65)', 2, [6, 4]);
    }
  }

  function drawVector(vec, color, opts) {
    const options = opts || {};
    const origin = worldToScreen({ x: 0, y: 0 });
    const tip = worldToScreen(vec);
    const dx = tip.x - origin.x;
    const dy = tip.y - origin.y;
    const len = Math.hypot(dx, dy);
    const hasHandle = options.handle !== false;

    if (len > 1.5) {
      const ux = dx / len;
      const uy = dy / len;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = options.width || 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (options.dash) ctx.setLineDash(options.dash);
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.lineTo(tip.x - ux * 4, tip.y - uy * 4);
      ctx.stroke();
      ctx.setLineDash([]);

      const head = options.head || 11;
      const ax = tip.x - ux * (hasHandle ? 6 : 0);
      const ay = tip.y - uy * (hasHandle ? 6 : 0);
      const px = -uy;
      const py = ux;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - ux * head + px * head * 0.42, ay - uy * head + py * head * 0.42);
      ctx.lineTo(ax - ux * head - px * head * 0.42, ay - uy * head - py * head * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (hasHandle) {
      ctx.save();
      if (options.active) {
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 14, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = COL.paper;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, options.active ? 8 : 7, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 2.1, 0, TAU);
      ctx.fill();
      ctx.restore();
    } else if (len > 1.5) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    return tip;
  }

  function handleLabel(text, tip, color, flip) {
    const originX = view.cx;
    const originY = view.cy;
    const dx = tip.x - originX;
    const dy = tip.y - originY;
    const len = Math.hypot(dx, dy);
    if (len < 12) {
      // 零向量没有方向；用左右贴边而不是中心偏移，两个零向量同时出现时也不会叠在一起。
      chip(text, tip.x + (flip ? -12 : 12), tip.y - 25, {
        align: flip ? 'right' : 'left',
        accent: color,
        color: COL.ink,
        font: '600 11.5px ' + FONT_SANS,
        h: 25
      });
      return;
    }
    let nx = -dy / len;
    let ny = dx / len;
    if (flip) {
      nx = -nx;
      ny = -ny;
    }
    if (tip.x + nx * 30 < 30 || tip.x + nx * 30 > view.w - 30) nx = -nx;
    if (tip.y + ny * 24 < 24 || tip.y + ny * 24 > view.h - 24) ny = -ny;
    chip(text, tip.x + nx * 30, tip.y + ny * 30, {
      align: 'center',
      accent: color,
      color: COL.ink,
      font: '600 11.5px ' + FONT_SANS,
      h: 25
    });
  }

  function drawProbeComponents() {
    if (!state.showProbe) return;
    const info = probeInfo();
    const origin = worldToScreen({ x: 0, y: 0 });
    const alongI = worldToScreen({ x: info.v.x * state.A.a, y: info.v.x * state.A.b });
    const alongJ = worldToScreen({ x: info.v.y * state.A.c, y: info.v.y * state.A.d });
    const end = worldToScreen(info.av);

    lineScreen(origin, alongI, 'rgba(37,99,235,.46)', 1.5, [5, 5]);
    lineScreen(alongI, end, 'rgba(45,125,98,.56)', 1.5, [5, 5]);
    lineScreen(origin, alongJ, 'rgba(45,125,98,.18)', 1.4, [4, 6]);
    lineScreen(alongJ, end, 'rgba(37,99,235,.18)', 1.4, [4, 6]);

  }

  function drawProbeComponentLabels() {
    if (!state.showProbe || view.w < 560) return;
    const info = probeInfo();
    const origin = worldToScreen({ x: 0, y: 0 });
    const alongI = worldToScreen({ x: info.v.x * state.A.a, y: info.v.x * state.A.b });
    const end = worldToScreen(info.av);
    if (Math.hypot(alongI.x - origin.x, alongI.y - origin.y) > 72) {
      const t = 0.36;
      const x = origin.x + (alongI.x - origin.x) * t;
      const y = origin.y + (alongI.y - origin.y) * t;
      const dx = alongI.x - origin.x;
      const dy = alongI.y - origin.y;
      const len = Math.hypot(dx, dy) || 1;
      tinyLabel('vₓ·î', x - dy / len * 12, y + dx / len * 12, COL.blue);
    }
    if (Math.hypot(end.x - alongI.x, end.y - alongI.y) > 72) {
      const t = 0.24;
      const x = alongI.x + (end.x - alongI.x) * t;
      const y = alongI.y + (end.y - alongI.y) * t;
      const dx = end.x - alongI.x;
      const dy = end.y - alongI.y;
      const len = Math.hypot(dx, dy) || 1;
      tinyLabel('v_y·ĵ', x - dy / len * 12, y + dx / len * 12, COL.green);
    }
  }

  function drawProbeVectors() {
    if (!state.showProbe) return;
    const info = probeInfo();
    const avColor = info.parallel ? COL.eig : COL.probe;
    const avTip = drawVector(info.av, avColor, {
      width: 2.8,
      head: 12,
      handle: false
    });
    // 探针 v 后画：同向重合时橙色虚线仍露在 Av 实线之上，句柄也保持在最上层。
    const probeTip = drawVector(info.v, COL.probe, {
      dash: [6, 5],
      width: 2.2,
      head: 10,
      active: state.drag === 'probe'
    });

    if (info.parallel) {
      ctx.save();
      ctx.strokeStyle = 'rgba(109,90,140,.50)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(avTip.x, avTip.y, 13, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    const compact = view.w < 560;
    handleLabel(compact ? 'v' : 'v (' + fmt(info.v.x) + ', ' + fmt(info.v.y) + ')', probeTip, COL.probe, true);
    if (info.la * view.scale > 8) {
      if (avTip.x > 12 && avTip.x < view.w - 12 && avTip.y > 12 && avTip.y < view.h - 12) {
        handleLabel(compact ? 'A·v' : 'A·v (' + fmt(info.av.x) + ', ' + fmt(info.av.y) + ')', avTip, avColor, false);
      }
    } else {
      chip('A·v = 0', view.cx + 26, view.cy + 26, {
        align: 'left',
        accent: COL.probe,
        color: COL.ink,
        h: 24,
        font: '600 11px ' + FONT_SANS
      });
    }
  }

  function drawBasis() {
    const colI = { x: state.A.a, y: state.A.b };
    const colJ = { x: state.A.c, y: state.A.d };
    const origin = worldToScreen({ x: 0, y: 0 });
    ctx.save();
    ctx.fillStyle = COL.ink;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 2.4, 0, TAU);
    ctx.fill();
    ctx.restore();

    const activeI = state.drag === 'u' || (!state.drag && state.hover === 'u');
    const activeJ = state.drag === 'v' || (!state.drag && state.hover === 'v');
    const iTip = drawVector(colI, COL.blue, { width: 3.2, head: 12, active: activeI });
    const jTip = drawVector(colJ, COL.green, { width: 3.2, head: 12, active: activeJ });
    const compact = view.w < 560;
    handleLabel(compact ? 'î' : 'î (' + fmt(colI.x) + ', ' + fmt(colI.y) + ')', iTip, COL.blue, length(colI) < 1e-6);
    handleLabel(compact ? 'ĵ' : 'ĵ (' + fmt(colJ.x) + ', ' + fmt(colJ.y) + ')', jTip, COL.green, false);
  }

  function drawAreaChip(met) {
    const area = Math.abs(met.det);
    const text1 = 'det A = ' + fmtSigned(met.det);
    const second = met.rank === 0
      ? '面积 0 · 零变换'
      : met.rank === 1
        ? '面积 0 · 压成直线'
        : '面积 ' + fmt(area) + ' · ' + (met.det >= 0 ? '保向' : '翻向');
    const accent = met.rank === 0
      ? COL.muted
      : met.rank === 1 || met.det < 0
        ? COL.red
        : COL.goldDeep;

    ctx.save();
    const narrow = view.w < 640;
    if (narrow) {
      // 手机上 HUD 已经给出面积与方向文字，画布内只留一行 det，避免挤占小舞台。
      ctx.font = '600 12px ' + FONT_MONO;
      const width = ctx.measureText(text1).width + 24;
      const height = 28;
      const boxX = view.w - width - 10;
      const boxY = 10;
      ctx.fillStyle = 'rgba(252,251,248,.96)';
      ctx.strokeStyle = accent === COL.goldDeep ? 'rgba(143,102,25,.30)' : 'rgba(52,60,56,.14)';
      ctx.lineWidth = 1;
      roundRectPath(boxX, boxY, width, height, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      roundRectPath(boxX + 5, boxY + 6, 3, height - 12, 1.5);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.fillText(text1, boxX + 14, boxY + height / 2 + 0.5);
      ctx.restore();
      return;
    }

    ctx.font = '600 13px ' + FONT_MONO;
    const w1 = ctx.measureText(text1).width;
    ctx.font = '500 10.8px ' + FONT_SANS;
    const w2 = ctx.measureText(second).width;
    const width = Math.max(w1, w2) + 30;
    const height = 47;
    const boxX = view.w - width - 16;
    const boxY = view.h - height - 16;

    ctx.fillStyle = 'rgba(252,251,248,.96)';
    ctx.strokeStyle = accent === COL.goldDeep ? 'rgba(143,102,25,.30)' : 'rgba(52,60,56,.14)';
    ctx.lineWidth = 1;
    roundRectPath(boxX, boxY, width, height, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    roundRectPath(boxX + 6, boxY + 7, 3, height - 14, 1.5);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '600 13px ' + FONT_MONO;
    ctx.fillStyle = accent;
    ctx.fillText(text1, boxX + 17, boxY + 16);
    ctx.font = '500 10.8px ' + FONT_SANS;
    ctx.fillStyle = COL.ink2;
    ctx.fillText(second, boxX + 17, boxY + 33);
    ctx.restore();
  }

  function drawZeroState(met) {
    if (met.rank !== 0) return;
    chip('所有向量 → 0', view.cx - 30, view.cy + 34, {
      align: 'right',
      accent: COL.muted,
      color: COL.ink2,
      h: 24,
      font: '600 11px ' + FONT_SANS
    });
  }

  function draw() {
    if (view.w < 2 || view.h < 2) return;
    const met = metrics();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.fillStyle = COL.paper;
    ctx.fillRect(0, 0, view.w, view.h);

    drawReferenceGrid();
    drawTransformedGrid();
    drawReferenceSquare();
    drawEigen(met.e, state.showEigen);
    drawParallelogram(met);
    // 面积读数先画，向量与句柄后画：即使向量拖到角落，句柄也不会被读数卡遮住。
    drawAreaChip(met);
    drawProbeComponents();
    drawProbeVectors();
    drawProbeComponentLabels();
    drawBasis();
    drawZeroState(met);
  }

  function scheduleRender() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(function () {
      pendingFrame = 0;
      syncUI();
      draw();
    });
  }

  /* ---------- DOM 同步 ---------- */

  function eigenText(spec) {
    if (spec.kind === 'complex') {
      return 'λ = ' + fmt(spec.values[0].re) + ' ± ' + fmt(Math.abs(spec.values[0].im)) + 'i';
    }
    if (spec.kind === 'scalar') return 'λ = ' + fmt(spec.values[0]) + ' · 全方向';
    if (spec.kind === 'repeated') return 'λ = ' + fmt(spec.values[0]) + ' · 单方向';
    return 'λ₁ ' + fmt(spec.values[0]) + ' · λ₂ ' + fmt(spec.values[1]);
  }

  function updateHud(met) {
    setText($('hud-a'), fmt(met.A.a));
    setText($('hud-b'), fmt(met.A.b));
    setText($('hud-c'), fmt(met.A.c));
    setText($('hud-d'), fmt(met.A.d));

    const detEl = $('hud-det');
    setText(detEl, fmtSigned(met.det));
    const sign = Math.abs(met.det) < 0.005 ? 'zero' : met.det > 0 ? 'pos' : 'neg';
    detEl.setAttribute('data-sign', sign);
    setText($('hud-det-note'), met.rank === 2
      ? '面积 ×' + fmt(Math.abs(met.det))
      : met.rank === 1 ? '面积 0 · 降维' : '面积 0 · 原点');

    const badge = $('hud-orient');
    let badgeText;
    let badgeState;
    if (met.rank === 0) {
      badgeText = '零变换';
      badgeState = 'zero';
    } else if (met.rank === 1) {
      badgeText = '降维';
      badgeState = 'singular';
    } else if (met.det > 0) {
      badgeText = '保向';
      badgeState = 'pos';
    } else {
      badgeText = '翻向';
      badgeState = 'neg';
    }
    setText(badge, badgeText);
    badge.setAttribute('data-state', badgeState);

    setText($('hud-eigen'), eigenText(met.e));
    legendEigen.hidden = !state.showEigen || (met.e.kind !== 'real' && met.e.kind !== 'repeated');
  }

  function updateProbeReadout() {
    readout.hidden = !state.showProbe;
    if (!state.showProbe) return;
    const info = probeInfo();
    setText($('probe-v'), '(' + fmt(info.v.x) + ', ' + fmt(info.v.y) + ')');
    setText($('probe-av'), '(' + fmt(info.av.x) + ', ' + fmt(info.av.y) + ')');
    setText($('probe-ratio'), info.ratio == null ? '—' : fmt(info.ratio));
    setText($('probe-angle'), info.angle == null ? '—' : fmt(info.angle, 1) + '°');
    const eigen = $('probe-eigen');
    if (info.parallel && info.scale != null) {
      eigen.hidden = false;
      setText(eigen, 'A·v = ' + fmt(info.scale) + '·v');
    } else {
      eigen.hidden = true;
    }
    readout.classList.toggle('is-eigen', info.parallel);
  }

  function updateCaption(met) {
    const info = probeInfo();
    let text;
    if (met.rank === 0) {
      text = '零矩阵把所有向量压到原点：平面只剩一个点。';
    } else if (met.rank === 1) {
      text = 'det A = 0：平行四边形被压成一条线，平面信息不可逆。';
    } else if (M.isIdentity(met.A)) {
      text = '单位矩阵：网格保持原样；拖动 î 或 ĵ 开始变换。';
    } else if (met.e.kind === 'scalar') {
      text = '数量矩阵：所有方向同时缩放 ' + fmt(met.e.values[0]) + ' 倍。';
    } else if (state.showProbe && info.parallel) {
      text = 'A·v 与 v 平行：v 落在特征方向上，只被 λ 缩放。';
    } else if (met.e.kind === 'complex') {
      const scale = Math.sqrt(Math.max(0, met.det));
      const angle = Math.atan2(met.A.b - met.A.c, met.A.a + met.A.d) * 180 / Math.PI;
      text = Math.abs(scale - 1) < 0.02
        ? '没有实特征方向：整个平面绕原点旋转 ' + fmt(angle, 0) + '°。'
        : '没有实特征方向：旋转并伸缩，尺度 ×' + fmt(scale) + '。';
    } else if (met.det < 0) {
      text = 'det < 0：定向被翻转；紫色虚线方向仍留在原直线上。';
    } else {
      text = 'det > 0：面积变为 |det| 倍；紫色虚线方向上的向量只被伸缩。';
    }
    if (caption.textContent !== text) {
      caption.textContent = text;
      if (!state.reduced) {
        caption.classList.remove('is-fresh');
        void caption.offsetWidth;
        caption.classList.add('is-fresh');
      }
    }
  }

  function updateAria() {
    const A = state.A;
    const det = M.det(A);
    const text = '矩阵 A 为 [' + fmt(A.a) + ', ' + fmt(A.c) + '; ' + fmt(A.b) + ', ' + fmt(A.d) + ']，'
      + '行列式 ' + fmtSigned(det) + '。' + caption.textContent
      + ' 可用鼠标或触摸拖动蓝色 î、绿色 ĵ；矩阵元素也可用输入框修改。';
    setText($('canvas-desc'), text);
  }

  function syncInputs(force) {
    Object.keys(entryInputs).forEach((key) => {
      const input = entryInputs[key];
      if (!force && document.activeElement === input) return;
      input.value = fmtInput(state.A[key]);
    });
  }

  function syncUI() {
    const met = metrics();
    updateHud(met);
    updateProbeReadout();
    updateCaption(met);
    syncInputs(false);
    updateAria();
  }

  function updatePresetButtons() {
    presetButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.preset === state.activePreset ? 'true' : 'false');
    });
  }

  function clearPreset() {
    if (state.activePreset == null) return;
    state.activePreset = null;
    updatePresetButtons();
  }

  function applyMotionPreference() {
    document.body.classList.toggle('reduced-motion', state.reduced);
  }

  /* ---------- 参数扫描 ---------- */

  function cancelTransition() {
    if (state.transition) cancelAnimationFrame(state.transition);
    state.transition = null;
    state.transitionTarget = null;
  }

  function animateTo(target, presetKey) {
    cancelTransition();
    state.activePreset = presetKey || null;
    updatePresetButtons();
    state.transitionTarget = { a: target.a, b: target.b, c: target.c, d: target.d };
    if (state.reduced) {
      state.A = { a: target.a, b: target.b, c: target.c, d: target.d };
      state.transitionTarget = null;
      syncUI();
      draw();
      return;
    }
    const from = { a: state.A.a, b: state.A.b, c: state.A.c, d: state.A.d };
    const start = performance.now();
    const duration = 520;
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const next = C.sampleMatrix(from, target, progress, false);
      state.A = next;
      syncUI();
      draw();
      if (progress < 1) {
        state.transition = requestAnimationFrame(tick);
      } else {
        state.A = { a: target.a, b: target.b, c: target.c, d: target.d };
        state.transition = null;
        state.transitionTarget = null;
        syncUI();
        draw();
      }
    };
    state.transition = requestAnimationFrame(tick);
  }

  /* ---------- 指针交互 ---------- */

  function pointerScreen(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (view.w / Math.max(1, rect.width)),
      y: (event.clientY - rect.top) * (view.h / Math.max(1, rect.height))
    };
  }

  function pointerWorld(event) {
    return screenToWorld(pointerScreen(event));
  }

  function hitTest(event) {
    const p = pointerScreen(event);
    const origin = worldToScreen({ x: 0, y: 0 });
    const candidates = [
      { id: 'u', x: origin.x + state.A.a * view.scale, y: origin.y - state.A.b * view.scale },
      { id: 'v', x: origin.x + state.A.c * view.scale, y: origin.y - state.A.d * view.scale }
    ];
    if (state.showProbe) {
      candidates.push({ id: 'probe', x: origin.x + state.probe.x * view.scale, y: origin.y - state.probe.y * view.scale });
    }
    let best = null;
    let bestDistance = 24;
    candidates.forEach((candidate) => {
      const d = Math.hypot(p.x - candidate.x, p.y - candidate.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = candidate.id;
      }
    });
    return best;
  }

  function snap(value, fine) {
    if (fine) return Math.round(value * 20) / 20;
    const integer = Math.round(value);
    if (Math.abs(value - integer) < 0.07) return integer;
    const half = Math.round(value * 2) / 2;
    if (Math.abs(value - half) < 0.055) return half;
    return Math.round(value * 100) / 100;
  }

  function setHover(id) {
    if (state.hover === id) return;
    state.hover = id;
    canvas.classList.toggle('is-grab', !!id);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const hit = hitTest(event);
    if (!hit) return;
    event.preventDefault();
    cancelTransition();
    state.drag = hit;
    state.hover = hit;
    canvas.classList.remove('is-grab');
    canvas.classList.add('is-grabbing');
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* 忽略不支持捕获的旧浏览器 */ }
    }
    scheduleRender();
  }

  function onPointerMove(event) {
    if (!state.drag) {
      setHover(hitTest(event));
      return;
    }
    event.preventDefault();
    const point = pointerWorld(event);
    // 把拖拽范围限制在当前画布内，避免句柄被拖出视野后找不到。
    const maxX = Math.max(1, (view.w / 2 - 26) / view.scale);
    const maxY = Math.max(1, (view.h / 2 - 26) / view.scale);
    const x = clamp(snap(point.x, event.shiftKey), -maxX, maxX);
    const y = clamp(snap(point.y, event.shiftKey), -maxY, maxY);
    if (state.drag === 'u') {
      state.A = { a: x, b: y, c: state.A.c, d: state.A.d };
      clearPreset();
    } else if (state.drag === 'v') {
      state.A = { a: state.A.a, b: state.A.b, c: x, d: y };
      clearPreset();
    } else if (state.drag === 'probe') {
      state.probe = { x, y };
    }
    scheduleRender();
  }

  function endDrag(event) {
    if (!state.drag) return;
    state.drag = null;
    canvas.classList.remove('is-grabbing');
    if (event && canvas.releasePointerCapture) {
      try { canvas.releasePointerCapture(event.pointerId); } catch (error) { /* 已释放 */ }
    }
    setHover(null);
    scheduleRender();
  }

  function onPointerLeave() {
    if (state.drag) return;
    setHover(null);
    canvas.classList.remove('is-grab');
    scheduleRender();
  }

  /* ---------- 控件 ---------- */

  function bindEvents() {
    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        animateTo(M.preset(key), key);
      });
    });

    $('reset').addEventListener('click', () => {
      animateTo(M.identity(), null);
    });

    Object.keys(entryInputs).forEach((key) => {
      const input = entryInputs[key];
      input.addEventListener('input', () => {
        if (input.value.trim() === '') return;
        const parsed = Number(input.value);
        if (!Number.isFinite(parsed)) return;
        const value = clamp(parsed, -5, 5);
        if (value !== parsed) input.value = fmtInput(value);
        cancelTransition();
        state.A = { a: state.A.a, b: state.A.b, c: state.A.c, d: state.A.d, [key]: value };
        clearPreset();
        scheduleRender();
      });
      input.addEventListener('blur', () => {
        input.value = fmtInput(state.A[key]);
      });
    });

    $('toggle-eigen').addEventListener('change', (event) => {
      state.showEigen = event.target.checked;
      scheduleRender();
    });
    $('toggle-probe').addEventListener('change', (event) => {
      state.showProbe = event.target.checked;
      scheduleRender();
    });
    $('toggle-ref').addEventListener('change', (event) => {
      state.showRef = event.target.checked;
      scheduleRender();
    });
    $('reduced').addEventListener('change', (event) => {
      state.reduced = event.target.checked;
      applyMotionPreference();
      if (state.reduced && state.transitionTarget) {
        const target = state.transitionTarget;
        cancelTransition();
        state.A = { a: target.a, b: target.b, c: target.c, d: target.d };
        syncUI();
        draw();
      }
    });

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('lostpointercapture', endDrag);

    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', (event) => {
        if (document.activeElement === $('reduced')) return;
        state.reduced = event.matches;
        $('reduced').checked = event.matches;
        applyMotionPreference();
      });
    }

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resizeCanvas);
      observer.observe(canvasBox);
      window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
    } else {
      window.addEventListener('resize', resizeCanvas);
    }

    window.addEventListener('pagehide', () => {
      cancelTransition();
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
    }, { once: true });
  }

  /* ---------- 启动 ---------- */

  $('toggle-eigen').checked = state.showEigen;
  $('toggle-probe').checked = state.showProbe;
  $('toggle-ref').checked = state.showRef;
  $('reduced').checked = state.reduced;
  applyMotionPreference();
  updatePresetButtons();
  bindEvents();
  syncUI();
  resizeCanvas();
})();
