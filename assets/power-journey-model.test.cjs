const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const model = require('./power-journey-model.js');

function fixture() {
  const rows = Array.from({length: 12}, (_, index) => ({name: 'Team ' + (index + 1), rank: index + 1, movement: 99, previousRank: 99}));
  return {rows, scoredWeeks: 6, provisional: true, trendLabels: ['Pre', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6 Live'],
    trend: Object.fromEntries(rows.map(row => [row.name, Array(7).fill(row.rank)]))};
}

function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

test('exports the same dependency-free API in a browser', () => {
  const context = {window: {}};
  vm.runInNewContext(fs.readFileSync(require.resolve('./power-journey-model.js'), 'utf8'), context);
  assert.deepEqual(Object.keys(context.window.FarmhoodPowerJourneyModel).sort(), Object.keys(model).sort());
  assert.equal(context.window.FarmhoodPowerJourneyModel.checkpointLabel('W11'), 'Week 11 final');
});

test('checkpoint names distinguish preseason, finalized weeks, and explicit live weeks', () => {
  assert.equal(model.checkpointLabel('Pre'), 'Preseason');
  assert.equal(model.checkpointLabel('W11'), 'Week 11 final');
  assert.equal(model.checkpointLabel('W12 Live'), 'Week 12 Live');
  assert.equal(model.checkpointLabel('  Custom   checkpoint  '), 'Custom checkpoint');
  assert.equal(model.checkpointLabel('x'.repeat(100)).length, 64);
  for (const raw of [null, undefined, {}, [], '']) assert.equal(model.checkpointLabel(raw), 'Checkpoint');
});

test('recent and season preserve all 12 teams, aligned values, and stable ordering without mutation', () => {
  const ranking = freeze(fixture()), recent = model.build(ranking, {range: 'recent'}), season = model.build(ranking, {range: 'season'});
  assert.equal(recent.series.length, 12);
  assert.equal(season.series.length, 12);
  assert.deepEqual(recent.series.map(row => row.name), ranking.rows.map(row => row.name));
  assert.deepEqual(recent.rawLabels, ['W2', 'W3', 'W4', 'W5', 'W6 Live']);
  assert.equal(recent.startIndex, 2);
  assert.equal(season.startIndex, 0);
  assert.equal(season.labels[0], 'Preseason');
  assert.deepEqual(recent.labels, season.labels.slice(2));
  recent.series.forEach((row, index) => assert.deepEqual(row.values, season.series[index].values.slice(2)));
  assert.deepEqual(recent, model.build(ranking, {range: 'recent'}));
});

test('comparison uses the final two full-season labels and treats explicit Live checkpoints as authoritative', () => {
  const ranking = fixture();
  assert.deepEqual(model.comparison(ranking), {available: true, fromLabel: 'Week 5 final', toLabel: 'Week 6 Live', text: 'Week 5 final → Week 6 Live', live: true});
  assert.equal(model.build(ranking).liveIndex, 4);
  assert.equal(model.build(ranking, {range: 'season'}).liveIndex, 6);
  // Uneven upstream roster updates can disagree with the broad phase flag.
  ranking.provisional = false;
  assert.equal(model.comparison(ranking).live, true);
  assert.equal(model.build(ranking).liveIndex, 4);
  ranking.provisional = true; ranking.trendLabels[6] = 'W6';
  assert.equal(model.comparison(ranking).live, false);
  assert.equal(model.build(ranking).liveIndex, -1);
  ranking.trendLabels = ['W5 Live', 'W6'];
  assert.equal(model.build(ranking).liveIndex, -1);
  assert.equal(model.comparison(ranking).live, false);
});

test('movement derives from adjacent checkpoint ranks and ignores cached movement or current rank', () => {
  const ranking = fixture(), row = ranking.rows[4];
  ranking.trend[row.name] = [1, 2, 3, 4, 5, 8, 5];
  assert.deepEqual(model.movement(row, ranking), {available: true, from: 8, to: 5, delta: 3, text: '#8 → #5 · ↑3'});
  ranking.trend[row.name][5] = 2;
  assert.equal(model.movement(row, ranking).text, '#2 → #5 · ↓3');
  ranking.trend[row.name][5] = 5;
  assert.equal(model.movement(row, ranking).text, '#5 → #5 · —');
});

test('gaps and invalid ranks remain null and never bridge a missing previous checkpoint', () => {
  const ranking = fixture(), row = ranking.rows[0];
  ranking.trend[row.name] = [1, 0, null, '4', 13, , 2];
  assert.deepEqual(model.build(ranking, {range: 'season'}).series[0].values, [1, null, null, null, null, null, 2]);
  assert.deepEqual(model.movement(row, ranking), {available: false, from: null, to: null, delta: null, text: '—'});
  for (const value of [0, null, undefined, '3', 13, -1, 2.5, NaN, Infinity, true]) {
    ranking.trend[row.name] = [1, 2, 3, 4, 5, value, 2];
    assert.equal(model.movement(row, ranking).available, false);
    ranking.trend[row.name] = [1, 2, 3, 4, 5, 2, value];
    assert.equal(model.movement(row, ranking).available, false);
  }
});

test('all tied biggest movers are retained and sorted by current rank then name', () => {
  const ranking = fixture();
  ranking.trend['Team 1'][5] = 4;
  ranking.trend['Team 2'][5] = 5;
  ranking.trend['Team 9'][5] = 7;
  ranking.trend['Team 10'][5] = 8;
  ranking.trend['Team 3'][5] = 4;
  const result = model.build(ranking);
  assert.deepEqual(result.risers.map(row => [row.name, row.delta]), [['Team 1', 3], ['Team 2', 3]]);
  assert.deepEqual(result.fallers.map(row => [row.name, row.delta]), [['Team 9', -2], ['Team 10', -2]]);
  assert.equal(result.defaultFocus, 'Team 1');
  ranking.rows[0].rank = 2; ranking.rows[1].rank = 2;
  ranking.rows.reverse();
  assert.deepEqual(model.build(ranking).risers.map(row => row.name), ['Team 1', 'Team 2']);
  ranking.scoredWeeks = 0;
  assert.deepEqual(model.build(ranking).risers, []);
  assert.deepEqual(model.build(ranking).fallers, []);
});

test('focus falls back to a real faller and otherwise the first row without invented movers', () => {
  const ranking = fixture();
  assert.equal(model.build(ranking).defaultFocus, 'Team 1');
  assert.deepEqual(model.build(ranking).risers, []);
  assert.deepEqual(model.build(ranking).fallers, []);
  ranking.trend['Team 12'][5] = 8;
  assert.equal(model.build(ranking).defaultFocus, 'Team 12');
});

test('focus selects the strongest absolute mover with current rank and name as tie-breaks', () => {
  const ranking = fixture();
  ranking.trend['Team 1'][5] = 3; // Rises two positions.
  ranking.trend['Team 12'][5] = 7; // Falls five positions.
  assert.equal(model.build(ranking).defaultFocus, 'Team 12');
  ranking.trend['Team 12'][5] = 10; // Same magnitude; better current rank wins.
  assert.equal(model.build(ranking).defaultFocus, 'Team 1');
  ranking.rows[0].rank = 12;
  ranking.rows.reverse();
  assert.equal(model.build(ranking).defaultFocus, 'Team 1');
});

test('preseason, single final checkpoint, empty, and malformed inputs are safe', () => {
  const ranking = fixture(); ranking.scoredWeeks = 0; ranking.trendLabels = ['Pre'];
  assert.equal(model.build(ranking).comparison.available, false);
  assert.equal(model.movement(ranking.rows[0], ranking).available, false);
  assert.equal(model.build(ranking).series.length, 12);
  ranking.trendLabels = ['W11'];
  assert.deepEqual(model.build(ranking).labels, ['Week 11 final']);
  for (const input of [undefined, null, {}, {rows: null, trendLabels: 'W1'}, {rows: [], trendLabels: []}]) {
    assert.deepEqual(model.build(input), {labels: [], rawLabels: [], startIndex: 0, series: [], liveIndex: -1,
      comparison: {available: false, fromLabel: null, toLabel: null, text: '—', live: false}, risers: [], fallers: [], defaultFocus: null});
  }
  const malformed = model.build({rows: [null, {}, {name: 'Good', rank: '2'}], trendLabels: [null, {}, 'W2'], trend: {Good: [null, 0, 2]}});
  assert.equal(malformed.series.length, 3);
  assert.deepEqual(malformed.series[2], {name: 'Good', rank: null, values: [null, null, 2]});
  assert.equal(malformed.liveIndex, -1);
  assert.deepEqual(model.build({trendLabels: ['Pre', , 'W2']}).labels, ['Preseason', 'Checkpoint', 'Week 2 final']);
});
