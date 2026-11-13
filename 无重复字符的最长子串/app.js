(function () {
  'use strict';

  const M = window.SubstringModel;
  const C = window.SubstringChoreo;
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const STEP_SECONDS = 2.4;
  const REDUCED_SECONDS = 1.6;
  const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const linked = new URLSearchParams(location.hash.replace(/^#/, ''));
  const linkedText = linked.has('s') ? M.parseInput(linked.get('s')) : { text: M.PRESETS.abcabcbb, error: '' };
  const speeds = [0.5, 1, 1.5, 2];
  const state = {
    text: linkedText.error ? M.PRESETS.abcabcbb : linkedText.text,
    speed: speeds.includes(Number(linked.get('speed'))) ? Number(linked.get('speed')) : 1,
    reduced: linked.has('reduced') ? linked.get('reduced') === '1' : systemMotion.matches,
    trace: null,
    t: 0,
    playing: false,
    stopAt: null
  };
  let timeline = null;
  let lastLinkWrite = 0;
  let motionOverride = linked.has('reduced');
  const clock = { t: 0 };
  let view = {};

  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (parent) parent.appendChild(node);
    return node;
  }
  function paint(node, values) {
    Object.entries(values).forEach(([key, value]) => {
      const next = String(value);
      if (node.getAttribute(key) !== next) node.setAttribute(key, next);
    });
  }
  function setText(node, value) {
    const next = String(value);
    if (node.textContent !== next) node.textContent = next;
  }
  function fade(node, item) {
    setText(node, item.text);
    const alpha = String(item.alpha);
    if (node.style.opacity !== alpha) node.style.opacity = alpha;
  }
  function paintFormula(node, item, lineNo) {
    const alpha = String(item.alpha);
    if (node.style.opacity !== alpha) node.style.opacity = alpha;
    const line = String(lineNo);
    if (node.dataset.line !== line) node.dataset.line = line;
    if (node.dataset.raw === item.text) return;
    node.dataset.raw = item.text;
    const cut = item.text.lastIndexOf(' = ');
    node.replaceChildren();
    if (cut < 0) {
      node.append(document.createTextNode(item.text));
      return;
    }
    node.append(document.createTextNode(item.text.slice(0, cut + 3)));
    const result = document.createElement('b');
    result.textContent = item.text.slice(cut + 3);
    node.append(result);
  }
  function presetKey(text) {
    return Object.keys(M.PRESETS).find((key) => M.PRESETS[key] === text) || 'custom';
  }
  function saveLink(force = false) {
    const now = performance.now();
    if (!force && now - lastLinkWrite < 300) return;
    lastLinkWrite = now;
    const params = new URLSearchParams({
      s: state.text, t: state.t.toFixed(3), speed: String(state.speed), reduced: state.reduced ? '1' : '0'
    });
    try { history.replaceState(null, '', '#' + params.toString()); } catch { /* file:// 可能拒绝写入历史。 */ }
  }
  function cursor() {
    if (state.t === 0) return 0;
    return Math.ceil(state.t - 1e-9);
  }
  function updateButtons() {
    const empty = state.trace.duration === 0;
    const ended = state.t >= state.trace.duration && !empty;
    setText($('play-symbol'), state.playing ? 'Ⅱ' : ended ? '↺' : '▶');
    setText($('play-label'), state.playing ? '暂停' : ended ? '重播' : '播放');
    $('btn-play').dataset.running = state.playing ? 'true' : 'false';
    $('btn-play').disabled = !window.gsap || empty;
    $('btn-play').title = !window.gsap ? '动画引擎未加载' : empty ? '空串没有步骤' : '播放或暂停（空格）';
    $('engine-notice').hidden = !!window.gsap;
    $('status-dot').classList.toggle('running', state.playing);
    $('btn-prev').disabled = state.t <= 0;
    $('btn-next').disabled = state.t >= state.trace.duration;
    $('btn-jump').disabled = nextLeftMove() < 0;
  }
  function pause() {
    if (timeline) timeline.pause();
    state.playing = false;
    state.stopAt = null;
    updateButtons();
    saveLink(true);
  }
  function render() {
    const frame = C.sample(state.trace, state.t, state.reduced);
    const box = frame.window;
    paint(view.window, {
      x: box.x, y: box.y, width: Math.max(box.w, 0), height: box.h, rx: 12,
      fill: '#2563EB', 'fill-opacity': 0.1 * box.alpha, stroke: '#2563EB',
      'stroke-opacity': 0.9 * box.alpha, 'stroke-width': 1.6
    });
    paint(view.outline, {
      x: box.x, y: box.y, width: Math.max(box.w, 0), height: box.h, rx: 12,
      fill: 'none', stroke: '#2563EB', 'stroke-width': 1.6,
      opacity: frame.outline.alpha, pathLength: 1, 'stroke-dasharray': 1,
      'stroke-dashoffset': frame.outline.offset
    });
    paint(view.mark, {
      x: frame.bestMark.x, y: C.LAYOUT.cellY + 68,
      width: Math.max(frame.bestMark.w, 0), height: 3, rx: 1.5,
      fill: '#2D7D62', opacity: frame.bestMark.alpha
    });
    frame.cells.forEach((cell, index) => {
      const node = view.cells[index];
      const amount = Math.max(cell.cover, cell.current);
      paint(node.rect, {
        fill: C.mix('#F4F3EC', '#FFFFFF', cell.cover),
        stroke: C.mix('#D5D2C8', '#2563EB', amount),
        'stroke-width': 1.2 + amount
      });
      paint(node.char, { fill: C.mix('#5D655F', '#343C38', amount) });
    });
    const leftHot = frame.nums.left.hot || 0;
    paint(view.leftLabel, { x: box.x - 10, y: box.y - 12, opacity: box.alpha });
    view.leftLabel.style.fill = C.mix('#5D655F', '#1D4ED8', leftHot);
    view.leftLabel.style.fontSize = `${14 + leftHot * 6}px`;
    view.leftLabel.style.fontWeight = leftHot > 0.45 ? '700' : '650';
    paint(view.rightLabel, { x: box.x + box.w + 8, y: box.y - 10, opacity: box.alpha });
    if (frame.link.outside) view.link.removeAttribute('pathLength');
    else view.link.setAttribute('pathLength', '1');
    paint(view.link, {
      d: frame.link.d || 'M0 0', fill: 'none',
      stroke: frame.link.outside ? '#BF8C32' : '#2563EB',
      'stroke-width': 1.6,
      'stroke-dasharray': frame.link.outside ? '5 4' : '1',
      'stroke-dashoffset': frame.link.outside ? 0 : frame.link.offset,
      opacity: frame.link.alpha,
      'stroke-linecap': 'round'
    });
    paint(view.focus, {
      x: frame.focus.x, y: frame.focus.y, width: frame.focus.w, height: frame.focus.h, rx: 12,
      fill: 'none', stroke: '#2563EB', 'stroke-width': 2, opacity: frame.focus.alpha
    });
    const tagOn = frame.tag.alpha > 0;
    paint(view.tag, {
      transform: `translate(${frame.tag.x} ${frame.tag.y})`,
      opacity: frame.tag.alpha, visibility: tagOn ? 'visible' : 'hidden'
    });
    paint(view.tagBar, { fill: frame.tag.tone === 'warn' ? '#BF8C32' : frame.tag.tone === 'note' ? '#2563EB' : '#8A9186' });
    paint(view.tagPlate, { fill: frame.tag.tone === 'warn' ? '#FBF6EA' : frame.tag.tone === 'note' ? '#F4F7FD' : '#F7F6F1' });
    setText(view.tagText, frame.tag.text);
    frame.lasts.forEach((item, index) => {
      const node = view.lasts[index];
      paint(node.group, { opacity: item.alpha });
      paint(node.rect, { fill: item.hot ? '#EEF3FC' : '#FFFFFF', stroke: item.hot ? '#2563EB' : '#E5E4DC' });
      paint(node.index, { transform: `scale(1 ${item.sy})` });
      setText(node.index, item.text);
    });
    paint(view.emptyLast, { opacity: frame.emptyLast.alpha });
    paintFormula($('formula'), frame.formula, frame.line.line);
    fade($('phase-name'), frame.phase);
    fade($('narration'), frame.caption);
    fade($('num-left'), frame.nums.left);
    const meter = $('meter-left');
    meter.style.setProperty('--hot', leftHot.toFixed(3));
    meter.classList.toggle('is-hot', leftHot > 0.35);
    const from = $('left-from');
    const showFrom = leftHot > 0.35 && frame.nums.left.from !== frame.nums.left.text;
    setText(from, showFrom ? `${frame.nums.left.from} →` : '');
    from.hidden = !showFrom;
    fade($('num-right'), frame.nums.right);
    fade($('num-len'), frame.nums.len);
    fade($('num-best'), frame.nums.best);
    fade($('best-slice'), frame.bestSlice);
    document.querySelectorAll('#code-lines li').forEach((line) => {
      const on = Number(line.dataset.line) === frame.line.line;
      const active = on && frame.line.alpha > 0.2;
      line.classList.toggle('is-active', active);
      line.setAttribute('aria-current', active ? 'step' : 'false');
      line.style.setProperty('--mark', String(on ? frame.line.alpha : 0));
    });
    const place = cursor();
    setText($('step-counter'), String(place).padStart(2, '0'));
    setText($('time-label'), state.reduced ? `${place} / ${state.trace.duration}` : `${state.t.toFixed(1)} / ${state.trace.duration}`);
    if (document.activeElement !== $('progress')) $('progress').value = String(state.t);
    updateButtons();
  }
  function seek(t) {
    pause();
    const target = Math.max(0, Math.min(Number(t) || 0, state.trace.duration));
    clock.t = target;
    const seconds = state.reduced ? REDUCED_SECONDS : STEP_SECONDS;
    if (timeline) timeline.time(target * seconds, true);
    state.t = target;
    render();
    saveLink(true);
  }
  function makeTimeline() {
    if (timeline) timeline.kill();
    timeline = null;
    if (!window.gsap || state.trace.duration === 0) return;
    const seconds = state.reduced ? REDUCED_SECONDS : STEP_SECONDS;
    timeline = gsap.timeline({
      paused: true,
      onUpdate() {
        let t = clock.t;
        if (state.stopAt !== null && t >= state.stopAt - 1e-4) {
          t = state.stopAt;
          timeline.pause();
          timeline.time(t * seconds, true);
          clock.t = t;
          state.playing = false;
          state.stopAt = null;
        }
        state.t = Math.min(Math.max(t, 0), state.trace.duration);
        render();
        saveLink();
        if (!state.playing) saveLink(true);
      },
      onComplete() {
        state.t = state.trace.duration;
        clock.t = state.t;
        state.playing = false;
        state.stopAt = null;
        render();
        saveLink(true);
      }
    });
    timeline.fromTo(clock, { t: 0 }, {
      t: state.trace.duration, duration: state.trace.duration * seconds,
      ease: 'none', immediateRender: false
    });
    timeline.timeScale(state.speed);
    timeline.time(state.t * seconds, true);
    clock.t = state.t;
  }
  function play(stopAt = null) {
    if (!timeline) return;
    if (state.t >= state.trace.duration) seek(0);
    state.stopAt = stopAt;
    state.playing = true;
    timeline.play();
    updateButtons();
  }
  function togglePlay() {
    if (state.playing) pause();
    else play();
  }
  function step(direction) {
    const target = direction > 0 ? Math.floor(state.t + 1e-6) + 1 : Math.ceil(state.t - 1e-6) - 1;
    if (direction > 0 && !state.reduced && timeline && target <= state.trace.duration) {
      pause();
      play(target);
    } else seek(Math.max(0, Math.min(target, state.trace.duration)));
  }
  function nextLeftMove() {
    return state.trace.events.findIndex((event, index) => index + 1 > state.t + 1e-6 && event.kind === 'move' && event.after.left > event.before.left);
  }
  function buildStage() {
    ['window-layer', 'mark-layer', 'cell-layer', 'link-layer', 'focus-layer', 'tag-layer', 'last-layer'].forEach((id) => $(id).replaceChildren());
    const svg = $('stage-svg');
    paint(svg, { viewBox: `0 0 ${C.LAYOUT.width} ${C.LAYOUT.height}` });
    view = { cells: [], lasts: [] };
    view.window = el('rect', {}, $('window-layer'));
    view.outline = el('rect', {}, $('window-layer'));
    view.mark = el('rect', {}, $('mark-layer'));
    const placed = C.frame(state.trace, state.trace.initial);
    placed.cells.forEach((cell, index) => {
      const group = el('g', { transform: `translate(${cell.x} ${C.LAYOUT.cellY})` }, $('cell-layer'));
      const rect = el('rect', { x: -26, y: -28, width: 52, height: 56, rx: 10 }, group);
      const char = el('text', { class: 'cell-char', y: -2 }, group);
      char.textContent = M.glyph(cell.ch);
      const indexText = el('text', { class: 'cell-index', y: 46 }, group);
      indexText.textContent = String(index);
      view.cells.push({ rect, char });
    });
    view.leftLabel = el('text', { class: 'edge-label edge-left' }, $('cell-layer'));
    view.leftLabel.textContent = 'left';
    view.rightLabel = el('text', { class: 'edge-label edge-right' }, $('cell-layer'));
    view.rightLabel.textContent = 'right';
    view.link = el('path', {}, $('link-layer'));
    view.focus = el('rect', {}, $('focus-layer'));
    view.tag = el('g', {}, $('tag-layer'));
    view.tagPlate = el('rect', { x: -42, y: -14, width: 84, height: 28, rx: 6, stroke: '#E5E4DC' }, view.tag);
    view.tagBar = el('rect', { x: -42, y: -14, width: 3, height: 28 }, view.tag);
    view.tagText = el('text', { class: 'tag-text' }, view.tag);
    const lastName = el('text', { class: 'last-name', x: 28, y: C.LAYOUT.lastY }, $('last-layer'));
    lastName.textContent = 'last';
    state.trace.alphabet.forEach((ch) => {
      const group = el('g', {}, $('last-layer'));
      const rect = el('rect', { x: -29, y: -22, width: 58, height: 44, rx: 8, 'stroke-width': 1.2 }, group);
      const char = el('text', { class: 'last-char', y: -6 }, group);
      char.textContent = M.glyph(ch);
      const index = el('text', { class: 'last-index', y: 12 }, group);
      view.lasts.push({ group, rect, index });
    });
    view.emptyLast = el('text', { class: 'last-empty', x: C.LAYOUT.width / 2, y: C.LAYOUT.lastY }, $('last-layer'));
    view.emptyLast.textContent = '尚未记下字符';
    frameLastPositions();
  }
  function frameLastPositions() {
    const sample = C.frame(state.trace, state.trace.initial);
    sample.lasts.forEach((item, index) => {
      paint(view.lasts[index].group, { transform: `translate(${item.x} ${C.LAYOUT.lastY})` });
    });
  }

  function load(text, keep = state.t) {
    if (timeline) timeline.kill();
    timeline = null;
    state.playing = false;
    state.stopAt = null;
    state.text = text;
    state.trace = M.buildTrace(text);
    state.t = Math.max(0, Math.min(keep, state.trace.duration));
    $('input-string').value = text;
    $('preset-select').value = presetKey(text);
    $('input-string').removeAttribute('aria-invalid');
    setText($('input-error'), '');
    $('progress').max = String(state.trace.duration);
    $('reduce-motion').checked = state.reduced;
    $('speed-select').value = String(state.speed);
    document.body.dataset.reduced = state.reduced ? '1' : '0';
    setText($('step-total'), String(state.trace.duration).padStart(2, '0'));
    buildStage();
    makeTimeline();
    render();
    saveLink(true);
  }

  $('btn-play').addEventListener('click', togglePlay);
  $('btn-reset').addEventListener('click', () => seek(0));
  $('btn-prev').addEventListener('click', () => step(-1));
  $('btn-next').addEventListener('click', () => step(1));
  $('btn-jump').addEventListener('click', () => {
    const index = nextLeftMove();
    if (index >= 0) seek(index + 1);
  });
  $('progress').addEventListener('input', (event) => seek(event.target.value));
  $('speed-select').addEventListener('change', (event) => {
    state.speed = Number(event.target.value);
    if (timeline) timeline.timeScale(state.speed);
    saveLink(true);
  });
  function changeMotion(reduced) {
    const playing = state.playing;
    const stopAt = state.stopAt;
    if (timeline) timeline.pause();
    state.reduced = reduced;
    document.body.dataset.reduced = reduced ? '1' : '0';
    $('reduce-motion').checked = reduced;
    makeTimeline();
    render();
    if (playing) play(stopAt);
    else saveLink(true);
  }
  $('reduce-motion').addEventListener('change', (event) => {
    motionOverride = true;
    changeMotion(event.target.checked);
  });
  systemMotion.addEventListener('change', (event) => {
    if (!motionOverride) changeMotion(event.matches);
  });
  $('preset-select').addEventListener('change', (event) => {
    if (event.target.value === 'custom') {
      $('input-string').focus();
      $('input-string').select();
      return;
    }
    load(M.PRESETS[event.target.value], state.t);
  });
  $('data-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = M.parseInput($('input-string').value);
    if (parsed.error) {
      setText($('input-error'), parsed.error);
      $('input-string').setAttribute('aria-invalid', 'true');
      $('input-string').focus();
      return;
    }
    load(parsed.text, state.t);
  });
  document.addEventListener('keydown', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest('input, select, textarea, button, a')) return;
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
    if (event.code === 'ArrowRight') { event.preventDefault(); step(1); }
    if (event.code === 'ArrowLeft') { event.preventDefault(); step(-1); }
    if (event.code === 'Home') { event.preventDefault(); seek(0); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', () => { if (timeline) timeline.kill(); });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { makeTimeline(); render(); }
  });

  const initialTime = Number(linked.get('t'));
  load(state.text, Number.isFinite(initialTime) ? initialTime : 0);
})();
