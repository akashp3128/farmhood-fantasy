const assert = require('node:assert/strict');
const test = require('node:test');
const model = require('./postseason-model.js');
const historical = require('../tests/fixtures/postseason-2025.json');
const copy = value => structuredClone(value);

function fixture(week = 17, scheduled = false) {
  const data = copy(historical);
  const input = {snapshot:data.snapshot, week, rows:data.weeks[week], winners:data.winners, losers:data.losers,
    source:{fresh:true, fetchedAt:Date.UTC(2026, 10, 29)}};
  if (scheduled) {
    input.snapshot.currentWeek = week; input.snapshot.lastScoredWeek = week - 1;
    input.snapshot.status = 'in_season';
    input.snapshot.playoffSettings.leg = week; input.snapshot.playoffSettings.last_scored_leg = week - 1;
    input.rows.forEach(row => {row.points = 0;});
    [input.winners, input.losers].forEach(bracket => bracket.filter(row => row.r >= week - 14).forEach(row => {
      row.w = null; row.l = null;
      ['t1', 't2'].forEach(key => {if (row[key + '_from']) row[key] = null;});
    }));
  }
  return input;
}

test('the supported current profile has explicit boundaries and never infers seeds', () => {
  assert.deepEqual(model.format(historical.snapshot), {supported:true,regularSeasonWeeks:14,playoffWeekStart:15,endWeek:17,championshipEndWeek:17,rounds:3,roundWeeks:1,reason:null});
  assert.equal(model.format({settings:historical.snapshot.playoffSettings}).supported, true);
  const result = model.context(fixture());
  assert.equal(result.eligible, true);
  assert.equal(JSON.stringify(result).includes('"seed"'), false);
});

for (const key of ['start_week', 'playoff_teams', 'playoff_week_start', 'playoff_round_type', 'playoff_seed_type', 'playoff_type', 'league_average_match']) {
  test(`missing, null, boolean, blank, or unknown ${key} cannot become supported zero`, () => {
    for (const value of [undefined, null, false, '', ' ', 99, {}, []]) {
      const snapshot = copy(historical.snapshot);
      if (value === undefined) delete snapshot.playoffSettings[key]; else snapshot.playoffSettings[key] = value;
      const rules = model.format(snapshot);
      assert.equal(rules.supported, false, String(value)); assert.equal(rules.endWeek, null);
    }
  });
}

test('changed regular-season rules, divisions, and unsupported round lengths fail closed', () => {
  for (const mutate of [s => {s.regularSeasonWeeks = 13;}, s => {s.playoffSettings.divisions = 2;},
    s => {s.divisionMetadata = {division_1:'East'};}, s => {s.playoffSettings.playoff_round_type = 1;}]) {
    const snapshot = copy(historical.snapshot); mutate(snapshot); assert.equal(model.format(snapshot).supported, false);
  }
});

test('Week 12 populated bracket rows are preliminary with no official field', () => {
  const input = fixture(15);
  input.snapshot.currentWeek = 12; input.snapshot.lastScoredWeek = 11;
  input.snapshot.rosters.forEach(roster => {roster.wins = 7; roster.losses = 4;});
  const result = model.context(input);
  assert.equal(result.bracketStatus, 'preliminary'); assert.equal(result.rawReady, false); assert.equal(result.eligible, false);
  for (const key of ['pairings', 'activeRosterIds', 'byes', 'idleRosterIds']) assert.deepEqual(result[key], []);
  assert.deepEqual(result.brackets, {winners:[], consolation:[]});
});

test('the real 2025 brackets join by roster pair, not weekly versus bracket match ID', () => {
  const result = model.context(fixture(16));
  assert.equal(result.eligible, true); assert.equal(result.phase.key, 'final');
  assert.equal(result.pairings.length, 6); assert.equal(result.activeRosterIds.length, 12);
  const semifinal = result.pairings.find(pair => pair.bracket === 'winners' && pair.bracketMatchId === 3);
  assert.equal(semifinal.matchupId, 1); assert.deepEqual([semifinal.rosterIdA, semifinal.rosterIdB], [4, 9]);
  assert.equal(result.pairings.find(pair => pair.bracket === 'winners' && pair.placement === 5).label, 'Placement');
  assert.deepEqual(result.byes, []); assert.deepEqual(result.idleRosterIds, []);
});

test('verified direct second-round entrants are byes only during the first round', () => {
  const first = model.context(fixture(15));
  assert.equal(first.eligible, true); assert.deepEqual(first.byes, [4, 5, 6, 7]);
  assert.deepEqual(first.byeEntries.filter(entry => entry.bracket === 'winners').map(entry => entry.rosterId), [4, 6]);
  assert.deepEqual(first.idleRosterIds, []);
  const final = model.context(fixture(17));
  assert.deepEqual(final.byes, []); assert.deepEqual(final.idleRosterIds, [1, 8, 10, 11]);
  assert.equal(final.pairings.find(pair => pair.bracket === 'consolation' && pair.placement === 1).label, 'Consolation Final');
  assert.equal(final.pairings.find(pair => pair.bracket === 'winners' && pair.placement === 3).label, 'Third Place');
});

test('reported lower-score consolation advancement remains valid and never becomes a championship', () => {
  const result = model.context(fixture(17));
  const final = result.pairings.find(pair => pair.bracket === 'consolation' && pair.placement === 1);
  assert.equal(result.eligible, true); assert.equal(result.phase.key, 'final');
  assert.equal(final.winnerRosterId, 2); assert.ok(final.scoreA < final.scoreB); assert.equal(final.label, 'Consolation Final');
});

test('scheduled zero scores are valid and official NFL started state changes phase to live', () => {
  const input = fixture(15, true), scheduled = model.context(input);
  assert.equal(scheduled.eligible, true); assert.equal(scheduled.phase.key, 'scheduled');
  assert.equal(scheduled.pairings[0].scoreA, 0);
  input.games = {AAA:{status:'live'}};
  assert.equal(model.context(input).phase.key, 'live');
  input.games = []; input.rows[0].points = -1;
  assert.equal(model.context(input).phase.key, 'live');
});

test('the scoring marker alone cannot settle bracket games or create a late preview', () => {
  const input = fixture(15, true); input.snapshot.lastScoredWeek = 15;
  const result = model.context(input);
  assert.equal(result.rawReady, true); assert.equal(result.eligible, false); assert.equal(result.phase.key, 'unverified');
  assert.equal(result.settlementProof.weekFinal, false); assert.deepEqual(result.pairings, []);
});

test('reported results without a final scoring marker cannot create final phase', () => {
  const input = fixture(17); input.snapshot.lastScoredWeek = 16;
  const result = model.context(input);
  assert.equal(result.eligible, true); assert.equal(result.phase.key, 'live'); assert.equal(result.settlementProof.weekFinal, false);
});

test('tied playoff scores require reported advancement and never select a seed', () => {
  const input = fixture(15, true);
  input.rows.forEach(row => {row.points = 0;});
  assert.equal(model.context(input).phase.key, 'scheduled');
  const final = fixture(15); final.rows.forEach(row => {row.points = 0;});
  const result = model.context(final);
  assert.equal(result.eligible, true); assert.equal(result.phase.key, 'final');
  assert.equal(result.pairings[0].winnerRosterId, 9);
});

test('unequal championship scores conflicting with a reported winner block eligibility and finality', () => {
  const input = fixture(17); input.rows.find(row => row.rosterId === 4).points = 999;
  const result = model.context(input);
  assert.equal(result.rawReady, true); assert.equal(result.eligible, false); assert.equal(result.phase.key, 'unverified');
});

test('raw roster and weekly API rows normalize custom scores and reconstruct frozen proof', () => {
  const input = fixture(17);
  input.snapshot.rosters = input.snapshot.rosters.map(({rosterId, ...settings}) => ({roster_id:rosterId, settings}));
  input.rows = input.rows.map(row => ({roster_id:row.rosterId,matchup_id:row.matchupId,points:String(row.points),custom_points:null}));
  input.rows.find(row => row.roster_id === 6).custom_points = 200;
  const result = model.context(input);
  assert.equal(result.eligible, true); assert.equal(result.pairings[0].scoreB, 200);
  assert.equal(typeof result.proof.rows[0].points, 'number');
  assert.deepEqual(model.context(JSON.parse(JSON.stringify(result.proof))), result);
});

test('stale and failed sources cannot be laundered through frozen proof', () => {
  for (const mutate of [input => {input.source.fresh = false;}, input => {input.snapshot.stale = true;}, input => {input.source.fetchedAt = null;}]) {
    const input = fixture(); mutate(input);
    const result = model.context(input), rebuilt = model.context(result.proof);
    assert.equal(result.bracketStatus, 'unavailable'); assert.equal(rebuilt.bracketStatus, 'unavailable');
    assert.equal(rebuilt.eligible, false); assert.deepEqual(result.pairings, []);
  }
});

test('asynchronous regular-season totals, missing markers, and unknown rosters block readiness', () => {
  for (const mutate of [input => {input.snapshot.rosters[0].losses--;}, input => {input.snapshot.lastScoredWeek = null;},
    input => {input.snapshot.rosters[0].rosterId = 2;}, input => {input.snapshot.rosters.pop();}, input => {input.snapshot.status = 'pre_draft';}]) {
    const input = fixture(); mutate(input); const result = model.context(input);
    assert.equal(result.rawReady, false); assert.equal(result.eligible, false); assert.deepEqual(result.pairings, []);
  }
});

test('unresolved future slots are preserved, not filled from preliminary roster IDs', () => {
  const input = fixture(15, true);
  input.winners.find(row => row.m === 3).t2 = 9;
  const result = model.context(input);
  assert.equal(result.rawReady, true); assert.equal(result.eligible, true);
  const future = result.brackets.winners.find(row => row.matchId === 3);
  assert.equal(future.slots[1].rosterId, null); assert.equal(future.slots[1].reportedRosterId, 9);
  input.week = 16; input.rows = copy(historical.weeks[16]);
  assert.equal(model.context(input).eligible, false);
});

test('malformed bracket topology, dangling references, duplicate identities and placements fail closed', () => {
  const mutations = [input => {input.winners[1].m = 1;}, input => {input.winners[2].t2_from = {w:999};},
    input => {input.winners[0].t1_from = {w:6};}, input => {input.winners[2].t2_from = {w:3};},
    input => {input.winners[6].p = 1;}, input => {input.winners[5].w = 999;}, input => {input.winners[5].w = 4;},
    input => {input.winners[0].t1 = 999;}, input => {input.losers[0].t1 = 10;},
    input => {input.winners[2].t2 = 1;}, input => {input.winners[0].t1 = {x:1};},
    input => {input.winners[0].w = null;}];
  for (const mutate of mutations) {
    const input = fixture(); mutate(input); const result = model.context(input);
    assert.equal(result.bracketStatus, 'invalid'); assert.equal(result.eligible, false); assert.deepEqual(result.pairings, []);
  }
});

test('unresolved progression must prove exact six-team roles before any first-round pairing is official', () => {
  const mutations = [
    input => {
      const semi = input.winners.find(row => row.m === 3), fifth = input.winners.find(row => row.p === 5);
      semi.t1 = null; semi.t1_from = {w:1}; fifth.t1 = 4; delete fifth.t1_from;
    },
    input => {input.winners.find(row => row.m === 4).t2_from = {w:1};},
    input => {input.winners.find(row => row.m === 3).t2_from = {l:1};},
    input => {input.winners.find(row => row.p === 5).t1_from = {w:1};},
    input => {input.winners.find(row => row.p === 5).t1_from = {l:2};},
    input => {input.winners.find(row => row.p === 1).t1_from = {l:3};},
    input => {input.winners.find(row => row.p === 1).t1_from = {w:4};},
    input => {input.winners.find(row => row.p === 3).t1_from = {w:3};},
    input => {input.losers.find(row => row.p === 3).t1_from = {l:4};}
  ];
  for (const mutate of mutations) {
    const input = fixture(15, true); mutate(input);
    const result = model.context(input);
    assert.equal(result.bracketStatus, 'invalid'); assert.equal(result.rawReady, false); assert.equal(result.eligible, false);
    assert.deepEqual(result.byes, []); assert.deepEqual(result.pairings, []);
    assert.equal(model.context(result.proof).eligible, false);
  }
  const valid = model.context(fixture(15, true));
  assert.equal(valid.eligible, true);
  assert.equal(valid.byeEntries.filter(entry => entry.bracket === 'winners').length, 2);
  assert.equal(valid.byeEntries.filter(entry => entry.bracket === 'consolation').length, 2);
});

test('explicit week and record verification failures remain failed in captured proof', () => {
  for (const mutate of [input => {input.snapshot.weekVerified = false;},input => {input.snapshot.rosters[0].recordVerified = false;}]) {
    const input = fixture(); mutate(input); const result = model.context(input);
    assert.equal(result.eligible, false); assert.equal(model.context(result.proof).eligible, false);
  }
  const input = fixture(); input.snapshot.weekVerified = false;
  assert.equal(model.context(input).proof.snapshot.weekVerified, false);
});

test('legacy bracket source objects resolve only from reported results', () => {
  const input = fixture(17), row = input.winners.find(row => row.m === 6);
  row.t1 = {w:3}; delete row.t1_from;
  assert.equal(model.context(input).eligible, true);
});

test('missing, duplicate, unknown, mismatched, or extra weekly pairs never become eligible', () => {
  const mutations = [input => {input.rows.pop();}, input => {input.rows[0].rosterId = 2;},
    input => {input.rows[0].rosterId = 999;}, input => {input.rows.find(row => row.rosterId === 4).matchupId = 3;},
    input => {input.rows.find(row => row.rosterId === 1).matchupId = 10; input.rows.find(row => row.rosterId === 8).matchupId = 10;},
    input => {input.rows.find(row => row.rosterId === 4).points = null;},
    input => {input.rows.find(row => row.rosterId === 4).points = 'NaN';},
    input => {input.rows.find(row => row.rosterId === 4).matchupId = 0;}];
  for (const mutate of mutations) {
    const input = fixture(); mutate(input); const result = model.context(input);
    assert.equal(result.rawReady, true); assert.equal(result.eligible, false); assert.deepEqual(result.pairings, []);
    assert.deepEqual(result.activeRosterIds, []); assert.deepEqual(result.idleRosterIds, []);
  }
});

test('a completed league remains eligible for Week 17 with current league Week 18', () => {
  const input = fixture(17); input.snapshot.currentWeek = 18;
  const result = model.context(input);
  assert.equal(result.eligible, true); assert.equal(result.phase.key, 'final'); assert.equal(result.week, 17);
});

test('empty, unavailable, future, and out-of-season sources have distinct safe states', () => {
  const input = fixture(); input.winners = [];
  assert.equal(model.context(input).bracketStatus, 'awaiting');
  input.winners = null; assert.equal(model.context(input).bracketStatus, 'unavailable');
  const future = fixture(17); future.snapshot.currentWeek = 16;
  assert.equal(model.context(future).eligible, false);
  const pastEnd = fixture(17); pastEnd.week = 18;
  assert.equal(model.context(pastEnd).eligible, false);
});

test('the pure helper does not mutate any supplied league evidence', () => {
  const input = fixture(), before = copy(input); model.context(input); assert.deepEqual(input, before);
});
