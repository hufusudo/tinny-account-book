'use strict';

const assert = require('node:assert/strict');
const Model = require('./model.js');

function close(actual, expected, tolerance, label) {
  assert.ok(Number.isFinite(actual), `${label}: expected finite value, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} differs from ${expected} by more than ${tolerance}`);
}

// 固定种子：同一 seed 产生同一串随机数，复位因此可复现。
const sequenceA = Array.from({ length: 20 }, Model.mulberry32(202405));
const sequenceB = Array.from({ length: 20 }, Model.mulberry32(202405));
assert.deepEqual(sequenceA, sequenceB);
assert.ok(sequenceA.every((value) => value >= 0 && value < 1));
assert.notDeepEqual(sequenceA, Array.from({ length: 20 }, Model.mulberry32(202406)));

const emptyMonty = Model.createRun('monty');
assert.equal(emptyMonty.target, 1000);
assert.equal(emptyMonty.batch, 10);
assert.equal(emptyMonty.unit, '局');
assert.equal(emptyMonty.trials, 0);
assert.equal(emptyMonty.history.length, 0);

const emptyPi = Model.createRun('pi');
assert.equal(emptyPi.target, 10000);
assert.equal(emptyPi.batch, 100);
assert.equal(emptyPi.unit, '点');

const emptySummary = Model.summary(emptyPi);
assert.equal(emptySummary.started, false);
assert.equal(emptySummary.estimate, null);
assert.equal(emptySummary.error, null);
assert.equal(emptySummary.history.length, 0);
assert.deepEqual(emptySummary.points, []);
assert.throws(() => Model.createRun('unknown'), RangeError);
assert.throws(() => Model.summary({}), TypeError);

// 三门问题的每一局：主持人不打开初选门或有车门；换门胜负与坚持互补。
const monty = Model.createRun('monty', 202405);
for (let index = 0; index < 1000; index += 1) {
  Model.advance(monty, 1);
  const trial = monty.lastTrial;
  assert.equal(trial.index, index + 1);
  assert.ok(trial.car >= 0 && trial.car <= 2);
  assert.ok(trial.pick >= 0 && trial.pick <= 2);
  assert.ok(trial.host >= 0 && trial.host <= 2);
  assert.notEqual(trial.host, trial.car, 'host never opens the car door');
  assert.notEqual(trial.host, trial.pick, 'host never opens the initial pick');
  assert.notEqual(trial.switchDoor, trial.pick);
  assert.notEqual(trial.switchDoor, trial.host);
  assert.equal(trial.stayWin, trial.pick === trial.car);
  assert.equal(trial.switchWin, trial.switchDoor === trial.car);
  assert.equal(trial.switchWin, !trial.stayWin, 'paired outcomes are complementary');
  assert.equal(monty.stayWins + monty.switchWins, monty.trials);
}

const montySummary = Model.summary(monty);
assert.equal(montySummary.complete, true);
assert.equal(montySummary.trials, 1000);
assert.equal(montySummary.stayWins + montySummary.switchWins, 1000);
close(montySummary.stay + montySummary.switch, 1, 1e-12, 'win rates sum to one');
close(montySummary.stay, 1 / 3, 0.06, 'stay rate converges near 1/3');
close(montySummary.switch, 2 / 3, 0.06, 'switch rate converges near 2/3');
close(montySummary.stayError, Math.abs(1 / 3 - montySummary.stay), 1e-12, 'stay error');
close(montySummary.switchError, Math.abs(2 / 3 - montySummary.switch), 1e-12, 'switch error');
assert.equal(montySummary.history.length, Model.WINDOW);
assert.equal(montySummary.history.at(-1).trials, 1000);
assert.ok(montySummary.history.every((record) => record.stayError >= 0 && record.switchError >= 0));
assert.ok(montySummary.history.every((record, index, list) => index === 0 || record.trials > list[index - 1].trials));
assert.equal(Model.advance(monty, 50), 0, 'advance is capped at the target');
assert.equal(monty.trials, 1000);

// 投点法：圆内判定、估计公式、误差与历史窗口。
const pi = Model.createRun('pi', 202405);
Model.advance(pi, 10000);
const piSummary = Model.summary(pi);
assert.equal(piSummary.complete, true);
assert.equal(piSummary.trials, 10000);
assert.equal(piSummary.points.length, 10000);
assert.equal(piSummary.inside + piSummary.outside, 10000);
assert.equal(piSummary.inside, piSummary.points.filter((point) => point.inside).length);
for (const point of piSummary.points) {
  assert.ok(point.x >= 0 && point.x < 1);
  assert.ok(point.y >= 0 && point.y < 1);
  assert.equal(point.inside, point.x * point.x + point.y * point.y <= 1);
}
close(piSummary.estimate, (4 * piSummary.inside) / 10000, 1e-12, 'pi estimate formula');
close(piSummary.hitRate, piSummary.inside / 10000, 1e-12, 'hit rate');
close(piSummary.error, Math.abs(Math.PI - piSummary.estimate), 1e-12, 'pi error');
close(piSummary.estimate, Math.PI, 0.06, 'pi converges near theoretical value');
assert.equal(piSummary.history.length, Model.WINDOW);
assert.equal(piSummary.history.at(-1).trials, 10000);
assert.ok(piSummary.history.every((record) => record.error >= 0));
assert.ok(piSummary.history.every((record, index, list) => index === 0 || record.trials > list[index - 1].trials));
assert.equal(Model.advance(pi, 1), 0);

// 部分采样：记录只在批次边界写入，当前估计仍实时可读。
const partial = Model.createRun('monty');
assert.equal(Model.advance(partial, 37), 37);
const partialSummary = Model.summary(partial);
assert.equal(partialSummary.trials, 37);
assert.equal(partialSummary.complete, false);
assert.deepEqual(partialSummary.history.map((record) => record.trials), [10, 20, 30]);
assert.equal(Model.advance(partial, 0), 0);
assert.equal(Model.advance(partial, -5), 0);

// 超过目标的请求被截断，不产生多余样本。
const capped = Model.createRun('pi');
assert.equal(Model.advance(capped, 50000), 10000);
assert.equal(capped.trials, 10000);
assert.equal(capped.points.length, 10000);

// 相同种子可复现；不同种子产生不同样本。
const repeatA = Model.createRun('pi', 7);
const repeatB = Model.createRun('pi', 7);
Model.advance(repeatA, 500);
Model.advance(repeatB, 500);
assert.deepEqual(Model.summary(repeatA), Model.summary(repeatB));
const different = Model.createRun('pi', 8);
Model.advance(different, 500);
assert.notEqual(Model.summary(different).inside, Model.summary(repeatA).inside);

console.log('monte carlo model tests passed');
