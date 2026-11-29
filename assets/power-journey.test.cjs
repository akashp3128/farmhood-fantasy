const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const model = require('./power-journey-model.js');

const script = fs.readFileSync(require.resolve('./power-journey.js'), 'utf8');
const names = ['martinch94', 'pgorny', 'jwislek_20', 'Blumbo', 'vpitello34', 'akaaashh', 'maco71', 'Siccboi', 'cuch', 'Archibaldo', 'sidjunlee', 'turi70'];
const colors = ['#963a47', '#32638b', '#2f6b4f', '#75509a', '#8d511c', '#236d71', '#7e474e', '#535da6', '#556e28', '#9d425d', '#43685d', '#625681'];

// A small native-DOM stand-in keeps interaction and SVG tests dependency-free.
class Element {
  constructor(tag, document) {
    Object.assign(this, {tagName: tag.toUpperCase(), ownerDocument: document, children: [], dataset: {}, attributes: {}, listeners: {}, style: {}, _text: '', value: ''});
  }
  set textContent(value) { this.children.forEach(child => { child.parentNode = null; }); this.children = []; this._text = String(value); }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; return child; }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'class') this.className = String(value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = String(value);
  }
  getAttribute(name) {
    if (name.startsWith('data-')) return this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] ?? null;
    return this.attributes[name] ?? null;
  }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  removeEventListener(type, listener) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== listener); }
  emit(type) { (this.listeners[type] || []).forEach(listener => listener({target: this, preventDefault() {}})); }
  click() { if (!this.disabled) this.emit('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  matches(selector) {
    const match = selector.match(/^([a-z][\w-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
    if (!match) throw Error('Unsupported rank journey test selector: ' + selector);
    return (!match[1] || this.tagName === match[1].toUpperCase()) &&
      (!match[2] || match[2].slice(1).split('.').every(name => (this.className || '').split(/\s+/).includes(name))) &&
      (!match[3] || (match[4] == null ? this.getAttribute(match[3]) != null : this.getAttribute(match[3]) === match[4]));
  }
  querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function fixture() {
  const rows = names.map((name, index) => ({name, rank: index + 1}));
  const ranking = {rows, scoredWeeks: 6, provisional: true, trendLabels: ['Pre', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6 Live'],
    trend: Object.fromEntries(rows.map(row => [row.name, Array(7).fill(row.rank)]))};
  ranking.trend[rows[4].name][5] = 8;
  ranking.trend[rows[7].name][5] = 5;
  return ranking;
}

function harness(options = {}) {
  const document = {activeElement: null};
  document.createElement = tag => new Element(tag, document);
  document.createElementNS = (ns, tag) => { assert.equal(ns, 'http://www.w3.org/2000/svg'); return new Element(tag, document); };
  const host = document.createElement('div');
  let width = options.width || 960;
  host.getBoundingClientRect = () => ({width});
  const resizeListeners = new Set();
  const observers = [];
  const calls = {fetch: 0, intervals: 0};
  const window = {document, innerWidth: width, FarmhoodPowerJourneyModel: model,
    addEventListener(type, listener) { assert.equal(type, 'resize'); resizeListeners.add(listener); },
    removeEventListener(type, listener) { assert.equal(type, 'resize'); resizeListeners.delete(listener); }};
  if (options.observer !== false) window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(node) { this.host = node; }
    disconnect() { this.disconnected = true; }
  };
  const context = {window, document, Intl, Date,
    fetch() { calls.fetch++; throw Error('Rank journey cannot fetch'); },
    setInterval() { calls.intervals++; throw Error('Rank journey cannot start polling'); }};
  vm.runInNewContext(script, context, {filename: 'power-journey.js'});
  const state = options.state || {focus: undefined, range: null, rangeTouched: false};
  let ranking = options.ranking || fixture();
  let controller;
  function mount(nextRanking = ranking) {
    ranking = nextRanking;
    controller = window.FarmhoodPowerJourney.mount(host, {ranking, state, colorFor: name => colors[names.indexOf(name)] || '#32638b'});
    return controller;
  }
  mount();
  return {window, document, host, calls, state, observers, resizeListeners, mount, ranking,
    controller: () => controller,
    resize(nextWidth) { width = nextWidth; window.innerWidth = width; observers.forEach(observer => observer.callback()); resizeListeners.forEach(listener => listener()); }};
}

const find = (host, selector, name) => host.querySelectorAll(selector).find(node => node.dataset.manager === name);
const dimensions = host => host.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);

test('native SVG and manager selector include all twelve managers with direct labels and no extra data requests', () => {
  const h = harness();
  assert.equal(h.state.range, 'season');
  assert.equal(h.state.focus, names[4]);
  const select = h.host.querySelector('select');
  assert.deepEqual(select.children.map(option => option.value), ['', ...names]);
  assert.equal(select.children[0].textContent, 'All managers');
  assert.equal(select.dataset.liveFocusKey, 'journey-manager');
  assert.equal(h.host.querySelector('.power-journey-heading').children[0].tagName, 'H2');
  assert.equal(h.host.querySelector('.power-journey-heading').children[1].textContent, 'Choose a manager or tap a line to follow their season.');
  assert.ok(h.host.querySelector('.power-journey').children.indexOf(h.host.querySelector('.power-journey-movers')) < h.host.querySelector('.power-journey').children.indexOf(h.host.querySelector('.power-journey-controls')));
  assert.equal(h.host.querySelectorAll('.power-journey-path').length, 12);
  assert.equal(h.host.querySelectorAll('.power-journey-end-label').length, 12);
  assert.equal(h.host.querySelectorAll('.power-journey-endpoint').length, 12);
  assert.deepEqual(h.host.querySelectorAll('.power-journey-end-label').map(node => node.textContent), names.map((name, index) => '#' + (index + 1) + ' ' + name));
  assert.equal(h.host.querySelector('svg').getAttribute('role'), 'img');
  assert.match(h.host.querySelector('svg').getAttribute('aria-label'), /Rank 1 is highest/);
  assert.equal(h.host.querySelector('svg').getAttribute('aria-hidden'), null);
  for (const tag of ['line', 'text', 'tspan', 'path', 'circle']) {
    h.host.querySelector('svg').querySelectorAll(tag).forEach(mark => assert.equal(mark.getAttribute('aria-hidden'), 'true'));
  }
  assert.equal(h.host.querySelector('svg').querySelector('title').getAttribute('aria-hidden'), null);
  assert.equal(h.host.querySelector('svg').querySelector('desc').getAttribute('aria-hidden'), null);
  assert.equal(h.host.querySelectorAll('tbody').length, 1);
  assert.equal(h.host.querySelector('tbody').children.length, 12);
  assert.match(h.host.querySelector('.power-journey-caption').textContent, /recalculated with the current model and inputs/);
  assert.match(h.host.querySelector('.power-journey-caption').textContent, /not frozen, published/);
  assert.match(h.host.querySelector('.power-journey-status').textContent, /vpitello34 is #5, up 3 places/);
  assert.equal(h.host.querySelector('.power-journey-status').getAttribute('aria-live'), 'polite');
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.intervals, 0);
});

test('path and endpoint taps, native keyboard selection and range controls retain the same control nodes', () => {
  const h = harness(), select = h.host.querySelector('select');
  const recent = h.host.querySelectorAll('button')[0], season = h.host.querySelectorAll('button')[1];
  assert.equal(recent.textContent, 'Last 5 checkpoints');
  assert.match(recent.getAttribute('title'), /including preseason or Live/);
  select.focus();
  find(h.host, '.power-journey-hit', names[10]).click();
  assert.equal(h.state.focus, names[10]);
  assert.equal(select.value, names[10]);
  assert.equal(h.document.activeElement, select);
  assert.equal(h.host.querySelector('select'), select);
  assert.equal(find(h.host, '.power-journey-path', names[10]).getAttribute('stroke-width'), '3.2');
  assert.equal(find(h.host, '.power-journey-path', names[10]).getAttribute('stroke-opacity'), '1');
  assert.equal(find(h.host, '.power-journey-point', names[10]).getAttribute('fill-opacity'), '1');
  assert.equal(find(h.host, '.power-journey-path', names[0]).getAttribute('stroke-opacity'), '0.16');
  assert.equal(find(h.host, '.power-journey-end-label', names[0]).getAttribute('fill'), 'var(--text, #252b25)');
  assert.equal(find(h.host, '.power-journey-path', names[10]).getAttribute('stroke'), colors[10]);
  select.value = ''; select.emit('change');
  assert.equal(h.state.focus, null);
  h.host.querySelectorAll('.power-journey-path').forEach(path => assert.equal(path.getAttribute('stroke-opacity'), '1'));
  h.host.querySelectorAll('.power-journey-point').forEach(point => assert.equal(point.getAttribute('fill-opacity'), '1'));
  select.value = names[3]; select.emit('change');
  assert.equal(h.state.focus, names[3]);
  recent.focus(); recent.click();
  assert.equal(h.state.range, 'recent');
  assert.equal(h.state.rangeTouched, true);
  assert.equal(h.host.querySelectorAll('button')[0], recent);
  assert.equal(h.document.activeElement, recent);
  assert.equal(recent.getAttribute('aria-pressed'), 'true');
  assert.equal(season.getAttribute('aria-pressed'), 'false');
  assert.equal(h.host.querySelector('thead').children[0].children.length, 6);
  assert.equal(recent.dataset.liveFocusKey, 'journey-recent');
  assert.equal(season.dataset.liveFocusKey, 'journey-season');
  find(h.host, '.power-journey-endpoint', names[6]).click();
  assert.equal(h.state.focus, names[6]);
  find(h.host, '.power-journey-end-label', names[8]).click();
  assert.equal(h.state.focus, names[8]);
  season.click();
  assert.equal(h.host.querySelector('thead').children[0].children.length, 8);
});

test('rank paths use straight segments, never bridge gaps, and dash only an explicit final Live checkpoint', () => {
  const ranking = fixture();
  ranking.trend[names[0]] = [1, 2, null, 4, 5, 6, 7];
  const h = harness({ranking});
  const solid = find(h.host, '.power-journey-path', names[0]).getAttribute('d');
  assert.equal((solid.match(/M/g) || []).length, 3);
  assert.equal((solid.match(/L/g) || []).length, 3);
  assert.doesNotMatch(solid, /[CQST]/);
  const live = find(h.host, '.power-journey-live-path', names[0]);
  assert.match(live.getAttribute('d'), /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
  assert.equal(live.getAttribute('stroke-dasharray'), '5 5');
  assert.equal(h.host.querySelectorAll('.power-journey-live-path').length, 12);
  assert.equal(find(h.host, '.power-journey-endpoint', names[0]).dataset.live, 'true');
  assert.equal(find(h.host, '.power-journey-endpoint', names[0]).getAttribute('fill'), 'var(--surface, #fff)');
  assert.equal(h.host.querySelector('.power-journey-live').textContent, 'Live · provisional');
  assert.match(h.host.querySelector('thead').textContent, /Week 6 Live/);
  assert.match(h.host.querySelector('.power-journey-status').textContent, /Week 5 final → Week 6 Live/);
  for (const provisional of [false, true]) {
    const final = fixture();
    final.provisional = provisional;
    final.trendLabels[6] = 'W6';
    const finalHarness = harness({ranking: final});
    assert.equal(finalHarness.host.querySelectorAll('.power-journey-live-path').length, 0);
    assert.equal(finalHarness.host.querySelector('.power-journey-live'), null);
    assert.equal(find(finalHarness.host, '.power-journey-endpoint', names[0]).dataset.live, 'false');
  }
  const explicitLive = fixture(); explicitLive.provisional = false;
  const explicitLiveHarness = harness({ranking: explicitLive});
  assert.equal(explicitLiveHarness.host.querySelectorAll('.power-journey-live-path').length, 12);
  assert.equal(find(explicitLiveHarness.host, '.power-journey-endpoint', names[0]).dataset.live, 'true');
});

test('phone defaults to recent, full season can scroll, and a deliberate range survives resizing', () => {
  const h = harness({width: 390});
  assert.equal(h.state.range, 'recent');
  assert.equal(dimensions(h.host)[2], 388);
  assert.equal(h.host.querySelector('thead').children[0].children.length, 6);
  h.host.querySelectorAll('button')[1].click();
  assert.equal(h.state.range, 'season');
  assert.equal(dimensions(h.host)[2], 680);
  h.resize(900);
  assert.equal(h.state.range, 'season');
  assert.equal(dimensions(h.host)[2], 898);
  h.resize(360);
  assert.equal(h.state.range, 'season');
  assert.equal(dimensions(h.host)[2], 680);
  assert.equal(h.state.focus, names[4]);
  const automatic = harness({width: 900});
  automatic.resize(390);
  assert.equal(automatic.state.range, 'recent');
  automatic.resize(900);
  assert.equal(automatic.state.range, 'season');
});

test('shared selection and range state survive a remount, including explicit All managers', () => {
  const h = harness();
  const select = h.host.querySelector('select');
  select.value = names[9]; select.emit('change');
  h.host.querySelectorAll('button')[0].click();
  h.controller().dispose();
  const reordered = fixture(); reordered.rows.reverse();
  h.mount(reordered);
  assert.equal(h.state.focus, names[9]);
  assert.equal(h.host.querySelector('select').value, names[9]);
  assert.equal(h.state.range, 'recent');
  h.host.querySelector('select').value = '';
  h.host.querySelector('select').emit('change');
  h.controller().dispose();
  h.mount();
  assert.equal(h.state.focus, null);
  assert.equal(h.host.querySelector('select').value, '');
});

test('dispose disconnects the only resize observer and prevents detached controls or resize from redrawing', () => {
  const h = harness(), observer = h.observers[0], select = h.host.querySelector('select');
  assert.equal(h.observers.length, 1);
  assert.equal(observer.host, h.host);
  const svg = h.host.querySelector('svg'), focus = h.state.focus;
  h.controller().dispose(); h.controller().dispose();
  assert.equal(observer.disconnected, true);
  h.resize(390);
  select.value = names[1]; select.emit('change');
  assert.equal(h.host.querySelector('svg'), svg);
  assert.equal(h.state.focus, focus);
  assert.equal((select.listeners.change || []).length, 0);
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.intervals, 0);
});

test('window resize fallback has one removable listener and no polling', () => {
  const h = harness({observer: false});
  assert.equal(h.resizeListeners.size, 1);
  h.resize(390);
  assert.equal(h.state.range, 'recent');
  h.controller().dispose();
  assert.equal(h.resizeListeners.size, 0);
  assert.equal(h.calls.fetch, 0);
  assert.equal(h.calls.intervals, 0);
});

test('movers retain every tie, do not invent positive movement, and explain empty or preseason-only histories', () => {
  const ranking = fixture();
  ranking.trend[names[5]][5] = 9;
  ranking.trend[names[8]][5] = 6;
  const h = harness({ranking});
  const movers = h.host.querySelector('.power-journey-movers');
  assert.match(movers.textContent, /Biggest climbers/);
  assert.match(movers.textContent, /vpitello34 ↑3/);
  assert.match(movers.textContent, /akaaashh ↑3/);
  assert.match(movers.textContent, /Siccboi ↓3/);
  assert.match(movers.textContent, /cuch ↓3/);
  const unchanged = fixture();
  unchanged.rows.forEach(row => { unchanged.trend[row.name] = Array(7).fill(row.rank); });
  const unchangedHarness = harness({ranking: unchanged});
  assert.match(unchangedHarness.host.querySelector('.power-journey-movers').textContent, /No climbers/);
  assert.match(unchangedHarness.host.querySelector('.power-journey-movers').textContent, /No drops/);
  for (const trendLabels of [[], ['Pre']]) {
    const empty = fixture(); empty.scoredWeeks = 0; empty.provisional = false; empty.trendLabels = trendLabels;
    empty.rows.forEach(row => { empty.trend[row.name] = trendLabels.map(() => row.rank); });
    const emptyHarness = harness({ranking: empty});
    assert.equal(emptyHarness.host.querySelector('select').children.length, 13);
    assert.equal(emptyHarness.host.querySelector('.power-journey-live'), null);
    assert.match(emptyHarness.host.querySelector('.power-journey-movers').textContent, /two comparable checkpoints/);
    assert.match(emptyHarness.host.querySelector('.power-journey-status').textContent, /A second checkpoint will make movement available/);
    assert.doesNotMatch(emptyHarness.host.querySelector('.power-journey-status').textContent, /\. —/);
    assert.ok(emptyHarness.host.querySelector('.power-journey-empty'));
    emptyHarness.host.querySelectorAll('.power-journey-path').forEach(path => assert.doesNotMatch(path.getAttribute('d'), /L/));
    assert.equal(emptyHarness.host.querySelector('tbody').children.length, 12);
  }
});

test('native checkpoint table remains usable if the browser cannot construct SVG', () => {
  const h = harness();
  delete h.document.createElementNS;
  h.host.querySelectorAll('button')[0].click();
  assert.equal(h.host.querySelector('svg'), null);
  assert.match(h.host.querySelector('.power-journey-empty').textContent, /Every checkpoint is available in the table/);
  assert.equal(h.host.querySelector('tbody').children.length, 12);
});

test('fallback table disclosure and horizontal chart position persist across local redraw and polling remount', () => {
  const h = harness({width: 390});
  const data = h.host.querySelector('.power-journey-data');
  const summary = data.children[0];
  const tableHost = h.host.querySelector('.power-journey-table-scroll');
  const chart = h.host.querySelector('.power-journey-chart-scroll');
  assert.equal(summary.dataset.liveFocusKey, 'journey-data');
  assert.equal(tableHost.dataset.liveFocusKey, 'journey-data-scroll');
  assert.equal(chart.dataset.liveFocusKey, 'journey-chart');
  assert.equal(tableHost.tabIndex, 0);
  assert.equal(chart.tabIndex, 0);
  data.open = true; data.emit('toggle'); summary.focus();
  h.host.querySelectorAll('button')[1].click();
  chart.scrollLeft = 123; chart.emit('scroll');
  find(h.host, '.power-journey-endpoint', names[2]).click();
  assert.equal(data.open, true);
  assert.equal(chart.scrollLeft, 123);
  assert.equal(h.document.activeElement, summary);
  h.controller().dispose(); h.mount();
  assert.equal(h.host.querySelector('.power-journey-data').open, true);
  assert.equal(h.host.querySelector('.power-journey-chart-scroll').scrollLeft, 123);
  h.host.querySelectorAll('button')[0].click();
  assert.equal(h.state.chartScrollLeft, 0);
  assert.equal(h.host.querySelector('.power-journey-chart-scroll').scrollLeft, 0);
});

test('a missing latest checkpoint never labels an older rank as the current endpoint', () => {
  const ranking = fixture();
  ranking.trend[names[4]][6] = null;
  const h = harness({ranking, state: {focus: names[4], range: 'season', rangeTouched: true}});
  assert.equal(find(h.host, '.power-journey-endpoint', names[4]), undefined);
  assert.equal(find(h.host, '.power-journey-end-label', names[4]), undefined);
  assert.ok(find(h.host, '.power-journey-path', names[4]));
  assert.equal(find(h.host, '.power-journey-live-path', names[4]), undefined);
  assert.match(h.host.querySelector('.power-journey-missing').textContent, /No rank at the latest checkpoint: vpitello34/);
  assert.match(h.host.querySelector('.power-journey-status').textContent, /vpitello34 has no rank at the latest checkpoint/);
  const row = h.host.querySelector('tbody').children.find(row => row.children[0].textContent === names[4]);
  assert.equal(row.children[row.children.length - 1].textContent, '—');
});
