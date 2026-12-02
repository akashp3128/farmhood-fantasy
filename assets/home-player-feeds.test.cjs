const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

test('homepage loads the data and view before app, and mounts feeds after the live summary without replacing the hero', () => {
  const path = require('node:path'),root=path.join(__dirname,'..');
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
  const scripts=['assets/live.js','assets/player-feed-data.js','assets/home-player-feeds.js','assets/app.js'].map(name=>html.indexOf('src="'+name));
  assert.ok(scripts.every((offset,index)=>offset>=0&&(!index||offset>scripts[index-1])));
  assert.match(html,/home-player-feeds\.css/);
  const home=app.slice(app.indexOf('function renderHome()'),app.indexOf('function mountHomeLive('));
  assert.ok(home.indexOf('app.appendChild(hero)')<home.indexOf('mountHomeLive(liveMount)'));
  assert.ok(home.indexOf('mountHomeLive(liveMount)')<home.indexOf('FarmhoodHomePlayerFeeds.mount(feedMount)'));
  assert.ok(home.indexOf('FarmhoodHomePlayerFeeds.mount(feedMount)')<home.indexOf('// ---- stat of the day ----'));
  assert.match(app,/homePlayerFeeds\.update\(snapshot\)/);assert.match(app,/homePlayerFeeds\.update\(null\)/);
});

// A small dependency-free DOM contract, including native disclosure behavior.
// All loads are supplied by a stub; these tests never request player data.
class Element {
  constructor(tag, document) {
    Object.assign(this, {tagName: tag.toLowerCase(), ownerDocument: document, children: [], attributes: {}, listeners: {}, style: {}, className: '', hidden: false, _text: '', _open: false});
    this.classList = {add: (...names) => { this.className = [...new Set(this.className.split(' ').filter(Boolean).concat(names))].join(' '); }};
  }
  set textContent(value) { this._text = String(value); this.children.forEach(child => child.parentNode = null); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  set innerHTML(_) { throw new Error('Raw HTML must not be used for player feeds.'); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; return child; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? (['id', 'href', 'src'].includes(key) ? this[key] : null); }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  removeEventListener(type, listener) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== listener); }
  emit(type, event = {}) { (this.listeners[type] || []).slice().forEach(listener => listener({target: this, preventDefault() {}, ...event})); }
  click() {
    this.emit('click');
    if (this.tagName === 'summary' && this.parentNode?.tagName === 'details') this.parentNode.open = !this.parentNode.open;
  }
  set open(value) { const changed = this._open !== !!value; this._open = !!value; if (changed) this.emit('toggle'); }
  get open() { return this._open; }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  querySelectorAll(selector) {
    const parsed = selector.match(/^([a-z]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);
    if (!parsed) throw new Error('Unsupported test selector: ' + selector);
    const matches = node => (!parsed[1] || node.tagName === parsed[1])
      && (!parsed[2] || node.className.split(' ').includes(parsed[2]))
      && (!parsed[3] || (parsed[4] != null ? node.getAttribute(parsed[3]) === parsed[4] : node.getAttribute(parsed[3]) != null));
    return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

const WINTER_CHECK = Date.parse('2026-12-01T18:00:00Z');
const SUMMER_CHECK = Date.parse('2026-07-01T18:00:00Z');
const player = (id, extra = {}) => ({playerId: id, name: 'Player ' + id, position: 'RB', team: 'CHI', injuryStatus: 'Questionable', manager: 'Manager 1', rosterId: 1, starter: true, image: 'https://sleepercdn.com/' + id + '.jpg', ...extra});
const feed = (items, extra = {}) => ({state: items.length ? 'ready' : 'empty', items, fetchedAt: WINTER_CHECK, stale: false, message: '', ...extra});
function source(extra = {}) {
  return {
    season: 2026, week: 1,
    watch: feed([player('starter'), player('bench', {starter: false, injuryStatus: 'Out'})], {missingMetadataCount: 0}),
    add: feed([player('popular', {count: 1234, manager: undefined, ownedBy: 'Manager 4'}), player('free-agent', {count: 567, manager: undefined, rosterId: undefined, ownedBy: null})], {lookbackHours: 24}),
    drop: feed([player('dropped', {count: 321, manager: undefined, ownedBy: null})], {lookbackHours: 24}),
    ...extra
  };
}
const snapshot = (week = 1) => ({leagueId: '123456789012345678', season: 2026, currentWeek: week, rosters: Array.from({length: 12}, (_, index) => ({rosterId: index + 1, name: 'Manager ' + (index + 1)}))});
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject}; }

function harness(options = {}) {
  const document = {activeElement: null};
  document.createElement = tag => new Element(tag, document);
  const host = document.createElement('div');
  const loads = [], builds = [], mediaListeners = [], rootListeners = {};
  const media = {
    matches: options.wide !== false,
    addEventListener: (_type, listener) => mediaListeners.push(listener),
    removeEventListener: (_type, listener) => { const index = mediaListeners.indexOf(listener); if (index >= 0) mediaListeners.splice(index, 1); }
  };
  const context = {
    document, innerWidth: options.wide === false ? 390 : 1600,
    module: {exports: {}},
    matchMedia: () => { if (options.blockedMedia) throw new Error('Media queries blocked'); return media; },
    addEventListener: (type, listener) => (rootListeners[type] ||= []).push(listener),
    removeEventListener: (type, listener) => { rootListeners[type] = (rootListeners[type] || []).filter(item => item !== listener); },
    fetch() { throw new Error('The UI must not make its own requests.'); },
    setInterval() { throw new Error('The UI must not own a poll timer.'); },
    setTimeout() { throw new Error('The UI must not own a refresh timer.'); },
    FarmhoodPlayerFeedData: {
      load(input) { loads.push(input); return options.load ? options.load(input) : Promise.resolve(source()); },
      build(input, selection) {
        builds.push({...selection});
        if (options.build) return options.build(input, selection);
        return {
          season: input.season, week: input.week,
          watch: {...input.watch, items: input.watch.items.filter(item => selection.scope === 'rostered' || item.starter)},
          trends: input[selection.trend]
        };
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('./home-player-feeds.js'), 'utf8'), context);
  const controller = context.FarmhoodHomePlayerFeeds.mount(host);
  assert.equal(context.module.exports, context.FarmhoodHomePlayerFeeds);
  return {
    context, host, controller, document, loads, builds, mediaListeners, rootListeners,
    left: () => host.querySelector('.home-feed-left'),
    right: () => host.querySelector('.home-feed-right'),
    changeWidth(wide) { media.matches = wide; context.innerWidth = wide ? 1600 : 390; mediaListeners.slice().forEach(listener => listener({matches: wide})); }
  };
}

test('mount builds two scoped disclosures; update uses the data layer without its own requests or timer', async () => {
  const h = harness();
  const firstChildren = h.host.children.slice();
  assert.equal(h.host.className, 'home-player-feeds');
  assert.equal(h.left().querySelector('summary').textContent, 'Farmhood player watch');
  assert.equal(h.right().querySelector('summary').textContent, 'Trending on Sleeper');
  assert.ok(h.host.querySelectorAll('details').every(panel => panel.open));
  const input = snapshot();
  const pending = h.controller.update(input);
  assert.equal(h.loads[0], input);
  assert.match(h.left().textContent, /Checking current Farmhood/);
  await pending;
  assert.deepEqual(h.host.children, firstChildren);
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 1);
  assert.match(h.left().textContent, /Listed Questionable/);
  assert.match(h.left().textContent, /Currently on Manager 1/);
  assert.match(h.right().textContent, /Across Sleeper · last 24 hours/);
  assert.match(h.right().textContent, /1,234 adds/);
  assert.match(h.right().textContent, /Currently on Manager 4/);
  assert.doesNotMatch(h.host.textContent, /breaking|headline|AI-generated/i);
});

test('scope and trend controls stay stable and focused across selection changes and refreshes', async () => {
  const h = harness();
  await h.controller.update(snapshot());
  const select = h.left().querySelector('select');
  const [added, dropped] = h.right().querySelectorAll('button');
  assert.equal(select.value, 'starters');
  assert.equal(select.style.minHeight, '44px');
  assert.equal(added.getAttribute('aria-pressed'), 'true');
  assert.equal(dropped.getAttribute('aria-pressed'), 'false');
  assert.equal(dropped.style.minHeight, '44px');
  select.focus();
  select.value = 'rostered';
  select.emit('change');
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 2);
  assert.equal(h.loads.length, 1, 'a filter change must not fetch again');
  dropped.focus();
  dropped.click();
  assert.match(h.right().textContent, /321 drops/);
  assert.equal(dropped.getAttribute('aria-pressed'), 'true');
  assert.equal(added.getAttribute('aria-pressed'), 'false');
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelector('select'), select);
  assert.equal(h.right().querySelectorAll('button')[1], dropped);
  assert.equal(h.document.activeElement, dropped);
  assert.equal(select.value, 'rostered');
  assert.equal(h.builds.at(-1).scope, 'rostered');
  assert.equal(h.builds.at(-1).trend, 'drop');
});

test('phone disclosures begin closed and preserve individual user choices through refresh and width changes', async () => {
  const h = harness({wide: false});
  const left = h.left().querySelector('details'), right = h.right().querySelector('details');
  assert.equal(left.open, false);
  assert.equal(right.open, false);
  left.querySelector('summary').click();
  assert.equal(left.open, true);
  await h.controller.update(snapshot());
  h.changeWidth(true);
  assert.equal(left.open, true);
  assert.equal(right.open, true, 'untouched panel follows the wide default');
  left.querySelector('summary').click();
  assert.equal(left.open, false);
  h.changeWidth(false);
  h.changeWidth(true);
  await h.controller.update(snapshot());
  assert.equal(left.open, false, 'an explicit close wins over future defaults');
  assert.equal(right.open, true);
  h.changeWidth(false);
  assert.equal(right.open, false);
  for (const rail of [h.left(), h.right()]) {
    const attribution = rail.querySelector('.home-feed-attribution');
    assert.equal(attribution.parentNode, rail, 'source stays outside the collapsed details');
    assert.equal(attribution.querySelector('a').href, 'https://docs.sleeper.com/');
  }
});

test('blocked matchMedia still provides usable native disclosures and width fallback', async () => {
  const h = harness({blockedMedia: true, wide: false});
  assert.equal(h.left().querySelector('details').open, false);
  h.context.innerWidth = 1600;
  h.rootListeners.resize[0]();
  assert.equal(h.left().querySelector('details').open, true);
  h.left().querySelector('summary').click();
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelector('details').open, false);
});

test('all 12 owned rosters with no listed statuses is distinct from missing data or no selected starters', async () => {
  let value = source({watch: feed([], {missingMetadataCount: 0})});
  const h = harness({load: () => Promise.resolve(value)});
  await h.controller.update(snapshot());
  assert.match(h.left().textContent, /No listed injury statuses among current Farmhood starters/);
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 0);
  assert.match(h.left().querySelector('.home-feed-checked').textContent, /Checked/);
  value = source({watch: feed([], {state: 'unavailable', fetchedAt: null, stale: true, missingMetadataCount: 12, message: 'Player availability is temporarily unavailable.'})});
  await h.controller.update(snapshot());
  assert.match(h.left().textContent, /temporarily unavailable/);
  assert.match(h.left().textContent, /12 selected players/);
  assert.doesNotMatch(h.left().textContent, /No listed injury statuses|Showing saved data|Checked Dec/);
  value = source({watch: feed([], {missingMetadataCount: 0, message: 'No current starters are selected on Farmhood rosters.'})});
  await h.controller.update(snapshot());
  assert.match(h.left().textContent, /No current starters are selected/);
  assert.doesNotMatch(h.left().textContent, /temporarily unavailable/);
  value = source({watch: feed([], {missingMetadataCount: 2})});
  await h.controller.update(snapshot());
  assert.match(h.left().textContent, /available player data/);
  assert.match(h.left().textContent, /2 selected players/);
});

test('actual source check times use Chicago winter and summer offsets, not the time of rendering', async () => {
  const value = source({watch: feed([player('winter')], {fetchedAt: WINTER_CHECK, stale: true}), add: feed([player('summer', {count: 2})], {fetchedAt: new Date(SUMMER_CHECK).toISOString()})});
  const h = harness({load: () => Promise.resolve(value)});
  await h.controller.update(snapshot());
  assert.match(h.left().querySelector('.home-feed-checked').textContent, /Dec 1, 2026, 12:00 PM CST/);
  assert.match(h.right().querySelector('.home-feed-checked').textContent, /Jul 1, 2026, 1:00 PM CDT/);
  assert.equal(h.left().querySelector('time').dateTime, '2026-12-01T18:00:00.000Z');
  assert.match(h.left().textContent, /Showing saved data/);
  assert.match(h.left().textContent, /may be out of date/);
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelector('time').dateTime, '2026-12-01T18:00:00.000Z');
});

test('older weeks and out-of-order refreshes cannot replace the latest captured snapshot', async () => {
  const old = deferred(), latest = deferred(), oldSameWeek = deferred(), newSameWeek = deferred();
  const loads = [old, latest, oldSameWeek, newSameWeek];
  const h = harness({load: () => loads.shift().promise});
  const oldUpdate = h.controller.update(snapshot(1));
  const newUpdate = h.controller.update(snapshot(2));
  latest.resolve(source({week: 2, watch: feed([player('new-week')])}));
  await newUpdate;
  old.resolve(source({watch: feed([player('old-week')])}));
  await oldUpdate;
  assert.match(h.left().textContent, /Player new-week/);
  assert.doesNotMatch(h.left().textContent, /Player old-week/);
  const before = h.controller.update(snapshot(2)), after = h.controller.update(snapshot(2));
  newSameWeek.resolve(source({watch: feed([player('freshest')])}));
  await after;
  oldSameWeek.reject(new Error('Late failure'));
  await before;
  assert.match(h.left().textContent, /Player freshest/);
  assert.doesNotMatch(h.left().textContent, /Showing saved data/);
});

test('a failed same-week refresh preserves the original check time and stale state through filter changes', async () => {
  let fail = false;
  const h = harness({load: () => fail ? Promise.reject(new Error('Source offline')) : Promise.resolve(source())});
  await h.controller.update(snapshot());
  fail = true;
  await h.controller.update(snapshot());
  assert.match(h.left().textContent, /Showing saved data/);
  assert.equal(h.left().querySelector('time').dateTime, '2026-12-01T18:00:00.000Z');
  const select = h.left().querySelector('select');
  select.value = 'rostered';
  select.emit('change');
  assert.match(h.left().textContent, /Showing saved data/);
  assert.match(h.left().textContent, /Player bench/);
  await h.controller.update(snapshot(2));
  assert.doesNotMatch(h.left().textContent, /Player bench|Showing saved data/);
  assert.match(h.left().textContent, /unavailable/);
});

test('null snapshots, missing sources and first request failures do not masquerade as empty feeds', async () => {
  const pending = deferred();
  const h = harness({load: () => pending.promise});
  const old = h.controller.update(snapshot());
  await h.controller.update(null);
  pending.resolve(source());
  await old;
  assert.match(h.left().textContent, /League data is unavailable/);
  assert.doesNotMatch(h.left().textContent, /No listed|Player starter|Showing saved data/);
  const failed = harness({load: () => Promise.reject(new Error('Offline'))});
  await failed.controller.update(snapshot());
  assert.match(failed.right().textContent, /Sleeper trends are unavailable/);
  assert.equal(failed.right().querySelector('time'), null);
  assert.equal(failed.right().querySelector('.home-feed-attribution').hidden, false);
  const missing = harness();
  delete missing.context.FarmhoodPlayerFeedData;
  await missing.controller.update(snapshot());
  assert.match(missing.left().textContent, /unavailable/);
});

test('show-all state and the show-all control survive refreshes while unchanged rows are reused', async () => {
  const players = Array.from({length: 9}, (_, index) => player('p' + index));
  const h = harness({load: () => Promise.resolve(source({watch: feed(players)}))});
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 6);
  const show = h.left().querySelector('.home-feed-show-all');
  assert.equal(show.textContent, 'Show all 9');
  show.focus();
  show.click();
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 9);
  const firstRow = h.left().querySelector('.home-feed-item');
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelector('.home-feed-show-all'), show);
  assert.equal(h.document.activeElement, show);
  assert.equal(show.getAttribute('aria-expanded'), 'true');
  assert.equal(h.left().querySelector('.home-feed-item'), firstRow);
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 9);
  show.click();
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 6);
});

test('player strings are plain text, healthy players are not alerts, and failed photos fall back to initials', async () => {
  const items = [player('safe', {name: '<script>Unsafe Name</script>', manager: '<b>Manager</b>'}), player('healthy', {injuryStatus: 'Healthy'}), player('active', {injuryStatus: 'Active'}), player('no-status', {injuryStatus: null}), player('bad-url', {name: 'Bad Image', image: 'javascript:alert(1)'})];
  const h = harness({load: () => Promise.resolve(source({watch: feed(items)}))});
  await h.controller.update(snapshot());
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 2);
  assert.match(h.left().textContent, /<script>Unsafe Name<\/script>/);
  assert.equal(h.host.querySelectorAll('script').length, 0);
  assert.equal(h.host.querySelectorAll('b').length, 0);
  const first = h.left().querySelector('.home-feed-photo');
  const image = first.querySelector('img');
  assert.equal(image.hidden, true);
  image.emit('load');
  assert.equal(image.hidden, false);
  assert.equal(first.querySelector('.home-feed-initials').hidden, true);
  image.emit('error');
  assert.equal(first.querySelector('img'), null);
  assert.equal(first.querySelector('.home-feed-initials').hidden, false);
  const badPhoto = h.left().querySelectorAll('.home-feed-photo')[1];
  assert.equal(badPhoto.querySelector('img'), null);
  assert.equal(badPhoto.querySelector('.home-feed-initials').textContent, 'BI');
});

test('ready trend metadata notices stay visible and unknown trend counts are not rendered as zero', async () => {
  const h = harness({load: () => Promise.resolve(source({add: feed([player('no-count', {count: null})], {message: '2 trending players have no verified details in this week’s player feed.'})}))});
  await h.controller.update(snapshot());
  assert.match(h.right().textContent, /2 trending players have no verified details/);
  assert.match(h.right().textContent, /Add count unavailable/);
  assert.doesNotMatch(h.right().textContent, /0 adds/);
});

test('dispose cancels mounted listeners and ignores asynchronous completions without clearing the view', async () => {
  const pending = deferred();
  let value = Promise.resolve(source());
  const h = harness({load: () => value});
  await h.controller.update(snapshot());
  value = pending.promise;
  const update = h.controller.update(snapshot());
  const before = h.host.textContent;
  const dropped = h.right().querySelectorAll('button')[1];
  const select = h.left().querySelector('select');
  h.controller.dispose();
  h.controller.dispose();
  assert.equal(h.mediaListeners.length, 0);
  dropped.click();
  select.value = 'rostered';
  select.emit('change');
  pending.resolve(source({watch: feed([player('too-late')])}));
  await update;
  await h.controller.update(snapshot(2));
  assert.equal(h.host.textContent, before);
  assert.equal(h.loads.length, 2);
  assert.equal(h.left().querySelectorAll('.home-feed-item').length, 1);
});
