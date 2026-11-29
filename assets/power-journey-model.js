/* Read-only rank checkpoints recalculated with the current power model. */
(function(root, factory) {
  const api = factory();
  if (root) root.FarmhoodPowerJourneyModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  'use strict';

  const rank = value => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12 ? value : null;
  const source = ranking => ranking && typeof ranking === 'object' ? ranking : {};
  const rawLabels = ranking => Array.isArray(ranking.trendLabels) ? ranking.trendLabels : [];
  const plainLabel = raw => typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '';
  // Checkpoint labels are authoritative: uneven roster refreshes can briefly
  // disagree with the broader phase/provisional flag. Never style a Live point as final.
  const explicitlyLive = raw => /\bLive$/i.test(plainLabel(raw));
  const nameOf = row => row && typeof row.name === 'string' ? row.name : '';
  const unavailable = () => ({available: false, from: null, to: null, delta: null, text: '—'});

  function checkpointLabel(raw) {
    const label = plainLabel(raw);
    if (/^Pre(?:season)?$/i.test(label)) return 'Preseason';
    const week = label.match(/^W(\d+)(?:\s+(Live))?$/i);
    if (week) return ('Week ' + week[1] + (week[2] ? ' Live' : ' final')).slice(0, 64);
    return label.slice(0, 64) || 'Checkpoint';
  }

  function comparison(ranking) {
    ranking = source(ranking);
    const labels = rawLabels(ranking);
    if (labels.length < 2) return {available: false, fromLabel: null, toLabel: null, text: '—', live: false};
    const fromLabel = checkpointLabel(labels[labels.length - 2]), toLabel = checkpointLabel(labels[labels.length - 1]);
    return {available: true, fromLabel, toLabel, text: fromLabel + ' → ' + toLabel,
      live: explicitlyLive(labels[labels.length - 1])};
  }

  function movement(row, ranking) {
    ranking = source(ranking);
    const labels = rawLabels(ranking), name = nameOf(row), trend = ranking.trend;
    if (labels.length < 2 || !name || !trend || !Object.prototype.hasOwnProperty.call(trend, name) || !Array.isArray(trend[name])) return unavailable();
    // Use the adjacent checkpoints, not the last two nonmissing observations.
    const values = trend[name], from = rank(values[labels.length - 2]), to = rank(values[labels.length - 1]);
    if (from === null || to === null) return unavailable();
    const delta = from - to;
    return {available: true, from, to, delta, text: '#' + from + ' → #' + to + ' · ' + (delta > 0 ? '↑' + delta : delta < 0 ? '↓' + Math.abs(delta) : '—')};
  }

  function build(ranking, options) {
    ranking = source(ranking);
    const allLabels = rawLabels(ranking), startIndex = options && options.range === 'season' ? 0 : Math.max(0, allLabels.length - 5);
    const selectedLabels = allLabels.slice(startIndex), rows = Array.isArray(ranking.rows) ? ranking.rows : [], trend = ranking.trend;
    const series = rows.map(row => {
      const name = nameOf(row), history = name && trend && Object.prototype.hasOwnProperty.call(trend, name) && Array.isArray(trend[name]) ? trend[name] : [];
      return {name, rank: rank(row && row.rank), values: Array.from({length: selectedLabels.length}, (_, index) => rank(history[startIndex + index]))};
    });
    const movers = typeof ranking.scoredWeeks === 'number' && Number.isFinite(ranking.scoredWeeks) && ranking.scoredWeeks > 0 ? rows.map((row, index) => Object.assign({}, series[index], movement(row, ranking))).filter(item => item.available) : [];
    const biggestRise = Math.max(0, ...movers.map(item => item.delta)), biggestFall = Math.min(0, ...movers.map(item => item.delta));
    const sortMovers = (a, b) => (a.rank === null ? 13 : a.rank) - (b.rank === null ? 13 : b.rank) || a.name.localeCompare(b.name);
    const risers = movers.filter(item => biggestRise > 0 && item.delta === biggestRise).sort(sortMovers);
    const fallers = movers.filter(item => biggestFall < 0 && item.delta === biggestFall).sort(sortMovers);
    const strongestMover = risers.concat(fallers).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || sortMovers(a, b))[0];
    return {labels: Array.from(selectedLabels, checkpointLabel), rawLabels: selectedLabels, startIndex, series,
      liveIndex: selectedLabels.length && explicitlyLive(selectedLabels[selectedLabels.length - 1]) ? selectedLabels.length - 1 : -1,
      comparison: comparison(ranking), risers, fallers,
      defaultFocus: (strongestMover || series[0] || {}).name || null};
  }

  return {checkpointLabel, comparison, movement, build};
});
