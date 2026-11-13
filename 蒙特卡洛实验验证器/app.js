(() => {
  'use strict';

  const Model = window.MonteCarloModel;
  const $ = (id) => document.getElementById(id);
  if (!Model) return;

  const SEED = 202405;
  const canAnimate = typeof window.requestAnimationFrame === 'function' && typeof window.cancelAnimationFrame === 'function';
  const params = new URLSearchParams(location.hash.slice(1));
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const state = {
    mode: params.get('m') === 'pi' ? 'pi' : 'monty',
    rate: params.get('r') === '100' ? 100 : 10,
    playing: false,
    raf: 0,
    lastFrame: 0,
    accumulator: 0,
    reduced: motionQuery ? motionQuery.matches : false,
    reducedTouched: false,
    lastDoorSignature: '',
    lastDoorAt: 0,
    lastReceiptAt: 0,
    lastChartSignature: '',
    lastChartAt: 0
  };
  const runs = {
    monty: Model.createRun('monty', SEED),
    pi: Model.createRun('pi', SEED)
  };

  const numberFormat = new Intl.NumberFormat('zh-CN');
  const fmtInt = (value) => numberFormat.format(Math.round(value));
  const fmtPct = (value) => (value == null ? '—' : (value * 100).toFixed(1) + '%');
  const fmtError = (value, digits) => (value == null ? '—' : value.toFixed(digits));
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const setText = (node, value) => {
    if (node && node.textContent !== value) node.textContent = value;
  };
  const setScale = (node, fraction) => {
    const next = 'scaleX(' + clamp(fraction, 0, 1).toFixed(4) + ')';
    if (node && node.style.transform !== next) node.style.transform = next;
  };

  const ui = {
    statusText: $('status-text'),
    statusLight: $('status-light'),
    runMode: $('run-mode'),
    stageNote: $('stage-note'),
    progressCopy: $('progress-copy'),
    progressPct: $('progress-pct'),
    progressFill: $('progress-fill'),
    progressTrack: $('progress-track'),
    montyView: $('monty-view'),
    piView: $('pi-view'),
    doors: $('doors'),
    trialResult: $('trial-result'),
    piCanvas: $('pi-canvas'),
    piCanvasWrap: $('pi-canvas-wrap'),
    piInline: $('pi-inline'),
    piReceipt: $('pi-receipt'),
    errorMain: $('error-main'),
    errorLabel: $('error-label'),
    errorBreakdown: $('error-breakdown'),
    errorFoot: $('error-foot'),
    errStay: $('err-stay'),
    errSwitch: $('err-switch'),
    trendGrid: $('trend-grid'),
    trendSeries: $('trend-series'),
    trendLabels: $('trend-labels'),
    trendTitle: $('trend-title'),
    trendDesc: $('trend-desc'),
    windowNote: $('window-note'),
    recordCount: $('record-count'),
    trendXLabel: $('trend-x-label'),
    step: $('step'),
    toggle: $('toggle'),
    toggleText: $('toggle-text'),
    toggleIcon: $('toggle-icon'),
    reset: $('reset'),
    reduced: $('reduced'),
    caption: $('caption'),
    seedNote: $('seed-note')
  };

  function writeHash() {
    const next = `#m=${state.mode}&r=${state.rate}`;
    if (location.hash === next) return;
    try {
      history.replaceState(null, '', next);
    } catch (error) {
      /* file:// 与部分隐私模式下可能拒绝写入，画面状态不依赖它 */
    }
  }

  function syncModeButtons() {
    document.querySelectorAll('.mode-card').forEach((button) => {
      const active = button.dataset.mode === state.mode;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.body.dataset.mode = state.mode;
  }

  function syncRateButtons() {
    document.querySelectorAll('[data-rate]').forEach((button) => {
      const active = Number(button.dataset.rate) === state.rate;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncReduced() {
    document.body.dataset.reduced = state.reduced ? 'true' : 'false';
    ui.reduced.checked = state.reduced;
  }

  function statusFor(summary) {
    if (summary.complete) return { text: '已完成', className: 'done' };
    if (state.playing) return { text: '采样中', className: 'running' };
    if (summary.trials > 0) return { text: '已暂停', className: 'paused' };
    return { text: '待开始', className: 'idle' };
  }

  function render() {
    const run = runs[state.mode];
    const summary = Model.summary(run);
    const isMonty = state.mode === 'monty';

    ui.montyView.hidden = !isMonty;
    ui.piView.hidden = isMonty;
    setText(ui.runMode, isMonty ? 'A · 三门问题' : 'B · 投点估算 π');
    setText(ui.stageNote, isMonty ? '配对抽样 · 互补胜负' : '单位正方形 · 四分之一圆');

    const status = statusFor(summary);
    setText(ui.statusText, status.text);
    ui.statusLight.className = 'status-light ' + status.className;

    const percent = (summary.trials / summary.target) * 100;
    const percentText = summary.trials === 0
      ? '0%'
      : summary.complete
        ? '100%'
        : (Math.floor(percent * 10) / 10).toFixed(1) + '%';
    setText(ui.progressCopy, `${fmtInt(summary.trials)} / ${fmtInt(summary.target)}`);
    setText(ui.progressPct, percentText);
    setScale(ui.progressFill, summary.trials / summary.target);
    ui.progressTrack.setAttribute('aria-valuemax', String(summary.target));
    ui.progressTrack.setAttribute('aria-valuenow', String(summary.trials));
    ui.progressTrack.setAttribute('aria-valuetext', `${fmtInt(summary.trials)} / ${fmtInt(summary.target)} ${summary.unit}`);

    ui.step.disabled = summary.complete;
    setText(ui.step, isMonty ? '单步一局' : '单步掷点');
    ui.toggle.disabled = summary.complete || !canAnimate;
    ui.toggle.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
    setText(ui.toggleText, summary.complete
      ? '实验已完成'
      : !canAnimate
        ? '连续模拟不可用'
        : state.playing ? '暂停模拟' : '开始连续模拟');
    ui.toggleIcon.className = 'btn-icon ' + (state.playing ? 'pause' : 'play');
    ui.toggleIcon.hidden = summary.complete;
    ui.reset.disabled = summary.trials === 0 && !state.playing;

    if (isMonty) renderMonty(summary);
    else renderPi(summary);

    renderError(summary);
    renderTrend(summary);
    renderData(summary);
    setText(ui.caption, captionFor(summary));
    setText(ui.seedNote, `SEED ${run.seed} · 可复现`);
  }

  function renderMonty(summary) {
    setText($('stay-count'), `${fmtInt(summary.stayWins)} 胜 / ${fmtInt(summary.trials)} 局`);
    setText($('switch-count'), `${fmtInt(summary.switchWins)} 胜 / ${fmtInt(summary.trials)} 局`);
    setText($('stay-rate'), fmtPct(summary.stay));
    setText($('switch-rate'), fmtPct(summary.switch));
    setScale($('stay-bar'), summary.stay == null ? 0 : summary.stay);
    setScale($('switch-bar'), summary.switch == null ? 0 : summary.switch);
    setText($('stay-error'), fmtError(summary.stayError, 4));
    setText($('switch-error'), fmtError(summary.switchError, 4));

    renderDoors(summary.lastTrial);
  }

  function renderDoors(trial) {
    const signature = trial
      ? `${trial.index}:${trial.car}:${trial.pick}:${trial.host}:${trial.switchDoor}`
      : 'empty';
    if (signature === state.lastDoorSignature) return;
    const now = performance.now();
    if (state.playing && now - state.lastDoorAt < 120) return;
    state.lastDoorSignature = signature;
    state.lastDoorAt = now;

    if (trial) {
      setText(ui.trialResult, trial.stayWin ? '本局：坚持赢' : '本局：换门赢');
      ui.trialResult.className = trial.stayWin ? 'result-stay' : 'result-switch';
    } else {
      setText(ui.trialResult, '等待第一次模拟');
      ui.trialResult.className = '';
    }

    const doors = [0, 1, 2].map((door) => {
      const classes = ['door'];
      const tags = [];
      if (trial) {
        if (door === trial.pick) {
          classes.push('is-pick');
          tags.push('初选');
        }
        if (door === trial.host) {
          classes.push('is-open');
          tags.push('已打开');
        }
        if (door === trial.switchDoor) {
          classes.push('is-switch');
          tags.push('换门');
        }
        if (door === trial.car) classes.push('is-car');
        if ((trial.stayWin && door === trial.pick) || (trial.switchWin && door === trial.switchDoor)) {
          classes.push('is-win');
        }
      }
      const content = trial ? (door === trial.car ? '车' : '羊') : '?';
      const label = trial
        ? `${door + 1} 号门，${content}${tags.length ? '，' + tags.join('，') : ''}`
        : `${door + 1} 号门，未开始`;
      const tagsHtml = tags.map((tag) => `<span class="door-tag">${tag}</span>`).join('');
      return `<div class="${classes.join(' ')}" role="group" aria-label="${label}">
        <span class="door-number">DOOR ${door + 1}</span>
        <div class="door-body"><span class="door-content">${content}</span></div>
        <div class="door-tags">${tagsHtml}</div>
      </div>`;
    }).join('');

    ui.doors.innerHTML = doors;
  }

  function renderPi(summary) {
    setText(ui.piInline, summary.estimate == null ? '—' : summary.estimate.toFixed(5));
    setText($('inside-count'), fmtInt(summary.inside));
    setText($('outside-count'), fmtInt(summary.outside));
    setText($('hit-rate'), summary.hitRate == null ? '—' : summary.hitRate.toFixed(4));

    const now = performance.now();
    if (!state.playing || now - state.lastReceiptAt >= 120) {
      const last = summary.lastTrial;
      if (last) {
        setText(ui.piReceipt, `最近一点：${last.inside ? '圆内' : '圆外'}`);
        ui.piReceipt.className = 'pi-receipt ' + (last.inside ? 'inside' : 'outside');
      } else {
        setText(ui.piReceipt, '最近一点：—');
        ui.piReceipt.className = 'pi-receipt';
      }
      state.lastReceiptAt = now;
    }
    drawPi(summary);
  }

  function drawPi(summary) {
    if (state.mode !== 'pi') return;
    const canvas = ui.piCanvas;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    const size = Math.min(width, height);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    const pad = Math.max(18, size * 0.075);
    const plot = size - pad * 2;
    const originX = pad;
    const originY = pad + plot;

    context.lineWidth = 1;
    context.strokeStyle = 'rgba(52,60,56,0.075)';
    context.beginPath();
    for (let index = 0; index <= 10; index += 1) {
      const offset = (index / 10) * plot;
      context.moveTo(pad + offset, pad);
      context.lineTo(pad + offset, pad + plot);
      context.moveTo(pad, pad + offset);
      context.lineTo(pad + plot, pad + offset);
    }
    context.stroke();

    context.beginPath();
    context.moveTo(originX, originY);
    context.arc(originX, originY, plot, -Math.PI / 2, 0);
    context.closePath();
    context.fillStyle = 'rgba(47,111,115,0.055)';
    context.fill();

    const pointSize = Math.max(1.3, size * 0.0032);
    context.globalAlpha = 0.55;
    context.fillStyle = '#2F6F73';
    for (const point of summary.points) {
      if (!point.inside) continue;
      context.fillRect(
        pad + point.x * plot - pointSize / 2,
        pad + (1 - point.y) * plot - pointSize / 2,
        pointSize,
        pointSize
      );
    }
    context.fillStyle = '#B4642F';
    for (const point of summary.points) {
      if (point.inside) continue;
      context.fillRect(
        pad + point.x * plot - pointSize / 2,
        pad + (1 - point.y) * plot - pointSize / 2,
        pointSize,
        pointSize
      );
    }
    context.globalAlpha = 1;

    context.beginPath();
    context.arc(originX, originY, plot, -Math.PI / 2, 0);
    context.strokeStyle = '#2F6F73';
    context.lineWidth = 1.5;
    context.stroke();

    context.strokeStyle = 'rgba(52,60,56,0.34)';
    context.lineWidth = 1;
    context.strokeRect(pad, pad, plot, plot);

    if (summary.lastTrial) {
      const lastX = pad + summary.lastTrial.x * plot;
      const lastY = pad + (1 - summary.lastTrial.y) * plot;
      context.beginPath();
      context.arc(lastX, lastY, 4.2, 0, Math.PI * 2);
      context.fillStyle = '#FFFFFF';
      context.fill();
      context.strokeStyle = '#343C38';
      context.lineWidth = 1.4;
      context.stroke();
    }

    context.fillStyle = '#6B7066';
    context.font = '10px "JetBrains Mono", Consolas, monospace';
    context.textAlign = 'center';
    context.fillText('0', pad, pad + plot + 15);
    context.fillText('1', pad + plot, pad + plot + 15);
    context.textAlign = 'right';
    context.fillText('1', pad - 6, pad + 10);
    context.save();
    context.translate(pad - 13, pad + plot / 2);
    context.rotate(-Math.PI / 2);
    context.textAlign = 'center';
    context.fillText('y', 0, 0);
    context.restore();
    context.textAlign = 'center';
    context.fillText('x', pad + plot / 2, pad + plot + 30);
  }

  function renderError(summary) {
    const isMonty = summary.mode === 'monty';
    setText(ui.errorLabel, isMonty ? '最大累计误差' : '累计误差');
    setText(ui.errorFoot, isMonty ? '理论值：1/3 与 2/3' : '理论值：π = 3.14159265');
    ui.errorBreakdown.hidden = !isMonty;

    if (isMonty) {
      const main = summary.stayError == null ? null : Math.max(summary.stayError, summary.switchError);
      setText(ui.errorMain, fmtError(main, 4));
      setText(ui.errStay, fmtError(summary.stayError, 4));
      setText(ui.errSwitch, fmtError(summary.switchError, 4));
    } else {
      setText(ui.errorMain, fmtError(summary.error, 5));
    }
  }

  function renderTrend(summary) {
    const signature = `${state.mode}:${summary.history.length}:${summary.history.length ? summary.history[summary.history.length - 1].trials : 0}:${summary.trials}`;
    if (signature === state.lastChartSignature) return;
    const now = performance.now();
    if (state.playing && now - state.lastChartAt < 70) return;
    state.lastChartSignature = signature;
    state.lastChartAt = now;

    const isMonty = summary.mode === 'monty';
    const history = summary.history;
    const series = history.slice(-Model.WINDOW);
    if (summary.started && (!series.length || summary.trials > series[series.length - 1].trials)) {
      series.push(isMonty
        ? { trials: summary.trials, stay: summary.stay, switch: summary.switch }
        : { trials: summary.trials, estimate: summary.estimate });
      if (series.length > Model.WINDOW) series.shift();
    }

    setText(ui.windowNote, isMonty ? '每 10 局记录' : '每 100 点记录');
    setText(ui.recordCount, `${history.length} / ${Model.WINDOW} 条记录`);
    if (series.length) {
      const first = series[0].trials;
      const last = series[series.length - 1].trials;
      setText(ui.trendXLabel, first === last
        ? `第 ${fmtInt(first)} ${summary.unit}`
        : `第 ${fmtInt(first)}–${fmtInt(last)} ${summary.unit}`);
    } else {
      setText(ui.trendXLabel, '早 → 近');
    }

    document.querySelectorAll('[data-legend]').forEach((node) => {
      const key = node.dataset.legend;
      node.hidden = key === 'estimate' ? isMonty : !isMonty;
    });
    setText(ui.trendTitle, isMonty ? '坚持与换门的胜率收敛折线' : 'π 估计的收敛折线');
    setText(ui.trendDesc, isMonty
      ? `横轴为最近 ${Model.WINDOW} 条记录的顺序，纵轴为累计胜率；虚线为 1/3 与 2/3。`
      : `横轴为最近 ${Model.WINDOW} 条记录的顺序，纵轴为 π 的累计估计；虚线为 π。`);

    const x0 = 32;
    const x1 = 400;
    const y0 = 12;
    const y1 = 142;
    const domain = isMonty ? [0, 1] : [2.8, 3.5];
    const xDivisor = Math.max(1, series.length - 1);
    const xFor = (index) => (series.length <= 1 ? x0 : x0 + (index / xDivisor) * (x1 - x0));
    const yFor = (value) => y0 + (1 - clamp((value - domain[0]) / (domain[1] - domain[0]), 0, 1)) * (y1 - y0);

    const ticks = isMonty
      ? [[0, '0%'], [1 / 3, '33.3%'], [2 / 3, '66.7%'], [1, '100%']]
      : [[2.9, '2.9'], [3.1, '3.1'], [3.3, '3.3'], [3.5, '3.5']];

    let grid = '';
    ticks.forEach(([value, label]) => {
      const y = yFor(value);
      grid += `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="#E8E7E0"/>`;
      grid += `<text x="${x0 - 6}" y="${y + 3}" text-anchor="end" class="axis-text">${label}</text>`;
    });
    grid += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y1}" stroke="#C9CCC5"/>`;
    grid += `<line x1="${x0}" y1="${y1}" x2="${x1}" y2="${y1}" stroke="#C9CCC5"/>`;
    ui.trendGrid.innerHTML = grid;

    let labels = '';
    if (isMonty) {
      [[1 / 3, '1/3'], [2 / 3, '2/3']].forEach(([value, label]) => {
        const y = yFor(value);
        labels += `<line class="theory-line" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`;
        labels += `<text x="${x1 + 7}" y="${y + 3}" class="ref-text">${label}</text>`;
      });
    } else {
      const y = yFor(Math.PI);
      labels += `<line class="theory-line" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>`;
      labels += `<text x="${x1 + 7}" y="${y + 3}" class="ref-text">π</text>`;
    }
    ui.trendLabels.innerHTML = labels;

    if (!series.length) {
      const message = isMonty ? '等待第 10 局后记录' : '等待第 100 点后记录';
      ui.trendSeries.innerHTML = `<text x="${(x0 + x1) / 2}" y="82" text-anchor="middle" class="empty-text">${message}</text>`;
      return;
    }

    const lineFor = (accessor) => series
      .map((record, index) => `${index === 0 ? 'M' : 'L'}${xFor(index).toFixed(1)} ${yFor(accessor(record)).toFixed(1)}`)
      .join(' ');
    const dotsFor = (accessor, className) => series
      .map((record, index) => `<circle cx="${xFor(index).toFixed(1)}" cy="${yFor(accessor(record)).toFixed(1)}" r="1.5" class="dot ${className}"/>`)
      .join('');
    const endpointFor = (accessor, className) => {
      const index = series.length - 1;
      return `<circle cx="${xFor(index).toFixed(1)}" cy="${yFor(accessor(series[index])).toFixed(1)}" r="3.1" class="endpoint ${className}"/>`;
    };

    let drawing = '';
    if (isMonty) {
      drawing += `<path d="${lineFor((record) => record.stay)}" class="series-line stay"/>`;
      drawing += `<path d="${lineFor((record) => record.switch)}" class="series-line switch"/>`;
      drawing += dotsFor((record) => record.stay, 'stay');
      drawing += dotsFor((record) => record.switch, 'switch');
      drawing += endpointFor((record) => record.stay, 'stay');
      drawing += endpointFor((record) => record.switch, 'switch');
    } else {
      drawing += `<path d="${lineFor((record) => record.estimate)}" class="series-line estimate"/>`;
      drawing += dotsFor((record) => record.estimate, 'estimate');
      drawing += endpointFor((record) => record.estimate, 'estimate');
    }
    const lastIndex = series.length - 1;
    drawing += `<line x1="${xFor(lastIndex).toFixed(1)}" y1="${y0}" x2="${xFor(lastIndex).toFixed(1)}" y2="${y1}" class="now-line"/>`;
    ui.trendSeries.innerHTML = drawing;
  }

  function renderData(summary) {
    const isMonty = summary.mode === 'monty';
    setText($('data-samples'), `${fmtInt(summary.trials)} ${summary.unit}`);
    if (isMonty) {
      setText($('data-label'), '汽车在初选门后');
      setText($('data-extra'), `${fmtInt(summary.stayWins)} ${summary.unit}`);
      setText($('data-theory'), '1/3 · 2/3');
    } else {
      setText($('data-label'), '落在四分之一圆内');
      setText($('data-extra'), `${fmtInt(summary.inside)} 点`);
      setText($('data-theory'), 'π = 3.14159265');
    }
  }

  function captionFor(summary) {
    if (summary.complete) {
      if (summary.mode === 'monty') {
        const maximum = Math.max(summary.stayError, summary.switchError);
        return `${fmtInt(summary.target)} 局完成：坚持 ${fmtPct(summary.stay)}，换门 ${fmtPct(summary.switch)}；最大误差 ${fmtError(maximum, 4)}。`;
      }
      return `${fmtInt(summary.target)} 点完成：π 的估计 ${summary.estimate.toFixed(5)}，误差 ${fmtError(summary.error, 5)}。`;
    }
    if (state.playing) {
      return summary.mode === 'monty'
        ? '样本继续增加：两条胜率应向 1/3 与 2/3 靠近。'
        : '样本继续增加：圆内比例应向 π/4 靠近。';
    }
    if (summary.started) {
      return `已暂停在 ${fmtInt(summary.trials)} ${summary.unit}；继续采样会沿同一随机序列前进。`;
    }
    return summary.mode === 'monty'
      ? '选择「开始连续模拟」，让样本替概率说话。'
      : '选择「开始连续模拟」，向正方形投下第一批点。';
  }

  function startContinuous() {
    const run = runs[state.mode];
    if (!canAnimate || state.playing || run.complete) return;
    state.playing = true;
    state.lastFrame = 0;
    state.accumulator = 0;
    state.raf = requestAnimationFrame(tick);
    render();
  }

  function stopContinuous(rerender = true) {
    state.playing = false;
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    state.lastFrame = 0;
    state.accumulator = 0;
    if (rerender) render();
  }

  function tick(now) {
    if (!state.playing) return;
    const run = runs[state.mode];
    if (!state.lastFrame) state.lastFrame = now;
    const elapsed = Math.min(120, Math.max(0, now - state.lastFrame));
    state.lastFrame = now;
    state.accumulator += (elapsed / 1000) * state.rate * 60;
    const steps = Math.floor(state.accumulator);
    if (steps > 0) {
      state.accumulator -= steps;
      Model.advance(run, steps);
    }

    const finished = run.complete;
    if (finished) {
      state.playing = false;
      state.raf = 0;
      state.lastFrame = 0;
      state.accumulator = 0;
    }
    render();
    if (!finished) state.raf = requestAnimationFrame(tick);
  }

  function togglePlay() {
    if (state.playing) stopContinuous();
    else startContinuous();
  }

  function stepOnce() {
    if (state.playing) stopContinuous(false);
    const run = runs[state.mode];
    if (run.complete) return;
    Model.advance(run, 1);
    render();
  }

  function resetCurrent() {
    stopContinuous(false);
    runs[state.mode] = Model.createRun(state.mode, SEED);
    state.lastDoorSignature = '';
    state.lastDoorAt = 0;
    state.lastChartSignature = '';
    state.lastChartAt = 0;
    state.lastReceiptAt = 0;
    render();
  }

  function setMode(mode) {
    if (!Model.MODES[mode] || mode === state.mode) return;
    stopContinuous(false);
    state.mode = mode;
    state.lastDoorSignature = '';
    state.lastDoorAt = 0;
    state.lastChartSignature = '';
    state.lastChartAt = 0;
    state.lastReceiptAt = 0;
    syncModeButtons();
    writeHash();
    render();
    if (mode === 'pi') {
      if (canAnimate) {
        requestAnimationFrame(() => {
          if (state.mode === 'pi') drawPi(Model.summary(runs.pi));
        });
      } else {
        drawPi(Model.summary(runs.pi));
      }
    }
  }

  function setRate(rate) {
    if (rate !== 10 && rate !== 100) return;
    state.rate = rate;
    state.lastFrame = 0;
    state.accumulator = 0;
    syncRateButtons();
    writeHash();
    render();
  }

  ui.step.addEventListener('click', stepOnce);
  ui.toggle.addEventListener('click', togglePlay);
  ui.reset.addEventListener('click', resetCurrent);
  document.querySelectorAll('.mode-card').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });
  document.querySelectorAll('[data-rate]').forEach((button) => {
    button.addEventListener('click', () => setRate(Number(button.dataset.rate)));
  });
  ui.reduced.addEventListener('change', () => {
    state.reducedTouched = true;
    state.reduced = ui.reduced.checked;
    syncReduced();
  });

  if (motionQuery && motionQuery.addEventListener) {
    motionQuery.addEventListener('change', (event) => {
      if (state.reducedTouched) return;
      state.reduced = event.matches;
      syncReduced();
    });
  }

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      if (state.mode === 'pi') drawPi(Model.summary(runs.pi));
    });
    observer.observe(ui.piCanvasWrap);
  } else {
    window.addEventListener('resize', () => {
      if (state.mode === 'pi') drawPi(Model.summary(runs.pi));
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.playing) stopContinuous();
  });

  window.addEventListener('beforeunload', () => {
    if (state.raf) cancelAnimationFrame(state.raf);
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest('input, select, textarea, button, a, summary, [contenteditable]')) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlay();
    } else if (event.code === 'ArrowRight') {
      event.preventDefault();
      stepOnce();
    } else if (event.code === 'Home') {
      event.preventDefault();
      resetCurrent();
    }
  });

  syncModeButtons();
  syncRateButtons();
  syncReduced();
  writeHash();
  render();
})();
