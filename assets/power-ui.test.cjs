const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

const managerNames = ['martinch94', 'pgorny', 'jwislek_20', 'Blumbo', 'vpitello34', 'akaaashh', 'maco71', 'Siccboi', 'cuch', 'Archibaldo', 'sidjunlee', 'turi70'];
const script = fs.readFileSync(require.resolve('./app.js'), 'utf8');

// Exercise the real renderer and mounted listeners without a browser dependency.
// HTML fragments are retained as text; chart nodes and controls use real children.
class Element {
  constructor(tag, document) {
    Object.assign(this, {tagName: tag.toUpperCase(), document, children: [], dataset: {}, attributes: {}, listeners: {}, _text: '', _html: '', open: false});
    this.style = {setProperty(name, value) { this[name] = String(value); }, getPropertyValue(name) { return this[name] || ''; }};
    this.classList = {add: (...names) => { this.className = [...new Set([...(this.className || '').split(/\s+/).filter(Boolean), ...names])].join(' '); }};
  }
  clear() { this.children.forEach(child => { child.parentNode = null; }); this.children = []; this._text = ''; this._html = ''; }
  set textContent(value) { this.clear(); this._text = String(value); }
  get textContent() { return this._text + this._html.replace(/<[^>]*>/g, '') + this.children.map(child => child.textContent).join(''); }
  set innerHTML(value) { this.clear(); this._html = String(value); }
  get innerHTML() { return this._html; }
  get isConnected() { return this.document.body && this.document.body.contains(this); }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...children) { children.forEach(child => this.appendChild(child)); }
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
  removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; return child; }
  getBoundingClientRect() { return {width: this.clientWidth || 800, height: 460}; }
  async emit(type) { await Promise.all((this.listeners[type] || []).map(listener => listener({target: this, preventDefault() {}}))); }
  async click() { if (!this.disabled) await this.emit('click'); }
  focus() { this.document.activeElement = this; }
  contains(element) { return element === this || this.children.some(child => child.contains(element)); }
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(part => this.matches(part.trim()));
    const match = selector.match(/^([a-z][\w-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
    if (!match) throw Error('Unsupported power UI test selector: ' + selector);
    return (!match[1] || this.tagName === match[1].toUpperCase()) &&
      (!match[2] || match[2].slice(1).split('.').every(name => (this.className || '').split(/\s+/).includes(name))) &&
      (!match[3] || (match[4] == null ? this.getAttribute(match[3]) != null : this.getAttribute(match[3]) === match[4]));
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode ? this.parentNode.closest(selector) : null; }
  querySelectorAll(selector) {
    if (selector === ':scope>summary') return this.children.filter(child => child.tagName === 'SUMMARY');
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function fixture() {
  const rows = managerNames.map((name, index) => ({
    name, rosterId: index + 1, rank: index + 1, power: 82.5 - index * 1.3,
    wins: 6, losses: 4, ties: 0, allPlayPct: .625, ppg: 117.25,
    currentPoints: 94.25, projected: 128.6, movement: index === 0 ? 2 : 0,
    expectedWins: 5.4, luckWins: .6, historyWeight: 0, reason: 'All-play is the biggest lift.',
    tag: {label: 'In the Mix', tone: 'muted'},
    factors: [{key: 'allPlay', label: 'All-play', value: .625, weight: .3}]
  }));
  return {rows, confidence: 'Established', scoredWeeks: 10, provisional: false, movementContext: 'vs previous checkpoint',
    trendLabels: ['Pre'], trend: Object.fromEntries(rows.map(row => [row.name, [row.rank]]))};
}

function harness() {
  const document = {activeElement: null, hidden: false};
  document.createElement = tag => new Element(tag, document);
  document.createElementNS = (_namespace, tag) => new Element(tag, document);
  document.body = document.createElement('body');
  const host = document.createElement('section'); host.className = 'live-power'; document.body.appendChild(host);
  const calls = {load: [], weeks: 0, players: 0, build: 0, fetch: 0};
  let current = fixture();
  const snapshot = {fetchedAt: Date.now(), currentWeek: 11, rosters: current.rows};
  const intervals = [];
  const windowEvents = {};
  const window = {LEAGUE: {managers: current.rows, avatars: {}, championsByYear: {}}, innerWidth: 1280,
    addEventListener(type, listener) { (windowEvents[type] ||= []).push(listener); },
    removeEventListener(type, listener) { windowEvents[type] = (windowEvents[type] || []).filter(item => item !== listener); }};
  const context = {window, document, Intl, Date, setTimeout, clearTimeout,
    setInterval: callback => { intervals.push(callback); return intervals.length; }, clearInterval() {},
    fetch: async () => { calls.fetch++; throw Error('Power chart must not fetch its own data'); }};
  window.FarmhoodLive = {
    refreshMs: 60000,
    load: async options => { calls.load.push(options); return snapshot; },
    loadSeasonWeeks: async () => { calls.weeks++; return {}; },
    loadPlayers: async () => { calls.players++; return {source: 'test'}; },
    buildPower: () => { calls.build++; return current; },
    phase: () => ({key: 'scheduled', label: 'Week 11 · Scheduled'})
  };
  vm.runInNewContext(script, context, {filename: 'app.js'});
  return {context, document, host, calls, intervals, windowEvents, ranking: () => current, setRanking: ranking => { current = ranking; }};
}

async function settle() { for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve)); }
const findManager = (host, name) => host.querySelectorAll('.power-rank-item').find(row => row.dataset.manager === name);

test('power bar scores preserve the actual value and map directly onto a fixed 0–100 scale', () => {
  const {context} = harness();
  const inspect = value => JSON.parse(JSON.stringify(context.powerBarScore(value)));
  assert.deepEqual(inspect(73.25), {available: true, label: '73.3', width: 73.25});
  assert.deepEqual(inspect(0), {available: true, label: '0.0', width: 0});
  assert.deepEqual(inspect(-5), {available: true, label: '-5.0', width: 0});
  assert.deepEqual(inspect(125), {available: true, label: '125.0', width: 100});
  for (const value of [null, undefined, '', '73.2', false, NaN, Infinity, -Infinity]) {
    assert.deepEqual(inspect(value), {available: false, label: '—', width: 0});
  }
});

test('manager colors remain stable for all twelve managers when ranking order changes', () => {
  const {context} = harness();
  const colors = new Map(managerNames.map(name => [name, context.powerBarColor(name)]));
  assert.equal(new Set(colors.values()).size, managerNames.length);
  for (const name of [...managerNames].reverse()) {
    assert.match(context.powerBarColor(name), /^#[0-9a-f]{6}$/i);
    assert.equal(context.powerBarColor(name), colors.get(name));
  }
  assert.equal(context.powerBarColor('Future manager'), context.powerBarColor('Future manager'));
});

test('every manager bar contrasts with its actual track and dark score labels stay outside the fill', () => {
  const h = harness(), styles = fs.readFileSync(require.resolve('./styles.css'), 'utf8');
  const chartStyles = fs.readFileSync(require.resolve('./power-bars.css'), 'utf8');
  const colorVariable = name => {
    const match = styles.match(new RegExp(name + ':\\s*(#[0-9a-f]{6})\\b', 'i'));
    assert.ok(match, 'Missing theme color ' + name); return match[1];
  };
  const luminance = hex => {
    const channels = hex.slice(1).match(/../g).map(channel => {
      const value = parseInt(channel, 16) / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const contrast = (first, second) => {
    const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (values[0] + .05) / (values[1] + .05);
  };
  assert.match(chartStyles, /\.power-bar-track\{[^}]*background:var\(--bg2\)/);
  assert.match(chartStyles, /\.power-bar-value\{[^}]*color:var\(--text\)/);
  for (const name of managerNames) {
    const ratio = contrast(h.context.powerBarColor(name), colorVariable('--bg2'));
    assert.ok(ratio >= 3, `${name} bar/track contrast is ${ratio.toFixed(2)}:1, below 3:1`);
  }
  for (const background of ['--bg', '--surface']) {
    assert.ok(contrast(colorVariable('--text'), colorVariable(background)) >= 4.5, 'Score labels must retain dark, readable text');
  }
  const board = h.context.renderPowerRankList(h.ranking(), new Set());
  for (const row of board.querySelectorAll('.power-bar-row')) {
    const value = row.querySelector('.power-bar-value'), track = row.querySelector('.power-bar-track');
    assert.equal(track.contains(value), false);
    assert.equal(value.parentNode, track.parentNode);
  }
});

test('ranked bars label power, not projections, and retain native keyboard disclosures', async () => {
  const h = harness(), ranking = h.ranking(), openManagers = new Set([managerNames[3]]);
  const board = h.context.renderPowerRankList(ranking, openManagers);
  assert.equal(board.querySelector('.power-bars').tagName, 'OL');
  const rows = board.querySelectorAll('.power-bar-row');
  assert.equal(rows.length, 12);
  assert.deepEqual(rows.map(row => row.dataset.manager), managerNames);
  for (const [index, row] of rows.entries()) {
    assert.equal(row.tagName, 'DETAILS');
    assert.equal(row.children[0].tagName, 'SUMMARY');
    assert.equal(row.querySelector('.power-bar-name').textContent, managerNames[index]);
    assert.match(row.querySelector('.power-bar-record').textContent, /6-4/);
    assert.equal(row.querySelector('.power-bar-value').textContent, ranking.rows[index].power.toFixed(1));
    assert.equal(row.querySelector('.power-bar-fill').style.width, ranking.rows[index].power + '%');
    assert.equal(row.querySelector('.power-bar-fill').style.backgroundColor, h.context.powerBarColor(managerNames[index]));
    assert.equal(row.querySelector('.power-bar-track').getAttribute('aria-hidden'), 'true');
    assert.match(row.children[0].getAttribute('aria-label'), new RegExp('Power score ' + ranking.rows[index].power.toFixed(1).replace('.', '\\.') + ' out of 100'));
  }
  assert.equal(rows[3].open, true);
  rows[3].open = false; await rows[3].emit('toggle'); assert.equal(openManagers.has(managerNames[3]), false);
  rows[0].open = true; await rows[0].emit('toggle'); assert.equal(openManagers.has(managerNames[0]), true);
  assert.equal(h.context.renderPowerRankList(ranking, openManagers).querySelector('.power-bar-row').open, true);
  assert.equal(h.calls.fetch, 0);
});

test('zero and unavailable scores cannot be confused with each other or a projection', () => {
  const h = harness(), ranking = h.ranking();
  ranking.rows[0].power = 0; ranking.rows[0].projected = 143.8;
  ranking.rows[1].power = null; ranking.rows[1].projected = 155.2;
  ranking.rows[2].power = 125;
  ranking.rows[3].power = -5;
  const rows = h.context.renderPowerRankList(ranking, new Set()).querySelectorAll('.power-bar-row');
  assert.deepEqual(rows.slice(0, 4).map(row => row.querySelector('.power-bar-value').textContent), ['0.0', '—', '125.0', '-5.0']);
  assert.deepEqual(rows.slice(0, 4).map(row => row.querySelector('.power-bar-fill').style.width), ['0%', '0%', '100%', '0%']);
  assert.match(rows[0].querySelector('summary').getAttribute('aria-label'), /Power score 0\.0 out of 100/);
  assert.match(rows[1].querySelector('summary').getAttribute('aria-label'), /Power score unavailable/);
  assert.match(rows[1].querySelector('.power-bar-track').className, /is-unavailable/);
});

test('expanded explanations keep records, scoring and projections separately labeled', () => {
  const h = harness(), ranking = h.ranking(), row = ranking.rows[0];
  const explanation = h.context.renderPowerExplanation(row, ranking);
  const facts = [...explanation.querySelector('.power-details-stats').children, ...explanation.querySelectorAll('.power-fact')];
  const fact = pattern => {
    const match = facts.find(item => pattern.test(item.children[0].textContent));
    assert.ok(match, 'Missing diagnostic ' + pattern); return match.children[1].textContent;
  };
  assert.equal(fact(/^Record$/i), '6-4');
  assert.equal(fact(/^All.play$/i), '62.5%');
  assert.equal(fact(/^Points\s*\/\s*game$/i), '117.3');
  assert.equal(fact(/^Week points · actual$/i), '94.3');
  assert.equal(fact(/^Week (?:projection|proj)$/i), '128.6');
  assert.equal(fact(/^Expected wins$/i), '5.4');
  assert.equal(fact(/^Actual wins$/i), '6.0');
  assert.equal(fact(/^Luck$/i), '+0.6');
  assert.equal(fact(/^Model blend$/i), '100% 2026 form');
  assert.match(explanation.textContent, /All-play is the biggest lift/);
  assert.match(explanation.textContent, /Rank checkpoints: Pre #1/);
});

test('live polling preserves expanded managers and keyboard focus after a ranking reorder', async () => {
  const h = harness();
  h.context.mountLivePower(h.host); await settle();
  assert.equal(h.host.querySelectorAll('.power-bar-row').length, 12);
  assert.equal(h.intervals.length, 1);
  const manager = managerNames[4], first = findManager(h.host, manager);
  first.open = true; await first.emit('toggle'); first.querySelector('summary').focus();
  const changed = fixture(); changed.rows.reverse(); changed.rows.forEach((row, index) => { row.rank = index + 1; }); h.setRanking(changed);
  await h.intervals[0](); await settle();
  const refreshed = findManager(h.host, manager);
  assert.notEqual(refreshed, first);
  assert.equal(refreshed.open, true);
  assert.equal(h.document.activeElement, refreshed.querySelector('summary'));
  assert.equal(h.host.getAttribute('aria-busy'), 'false');
  assert.equal(h.calls.load.length, 2); assert.equal(h.calls.weeks, 2); assert.equal(h.calls.players, 2); assert.equal(h.calls.build, 2);
  assert.equal(h.calls.fetch, 0);
});

test('manual refresh and method disclosure retain their control focus and open state', async () => {
  const h = harness(); h.context.mountLivePower(h.host); await settle();
  let insights = h.host.querySelector('.power-insights-disclosure');
  insights.open = true; await insights.emit('toggle'); insights.querySelector('summary').focus();
  await h.intervals[0](); await settle();
  insights = h.host.querySelector('.power-insights-disclosure');
  assert.equal(insights.open, true); assert.equal(h.document.activeElement, insights.querySelector('summary'));
  let refresh = h.host.querySelector('.live-refresh'); refresh.focus(); await refresh.click(); await settle();
  refresh = h.host.querySelector('.live-refresh');
  assert.equal(h.document.activeElement, refresh);
  assert.ok(!refresh.disabled); assert.equal(refresh.textContent, 'Refresh');
  assert.equal(h.host.querySelector('.power-insights-disclosure').open, true);
  assert.equal(h.calls.load.at(-1).force, true);
  assert.equal(h.calls.fetch, 0);
});

test('rank-change labels use adjacent model checkpoints and explicitly identify the live comparison', () => {
  const h = harness();
  h.context.window.FarmhoodPowerJourneyModel = require('./power-journey-model.js');
  const ranking = h.ranking(), row = ranking.rows[0];
  ranking.trendLabels = ['Pre', 'W11', 'W12 Live']; ranking.provisional = true;
  ranking.trend[row.name] = [12, 8, 5]; row.rank = 5; row.previousRank = 11; row.movement = 6;
  const board = h.context.renderPowerRankList(ranking, new Set());
  assert.match(board.querySelector('.power-bar-comparison').textContent, /Week 11 final → Week 12 Live/);
  assert.equal(board.querySelector('.power-bar-move').textContent, '#8 → #5 · ↑3');
  assert.match(board.querySelector('summary').getAttribute('aria-label'), /Up 3 spots.*Week 11 final → Week 12 Live/);
  ranking.trend[row.name][1] = null;
  assert.equal(h.context.powerRankTransition(row, ranking), '—', 'unknown history cannot fall back to a stale cached change');
  assert.equal(h.context.powerMove(row, ranking).label, 'Previous checkpoint unavailable');
});

test('real journey modules preserve selection, range, table visibility and keyboard focus through polling', async () => {
  const h = harness(), ranking = h.ranking();
  ranking.trendLabels = ['Pre', 'W10', 'W11', 'W12 Live']; ranking.provisional = true; ranking.scoredWeeks = 12;
  ranking.rows.forEach((row, index) => { ranking.trend[row.name] = [row.rank, (index + 5) % 12 + 1, (index + 3) % 12 + 1, row.rank]; });
  for (const file of ['power-journey-model.js', 'power-journey.js']) vm.runInNewContext(fs.readFileSync(require.resolve('./' + file), 'utf8'), h.context, {filename: file});
  h.context.mountLivePower(h.host); await settle();
  assert.equal(h.host.querySelectorAll('.power-journey-select').length, 1);
  let select = h.host.querySelector('.power-journey-select');
  assert.equal(select.querySelectorAll('option').length, 13);
  select.value = managerNames[7]; await select.emit('change');
  const recent = h.host.querySelectorAll('.power-journey-range').find(button => button.textContent === 'Last 5 checkpoints');
  await recent.click();
  let data = h.host.querySelector('.power-journey-data'); data.open = true; await data.emit('toggle');
  select.focus(); await h.intervals[0](); await settle();
  select = h.host.querySelector('.power-journey-select'); data = h.host.querySelector('.power-journey-data');
  assert.equal(select.value, managerNames[7]);
  assert.equal(h.document.activeElement, select);
  assert.equal(h.host.querySelectorAll('.power-journey-range').find(button => button.textContent === 'Last 5 checkpoints').getAttribute('aria-pressed'), 'true');
  assert.equal(data.open, true);
  data.querySelector('summary').focus(); await h.intervals[0](); await settle();
  assert.equal(h.document.activeElement, h.host.querySelector('.power-journey-data').querySelector('summary'));
  assert.equal(h.host.querySelector('.power-journey-data').open, true);
  assert.equal(h.windowEvents.resize.length, 1, 'the previous widget must release its resize listener');
  assert.equal(h.calls.load.length, 3); assert.equal(h.calls.weeks, 3); assert.equal(h.calls.players, 3);
  assert.equal(h.calls.fetch, 0, 'journey controls must not add data requests');
});
