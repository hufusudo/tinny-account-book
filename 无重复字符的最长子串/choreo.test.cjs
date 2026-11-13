'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');
const C = require('./choreo.js');

function texts() {
  const list = ['', 'a', ' ', ...Object.values(M.PRESETS), 'abba', 'aXXa'];
  for (let n = 0; n < 8; n++) {
    list.push(Array.from({ length: n }, (_, i) => 'abcd'[(i + n) % 4]).join(''));
  }
  return list;
}

test('step endpoints meet, and a seek is a pure function of time', () => {
  for (const text of texts()) {
    const trace = M.buildTrace(text);
    const frozen = JSON.stringify(trace);
    trace.events.forEach((event, index) => {
      assert.deepEqual(C.transition(trace, event, 0), C.frame(trace, event.before));
      assert.deepEqual(C.transition(trace, event, 1), C.frame(trace, event.after));
      assert.deepEqual(C.sample(trace, index + 1), C.frame(trace, event.after));
      if (index + 1 < trace.duration) {
        assert.deepEqual(C.transition(trace, event, 1), C.transition(trace, trace.events[index + 1], 0));
      }
    });
    const at = C.sample(trace, Math.min(1.25, trace.duration));
    C.sample(trace, trace.duration);
    assert.deepEqual(C.sample(trace, Math.min(1.25, trace.duration)), at);
    assert.deepEqual(C.sample(trace, -4), C.frame(trace, trace.initial));
    assert.deepEqual(C.sample(trace, 1e9), C.frame(trace, trace.duration ? trace.events.at(-1).after : trace.initial));
    if (trace.duration > 1) {
      assert.deepEqual(C.sample(trace, 1.4, true), C.frame(trace, trace.events[1].after));
    }
    assert.equal(JSON.stringify(trace), frozen);
  }
});

test('the window edge waits for its guide, then the receipt follows', () => {
  const trace = M.buildTrace('abcabcbb');
  const read = trace.events[4];
  assert.equal(read.kind, 'read');
  assert.deepEqual(C.transition(trace, read, 0.2).window, C.frame(trace, read.before).window);
  assert.deepEqual(C.transition(trace, read, 0.85).window, C.frame(trace, read.after).window);
  assert.equal(C.transition(trace, read, 0.2).nums.len.text, String(read.before.len));
  assert.equal(C.transition(trace, read, 0.96).nums.len.text, String(read.after.len));
  assert.ok(C.transition(trace, read, 0.2).focus.alpha > 0);

  const jump = trace.events.find((event) => event.kind === 'move' && event.after.left > event.before.left);
  assert.deepEqual(C.transition(trace, jump, 0.2).window, C.frame(trace, jump.before).window);
  assert.deepEqual(C.transition(trace, jump, 0.85).window, C.frame(trace, jump.after).window);
  assert.ok(C.transition(trace, jump, 0.2).link.alpha > 0);
  assert.equal(C.transition(trace, jump, 0.5).tag.alpha, 0);
  assert.equal(C.transition(trace, jump, 0.5).nums.left.text, String(jump.before.left));
  assert.equal(C.transition(trace, jump, 0.5).nums.left.hot, 0);
  assert.equal(C.transition(trace, jump, 0.5).formula.text, jump.after.formula);
  assert.equal(C.transition(trace, jump, 0.96).nums.left.text, String(jump.after.left));
  assert.equal(C.transition(trace, jump, 0.96).nums.left.hot, 1);
  assert.equal(C.transition(trace, jump, 0.96).nums.left.from, String(jump.before.left));
  assert.ok(C.transition(trace, jump, 0.88).tag.alpha > 0);
  assert.equal(C.transition(trace, jump, 1).tag.alpha, 0);

  const hold = M.buildTrace('tmmzuxt').events.filter((event) => event.kind === 'move').at(-1);
  for (const p of [0, 0.2, 0.5, 0.9, 1]) {
    assert.equal(C.transition(M.buildTrace('tmmzuxt'), hold, p).window.x, C.frame(M.buildTrace('tmmzuxt'), hold.before).window.x);
  }
  assert.equal(C.transition(M.buildTrace('abba'), M.buildTrace('abba').events.find((event) => event.kind === 'move' && !event.link), 0.15).focus.alpha > 0, true);
});

test('best and the remembered index change only inside their own window', () => {
  const trace = M.buildTrace('aXXa');
  const drop = trace.events.find((event) => event.kind === 'move' && event.before.len - event.after.len === 2);
  assert.equal(C.transition(trace, drop, 0.84).nums.len.text, '2');
  const write = trace.events.find((event) => event.kind === 'write' && event.before.last.a === undefined);
  assert.ok(C.transition(trace, write, 0.51).lasts[0].sy < 0.05);
  const grow = trace.events.find((event) => event.kind === 'best' && event.after.best > event.before.best);
  assert.equal(C.transition(trace, grow, 0.2).nums.best.text, String(grow.before.best));
  assert.equal(C.transition(trace, grow, 0.9).nums.best.text, String(grow.after.best));
  assert.ok(C.transition(trace, grow, 0.2).outline.alpha > 0);
});
