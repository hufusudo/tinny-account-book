(function (root) {
  'use strict';

  const MAX = 12;
  const PRESETS = Object.freeze({
    abcabcbb: 'abcabcbb',
    bbbbb: 'bbbbb',
    pwwkew: 'pwwkew',
    hold: 'tmmzuxt'
  });

  function glyph(ch) {
    return ch === ' ' ? '␣' : ch;
  }

  function spoken(ch) {
    return ch === ' ' ? '空格' : ch;
  }

  function signed(n) {
    return n < 0 ? `−${-n}` : String(n);
  }

  function parseInput(text) {
    if (typeof text !== 'string') return { text: null, error: '请输入字符串' };
    if (/[\r\n]/.test(text)) return { text: null, error: '不能包含换行' };
    if (text.length > MAX) return { text: null, error: '最多 12 个字符' };
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (code < 32 || code > 126) return { text: null, error: 'last 只有 128 格，请用 ASCII 字符' };
    }
    return { text, error: '' };
  }

  // 与题解同一循环：last 初值 −1，先挪左界，再记下，再刷新 best。
  function lengthOfLongestSubstring(text) {
    const s = requireText(text);
    const last = Array(128).fill(-1);
    let left = 0;
    let best = 0;
    for (let right = 0; right < s.length; right++) {
      const c = s.charCodeAt(right);
      left = Math.max(left, last[c] + 1);
      last[c] = right;
      best = Math.max(best, right - left + 1);
    }
    return best;
  }

  function requireText(text) {
    const parsed = parseInput(text);
    if (parsed.error) throw new TypeError(parsed.error);
    return parsed.text;
  }

  function alphabetOf(s) {
    const seen = [];
    for (const ch of s) if (!seen.includes(ch)) seen.push(ch);
    return seen;
  }

  function snap(source) {
    return {
      left: source.left,
      leftHot: source.leftHot ? 1 : 0,
      leftFrom: source.leftFrom,
      right: source.right,
      best: source.best,
      bestL: source.bestL,
      bestR: source.bestR,
      len: source.len,
      last: { ...source.last },
      c: source.c,
      phase: source.phase,
      caption: source.caption,
      formula: source.formula,
      line: source.line
    };
  }

  function buildTrace(text) {
    const s = requireText(text);
    // 初值 −1：没见过的字符得到 last[c]+1 = 0，不会把已经前进的左界拉回去。
    const lastIndex = Array(128).fill(-1);
    const state = {
      left: 0, leftHot: 0, leftFrom: 0, right: -1, best: 0, bestL: -1, bestR: -1, len: 0, last: {},
      c: '', phase: '准备', caption: '左界和最佳从 0 开始，last 全是 −1',
      formula: 'last[128] 初值 −1', line: -1
    };
    const initial = snap(state);
    const events = [];
    let left = 0;
    let best = 0;

    function emit(kind, apply, extra = {}) {
      const before = snap(state);
      apply();
      events.push({
        kind, before, after: snap(state),
        tag: extra.tag || '', tone: extra.tone || 'quiet', link: extra.link || null
      });
    }

    for (let right = 0; right < s.length; right++) {
      const ch = s[right];
      const code = s.charCodeAt(right);
      const prev = lastIndex[code];
      const name = spoken(ch);

      emit('read', () => {
        state.leftHot = 0;
        state.right = right;
        state.c = ch;
        state.len = right - state.left + 1;
        state.phase = '取字符';
        state.line = 0;
        state.caption = `取 s[${right}]，当前字符是 ${name}`;
        state.formula = `c = s[${right}] = ${name}`;
      });

      const nextLeft = Math.max(left, prev + 1);
      let tag = '未见过';
      let tone = 'quiet';
      let caption = `${name} 还没出现过，左界停在 ${left}`;
      if (prev >= 0 && nextLeft > left) {
        tag = '窗内重复';
        tone = 'warn';
        caption = `${name} 上次在 ${prev}，左界挪到 ${nextLeft}`;
      } else if (prev >= 0) {
        tag = '落在窗外';
        tone = 'note';
        caption = `${name} 上次在 ${prev}，已在窗外，左界不动`;
      }
      const link = prev >= 0 ? { from: right, to: prev, outside: prev < left } : null;
      const oldLeft = left;
      emit('move', () => {
        if (nextLeft > oldLeft) {
          state.leftFrom = oldLeft;
          state.leftHot = 1;
        } else state.leftHot = 0;
        left = nextLeft;
        state.left = nextLeft;
        state.len = right - nextLeft + 1;
        state.phase = '挪左界';
        state.line = 1;
        state.caption = caption;
        state.formula = `left = max(${oldLeft}, ${signed(prev)}+1) = ${nextLeft}`;
      }, { tag, tone, link });

      emit('write', () => {
        state.leftHot = 0;
        lastIndex[code] = right;
        state.last[ch] = right;
        state.phase = '记下';
        state.line = 2;
        state.caption = `把 ${name} 的位置记成 ${right}`;
        state.formula = `last[${name}] = ${right}`;
      }, { tag: '记下位置', tone: 'quiet' });

      const len = right - left + 1;
      const nextBest = Math.max(best, len);
      const grew = nextBest > best;
      const oldBest = best;
      emit('best', () => {
        state.leftHot = 0;
        if (grew) {
          state.bestL = left;
          state.bestR = right;
        }
        best = nextBest;
        state.best = nextBest;
        state.len = len;
        state.phase = '刷新';
        state.line = 3;
        state.caption = grew ? `这一段长 ${len}，最佳变成 ${nextBest}` : `这一段长 ${len}，最佳仍是 ${oldBest}`;
        state.formula = `best = max(${oldBest}, ${len}) = ${nextBest}`;
      }, { tag: grew ? '最佳更新' : '最佳不变', tone: grew ? 'note' : 'quiet' });
    }

    return {
      text: s, alphabet: alphabetOf(s), initial, events,
      duration: events.length, answer: best
    };
  }

  const api = { MAX, PRESETS, glyph, parseInput, lengthOfLongestSubstring, buildTrace };
  root.SubstringModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
