(function (root) {
  'use strict';

  const WINDOW = 50;
  const THEORY = Object.freeze({ stay: 1 / 3, switch: 2 / 3, pi: Math.PI });
  const MODES = Object.freeze({
    monty: Object.freeze({ target: 1000, batch: 10, seed: 202405, unit: '局', label: '三门问题' }),
    pi: Object.freeze({ target: 10000, batch: 100, seed: 202405, unit: '点', label: '投点估算 π' })
  });

  // 32 位固定种子随机数：复位后重放同一序列，步进与连续模拟共享同一条流。
  function mulberry32(seed) {
    let state = seed >>> 0;
    return function random() {
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function assertRun(run) {
    if (!run || !MODES[run.mode] || typeof run.rng !== 'function') {
      throw new TypeError('run must be created by createRun');
    }
  }

  function createRun(mode, seed) {
    const config = MODES[mode];
    if (!config) throw new RangeError('unknown mode: ' + mode);
    const actualSeed = Number.isFinite(seed) ? (seed >>> 0) : config.seed;
    return {
      mode,
      seed: actualSeed,
      target: config.target,
      batch: config.batch,
      unit: config.unit,
      rng: mulberry32(actualSeed),
      trials: 0,
      stayWins: 0,
      switchWins: 0,
      inside: 0,
      points: [],
      history: [],
      lastTrial: null,
      complete: false
    };
  }

  function montyTrial(run) {
    const car = Math.floor(run.rng() * 3);
    const pick = Math.floor(run.rng() * 3);
    const available = [0, 1, 2].filter((door) => door !== pick && door !== car);
    const host = available[Math.floor(run.rng() * available.length)];
    const switchDoor = [0, 1, 2].find((door) => door !== pick && door !== host);
    const stayWin = pick === car;
    const switchWin = switchDoor === car;

    if (stayWin) run.stayWins += 1;
    else run.switchWins += 1;

    run.lastTrial = {
      index: run.trials,
      car,
      pick,
      host,
      switchDoor,
      stayWin,
      switchWin
    };
  }

  function piTrial(run) {
    const x = run.rng();
    const y = run.rng();
    const inside = x * x + y * y <= 1;
    if (inside) run.inside += 1;
    run.points.push({ x, y, inside });
    run.lastTrial = { index: run.trials, x, y, inside };
  }

  function record(run) {
    const total = run.trials;
    if (run.mode === 'monty') {
      const stay = run.stayWins / total;
      const switched = run.switchWins / total;
      run.history.push({
        trials: total,
        stay,
        switch: switched,
        stayError: Math.abs(THEORY.stay - stay),
        switchError: Math.abs(THEORY.switch - switched)
      });
    } else {
      const estimate = (4 * run.inside) / total;
      run.history.push({
        trials: total,
        estimate,
        error: Math.abs(THEORY.pi - estimate)
      });
    }
    if (run.history.length > WINDOW) run.history.shift();
  }

  function advance(run, count) {
    assertRun(run);
    const remaining = run.target - run.trials;
    const requested = count === undefined ? 1 : Math.floor(Number(count));
    const steps = Math.max(0, Math.min(Number.isFinite(requested) ? requested : remaining, remaining));

    for (let index = 0; index < steps; index += 1) {
      run.trials += 1;
      if (run.mode === 'monty') montyTrial(run);
      else piTrial(run);
      if (run.trials % run.batch === 0 || run.trials === run.target) record(run);
    }

    run.complete = run.trials >= run.target;
    return steps;
  }

  function summary(run) {
    assertRun(run);
    const started = run.trials > 0;
    const stay = started ? run.stayWins / run.trials : null;
    const switched = started ? run.switchWins / run.trials : null;
    const estimate = started ? (4 * run.inside) / run.trials : null;

    return {
      mode: run.mode,
      seed: run.seed,
      target: run.target,
      batch: run.batch,
      unit: run.unit,
      trials: run.trials,
      started,
      complete: run.complete,
      stayWins: run.stayWins,
      switchWins: run.switchWins,
      inside: run.inside,
      outside: run.trials - run.inside,
      stay,
      switch: switched,
      stayError: started ? Math.abs(THEORY.stay - stay) : null,
      switchError: started ? Math.abs(THEORY.switch - switched) : null,
      estimate,
      hitRate: started ? run.inside / run.trials : null,
      error: started ? Math.abs(THEORY.pi - estimate) : null,
      lastTrial: run.lastTrial,
      history: run.history.slice(),
      points: run.points
    };
  }

  const api = { WINDOW, THEORY, MODES, mulberry32, createRun, advance, summary };
  root.MonteCarloModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
