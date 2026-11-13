// 动效选用：A1、A2、A3、B4、C1、C3、D1、E1
// 取字符：A2 引导，B4 主动作，C1 回执。挪左界：E1 或 A1 引导，B4 或 C3 主动作，D1 回执。
// 记下：A1 引导，C3 主动作，D1 回执。刷新：A3 引导，C1 主动作，D1 回执。
(function (root) {
  'use strict';

  const LAYOUT = Object.freeze({
    width: 1100, height: 330, gap: 72, cellW: 52, cellH: 56, cellY: 118,
    lastGap: 78, lastY: 272, tagY: 218
  });
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const win = (t, a, b) => clamp01((t - a) / (b - a));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => k * k * (3 - 2 * k);

  function glyph(ch) {
    return ch === ' ' ? '␣' : ch;
  }

  function rowX(count, index, gap) {
    if (count <= 0) return LAYOUT.width / 2;
    return (LAYOUT.width - count * gap) / 2 + gap / 2 + index * gap;
  }

  function cover(i, left, right) {
    if (!(right >= left)) return 0;
    return Math.min(clamp01(i - left + 1), clamp01(right - i + 1));
  }

  function windowBox(left, right, n) {
    const y = LAYOUT.cellY - LAYOUT.cellH / 2 - 8;
    const h = LAYOUT.cellH + 16;
    if (n <= 0) return { x: 0, y, w: 0, h, alpha: 0 };
    const width = (right - left) * LAYOUT.gap + LAYOUT.cellW + 16;
    const x = rowX(n, left, LAYOUT.gap) - (LAYOUT.cellW / 2 + 8);
    if (!(width > 0)) return { x, y, w: 0, h, alpha: 0 };
    return { x, y, w: width, h, alpha: 1 };
  }

  function sliceText(trace, state) {
    return state.bestL < 0 ? '' : trace.text.slice(state.bestL, state.bestR + 1);
  }

  function bestMark(state, n) {
    if (state.bestL < 0 || n <= 0) return { x: 0, w: 0, alpha: 0 };
    const x0 = rowX(n, state.bestL, LAYOUT.gap);
    const x1 = rowX(n, state.bestR, LAYOUT.gap);
    return { x: x0 - 20, w: x1 - x0 + 40, alpha: 1 };
  }

  function flipText(before, after, p, a, b) {
    if (before === after) return { text: after, alpha: 1 };
    const k = win(p, a, b);
    if (k <= 0) return { text: before, alpha: 1 };
    if (k >= 1) return { text: after, alpha: 1 };
    return { text: k < 0.5 ? before : after, alpha: Math.abs(1 - 2 * k) };
  }

  function counter(before, after, p, a, b) {
    if (before === after) return { text: String(after), alpha: 1 };
    const k = win(p, a, b);
    if (k <= 0) return { text: String(before), alpha: 1 };
    if (k >= 1) return { text: String(after), alpha: 1 };
    return { text: String(Math.round(lerp(before, after, k))), alpha: 1 };
  }

  function rightText(n) {
    return n < 0 ? '—' : String(n);
  }

  function frame(trace, state) {
    const n = trace.text.length;
    const box = windowBox(state.left, state.right, n);
    return {
      cells: [...trace.text].map((ch, i) => ({
        ch, glyph: glyph(ch), x: rowX(n, i, LAYOUT.gap),
        cover: cover(i, state.left, state.right), current: i === state.right ? 1 : 0
      })),
      window: box,
      lasts: trace.alphabet.map((ch, index) => {
        const known = Object.hasOwn(state.last, ch);
        return {
          ch, glyph: glyph(ch), x: rowX(trace.alphabet.length, index, LAYOUT.lastGap),
          text: known ? String(state.last[ch]) : '−', alpha: known ? 1 : 0, sy: 1, hot: 0
        };
      }),
      emptyLast: { alpha: Object.keys(state.last).length ? 0 : 1 },
      link: { d: '', alpha: 0, offset: 1, outside: false },
      focus: { x: 0, y: 0, w: 0, h: 0, alpha: 0 },
      outline: { alpha: 0, offset: 1 },
      formula: { text: state.formula, alpha: 1 },
      line: { line: state.line, alpha: state.line < 0 ? 0 : 1 },
      nums: {
        left: { text: String(state.left), alpha: 1, hot: state.leftHot ? 1 : 0, from: String(state.leftFrom) },
        right: { text: rightText(state.right), alpha: 1 },
        len: { text: String(state.len), alpha: 1 },
        best: { text: String(state.best), alpha: 1 }
      },
      phase: { text: state.phase, alpha: 1 },
      caption: { text: state.caption, alpha: 1 },
      tag: { text: '', x: 0, y: 0, alpha: 0, tone: 'quiet' },
      bestMark: bestMark(state, n),
      bestSlice: { text: sliceText(trace, state), alpha: 1 }
    };
  }

  function edgesOf(event, p) {
    const a = event.before;
    const b = event.after;
    if (event.kind === 'read') return { left: a.left, right: lerp(a.right, b.right, win(p, 0.4, 0.72)) };
    if (event.kind === 'move') return { left: lerp(a.left, b.left, win(p, 0.4, 0.72)), right: b.right };
    return { left: b.left, right: b.right };
  }

  function cellsOf(trace, event, p, edges) {
    const n = trace.text.length;
    const from = event.before.right;
    const to = event.after.right;
    const k = from === to ? 1 : win(p, 0.05, 0.35);
    return [...trace.text].map((ch, i) => ({
      ch, glyph: glyph(ch), x: rowX(n, i, LAYOUT.gap), cover: cover(i, edges.left, edges.right),
      current: from === to ? (i === to ? 1 : 0) : (i === from ? 1 - k : i === to ? k : 0)
    }));
  }

  function lastsOf(trace, event, p) {
    return trace.alphabet.map((ch, index) => {
      const beforeKnown = Object.hasOwn(event.before.last, ch);
      const afterKnown = Object.hasOwn(event.after.last, ch);
      const beforeText = beforeKnown ? String(event.before.last[ch]) : '−';
      const afterText = afterKnown ? String(event.after.last[ch]) : '−';
      const cell = {
        ch, glyph: glyph(ch), x: rowX(trace.alphabet.length, index, LAYOUT.lastGap),
        text: afterText, alpha: afterKnown ? 1 : 0, sy: 1, hot: 0
      };
      if (event.kind !== 'write' || ch !== event.after.c || (beforeText === afterText && beforeKnown === afterKnown)) return cell;
      const k = win(p, 0.32, 0.7);
      if (k <= 0) return { ...cell, text: beforeText, alpha: beforeKnown ? 1 : 0 };
      if (k >= 1) return cell;
      return {
        ...cell,
        text: k < 0.5 ? beforeText : afterText,
        alpha: lerp(beforeKnown ? 1 : 0, afterKnown ? 1 : 0, k),
        sy: Math.abs(1 - 2 * k),
        hot: 1
      };
    });
  }

  function focusOf(trace, event, p) {
    const hidden = { x: 0, y: 0, w: 0, h: 0, alpha: 0 };
    let k = -1;
    let x = 0;
    let y = 0;
    let w = 0;
    let h = 0;
    const n = trace.text.length;
    if (event.kind === 'read' && n) {
      k = win(p, 0.05, 0.35);
      const from = event.before.right < 0 ? event.after.right : event.before.right;
      const cx = lerp(rowX(n, from, LAYOUT.gap), rowX(n, event.after.right, LAYOUT.gap), k);
      x = cx - 31; y = LAYOUT.cellY - 34; w = 62; h = 68;
    } else if (event.kind === 'move' && !event.link && n) {
      k = win(p, 0.05, 0.3);
      x = rowX(n, event.after.right, LAYOUT.gap) - 31;
      y = LAYOUT.cellY - 34; w = 62; h = 68;
    } else if (event.kind === 'write' && trace.alphabet.length) {
      k = win(p, 0.05, 0.32);
      const cx = rowX(trace.alphabet.length, trace.alphabet.indexOf(event.after.c), LAYOUT.lastGap);
      x = cx - 36; y = LAYOUT.lastY - 26; w = 72; h = 52;
    }
    if (k < 0) return hidden;
    const alpha = k > 0 && k < 1 ? (1 - k) * ease(Math.min(1, k * 5)) : 0;
    return alpha > 0 ? { x, y, w, h, alpha } : hidden;
  }

  function linkOf(trace, event, p) {
    const hidden = { d: '', alpha: 0, offset: 1, outside: false };
    if (!event.link || !trace.text) return hidden;
    const draw = win(p, 0.05, 0.38);
    const alpha = draw * (1 - win(p, 0.84, 1));
    if (alpha <= 0) return hidden;
    const n = trace.text.length;
    const x0 = rowX(n, event.link.to, LAYOUT.gap);
    const x1 = rowX(n, event.link.from, LAYOUT.gap);
    const y = LAYOUT.cellY - LAYOUT.cellH / 2 - 2;
    const mid = (x0 + x1) / 2;
    const lift = Math.min(48, Math.abs(x1 - x0) * 0.26 + 16);
    return { d: `M ${x0} ${y} Q ${mid} ${y - lift} ${x1} ${y}`, alpha, offset: 1 - draw, outside: !!event.link.outside };
  }

  function tagOf(trace, event, p) {
    const hidden = { text: '', x: 0, y: 0, alpha: 0, tone: 'quiet' };
    if (!event.tag || !trace.text) return hidden;
    const inn = win(p, 0.78, 0.9);
    const alpha = inn * (1 - win(p, 0.94, 1));
    if (alpha <= 0) return hidden;
    return {
      text: event.tag,
      x: rowX(trace.text.length, event.after.right, LAYOUT.gap),
      y: LAYOUT.tagY - 8 * ease(inn),
      alpha,
      tone: event.tone
    };
  }

  function outlineOf(event, p) {
    if (event.kind !== 'best') return { alpha: 0, offset: 1 };
    const alpha = win(p, 0.05, 0.14) * (1 - win(p, 0.32, 0.48));
    if (alpha <= 0) return { alpha: 0, offset: 1 };
    return { alpha, offset: 1 - win(p, 0.05, 0.32) };
  }

  function blendMark(before, after, p) {
    if (before.x === after.x && before.w === after.w && before.alpha === after.alpha) return before;
    const k = win(p, 0.74, 0.94);
    if (k <= 0) return before;
    if (k >= 1) return after;
    if (k < 0.5) return { x: before.x, w: before.w, alpha: before.alpha * (1 - 2 * k) };
    return { x: after.x, w: after.w, alpha: after.alpha * (2 * k - 1) };
  }

  function leftView(event, p) {
    const before = event.before;
    const after = event.after;
    const k = win(p, 0.74, 0.94);
    const text = before.left === after.left || k < 0.5 ? String(before.left) : String(after.left);
    const rising = !before.leftHot && after.leftHot;
    const falling = before.leftHot && !after.leftHot;
    let hot = after.leftHot ? 1 : 0;
    if (rising) hot = win(p, 0.74, 0.94);
    else if (falling) hot = 1 - win(p, 0.18, 0.88);
    const from = p < (rising ? 0.74 : 1) ? String(before.leftFrom) : String(after.leftFrom);
    return { text, alpha: 1, hot, from };
  }

  // 算式跟着当前行一起换，整拍都留在底部，方便看清正在执行的代入。
  function formulaWindow() {
    return [0.08, 0.28];
  }

  function transition(trace, event, p) {
    if (p <= 0) return frame(trace, event.before);
    if (p >= 1) return frame(trace, event.after);
    const n = trace.text.length;
    const edges = edgesOf(event, p);
    const formulaAt = formulaWindow(event);
    const beforeEmpty = Object.keys(event.before.last).length ? 0 : 1;
    const afterEmpty = Object.keys(event.after.last).length ? 0 : 1;
    return {
      cells: cellsOf(trace, event, p, edges),
      window: windowBox(edges.left, edges.right, n),
      lasts: lastsOf(trace, event, p),
      emptyLast: { alpha: beforeEmpty === afterEmpty ? afterEmpty : lerp(beforeEmpty, afterEmpty, win(p, 0.32, 0.7)) },
      link: linkOf(trace, event, p),
      focus: focusOf(trace, event, p),
      outline: outlineOf(event, p),
      formula: flipText(event.before.formula, event.after.formula, p, formulaAt[0], formulaAt[1]),
      line: lineView(event.before.line, event.after.line, p),
      nums: {
        left: leftView(event, p),
        right: flipText(rightText(event.before.right), rightText(event.after.right), p, 0.74, 0.94),
        len: counter(event.before.len, event.after.len, p, 0.74, 0.94),
        best: counter(event.before.best, event.after.best, p, 0.34, 0.7)
      },
      phase: flipText(event.before.phase, event.after.phase, p, 0.06, 0.26),
      caption: flipText(event.before.caption, event.after.caption, p, 0.08, 0.3),
      tag: tagOf(trace, event, p),
      bestMark: blendMark(bestMark(event.before, n), bestMark(event.after, n), p),
      bestSlice: flipText(sliceText(trace, event.before), sliceText(trace, event.after), p, 0.34, 0.7)
    };
  }

  function lineView(before, after, p) {
    const shown = (line) => ({ line, alpha: line < 0 ? 0 : 1 });
    if (before === after) return shown(after);
    const k = win(p, 0.04, 0.28);
    if (k <= 0) return shown(before);
    if (k >= 1) return shown(after);
    return { line: k < 0.5 ? before : after, alpha: Math.abs(1 - 2 * k) };
  }

  function sample(trace, time, reduced = false) {
    const raw = Number.isFinite(time) ? time : 0;
    const t = Math.min(trace.duration, Math.max(0, raw));
    if (Number.isInteger(t)) return frame(trace, t === 0 ? trace.initial : trace.events[t - 1].after);
    const index = Math.floor(t);
    return transition(trace, trace.events[index], reduced ? 1 : t - index);
  }

  function mix(a, b, p) {
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const from = rgb(a);
    const to = rgb(b);
    return '#' + from.map((v, i) => Math.round(lerp(v, to[i], clamp01(p))).toString(16).padStart(2, '0')).join('');
  }

  const api = { LAYOUT, frame, transition, sample, mix };
  root.SubstringChoreo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
