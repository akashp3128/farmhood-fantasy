const assert = require('node:assert/strict');
const test = require('node:test');
const live = require('./live.js');
const model = require('./postseason-model.js');
const historical = require('../tests/fixtures/postseason-2025.json');
const copy = value => structuredClone(value);

function snapshot(week = 17) {
  const value = copy(historical.snapshot);
  value.currentWeek = week; value.matchups = copy(historical.weeks[week] || []);
  return value;
}
function bundle(settings = historical.snapshot.playoffSettings) {
  return {state:{leg:17,season_type:'regular',season_start_date:'2025-09-04'},
    league:{league_id:historical.snapshot.leagueId,season:'2025',status:'complete',settings:copy(settings),
      metadata:{division_1:'East',private_owner_note:'not retained'},roster_positions:['QB'],scoring_settings:{pass_td:4}},
    rosters:historical.snapshot.rosters.map(row => ({roster_id:row.rosterId,settings:{wins:row.wins,losses:row.losses,ties:row.ties}})),matchups:[]};
}
const config = {leagueId:historical.snapshot.leagueId,season:2025,regularSeasonWeeks:14};
async function mocked(callback, handler) {
  const before = global.fetch, previousLeague = global.LEAGUE;
  const calls = [];
  global.LEAGUE = {live2026:config}; live.clearMemory();
  global.fetch = async url => {
    calls.push(String(url));
    if (handler) return handler(String(url), calls);
    const data = String(url).endsWith('/winners_bracket') ? historical.winners : String(url).endsWith('/losers_bracket') ? historical.losers : historical.weeks[String(url).split('/').pop()];
    const response = String(url).includes('/matchups/') ? data.map(row => ({roster_id:row.rosterId,matchup_id:row.matchupId,points:row.points})) : data;
    return {ok:true,status:200,json:async () => copy(response)};
  };
  try { await callback(calls); } finally { global.fetch = before; global.LEAGUE = previousLeague; live.clearMemory(); }
}

test('base normalizer captures strict postseason evidence and keeps configured regular-season length', () => {
  const result = live.normalizeBundle(bundle(), config);
  assert.equal(result.schema, 4); assert.equal(result.regularSeasonWeeks, 14); assert.equal(result.lastScoredWeek, 17);
  assert.deepEqual(result.playoffSettings, historical.snapshot.playoffSettings);
  assert.deepEqual(result.divisionMetadata, {division_1:'East'});
  assert.equal(result.playoffSettings.private_owner_note, undefined);
  assert.equal(result.startDate, '2025-09-04');
  assert.equal(result.weekVerified, true);
});

test('base normalization preserves missing, null and unsupported playoff values instead of supplying defaults', () => {
  for (const marker of [undefined, null, '', false, 'NaN', -1]) {
    const settings = copy(historical.snapshot.playoffSettings); settings.playoff_round_type = null;
    if (marker === undefined) delete settings.last_scored_leg; else settings.last_scored_leg = marker;
    const normalized = live.normalizeBundle(bundle(settings), config);
    assert.equal(normalized.lastScoredWeek, null);
    assert.equal(normalized.playoffSettings.playoff_round_type, null);
    assert.equal(model.format(normalized).supported, false);
  }
  const settings = copy(historical.snapshot.playoffSettings); delete settings.playoff_round_type;
  const normalized = live.normalizeBundle(bundle(settings), config);
  assert.equal(Object.hasOwn(normalized.playoffSettings, 'playoff_round_type'), false);
});

test('a legacy standings zero fallback cannot fabricate a verified final postseason record', () => {
  const input = bundle(); delete input.league.metadata.division_1;
  input.rosters[0].settings = {wins:14,losses:0};
  const normalized = live.normalizeBundle(input, config);
  assert.equal(normalized.rosters[0].ties, 0);
  assert.equal(normalized.rosters[0].recordVerified, false);
  const result = model.context({snapshot:normalized,week:17,rows:historical.weeks[17],winners:historical.winners,losers:historical.losers,source:{fresh:true,fetchedAt:Date.now()}});
  assert.equal(result.eligible, false); assert.equal(result.rawReady, false);
  assert.equal(result.proof.snapshot.rosters[0].recordVerified, false);
  assert.equal(model.context(result.proof).eligible, false);
});

test('a global NFL calendar fallback never verifies a missing or invalid league week', () => {
  for (const leg of [undefined,null,'',false,0,1.5,19,'unknown']) {
    const input = bundle(); delete input.league.metadata.division_1;
    if (leg === undefined) delete input.league.settings.leg; else input.league.settings.leg = leg;
    const normalized = live.normalizeBundle(input, config);
    assert.equal(normalized.weekVerified, false);
    const result = model.context({snapshot:normalized,week:17,rows:historical.weeks[17],winners:historical.winners,losers:historical.losers,source:{fresh:true,fetchedAt:Date.now()}});
    assert.equal(result.eligible, false); assert.equal(result.rawReady, false);
    assert.equal(result.proof.snapshot.weekVerified, false);
    assert.equal(model.context(result.proof).eligible, false);
  }
});

test('regular-season and unsupported snapshots make zero bracket requests', async () => {
  await mocked(async calls => {
    const regular = snapshot(12), result = await live.loadPostseason(regular);
    assert.equal(result.bracketStatus, 'preliminary'); assert.deepEqual(result.pairings, []); assert.equal(calls.length, 0);
    const unknown = snapshot(); unknown.playoffSettings.playoff_round_type = null;
    assert.equal((await live.loadPostseason(unknown)).bracketStatus, 'invalid'); assert.equal(calls.length, 0);
  });
});

test('postseason brackets load through exactly two GETs, cache for reuse, and refresh on force', async () => {
  await mocked(async calls => {
    const first = await live.loadPostseason(snapshot());
    assert.equal(first.eligible, true); assert.equal(first.phase.key, 'final'); assert.equal(first.source.fresh, true);
    assert.equal(calls.length, 2); assert.ok(calls.every(url => /\/(winners|losers)_bracket$/.test(url)));
    await live.loadPostseason(snapshot()); assert.equal(calls.length, 2);
    await live.loadPostseason(snapshot(), {force:true}); assert.equal(calls.length, 4);
    assert.deepEqual(model.context(first.proof), first);
  });
});

test('concurrent loads including force deduplicate pending bracket requests', async () => {
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  await mocked(async calls => {
    const first = live.loadPostseason(snapshot()), second = live.loadPostseason(snapshot(), {force:true});
    assert.equal(calls.length, 2); release();
    const results = await Promise.all([first, second]);
    assert.equal(calls.length, 2); assert.ok(results.every(result => result.eligible));
  }, async url => {await gate; return {ok:true,status:200,json:async () => copy(url.endsWith('/winners_bracket') ? historical.winners : historical.losers)};});
});

test('the one-minute postseason TTL expires without using stale official proof', async () => {
  const originalNow = Date.now; let now = Date.UTC(2026, 10, 29);
  Date.now = () => now;
  try {
    await mocked(async calls => {
      await live.loadPostseason(snapshot()); now += 59_999;
      await live.loadPostseason(snapshot()); assert.equal(calls.length, 2);
      now += 2; const result = await live.loadPostseason(snapshot());
      assert.equal(calls.length, 4); assert.equal(result.source.fetchedAt, now); assert.equal(result.eligible, true);
    });
  } finally { Date.now = originalNow; }
});

test('a failed forced refresh is typed unavailable and never promotes cached bracket rows', async () => {
  let fail = false;
  await mocked(async calls => {
    assert.equal((await live.loadPostseason(snapshot())).eligible, true); fail = true;
    const result = await live.loadPostseason(snapshot(), {force:true});
    assert.equal(calls.length, 4); assert.equal(result.bracketStatus, 'unavailable'); assert.equal(result.source.fresh, false);
    assert.equal(result.eligible, false); assert.deepEqual(result.pairings, []); assert.deepEqual(result.brackets, {winners:[],consolation:[]});
    assert.equal(model.context(result.proof).eligible, false);
  }, async url => {
    if (fail) throw new Error('Sleeper offline');
    return {ok:true,status:200,json:async () => copy(url.endsWith('/winners_bracket') ? historical.winners : historical.losers)};
  });
});

test('a stale league snapshot cannot reuse fresh cached brackets or trigger extra requests', async () => {
  await mocked(async calls => {
    await live.loadPostseason(snapshot()); const stale = snapshot(); stale.stale = true;
    const result = await live.loadPostseason(stale, {force:true});
    assert.equal(calls.length, 2); assert.equal(result.bracketStatus, 'unavailable'); assert.equal(result.proof.snapshot.stale, true);
    assert.equal(model.context(result.proof).bracketStatus, 'unavailable'); assert.deepEqual(result.pairings, []);
  });
});

test('one bad bracket response fails closed rather than substituting an empty official bracket', async () => {
  for (const bad of [null, {}, 'not an array']) {
    await mocked(async calls => {
      const result = await live.loadPostseason(snapshot());
      assert.equal(calls.length, 2); assert.equal(result.bracketStatus, 'unavailable'); assert.equal(result.eligible, false);
    }, async url => ({ok:true,status:200,json:async () => url.endsWith('/winners_bracket') ? copy(historical.winners) : bad}));
  }
});

test('a complete league at Week 18 retains Week 17 context and loads Week 17 rows', async () => {
  await mocked(async calls => {
    const completed = snapshot(18); completed.matchups = [];
    const result = await live.loadPostseason(completed);
    assert.equal(result.week, 17); assert.equal(result.eligible, true); assert.equal(result.phase.key, 'final');
    assert.equal(calls.length, 3); assert.ok(calls.some(url => url.endsWith('/matchups/17')));
  });
});

test('explicit historical rows avoid an extra weekly request and do not change bracket IDs', async () => {
  await mocked(async calls => {
    const result = await live.loadPostseason(snapshot(), {week:16,rows:copy(historical.weeks[16])});
    assert.equal(calls.length, 2); assert.equal(result.eligible, true);
    const pair = result.pairings.find(row => row.bracket === 'winners' && row.bracketMatchId === 3);
    assert.equal(pair.matchupId, 1);
  });
});

test('a failed requested-week feed makes the entire proof unavailable', async () => {
  await mocked(async calls => {
    const result = await live.loadPostseason(snapshot(18));
    assert.equal(calls.length, 3); assert.equal(result.bracketStatus, 'unavailable'); assert.equal(result.eligible, false);
  }, async url => {
    if (url.includes('/matchups/')) throw new Error('Week feed unavailable');
    return {ok:true,status:200,json:async () => copy(url.endsWith('/winners_bracket') ? historical.winners : historical.losers)};
  });
});

test('NFL schedule normalization is exported for independently captured started-game proof', () => {
  const games = live.normalizeSchedule([{week:15,home:'BUF',away:'NYJ',status:'in_game'}], 15);
  assert.equal(games.BUF.status, 'live'); assert.equal(games.NYJ.status, 'live');
});

function postseasonForecast() {
  return {snapshot:{season:2026,status:'in_season',currentWeek:15,regularSeasonWeeks:14,rosterPositions:['RB','FLEX'],
    rosters:[{rosterId:1,name:'Alpha',wins:10,losses:4,ties:0},{rosterId:2,name:'Bravo',wins:8,losses:6,ties:0}],
    matchups:[{rosterId:1,matchupId:1,points:0,starters:['1','2'],players:['1','2'],starterPoints:[0,null],playerPoints:{1:0}},
      {rosterId:2,matchupId:1,points:0,starters:['3','4'],players:['3','4'],starterPoints:[null,null],playerPoints:{}}]},
    feed:{source:'test',players:{1:{id:'1',name:'Locked zero',position:'RB',team:'BUF',projection:20},
      2:{id:'2',name:'Future starter',position:'WR',team:'NYJ',projection:10},
      3:{id:'3',name:'Bravo one',position:'RB',team:'KC',projection:15},4:{id:'4',name:'Bravo two',position:'WR',team:'DAL',projection:12}},
      games:{BUF:{status:'live'},NYJ:{status:'pre_game'},KC:{status:'pre_game'},DAL:{status:'pre_game'}}}};
}

test('a postseason Thursday locked zero upgrades the outlook to live without adding its full projection', () => {
  const fixture = postseasonForecast(), watch = live.lineupWatch(fixture.snapshot, fixture.feed);
  const alpha = watch.teams.find(team => team.rosterId === 1);
  assert.equal(watch.phase.key, 'live'); assert.equal(alpha.currentScore, 0);
  assert.equal(alpha.lockedStarterCount, 1); assert.equal(alpha.remainingProjection, 10);
  assert.equal(alpha.projection, 10); assert.equal(alpha.pregameProjection, 30);
  assert.equal(alpha.forecastStatus, 'complete'); assert.equal(watch.projectionCoverage, 1);
});

test('unknown postseason starter game status suppresses forecasts even with complete player projections', () => {
  for (const game of [undefined,{status:''},{status:'unknown'}]) {
    const fixture = postseasonForecast(); fixture.feed.games.NYJ = game;
    const watch = live.lineupWatch(fixture.snapshot, fixture.feed), alpha = watch.teams.find(team => team.rosterId === 1), matchup = watch.matchups[0];
    assert.equal(alpha.remainingProjection, null); assert.equal(alpha.projection, null); assert.equal(alpha.forecastStatus, 'incomplete');
    assert.deepEqual(alpha.missingGameStatusPlayers.map(player => player.id), ['2']);
    assert.equal(matchup.forecastStatus, 'incomplete'); assert.equal(matchup.predictedWinner, null); assert.equal(matchup.winProbability, null);
    assert.equal(matchup.currentScoreA, 0); assert.equal(matchup.projectionB, 27);
    assert.deepEqual(matchup.missingGameStatusPlayers.map(player => [player.id,player.manager,player.side]), [['2','Alpha','A']]);
    assert.equal(watch.projectionCoverage, 1);
  }
});

test('the postseason game-status guard does not change regular-season projection semantics', () => {
  const fixture = postseasonForecast(); fixture.snapshot.currentWeek = 12; fixture.snapshot.rosters.forEach(roster => {roster.wins = 8;roster.losses = 3;});
  delete fixture.feed.games.NYJ;
  const watch = live.lineupWatch(fixture.snapshot, fixture.feed), alpha = watch.teams.find(team => team.rosterId === 1);
  assert.equal(alpha.projection, 10); assert.equal(alpha.forecastStatus, 'complete'); assert.deepEqual(alpha.missingGameStatusPlayers, []);
});

test('unknown postseason game statuses do not themselves prove kickoff or a locked starter', () => {
  const fixture = postseasonForecast(); Object.keys(fixture.feed.games).forEach(team => {fixture.feed.games[team] = {status:'unknown'};});
  const watch = live.lineupWatch(fixture.snapshot, fixture.feed);
  assert.equal(watch.phase.key, 'postseason'); assert.equal(watch.teams[0].startedAtCapture, false);
  assert.equal(watch.teams[0].lockedStarterCount, 0); assert.equal(watch.teams[0].projection, null);
});
