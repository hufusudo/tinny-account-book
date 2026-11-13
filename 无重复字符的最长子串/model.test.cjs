'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');

function oracle(s) {
  let best = 0;
  for (let i = 0; i < s.length; i++) {
    const seen = new Set();
    for (let j = i; j < s.length; j++) {
      if (seen.has(s[j])) break;
      seen.add(s[j]);
      best = Math.max(best, j - i + 1);
    }
  }
  return best;
}

test('matches the reference loop and the brute-force answer', () => {
  const samples = ['', 'a', ' ', 'au', 'dvdf', 'abba', 'abcabcbb', 'bbbbb', 'pwwkew', 'tmmzuxt', 'aXXa'];
  for (const s of samples) {
    assert.equal(M.lengthOfLongestSubstring(s), oracle(s));
    const trace = M.buildTrace(s);
    assert.equal(trace.answer, oracle(s));
    assert.equal(trace.duration, s.length * 4);
    assert.equal(trace.initial.formula, 'last[128] 初值 −1');
  }
  assert.equal(M.lengthOfLongestSubstring('abcabcbb'), 3);
  assert.equal(M.lengthOfLongestSubstring('bbbbb'), 1);
  assert.equal(M.lengthOfLongestSubstring('pwwkew'), 3);
  assert.equal(M.lengthOfLongestSubstring('tmmzuxt'), 5);
});

test('left never moves backward, and each finished window is unique', () => {
  const texts = [M.PRESETS.abcabcbb, M.PRESETS.bbbbb, M.PRESETS.pwwkew, M.PRESETS.hold, 'abba', 'aXXa', ' '];
  for (let n = 0; n < 24; n++) {
    const alphabet = 'abcXYZ12';
    texts.push(Array.from({ length: n % 13 }, (_, i) => alphabet[(i * 3 + n) % alphabet.length]).join(''));
  }
  for (const text of texts) {
    const trace = M.buildTrace(text);
    let left = 0;
    trace.events.forEach((event, index) => {
      assert.deepEqual(event.after, index + 1 < trace.events.length ? trace.events[index + 1].before : event.after);
      assert.ok(event.after.left >= event.before.left);
      assert.ok(event.after.left >= left);
      left = event.after.left;
      assert.ok(event.after.caption.length <= 40, event.after.caption);
      assert.ok(event.tag.length <= 8);
      if (event.kind !== 'read') assert.ok(event.tag);
    });
    for (let i = 3; i < trace.events.length; i += 4) {
      const state = trace.events[i].after;
      const slice = text.slice(state.left, state.right + 1);
      assert.equal(new Set(slice).size, slice.length);
      assert.equal(state.len, slice.length);
      assert.equal(state.best, oracle(text.slice(0, state.right + 1)));
      assert.equal(state.last[text[state.right]], state.right);
    }
  }
});

test('the final t in tmmzuxt stays outside the window, so left does not return', () => {
  const trace = M.buildTrace('tmmzuxt');
  const hold = trace.events.filter((event) => event.kind === 'move').at(-1);
  assert.equal(hold.tag, '落在窗外');
  assert.equal(hold.before.left, 2);
  assert.equal(hold.after.left, 2);
  assert.equal(hold.after.leftHot, 0);
  assert.equal(hold.link.outside, true);
  assert.equal(trace.events.at(-1).after.best, 5);
  assert.equal(trace.events.at(-1).after.bestL, 2);
  assert.equal(trace.events.at(-1).after.bestR, 6);
});

test('a repeated character inside the window moves left to the cell after it', () => {
  const trace = M.buildTrace('abcabcbb');
  const jump = trace.events.find((event) => event.kind === 'move' && event.tag === '窗内重复');
  assert.equal(jump.before.left, 0);
  assert.equal(jump.after.left, 1);
  assert.equal(jump.link.to, 0);
  assert.equal(jump.after.formula, 'left = max(0, 0+1) = 1');
  assert.equal(jump.before.leftHot, 0);
  assert.equal(jump.after.leftHot, 1);
  assert.equal(jump.after.leftFrom, 0);
  const first = trace.events.find((event) => event.kind === 'best');
  assert.equal(first.after.formula, 'best = max(0, 1) = 1');
});

test('rejects characters the 128-slot table cannot store', () => {
  assert.equal(M.parseInput('abc').error, '');
  assert.equal(M.parseInput('').text, '');
  assert.match(M.parseInput('汉字').error, /ASCII/);
  assert.match(M.parseInput('a'.repeat(13)).error, /12/);
  assert.match(M.parseInput('a\nb').error, /换行/);
  assert.throws(() => M.buildTrace('字'), TypeError);
});
