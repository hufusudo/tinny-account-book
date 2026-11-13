/**
 * IEEE754 单精度：从二进制数出发的界面与控件。画面只由 (步, 进度) 经 choreo.js 算出，这里只负责写 DOM 与控件。
 * 时间以步为单位：当前步 i 与步内进度 p。一步约 3 秒（1× 速），播放会一次走到最后一步；
 * "下一步"播完当前一步后停在下一步的起点；减少动效时直接跳到步末终态。
 */
(function () {
  'use strict';

  const M = window.IEEEModel;
  const C = window.IEEEChoreo;
  const G = C.GEOM;
  const EQ = C.EQ;
  const BIN = C.BIN;
  const NS = 'http://www.w3.org/2000/svg';
  const STEP_SEC = 3.0;        // 1× 速下一步约 3 秒
  const LINK_DELAY = 300;      // 播放中节流写回地址栏（毫秒）
  const CHIP_H = 22;           // 飞行中的数字芯片高度
  const DEFAULT = '110.01';
  const hasGsap = typeof window.gsap !== 'undefined';
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  const INK = '#343C38';
  const INK2 = '#5D655F';
  const MUTED = '#6B7066';
  const BLUE = '#2563EB';
  const GREEN = '#399B7B';
  const GREEN_DEEP = '#2D7D62';
  const GOLD = '#BF8C32';
  const GOLD_DEEP = '#8F6619';
  const WHITE = '#FFFFFF';
  const BORDER = '#E5E4DC';
  const RULE = '#D6D3CD';
  const TINT = '#EAF1FE';
  // 三段的颜色：符号蓝、阶码绿、尾数金；格子的底色与描边、算式的字色都用同一套
  const FIELD = {
    S: { stroke: BLUE, tint: '#DCE7FD', text: BLUE },
    E: { stroke: GREEN, tint: '#D5EDE5', text: GREEN_DEEP },
    M: { stroke: GOLD, tint: '#F6EBD2', text: GOLD_DEEP }
  };
  const TEXT_OF = { T: INK, S: BLUE, E: GREEN_DEEP, M: GOLD_DEEP, H: GOLD_DEEP };
  const PLACE_VALUES = [128, 64, 32, 16, 8, 4, 2, 1];
  // 飞行中的数字：尾数金，阶码与指数绿，偏移量灰（与它在格子里的颜色一致）
  const chipFill = (c) => (c.kind === 'M' ? GOLD_DEEP : (c.text === '127' ? INK2 : GREEN_DEEP));

  const $ = (id) => document.getElementById(id);
  const els = {
    layer: $('layer'),
    caption: $('caption'),
    notice: $('notice'),
    err: $('err'),
    play: $('play'),
    prev: $('prev'),
    next: $('next'),
    replay: $('replay'),
    speed: $('speed'),
    speedOut: $('speed-out'),
    reduce: $('reduce'),
    scrub: $('scrub'),
    timeOut: $('time-out'),
    bar: $('stage-bar'),
    form: $('custom'),
    input: $('in-bin')
  };

  const S = {
    run: null,
    text: DEFAULT,
    pitch: 20,
    i: 0,
    p: 0,
    speed: 1,
    reduce: false,
    playing: false,
    stopAfter: false,   // "下一步"触发的播放：播完当前一步就停
    tween: null,
    linkTimer: null
  };

  // 画面元素的引用：静态的在 build() 里建立；随换算变化的（进度条、数字池）在 buildRun() 里重建
  const V = {
    segs: [], chapters: [], digitsA: [], weightsA: [], digitsB: [], chips: [], bin: [], placeLabels: [],
    cellRects: [], cellTexts: [], eTexts: [], nibTexts: [], formulaKey: ''
  };

  // ───── 工具 ─────

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function el(name, attrs, parent) {
    const node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(node);
    return node;
  }

  function txt(content, attrs, parent) {
    const node = el('text', attrs, parent);
    node.textContent = content;
    return node;
  }

  // 只在数值变化时写属性（避免每帧重复写入）
  const memo = new WeakMap();
  function put(node, attr, value) {
    let m = memo.get(node);
    if (!m) {
      m = new Map();
      memo.set(node, m);
    }
    const v = String(value);
    if (m.get(attr) === v) return;
    m.set(attr, v);
    node.setAttribute(attr, v);
  }

  function setText(node, s) {
    if (node.textContent !== s) node.textContent = s;
  }

  function paintText(node, s) {
    setText(node, s.text);
    put(node, 'opacity', s.alpha.toFixed(4));
  }

  // 两个颜色按 t 线性混合（t 为 0–1）
  function mix(a, b, t) {
    const k = clamp(t, 0, 1);
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    const ch = (v, s) => (v >> s) & 255;
    const out = [16, 8, 0].map((s) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * k));
    return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // ───── 静态舞台（只构建一次）─────

  function build() {
    const L = els.layer;

    // 1. 顶部：章的括线与章号（章名见下方的步名），进度条（每步一格），标题（当前步的名字）与步数
    V.stripChapters = el('g', {}, L);
    V.strip = el('g', {}, L);
    V.phase = txt('', { x: G.title.x, y: G.title.phaseY, 'dominant-baseline': 'central', class: 'phase-text', fill: INK }, L);
    V.counter = txt('', { x: G.title.countX, y: G.title.y, 'text-anchor': 'end', 'dominant-baseline': 'central', class: 'count-text', fill: INK2 }, L);

    // 2. 动作条：这一步在做什么（一句算式）
    el('rect', { x: G.act.x, y: G.act.y, width: G.act.w, height: G.act.h, rx: 10, fill: TINT }, L);
    el('rect', { x: G.act.x, y: G.act.y, width: 4, height: G.act.h, rx: 2, fill: BLUE }, L);
    V.act = txt('', { x: G.act.x + 20, y: G.act.y + G.act.h / 2, 'dominant-baseline': 'central', class: 'act-text', fill: INK }, L);

    // 3. 原数行：整数位与小数位连成一行，上面标每一位的权；小数点在规格化时移动
    txt('原数', { x: 40, y: G.rowA.y, 'dominant-baseline': 'central', class: 'label', fill: MUTED }, L);
    V.weightG = el('g', {}, L);
    V.digitGA = el('g', {}, L);
    V.pointA = el('rect', { x: 0, y: G.rowA.y - 16, width: 3, height: 32, rx: 1.5, fill: INK, opacity: 0 }, L);

    // 4. 移码章节（与有效位行占同一块地方）：指数 E、偏移量、移码三个框，中间是加号与等号；
    //    下面是二进制的 8 个格子（128…1），以及写出来的加法式
    const box = (x, w, stroke, label) => ({
      r: el('rect', { x, y: EQ.y, width: w, height: EQ.h, rx: 8, fill: WHITE, stroke, 'stroke-width': 1.5, opacity: 0 }, L),
      t: txt('', { x: x + w / 2, y: EQ.y + EQ.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'eq-val', fill: INK, opacity: 0 }, L),
      lab: txt(label, { x: x + w / 2, y: EQ.labelY, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'label', fill: MUTED, opacity: 0 }, L)
    });
    V.eq = {
      E: box(EQ.E.x, EQ.E.w, FIELD.E.stroke, '指数 E'),
      B: box(EQ.B.x, EQ.B.w, INK2, '偏移量'),
      C: box(EQ.C.x, EQ.C.w, GREEN_DEEP, '移码')
    };
    V.plus = txt('+', { x: EQ.plusX, y: EQ.y + EQ.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'op-text', fill: INK, opacity: 0 }, L);
    V.equals = txt('=', { x: EQ.equalsX, y: EQ.y + EQ.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'op-text', fill: INK, opacity: 0 }, L);
    V.binLabel = txt('二进制 8 位', { x: 40, y: BIN.y + BIN.h / 2, 'dominant-baseline': 'central', class: 'label', fill: MUTED, opacity: 0 }, L);
    for (let j = 0; j < 8; j++) {
      const x = BIN.x0 + j * BIN.pitch;
      V.placeLabels.push(txt(String(PLACE_VALUES[j]), { x: x + BIN.w / 2, y: BIN.labelY, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'note', fill: MUTED, opacity: 0 }, L));
      V.bin.push({
        r: el('rect', { x, y: BIN.y, width: BIN.w, height: BIN.h, rx: 6, fill: WHITE, stroke: BORDER, 'stroke-width': 1, opacity: 0 }, L),
        t: txt('', { x: x + BIN.w / 2, y: BIN.y + BIN.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'bit', fill: INK, opacity: 0 }, L)
      });
    }
    V.sumText = txt('', { x: BIN.sumX, y: BIN.sumY, 'dominant-baseline': 'central', class: 'sum-text', fill: INK, opacity: 0 }, L);

    // 5. 有效位行：规格化之后出现；前导 1 在尾数步变成虚线的隐藏位，保护位在舍入步高亮
    V.labelB = txt('有效位', { x: 40, y: G.rowB.y, 'dominant-baseline': 'central', class: 'label', fill: MUTED, opacity: 0 }, L);
    V.digitGB = el('g', {}, L);
    V.ghost = el('rect', { x: 0, y: G.rowB.y - 15, width: 0, height: 30, rx: 6, fill: 'none', stroke: MUTED, 'stroke-width': 1.2, 'stroke-dasharray': '3 3', opacity: 0 }, L);
    V.pointB = el('rect', { x: 0, y: G.rowB.y - 14, width: 3, height: 28, rx: 1.5, fill: INK, opacity: 0 }, L);

    // 6. 算式：各段带字色（符号蓝、阶码绿、尾数金）；说明行在下面
    V.formula = txt('', { x: G.act.x, y: G.formulaY, 'dominant-baseline': 'central', class: 'formula-text', fill: INK }, L);
    V.detail = txt('', { x: G.act.x, y: G.detailY, 'dominant-baseline': 'central', class: 'detail-text', fill: MUTED }, L);

    // 7. 三段格：字段名在上方，格子的颜色与算式里的颜色一致
    txt('符号 S · 1 位', { x: G.cell.signX + G.cell.w / 2, y: G.groupLabelY, 'text-anchor': 'middle', class: 'label', fill: FIELD.S.text }, L);
    txt('阶码 E · 8 位', { x: (G.cell.expX + G.cell.expX + 7 * G.cell.pitch + G.cell.w) / 2, y: G.groupLabelY, 'text-anchor': 'middle', class: 'label', fill: FIELD.E.text }, L);
    txt('尾数 M · 23 位', { x: (G.cell.mantX + G.cell.mantX + 22 * G.cell.pitch + G.cell.w) / 2, y: G.groupLabelY, 'text-anchor': 'middle', class: 'label', fill: FIELD.M.text }, L);
    for (let i = 0; i < 32; i++) {
      const group = i === 0 ? 'S' : (i <= 8 ? 'E' : 'M');
      const cx = C.bitCenter(i);
      V.cellRects.push(el('rect', { x: cx - G.cell.w / 2, y: G.cell.y, width: G.cell.w, height: G.cell.h, rx: 6, fill: WHITE, stroke: FIELD[group].stroke, 'stroke-width': 1.5 }, L));
      V.cellTexts.push(txt('', { x: cx, y: G.cell.y + G.cell.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'bit', fill: INK, opacity: 0 }, L));
    }
    for (let i = 0; i < 8; i++) {
      const x = G.cell.expX + i * G.cell.pitch + G.cell.w / 2;
      V.eTexts.push(txt('', { x, y: G.eLabelY, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'note', fill: FIELD.E.text, opacity: 0 }, L));
    }

    // 8. 十六进制：每 4 位一组，下面一根横线，横线下面写一个数字
    txt('十六进制', { x: G.act.x, y: G.nib.digitY, 'dominant-baseline': 'central', class: 'label', fill: MUTED }, L);
    for (let k = 0; k < 8; k++) {
      const x0 = C.bitCenter(4 * k) - G.cell.w / 2;
      const x1 = C.bitCenter(4 * k + 3) + G.cell.w / 2;
      el('rect', { x: x0, y: G.nib.barY, width: x1 - x0, height: 3, rx: 1.5, fill: INK2 }, L);
      V.nibTexts.push(txt('', { x: (x0 + x1) / 2, y: G.nib.digitY, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'nib-text', fill: GOLD_DEEP, opacity: 0 }, L));
    }

    // 9. 飞行中的数字画在格子与文字之上；焦点外环（A1）在最上层
    V.chipG = el('g', {}, L);
    V.ring = el('rect', { x: 0, y: 0, width: 0, height: 0, rx: 12, fill: 'none', stroke: BLUE, 'stroke-width': 2, opacity: 0 }, L);
  }

  // 每次换算后重建：章与步的进度条、数字池（位数随原数变化）
  function buildRun() {
    const steps = S.run.steps;
    const st = steps[0].state;
    S.pitch = C.pitchOf(st.ip.length + st.fp.length);

    const sg = G.prog;
    const w = (sg.w - (steps.length - 1) * sg.gap) / steps.length;
    V.strip.textContent = '';
    V.stripChapters.textContent = '';
    V.segs = [];
    V.chapters = [];
    steps.forEach((s, i) => {
      const x = sg.x + i * (w + sg.gap);
      const r = el('rect', { x, y: sg.y, width: w, height: sg.h, rx: 2, fill: RULE, style: 'cursor: pointer' }, V.strip);
      r.addEventListener('click', () => {
        S.playing = false;
        goTo(i, 0);
      });
      txt(s.phase, { x: x + w / 2, y: sg.nameY, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'prog-name', fill: MUTED }, V.strip);
      V.segs.push(r);
    });
    // 章：连续同章的步合成一组，上面写章名，下面一条横线（当前章变蓝，已完成的变灰）
    let from = 0;
    for (let i = 0; i <= steps.length; i++) {
      if (i === steps.length || steps[i].chNo !== steps[from].chNo) {
        const x0 = sg.x + from * (w + sg.gap);
        const x1 = sg.x + (i - 1) * (w + sg.gap) + w;
        txt(`${steps[from].chNo}. ${steps[from].chapterName}`, { x: x0, y: sg.chapterY, 'dominant-baseline': 'central', class: 'chap-name', fill: INK2 }, V.stripChapters);
        const rule = el('rect', { x: x0, y: sg.ruleY, width: x1 - x0, height: 2, rx: 1, fill: RULE }, V.stripChapters);
        V.chapters.push({ rule, from, to: i - 1 });
        from = i;
      }
    }

    V.weightG.textContent = '';
    V.digitGA.textContent = '';
    V.digitGB.textContent = '';
    V.weightsA = [];
    V.digitsA = [];
    V.digitsB = [];
    V.formulaKey = '';
  }

  // ───── 画面 ─────

  // 一排数字（原数行、有效位行）：按位置写入；颜色与透明度由 styleOf 决定
  function paintDigits(pool, parent, items, y, styleOf) {
    while (pool.length < items.length) {
      pool.push(txt('', { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'digit-text', fill: INK, visibility: 'hidden' }, parent));
    }
    pool.forEach((node, k) => {
      const it = items[k];
      if (!it || it.alpha <= 0.001) {
        put(node, 'visibility', 'hidden');
        return;
      }
      const st = styleOf(it);
      put(node, 'visibility', 'visible');
      setText(node, it.ch);
      put(node, 'x', it.x.toFixed(2));
      put(node, 'y', y);
      put(node, 'fill', st.fill);
      put(node, 'opacity', (it.alpha * st.opacity).toFixed(4));
    });
  }

  // 位权：2⁰、2¹、2⁻¹……（位数多时不画，免得挤在一起）
  function paintWeights(items) {
    while (V.weightsA.length < items.length) {
      V.weightsA.push(txt('', { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'weight-text', fill: MUTED, visibility: 'hidden' }, V.weightG));
    }
    V.weightsA.forEach((node, k) => {
      const it = items[k];
      if (!it || it.alpha <= 0.001) {
        put(node, 'visibility', 'hidden');
        return;
      }
      put(node, 'visibility', 'visible');
      setText(node, it.t);
      put(node, 'x', it.x.toFixed(2));
      put(node, 'y', G.rowA.weightY);
      put(node, 'opacity', it.alpha.toFixed(4));
    });
  }

  // 移码章节：指数、偏移量、移码三个框与加号、等号；二进制的 8 个格子与加法式
  function paintChapter(c) {
    ['E', 'B', 'C'].forEach((key) => {
      const b = V.eq[key];
      const it = c[key];
      setText(b.t, it.text);
      put(b.r, 'opacity', it.alpha.toFixed(4));
      put(b.t, 'opacity', it.alpha.toFixed(4));
      put(b.lab, 'opacity', it.alpha.toFixed(4));
    });
    put(V.plus, 'opacity', c.plus.alpha.toFixed(4));
    put(V.equals, 'opacity', c.equals.alpha.toFixed(4));
    put(V.binLabel, 'opacity', c.bin.labelAlpha.toFixed(4));
    V.placeLabels.forEach((t) => put(t, 'opacity', c.bin.labelAlpha.toFixed(4)));
    V.bin.forEach((b, j) => {
      const ch = c.bin.text[j] || '';
      setText(b.t, ch);
      put(b.t, 'fill', ch === '1' ? GREEN_DEEP : MUTED);
      put(b.r, 'opacity', c.bin.alpha.toFixed(4));
      put(b.t, 'opacity', (c.bin.alpha * (c.bin.bits[j] || 0)).toFixed(4));
    });
    paintText(V.sumText, c.bin.sum);
  }

  // 飞行中的数字：按 choreo 给出的位置画成小芯片；池子不够时再加，多出来的隐藏
  function paintChips(items) {
    while (V.chips.length < items.length) {
      const g = el('g', { visibility: 'hidden' }, V.chipG);
      V.chips.push({
        g,
        r: el('rect', { rx: 6, height: CHIP_H, y: -CHIP_H / 2 }, g),
        t: txt('', { 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'chip-text', fill: WHITE }, g)
      });
    }
    V.chips.forEach((node, k) => {
      const c = items[k];
      if (!c) {
        put(node.g, 'visibility', 'hidden');
        return;
      }
      const w = 10 + 11 * c.text.length;
      put(node.g, 'visibility', 'visible');
      put(node.g, 'transform', `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)})`);
      put(node.g, 'opacity', c.alpha.toFixed(4));
      put(node.r, 'x', (-w / 2).toFixed(2));
      put(node.r, 'width', w);
      put(node.r, 'fill', chipFill(c));
      setText(node.t, c.text);
    });
  }

  // 算式：段落变化时重建文字片段（上标用 baseline-shift）
  function paintFormula(f) {
    const key = JSON.stringify(f.segs);
    if (key !== V.formulaKey) {
      V.formulaKey = key;
      V.formula.textContent = '';
      f.segs.forEach(([t, color, isSup]) => {
        const ts = el('tspan', { fill: TEXT_OF[color] || INK }, V.formula);
        ts.textContent = t;
        if (isSup) {
          ts.setAttribute('baseline-shift', 'super');
          ts.setAttribute('font-size', '70%');
        }
      });
    }
    put(V.formula, 'opacity', f.alpha.toFixed(4));
  }

  function paint(f, step) {
    // 引导：外环
    const box = G.ring[f.ring.key];
    if (box) {
      put(V.ring, 'x', box.x);
      put(V.ring, 'y', box.y);
      put(V.ring, 'width', box.w);
      put(V.ring, 'height', box.h);
    }
    put(V.ring, 'opacity', f.ring.alpha.toFixed(4));

    // 标题、动作条与说明
    paintText(V.phase, f.header.phase);
    paintText(V.act, f.header.act);
    paintText(V.detail, f.header.detail);
    setText(V.counter, `第 ${S.i + 1} / ${S.run.steps.length} 步`);

    // 原数行：数字、位权、小数点（规格化步里第一个 1 高亮）
    paintDigits(V.digitsA, V.digitGA, f.rowA.digits, G.rowA.y, (it) => ({
      fill: mix(INK, BLUE, it.hot),
      opacity: 1
    }));
    paintWeights(f.rowA.weights);
    if (f.rowA.point.alpha > 0.001) {
      put(V.pointA, 'x', (f.rowA.point.x - 1.5).toFixed(2));
      put(V.pointA, 'opacity', f.rowA.point.alpha.toFixed(4));
    } else {
      put(V.pointA, 'opacity', 0);
    }

    // 有效位行（移码章节里让位给刻度区）：颜色随段落渐变（尾数颜色、隐藏的 1、保护位）
    const vis = f.rowB.vis;
    put(V.labelB, 'opacity', vis.toFixed(4));
    paintDigits(V.digitsB, V.digitGB, f.rowB.digits, G.rowB.y, (it) => ({
      fill: mix(mix(INK, FIELD.M.text, it.mc), BLUE, it.guard),
      opacity: (1 - 0.6 * it.dim) * (1 - 0.5 * it.ghost)
    }));
    const g0 = f.rowB.digits[0];
    if (g0 && g0.ghost > 0.001 && vis > 0.001) {
      put(V.ghost, 'x', (g0.x - S.pitch / 2 + 3).toFixed(2));
      put(V.ghost, 'width', (S.pitch - 6).toFixed(2));
      put(V.ghost, 'opacity', (g0.ghost * vis).toFixed(4));
    } else {
      put(V.ghost, 'opacity', 0);
    }
    if (f.rowB.point.alpha > 0.001) {
      put(V.pointB, 'x', (f.rowB.point.x - 1.5).toFixed(2));
      put(V.pointB, 'opacity', f.rowB.point.alpha.toFixed(4));
    } else {
      put(V.pointB, 'opacity', 0);
    }

    // 移码章节、飞行中的数字与算式
    paintChapter(f.chapter);
    paintChips(f.chips);
    paintFormula(f.formula);

    // 三段格：有位就按字段的底色显影
    f.cells.forEach((c, i) => {
      const group = i === 0 ? 'S' : (i <= 8 ? 'E' : 'M');
      setText(V.cellTexts[i], c.ch);
      put(V.cellTexts[i], 'opacity', c.alpha.toFixed(4));
      put(V.cellRects[i], 'fill', mix(WHITE, FIELD[group].tint, c.alpha));
    });
    f.eLabels.forEach((e, i) => {
      setText(V.eTexts[i], e.t);
      put(V.eTexts[i], 'opacity', e.alpha.toFixed(4));
    });

    // 十六进制
    f.nibbles.forEach((d, k) => {
      setText(V.nibTexts[k], d.ch);
      put(V.nibTexts[k], 'opacity', d.alpha.toFixed(4));
    });

    // 进度条：已完成、当前、未到；章的横线同样
    V.segs.forEach((r, i) => put(r, 'fill', i < S.i ? INK2 : (i === S.i ? BLUE : RULE)));
    V.chapters.forEach((c) => {
      const cur = S.i >= c.from && S.i <= c.to;
      put(c.rule, 'fill', cur ? BLUE : (S.i > c.to ? INK2 : RULE));
    });
    setText(els.caption, step.caption);
  }

  // 第几步与步内进度 → 画面（减少动效时只给出起态与终态，不给中间帧）
  function render() {
    const steps = S.run.steps;
    const shown = S.reduce ? (S.p > 0 ? 1 : 0) : S.p;
    const step = steps[S.i];
    const prev = S.i > 0 ? steps[S.i - 1] : null;
    paint(C.frame(step, shown, prev), step);
    paintControls();
  }

  function paintControls() {
    const len = S.run.steps.length;
    setText(els.timeOut, `第 ${Math.min(S.i + 1, len)} / ${len} 步`);
    const v = (S.i + S.p).toFixed(2);
    if (els.scrub.value !== v) els.scrub.value = v;
    setText(els.play, S.playing ? '‖ 暂停' : '▶ 播放');
    setText(els.speedOut, `${S.speed.toFixed(1)}×`);
    els.reduce.checked = S.reduce;
    els.bar.querySelectorAll('.step').forEach((b) => {
      const idx = Number(b.dataset.i);
      const state = idx < S.i ? 'passed' : (idx === S.i ? 'current' : 'future');
      if (b.dataset.state !== state) {
        b.dataset.state = state;
        if (state === 'current') b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      }
    });
  }

  // ───── 页面下方的步骤按钮 ─────

  function buildBar() {
    els.bar.textContent = '';
    S.run.steps.forEach((st, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'step';
      b.dataset.i = String(idx);
      b.textContent = `${idx + 1}. ${st.phase}`;
      b.setAttribute('aria-label', `第 ${idx + 1} 步：${st.chapterName}，${st.phase}`);
      b.addEventListener('click', () => {
        S.playing = false;
        goTo(idx, 0);
      });
      els.bar.appendChild(b);
    });
  }

  // ───── 地址栏 ─────

  function writeLinkNow() {
    clearTimeout(S.linkTimer);
    S.linkTimer = null;
    try {
      const q = new URLSearchParams({ v: S.text, t: (S.i + S.p).toFixed(2) });
      history.replaceState(null, '', `#${q.toString()}`);
    } catch (e) {
      // 某些本地环境不允许改写地址，演示照常可用
    }
  }

  function scheduleLink() {
    if (!S.linkTimer) S.linkTimer = setTimeout(writeLinkNow, LINK_DELAY);
  }

  function readLink() {
    const out = { v: DEFAULT, t: 0 };
    try {
      const q = new URLSearchParams(location.hash.slice(1));
      if (q.has('v')) out.v = q.get('v');
      const t = q.has('t') ? Number(q.get('t')) : NaN;
      if (Number.isFinite(t) && t > 0) out.t = t;
    } catch (e) {
      // 地址栏不可读时按默认状态开始
    }
    return out;
  }

  // ───── 推演与导航 ─────

  function killTween() {
    if (S.tween) {
      S.tween.kill();
      S.tween = null;
    }
  }

  // 跳到第 i 步的第 p 进度，并停止补间；所有画面由 render 按这两个数重算
  function goTo(i, p) {
    killTween();
    S.i = clamp(Math.floor(Number(i)) || 0, 0, S.run.steps.length - 1);
    S.p = clamp(Number(p) || 0, 0, 1);
    render();
    scheduleLink();
  }

  function pause() {
    S.playing = false;
    S.stopAfter = false;
    if (S.tween) S.tween.pause();
    render();
    writeLinkNow();
  }

  function play() {
    if (!hasGsap || !S.run) return;
    const last = S.run.steps.length - 1;
    if (S.i === last && S.p >= 1) goTo(0, 0);
    S.playing = true;
    S.stopAfter = false;
    if (S.tween) S.tween.play();
    else animateStep();
    render();
  }

  function togglePlay() {
    if (S.playing) pause();
    else play();
  }

  // 补间推进当前步的进度；减少动效时不做补间，直接到步末终态并停留一个步长
  function animateStep() {
    killTween();
    if (S.reduce) {
      S.p = 1;
      render();
      scheduleLink();
      S.tween = window.gsap.delayedCall(STEP_SEC, finishStep);
      S.tween.timeScale(S.speed);
      return;
    }
    const obj = { p: S.p };
    S.tween = window.gsap.to(obj, {
      p: 1,
      duration: STEP_SEC * (1 - S.p),
      ease: 'none',
      onUpdate: () => {
        S.p = obj.p;
        render();
        scheduleLink();
      },
      onComplete: finishStep
    });
    S.tween.timeScale(S.speed);
  }

  // 一步结束：进入下一步的起点；一直播到最后一步为止，不在中途停下
  function finishStep() {
    S.tween = null;
    S.i += 1;
    S.p = 0;
    const last = S.run.steps.length - 1;
    if (S.i > last) {
      S.i = last;
      S.p = 1;
      S.playing = false;
    }
    if (S.stopAfter) S.playing = false;
    S.stopAfter = false;
    render();
    if (S.playing) animateStep();
    else writeLinkNow();
  }

  // 下一步：已在步中则直接到下一步起点；步首则播完本步再停（减少动效时直接跳转）
  function stepNext() {
    if (!S.run) return;
    const last = S.run.steps.length - 1;
    if (S.i === last && S.p >= 1) return;
    if (S.p > 0 || !hasGsap || S.reduce) {
      S.playing = false;
      S.stopAfter = false;
      goTo(Math.min(S.i + 1, last), S.i + 1 > last ? 1 : 0);
      return;
    }
    S.playing = true;
    S.stopAfter = true;
    animateStep();
    render();
  }

  function stepPrev() {
    if (!S.run) return;
    S.playing = false;
    S.stopAfter = false;
    goTo(S.p > 0 ? S.i : Math.max(0, S.i - 1), 0);
  }

  function replay() {
    S.playing = false;
    S.stopAfter = false;
    goTo(0, 0);
  }

  function setSpeed(v) {
    S.speed = v;
    if (S.tween) S.tween.timeScale(v);
    render();
  }

  function setReduce(v) {
    S.reduce = Boolean(v);
    document.body.dataset.motion = S.reduce ? 'reduce' : 'full';
    if (S.run) render();
  }

  // 输入错误：保持原画面，只在输入框下方给出原因
  function showError(message) {
    els.err.textContent = message;
    els.err.hidden = false;
    els.input.setAttribute('aria-invalid', 'true');
  }

  function clearError() {
    els.err.hidden = true;
    els.input.setAttribute('aria-invalid', 'false');
  }

  // 换算新数：成功则替换推演并保留时刻（超出新长度取末尾）后暂停，便于对比前后的同一时刻
  function applyRun(text, tau) {
    const next = M.convert(text);
    if (!next.ok) {
      showError(next.message);
      return false;
    }
    clearError();
    S.playing = false;
    S.stopAfter = false;
    killTween();
    S.run = next;
    const st = next.steps[0].state;
    S.text = (st.neg ? '-' : '') + st.bin;
    buildRun();
    buildBar();
    els.scrub.max = String(next.steps.length);
    els.input.value = S.text;
    document.querySelectorAll('[data-v]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === S.text));
    });
    const at = C.locate(next.steps.length, tau);
    goTo(at.i, at.p);
    return true;
  }

  function onKey(e) {
    const t = e.target;
    if (t instanceof Element && t.closest('input, select, textarea, button, a, [contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      stepNext();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      stepPrev();
    } else if (e.code === 'Home') {
      e.preventDefault();
      replay();
    }
  }

  function bind() {
    els.play.addEventListener('click', togglePlay);
    els.prev.addEventListener('click', stepPrev);
    els.next.addEventListener('click', stepNext);
    els.replay.addEventListener('click', replay);
    els.speed.addEventListener('input', (e) => setSpeed(Number(e.target.value)));
    els.reduce.addEventListener('change', (e) => setReduce(e.target.checked));
    els.scrub.addEventListener('input', (e) => {
      S.playing = false;
      S.stopAfter = false;
      const at = C.locate(S.run.steps.length, Number(e.target.value));
      goTo(at.i, at.p);
    });
    document.querySelectorAll('[data-v]').forEach((b) => {
      b.addEventListener('click', () => applyRun(b.dataset.v, S.i + S.p));
    });
    els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyRun(els.input.value, S.i + S.p);
    });
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && S.playing) pause();
    });
    if (motionQuery && motionQuery.addEventListener) {
      motionQuery.addEventListener('change', (e) => setReduce(e.matches));
    }
  }

  function init() {
    build();
    if (!hasGsap) {
      els.play.disabled = true;
      els.notice.hidden = false;
    }
    setReduce(motionQuery ? motionQuery.matches : false);
    bind();
    const link = readLink();
    if (!applyRun(link.v, link.t)) applyRun(DEFAULT, 0);
  }

  init();
})();
