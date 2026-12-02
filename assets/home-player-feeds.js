(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FarmhoodHomePlayerFeeds = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const VISIBLE_ITEMS = 6;
  const SOURCE_URL = 'https://docs.sleeper.com/';
  let nextId = 0;
  const text = value => String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;

  function mount(host) {
    if (!host || typeof host.appendChild !== 'function') throw new TypeError('A player-feed host is required.');
    const document = host.ownerDocument || host.document || root.document;
    const cleanup = [];
    const state = {scope: 'starters', trend: 'add'};
    let disposed = false;
    let requestVersion = 0;
    let bundle = null;
    let loadFailed = false;
    let snapshotKey = null;
    let model = null;
    let media = null;

    function element(tag, className, content) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (content != null) node.textContent = content;
      return node;
    }
    function listen(node, type, callback) {
      node.addEventListener(type, callback);
      cleanup.push(() => node.removeEventListener(type, callback));
    }
    function isWide() {
      return media ? media.matches : Number(root.innerWidth) >= 900;
    }
    try {
      if (typeof root.matchMedia === 'function') media = root.matchMedia('(min-width: 900px)');
    } catch (_) { /* Native details remains usable when media queries are blocked. */ }

    host.textContent = '';
    host.classList.add('home-player-feeds');

    function panel(side, title, subtitle) {
      const rail = element('aside', 'home-feed-rail home-feed-' + side);
      rail.setAttribute('aria-label', title);
      const details = element('details', 'home-feed-panel');
      const summary = element('summary', 'home-feed-summary', title);
      summary.style.minHeight = '44px';
      const body = element('div', 'home-feed-body');
      const header = element('div', 'home-feed-header');
      const description = element('p', 'home-feed-subtitle', subtitle);
      header.appendChild(description);
      const controls = element('div', 'home-feed-controls');
      const message = element('p', 'home-feed-message');
      message.setAttribute('role', 'status');
      message.setAttribute('aria-live', 'polite');
      message.setAttribute('aria-atomic', 'true');
      const metadata = element('p', 'home-feed-message home-feed-missing');
      metadata.hidden = true;
      const list = element('ul', 'home-feed-list');
      list.setAttribute('aria-label', title + ' players');
      const showAll = element('button', 'home-feed-show-all', 'Show all');
      showAll.type = 'button';
      showAll.style.minHeight = '44px';
      showAll.hidden = true;
      const listId = 'home-feed-list-' + (++nextId);
      list.id = listId;
      showAll.setAttribute('aria-controls', listId);
      showAll.setAttribute('aria-expanded', 'false');
      const checked = element('p', 'home-feed-checked');
      const attribution = element('p', 'home-feed-attribution', 'Source: ');
      const source = element('a', '', 'Sleeper API');
      source.href = SOURCE_URL;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      attribution.appendChild(source);
      [header, controls, message, metadata, list, showAll, checked].forEach(node => body.appendChild(node));
      details.appendChild(summary);
      details.appendChild(body);
      rail.appendChild(details);
      // Keep attribution visible even while the native details panel is closed.
      rail.appendChild(attribution);
      host.appendChild(rail);
      const view = {details, summary, description, controls, message, metadata, list, showAll, checked, rows: new Map(), all: false, userOpen: false, autoOpen: isWide()};
      details.open = view.autoOpen;
      listen(summary, 'click', () => { if (!disposed) view.userOpen = true; });
      listen(summary, 'keydown', event => {
        if (!disposed && (event.key === 'Enter' || event.key === ' ')) view.userOpen = true;
      });
      listen(details, 'toggle', () => {
        if (!disposed && details.open !== view.autoOpen) view.userOpen = true;
      });
      listen(showAll, 'click', () => {
        if (disposed) return;
        view.all = !view.all;
        render();
      });
      return view;
    }

    const watch = panel('left', 'Farmhood player watch', 'Current Farmhood rosters · listed injury statuses');
    const trends = panel('right', 'Trending on Sleeper', 'Across Sleeper · last 24 hours');
    const scopeLabel = element('label', '', 'Watch ');
    const scope = element('select', 'home-feed-select');
    scope.setAttribute('aria-label', 'Farmhood players to watch');
    scope.style.minHeight = '44px';
    [['starters', 'Starters'], ['rostered', 'All rostered']].forEach(([value, label]) => {
      const option = element('option', '', label);
      option.value = value;
      scope.appendChild(option);
    });
    scope.value = state.scope;
    scopeLabel.appendChild(scope);
    watch.controls.appendChild(scopeLabel);
    const trendGroup = trends.controls;
    trendGroup.setAttribute('role', 'group');
    trendGroup.setAttribute('aria-label', 'Sleeper trend type');
    const trendButtons = {};
    [['add', 'Added'], ['drop', 'Dropped']].forEach(([value, label]) => {
      const button = element('button', 'home-feed-toggle', label);
      button.type = 'button';
      button.style.minHeight = '44px';
      button.setAttribute('aria-pressed', String(state.trend === value));
      trendButtons[value] = button;
      trendGroup.appendChild(button);
      listen(button, 'click', () => {
        if (disposed || state.trend === value) return;
        state.trend = value;
        rebuild();
      });
    });
    listen(scope, 'change', () => {
      if (disposed) return;
      state.scope = scope.value === 'rostered' ? 'rostered' : 'starters';
      scope.value = state.scope;
      rebuild();
    });

    function mediaChanged() {
      if (disposed) return;
      [watch, trends].forEach(view => {
        if (view.userOpen) return;
        view.autoOpen = isWide();
        view.details.open = view.autoOpen;
      });
    }
    if (media && typeof media.addEventListener === 'function') {
      media.addEventListener('change', mediaChanged);
      cleanup.push(() => media.removeEventListener('change', mediaChanged));
    } else if (media && typeof media.addListener === 'function') {
      media.addListener(mediaChanged);
      cleanup.push(() => media.removeListener(mediaChanged));
    } else if (typeof root.addEventListener === 'function') listen(root, 'resize', mediaChanged);

    function placeholder(phase, message) {
      return {
        watch: {state: phase, items: [], message: message || (phase === 'loading' ? 'Checking current Farmhood player statuses…' : 'Player watch is unavailable.')},
        trends: {state: phase, items: [], message: message || (phase === 'loading' ? 'Checking Sleeper trends…' : 'Sleeper trends are unavailable.')}
      };
    }

    function rebuild() {
      if (disposed) return;
      if (bundle) {
        try {
          const data = root.FarmhoodPlayerFeedData;
          model = data.build(bundle, {scope: state.scope, trend: state.trend});
          if (!model || typeof model !== 'object') model = placeholder('unavailable');
          if (loadFailed) model = {...model, watch: {...model.watch, stale: true}, trends: {...model.trends, stale: true}};
        } catch (_) {
          model = placeholder('unavailable');
        }
      }
      render();
    }

    function ownerName(item) {
      const owner = item.manager || item.ownedBy;
      if (typeof owner === 'string') return text(owner);
      if (owner && typeof owner === 'object') return text(owner.name || owner.manager || owner.displayName);
      return '';
    }
    function injuryStatus(item) {
      const status = text(item.injuryStatus);
      return /^(healthy|active|none|unknown|n\/a)$/i.test(status) ? '' : status;
    }
    function initials(name) {
      return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase() || '?';
    }
    function safeImage(value) {
      const url = text(value);
      return /^https:\/\/sleepercdn\.com\/[A-Za-z0-9_./-]+$/i.test(url) ? url : '';
    }
    function row(view, item, key, kind) {
      let entry = view.rows.get(key);
      if (!entry) {
        const node = element('li', 'home-feed-item');
        const photo = element('span', 'home-feed-photo');
        photo.setAttribute('aria-hidden', 'true');
        const fallback = element('span', 'home-feed-initials');
        photo.appendChild(fallback);
        const copy = element('div', 'home-feed-copy');
        const name = element('span', 'home-feed-name');
        const meta = element('span', 'home-feed-meta');
        const status = element('span', 'home-feed-status');
        copy.appendChild(name);
        copy.appendChild(meta);
        copy.appendChild(status);
        node.appendChild(photo);
        node.appendChild(copy);
        entry = {node, photo, fallback, name, meta, status, image: null, imageURL: ''};
        view.rows.set(key, entry);
      }
      const name = text(item.name) || 'Player ' + text(item.playerId);
      const owner = ownerName(item);
      entry.name.textContent = name;
      entry.fallback.textContent = initials(name);
      entry.meta.textContent = [text(item.position), text(item.team), owner ? 'Currently on ' + owner : ''].filter(Boolean).join(' · ');
      const trendCount = Number(item.count);
      entry.status.className = kind === 'watch' ? 'home-feed-status' : 'home-feed-trend-count';
      entry.status.textContent = kind === 'watch' ? 'Listed ' + injuryStatus(item)
        : item.count != null && Number.isFinite(trendCount) && trendCount >= 0 ? count(trendCount).toLocaleString('en-US') + (state.trend === 'add' ? ' adds' : ' drops')
          : (state.trend === 'add' ? 'Add' : 'Drop') + ' count unavailable';
      const imageURL = safeImage(item.image);
      if (imageURL !== entry.imageURL) {
        if (entry.image) entry.image.remove();
        entry.image = null;
        entry.imageURL = imageURL;
        entry.fallback.hidden = false;
        if (imageURL) {
          const image = element('img');
          image.alt = '';
          // Hidden lazy images may never start loading; only six rows per rail
          // are mounted initially, so eager loading keeps the fallback reliable.
          image.loading = 'eager';
          image.decoding = 'async';
          image.referrerPolicy = 'no-referrer';
          image.hidden = true;
          listen(image, 'load', () => {
            if (disposed || entry.image !== image) return;
            image.hidden = false;
            entry.fallback.hidden = true;
          });
          listen(image, 'error', () => {
            if (disposed || entry.image !== image) return;
            image.remove();
            entry.image = null;
            entry.fallback.hidden = false;
          });
          entry.image = image;
          entry.photo.appendChild(image);
          image.src = imageURL;
        }
      }
      return entry.node;
    }

    function checkedText(view, feed) {
      const date = checkedDate(feed.fetchedAt);
      if (!date) {
        view.checked.textContent = feed.state === 'loading' ? 'Waiting for a successful check.' : 'No successful check available.';
        return;
      }
      const formatted = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'}).format(date);
      view.checked.textContent = 'Checked ';
      const time = element('time', '', formatted);
      time.dateTime = date.toISOString();
      view.checked.appendChild(time);
      if (feed.stale) view.checked.appendChild(element('span', '', ' · may be out of date'));
    }

    function checkedDate(value) {
      const timestamp = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
      const date = value == null || value === '' ? null : new Date(timestamp);
      return date && Number.isFinite(date.getTime()) ? date : null;
    }

    function renderPanel(view, input, kind) {
      const feed = input && typeof input === 'object' ? input : {state: 'unavailable'};
      const unavailable = !feed.state || /^(unavailable|error|unknown)$/i.test(feed.state);
      let items = !unavailable && Array.isArray(feed.items) ? feed.items : [];
      if (kind === 'watch') items = items.filter(item => item && injuryStatus(item));
      else items = items.filter(item => item && text(item.playerId));
      const missing = kind === 'watch' ? count(feed.missingMetadataCount) : 0;
      const fallback = feed.state === 'loading' ? (kind === 'watch' ? 'Checking current Farmhood player statuses…' : 'Checking Sleeper trends…')
        : unavailable ? (kind === 'watch' ? 'Player watch is unavailable.' : 'Sleeper trends are unavailable.')
        : items.length ? '' : kind === 'watch'
          ? (missing ? 'No listed injury statuses in the available player data.' : 'No listed injury statuses among current Farmhood ' + (state.scope === 'starters' ? 'starters.' : 'rostered players.'))
          : 'No players reported as ' + (state.trend === 'add' ? 'added' : 'dropped') + ' across Sleeper in the last 24 hours.';
      let message = text(feed.message) || fallback;
      if (feed.stale && !unavailable && checkedDate(feed.fetchedAt)) message += (message ? ' ' : '') + 'Showing saved data; a fresh check is unavailable.';
      view.message.textContent = message;
      view.message.hidden = !message;
      view.metadata.textContent = missing ? 'Player details unavailable for ' + missing.toLocaleString('en-US') + (missing === 1 ? ' selected player.' : ' selected players.') : '';
      view.metadata.hidden = !missing;
      const shown = view.all ? items : items.slice(0, VISIBLE_ITEMS);
      const keep = new Set();
      shown.forEach((item, index) => {
        const key = text(item.playerId) || text(item.name) + ':' + index;
        if (keep.has(key)) return;
        keep.add(key);
        const node = row(view, item, key, kind);
        // Native appendChild moves existing rows instead of replacing controls.
        view.list.appendChild(node);
      });
      view.rows.forEach((entry, key) => {
        if (keep.has(key)) return;
        entry.node.remove();
        view.rows.delete(key);
      });
      view.list.hidden = shown.length === 0;
      view.showAll.hidden = items.length <= VISIBLE_ITEMS;
      view.showAll.textContent = view.all ? 'Show fewer' : 'Show all ' + items.length;
      view.showAll.setAttribute('aria-expanded', String(view.all));
      checkedText(view, feed);
    }

    function render() {
      if (disposed) return;
      Object.keys(trendButtons).forEach(value => trendButtons[value].setAttribute('aria-pressed', String(state.trend === value)));
      const current = model || placeholder('unavailable', 'Waiting for league data.');
      renderPanel(watch, current.watch, 'watch');
      renderPanel(trends, current.trends, 'trends');
    }

    function failed(version) {
      if (disposed || version !== requestVersion) return;
      if (bundle) {
        loadFailed = true;
        rebuild();
        return;
      }
      model = placeholder('unavailable');
      render();
    }

    function update(snapshot) {
      if (disposed) return Promise.resolve();
      const version = ++requestVersion;
      if (!snapshot || typeof snapshot !== 'object') {
        bundle = null;
        loadFailed = false;
        snapshotKey = null;
        model = placeholder('unavailable', 'League data is unavailable; player feeds could not be checked.');
        render();
        return Promise.resolve();
      }
      const key = [snapshot.leagueId, snapshot.season, snapshot.currentWeek].map(text).join(':');
      if (key !== snapshotKey) {
        bundle = null;
        loadFailed = false;
        snapshotKey = key;
        model = placeholder('loading');
        render();
      }
      const data = root.FarmhoodPlayerFeedData;
      if (!data || typeof data.load !== 'function' || typeof data.build !== 'function') {
        failed(version);
        return Promise.resolve();
      }
      let pending;
      try { pending = data.load(snapshot); }
      catch (_) { failed(version); return Promise.resolve(); }
      return Promise.resolve(pending).then(loaded => {
        if (disposed || version !== requestVersion) return;
        if (!loaded || typeof loaded !== 'object') { failed(version); return; }
        bundle = loaded;
        loadFailed = false;
        rebuild();
      }, () => failed(version));
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      requestVersion++;
      cleanup.forEach(remove => remove());
      [watch, trends].forEach(view => {
        view.rows.clear();
      });
    }

    render();
    return {update, dispose};
  }

  return {mount};
});
