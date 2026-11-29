(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FarmhoodPowerJourney = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CAPTION = 'Current power-model checkpoints are recalculated with the current model and inputs; they are not frozen, published weekly rankings. Rank 1 is highest.';
  let nextId = 0;
  const isRank = value => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 12;
  const cleanName = value => String(value == null ? '' : value).slice(0, 40);

  function mount(host, options) {
    options = options || {};
    const document = host.ownerDocument || host.document || root.document;
    const state = options.state || {};
    const ranking = options.ranking || {};
    const colorFor = typeof options.colorFor === 'function' ? options.colorFor : () => '#365d86';
    let disposed = false;
    let observer = null;
    let removeResize = null;
    let lastWidth = 0;
    let currentModel = null;
    const cleanup = [];

    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    }
    function svgElement(tag, attributes, text) {
      const node = document.createElementNS(SVG_NS, tag);
      Object.keys(attributes || {}).forEach(key => node.setAttribute(key, attributes[key]));
      // Expose one named chart, not a separate unnamed image for every clickable mark.
      // The native manager selector and checkpoint table provide keyboard access.
      if (!['svg', 'title', 'desc'].includes(tag)) node.setAttribute('aria-hidden', 'true');
      if (text != null) node.textContent = text;
      return node;
    }
    function listen(node, type, callback) {
      node.addEventListener(type, callback);
      cleanup.push(() => node.removeEventListener(type, callback));
    }
    function width() {
      const box = typeof host.getBoundingClientRect === 'function' ? host.getBoundingClientRect() : null;
      return Math.max(280, Math.floor((box && box.width) || host.clientWidth || root.innerWidth || 960));
    }
    function build(range) {
      const model = root.FarmhoodPowerJourneyModel;
      if (!model || typeof model.build !== 'function') return null;
      return model.build(ranking, {range});
    }
    function chooseFocus(name) {
      if (disposed) return;
      state.focus = name;
      redraw();
    }

    host.textContent = '';
    const section = element('section', 'power-journey');
    section.setAttribute('aria-label', 'Power rank journey');
    const heading = element('div', 'power-journey-heading');
    heading.appendChild(element('h2', '', 'Rank journey'));
    heading.appendChild(element('p', '', 'Choose a manager or tap a line to follow their season.'));
    const controls = element('div', 'power-journey-controls');
    const focusLabel = element('label', 'power-journey-focus');
    const selectId = 'power-journey-manager-' + (++nextId);
    focusLabel.setAttribute('for', selectId);
    focusLabel.appendChild(element('span', 'power-journey-control-label', 'Highlight manager'));
    const select = element('select', 'power-journey-select');
    select.id = selectId;
    select.dataset.liveFocusKey = 'journey-manager';
    select.setAttribute('aria-label', 'Highlight manager');
    const allOption = element('option', '', 'All managers');
    allOption.value = '';
    select.appendChild(allOption);
    focusLabel.appendChild(select);
    const ranges = element('div', 'power-journey-ranges');
    ranges.setAttribute('role', 'group');
    ranges.setAttribute('aria-label', 'Rank journey range');
    const recent = element('button', 'power-journey-range', 'Last 5 checkpoints');
    recent.setAttribute('title', 'Show the latest five model checkpoints, including preseason or Live when present');
    const season = element('button', 'power-journey-range', 'Full season');
    recent.type = season.type = 'button';
    recent.dataset.liveFocusKey = 'journey-recent';
    season.dataset.liveFocusKey = 'journey-season';
    // Keep native controls comfortably tappable even before the stylesheet loads.
    recent.style.minHeight = season.style.minHeight = select.style.minHeight = '44px';
    ranges.appendChild(recent);
    ranges.appendChild(season);
    controls.appendChild(focusLabel);
    controls.appendChild(ranges);
    const status = element('p', 'power-journey-status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    const statusText = element('span', 'power-journey-status-text');
    status.appendChild(statusText);
    const live = element('span', 'power-journey-live', 'Live · provisional');
    const chart = element('div', 'power-journey-chart-scroll');
    chart.style.overflowX = 'auto';
    chart.tabIndex = 0;
    chart.dataset.liveFocusKey = 'journey-chart';
    chart.setAttribute('aria-label', 'Rank journey chart; scroll horizontally for the full season on small screens');
    const caption = element('p', 'power-journey-caption', CAPTION);
    const movers = element('div', 'power-journey-movers');
    const data = element('details', 'power-journey-data');
    data.open = !!state.tableOpen;
    const dataSummary = element('summary', '', 'View rank checkpoints as a table');
    dataSummary.dataset.liveFocusKey = 'journey-data';
    data.appendChild(dataSummary);
    const tableHost = element('div', 'power-journey-table-scroll');
    tableHost.style.overflowX = 'auto';
    tableHost.tabIndex = 0;
    tableHost.dataset.liveFocusKey = 'journey-data-scroll';
    tableHost.setAttribute('aria-label', 'Model rank checkpoint table; scroll horizontally to read every week');
    data.appendChild(tableHost);
    [heading, movers, controls, status, chart, caption, data].forEach(node => section.appendChild(node));
    host.appendChild(section);

    const firstModel = build(state.range || 'season');
    const names = firstModel && Array.isArray(firstModel.series) ? firstModel.series.map(series => series.name) : [];
    names.forEach(name => {
      const option = element('option', '', cleanName(name));
      option.value = name;
      select.appendChild(option);
    });
    if (state.focus === undefined) state.focus = firstModel && names.includes(firstModel.defaultFocus) ? firstModel.defaultFocus : names[0] || null;
    if (state.focus !== null && !names.includes(state.focus)) state.focus = null;
    if (typeof state.rangeTouched !== 'boolean') state.rangeTouched = false;

    listen(select, 'change', () => chooseFocus(select.value === '' ? null : select.value));
    listen(data, 'toggle', () => { if (!disposed) state.tableOpen = data.open; });
    listen(chart, 'scroll', () => { if (!disposed) state.chartScrollLeft = chart.scrollLeft; });
    [[recent, 'recent'], [season, 'season']].forEach(([button, range]) => {
      listen(button, 'click', () => {
        if (disposed) return;
        state.range = range;
        state.rangeTouched = true;
        state.chartScrollLeft = 0;
        redraw();
      });
    });

    function drawStatus(model) {
      const comparison = model.comparison || {};
      const series = model.series.find(item => item.name === state.focus);
      let sentence = series ? cleanName(series.name) : 'All ' + model.series.length + ' managers';
      if (series) {
        const values = series.values || [];
        const to = values[values.length - 1];
        const from = values[values.length - 2];
        if (isRank(to)) sentence += ' is #' + to;
        else sentence += ' has no rank at the latest checkpoint';
        if (comparison.available && isRank(from) && isRank(to)) {
          const delta = from - to;
          sentence += delta > 0 ? ', up ' + delta + (delta === 1 ? ' place' : ' places') : delta < 0 ? ', down ' + Math.abs(delta) + (delta === -1 ? ' place' : ' places') : ', unchanged';
        }
      }
      statusText.textContent = sentence + '. ' + (comparison.available && comparison.text ? comparison.text : 'A second checkpoint will make movement available.');
      if (model.liveIndex >= 0) {
        if (live.parentNode !== status) status.appendChild(live);
      } else if (live.parentNode === status) status.removeChild(live);
    }

    function drawMovers(model) {
      movers.textContent = '';
      function add(label, list, rising) {
        const item = element('div', 'power-journey-mover');
        item.appendChild(element('small', 'power-journey-mover-label', label + (list.length > 1 ? 's' : '')));
        const text = list.length ? list.map(mover => cleanName(mover.name) + ' ' + (rising ? '↑' : '↓') + Math.abs(mover.delta) + ' (' + mover.from + ' → ' + mover.to + ')').join(' · ') : 'No ' + (rising ? 'climbers' : 'drops') + ' at this checkpoint';
        item.appendChild(element('strong', 'power-journey-mover-value', text));
        movers.appendChild(item);
      }
      if (!model.comparison || !model.comparison.available) {
        movers.appendChild(element('span', 'power-journey-mover-empty', 'Movement starts with two comparable checkpoints.'));
        return;
      }
      add('Biggest climber', (model.risers || []).filter(item => item.delta > 0), true);
      add('Biggest drop', (model.fallers || []).filter(item => item.delta < 0), false);
    }

    function drawTable(model) {
      tableHost.textContent = '';
      const table = element('table', 'power-journey-table');
      table.appendChild(element('caption', '', 'Recalculated model rank checkpoints. A dash means no available rank.'));
      const thead = element('thead');
      const header = element('tr');
      const nameHeading = element('th', '', 'Manager');
      nameHeading.setAttribute('scope', 'col');
      header.appendChild(nameHeading);
      model.labels.forEach(label => {
        const cell = element('th', '', label);
        cell.setAttribute('scope', 'col');
        header.appendChild(cell);
      });
      thead.appendChild(header);
      table.appendChild(thead);
      const body = element('tbody');
      model.series.forEach(series => {
        const row = element('tr');
        const name = element('th', '', cleanName(series.name));
        name.setAttribute('scope', 'row');
        row.appendChild(name);
        model.labels.forEach((label, index) => row.appendChild(element('td', '', isRank(series.values[index]) ? '#' + series.values[index] : '—')));
        body.appendChild(row);
      });
      table.appendChild(body);
      tableHost.appendChild(table);
    }

    function drawChart(model, measuredWidth) {
      chart.textContent = '';
      if (!model.labels.length || !model.series.length || typeof document.createElementNS !== 'function') {
        chart.appendChild(element('p', 'power-journey-empty', model.labels.length ? 'The chart is unavailable. Every checkpoint is available in the table below.' : 'Rank history will appear as model checkpoints become available.'));
        return;
      }
      const availableWidth = Math.max(280, Math.floor(chart.clientWidth || measuredWidth - 2));
      const chartWidth = state.range === 'season' && measuredWidth <= 560 ? Math.max(680, availableWidth) : availableWidth;
      const chartHeight = 460;
      const left = 36, right = 120, top = 26, bottom = 58;
      const plotRight = chartWidth - right;
      const plotBottom = chartHeight - bottom;
      const x = index => model.labels.length <= 1 ? plotRight : left + (plotRight - left) * index / (model.labels.length - 1);
      const y = rank => top + (plotBottom - top) * (rank - 1) / 11;
      const svg = svgElement('svg', {class: 'power-journey-svg', viewBox: '0 0 ' + chartWidth + ' ' + chartHeight, width: chartWidth, height: chartHeight, role: 'img', 'aria-label': 'Rank journey for all ' + model.series.length + ' managers. Rank 1 is highest. Full data in the checkpoint table.'});
      svg.style.display = 'block';
      svg.style.width = chartWidth + 'px';
      svg.style.maxWidth = 'none';
      svg.style.fontFamily = 'inherit';
      svg.appendChild(svgElement('title', {}, 'Power rank journey'));
      svg.appendChild(svgElement('desc', {}, 'Straight segments connect available weekly model ranks; missing checkpoints are not connected. ' + (model.liveIndex >= 0 ? 'The dashed final segment and hollow endpoint are live and provisional. ' : '') + CAPTION));
      for (let rank = 1; rank <= 12; rank++) {
        svg.appendChild(svgElement('line', {class: 'power-journey-grid', x1: left, x2: plotRight, y1: y(rank), y2: y(rank), stroke: 'var(--border, #dcded8)', 'stroke-width': 1}));
        svg.appendChild(svgElement('text', {class: 'power-journey-axis', x: left - 9, y: y(rank) + 4, 'text-anchor': 'end', fill: 'var(--text, #252b25)', 'font-size': 12}, rank));
      }
      model.labels.forEach((label, index) => {
        let compact = String((model.rawLabels || [])[index] || label);
        compact = compact.replace(/^Preseason$/i, 'Pre').replace(/^Week\s*(\d+)(?:\s+final)?$/i, 'W$1');
        const isLive = index === model.liveIndex;
        compact = compact.replace(/\s+Live$/i, '');
        const tick = svgElement('text', {class: 'power-journey-axis', x: x(index), y: plotBottom + 23, 'text-anchor': 'middle', fill: 'var(--text, #252b25)', 'font-size': 12});
        tick.appendChild(svgElement('tspan', {x: x(index)}, compact.slice(0, 12)));
        if (isLive) tick.appendChild(svgElement('tspan', {x: x(index), dy: 16, 'font-weight': 700}, 'Live'));
        svg.appendChild(tick);
      });

      function pathData(values, solidOnly) {
        let d = '', connected = false;
        values.forEach((rank, index) => {
          if (!isRank(rank)) { connected = false; return; }
          if (solidOnly && index === model.liveIndex) connected = false;
          d += (connected ? ' L' : ' M') + x(index).toFixed(2) + ' ' + y(rank).toFixed(2);
          connected = true;
        });
        return d.trim();
      }
      const ordered = model.series.filter(series => series.name !== state.focus).concat(model.series.filter(series => series.name === state.focus));
      ordered.forEach(series => {
        const selected = series.name === state.focus;
        const faded = state.focus !== null && !selected;
        const color = colorFor(series.name);
        const attributes = {class: 'power-journey-path', d: pathData(series.values, true), fill: 'none', stroke: color, 'stroke-width': selected ? 3.2 : 2, 'stroke-opacity': faded ? .16 : 1, 'stroke-linejoin': 'miter', 'stroke-linecap': 'round', 'data-manager': series.name};
        const path = svgElement('path', attributes);
        path.style.cursor = 'pointer';
        path.addEventListener('click', () => chooseFocus(series.name));
        svg.appendChild(path);
        const liveIndex = model.liveIndex;
        if (liveIndex > 0 && isRank(series.values[liveIndex - 1]) && isRank(series.values[liveIndex])) {
          const provisional = svgElement('path', Object.assign({}, attributes, {class: 'power-journey-live-path', d: 'M' + x(liveIndex - 1).toFixed(2) + ' ' + y(series.values[liveIndex - 1]).toFixed(2) + ' L' + x(liveIndex).toFixed(2) + ' ' + y(series.values[liveIndex]).toFixed(2), 'stroke-dasharray': '5 5'}));
          provisional.style.cursor = 'pointer';
          provisional.addEventListener('click', () => chooseFocus(series.name));
          svg.appendChild(provisional);
        }
        const hit = svgElement('path', {class: 'power-journey-hit', d: pathData(series.values, false), fill: 'none', stroke: 'transparent', 'stroke-width': 14, 'pointer-events': 'stroke', 'data-manager': series.name, 'aria-hidden': 'true'});
        hit.style.cursor = 'pointer';
        hit.addEventListener('click', () => chooseFocus(series.name));
        svg.appendChild(hit);
        series.values.forEach((rank, index) => {
          if (!isRank(rank)) return;
          const point = svgElement('circle', {class: 'power-journey-point', cx: x(index), cy: y(rank), r: selected ? 2.6 : 1.6, fill: color, 'fill-opacity': faded ? .16 : 1, 'data-manager': series.name});
          point.addEventListener('click', () => chooseFocus(series.name));
          svg.appendChild(point);
        });
      });

      // Keep every direct label fully legible when its line is not highlighted.
      model.series.forEach(series => {
        const last = series.values.length - 1;
        if (last < 0 || !isRank(series.values[last])) return;
        const rank = series.values[last], color = colorFor(series.name);
        const endpoint = svgElement('circle', {class: 'power-journey-endpoint', cx: x(last), cy: y(rank), r: series.name === state.focus ? 4.2 : 3.3, fill: last === model.liveIndex ? 'var(--surface, #fff)' : color, stroke: color, 'stroke-width': 2, 'data-manager': series.name, 'data-live': last === model.liveIndex ? 'true' : 'false'});
        endpoint.style.cursor = 'pointer';
        endpoint.addEventListener('click', () => chooseFocus(series.name));
        svg.appendChild(endpoint);
        svg.appendChild(svgElement('line', {class: 'power-journey-swatch', x1: plotRight + 9, x2: plotRight + 17, y1: y(rank), y2: y(rank), stroke: color, 'stroke-width': 3}));
        const name = cleanName(series.name);
        const shortName = name.length > 12 ? name.slice(0, 11) + '…' : name;
        const label = svgElement('text', {class: 'power-journey-end-label', x: plotRight + 23, y: y(rank) + 4, fill: 'var(--text, #252b25)', 'font-size': 12, 'font-weight': series.name === state.focus ? 700 : 500, 'data-manager': series.name}, '#' + rank + ' ' + shortName);
        label.setAttribute('aria-label', '#' + rank + ' ' + name);
        if (shortName !== name) label.appendChild(svgElement('title', {}, '#' + rank + ' ' + name));
        label.style.cursor = 'pointer';
        label.addEventListener('click', () => chooseFocus(series.name));
        svg.appendChild(label);
      });
      chart.appendChild(svg);
      const missing = model.series.filter(series => !isRank(series.values[series.values.length - 1]));
      if (missing.length) chart.appendChild(element('p', 'power-journey-missing', 'No rank at the latest checkpoint: ' + missing.map(series => cleanName(series.name)).join(', ') + '. Earlier available ranks remain in the chart and table.'));
      if (model.labels.length < 2) chart.appendChild(element('p', 'power-journey-empty', 'The journey starts here. Weekly movement appears after the next checkpoint.'));
      chart.scrollLeft = Math.max(0, Number(state.chartScrollLeft) || 0);
    }

    function redraw() {
      if (disposed) return;
      const measuredWidth = width();
      lastWidth = measuredWidth;
      const previousRange = state.range;
      if (!state.rangeTouched || (state.range !== 'recent' && state.range !== 'season')) state.range = measuredWidth <= 560 ? 'recent' : 'season';
      if (previousRange !== state.range) state.chartScrollLeft = 0;
      section.dataset.range = state.range;
      recent.setAttribute('aria-pressed', state.range === 'recent' ? 'true' : 'false');
      season.setAttribute('aria-pressed', state.range === 'season' ? 'true' : 'false');
      select.value = state.focus === null ? '' : state.focus;
      currentModel = build(state.range);
      if (!currentModel) {
        statusText.textContent = 'The rank journey is unavailable right now.';
        chart.textContent = '';
        chart.appendChild(element('p', 'power-journey-empty', 'The current rankings remain available above.'));
        return;
      }
      drawStatus(currentModel);
      drawMovers(currentModel);
      drawTable(currentModel);
      drawChart(currentModel, measuredWidth);
    }
    function resized() { if (!disposed && width() !== lastWidth) redraw(); }
    redraw();
    if (typeof root.ResizeObserver === 'function') {
      observer = new root.ResizeObserver(resized);
      observer.observe(host);
    } else if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', resized);
      removeResize = () => root.removeEventListener('resize', resized);
    }

    return {dispose() {
      if (disposed) return;
      disposed = true;
      if (observer) observer.disconnect();
      if (removeResize) removeResize();
      cleanup.forEach(remove => remove());
      currentModel = null;
    }};
  }

  return {mount};
});
