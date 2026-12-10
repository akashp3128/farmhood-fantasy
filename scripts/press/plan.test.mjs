import assert from 'node:assert/strict';
import test from 'node:test';
import { automaticArticleId, buildAutomaticPlan, completedThroughWeek, planAutomaticEdition } from './plan.mjs';
import { postseasonFactsFixture } from '../../tests/helpers/press-postseason.mjs';

const league = (week = 3) => ({ league_id: '1377086848295260160', season: '2026', settings: { leg: week } });
const rosters = (games) => Array.from({ length: 12 }, (_, index) => ({ roster_id: index + 1, settings: { wins: games, losses: 0, ties: 0 } }));

test('plans only the latest finalized recap, even with a historical backlog', () => {
  const plan = planAutomaticEdition({
    edition: 'recap', league: league(4), rosters: rosters(3),
    publishedIds: new Set(['2026-week-01-recap']),
    predictionsByWeek: new Map([[2, { state: 'locked_original' }], [3, { state: 'locked_late' }]])
  });
  assert.equal(plan.shouldRun, true);
  assert.equal(plan.week, 3);
  assert.equal(plan.articleId, '2026-week-03-recap');
});

test('plans a results-only recap for the latest final without inventing forecast lineage', () => {
  const plan = planAutomaticEdition({
    edition: 'recap', league: league(5), rosters: rosters(4),
    publishedIds: new Set(['2026-week-01-recap', '2026-week-02-recap']),
    predictionsByWeek: new Map([[3, { state: 'locked_original' }]])
  });
  assert.equal(plan.shouldRun, true);
  assert.equal(plan.week, 4);
});

test('scheduled retries skip a published latest recap rather than buying historical articles', () => {
  const input = { edition: 'recap', league: league(10), rosters: rosters(9), publishedIds: new Set(['2026-week-09-recap']) };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const plan = planAutomaticEdition(input);
    assert.equal(plan.shouldRun, false);
    assert.equal(plan.week, 9);
    assert.match(plan.reason, /latest finalized week.*already has a Recap/);
  }
  const backfill = planAutomaticEdition({ ...input, requestedWeek: '5' });
  assert.equal(backfill.shouldRun, true);
  assert.equal(backfill.week, 5);
});

test('never plans an unfinished or nonexistent first-week recap', () => {
  for (const input of [
    { league: league(1), rosters: rosters(0) },
    { league: league(5), rosters: rosters(4), requestedWeek: '5' },
    { league: league(2), rosters: rosters(1), startWeek: 2 }
  ]) assert.equal(planAutomaticEdition({ edition: 'recap', ...input }).shouldRun, false);
});

test('plans a finalized recap even when no Preview or Weekend Outlook ledger exists', () => {
  const plan = planAutomaticEdition({ edition: 'recap', league: league(6), rosters: rosters(5), publishedIds: new Set(), requestedWeek: '5' });
  assert.equal(plan.shouldRun, true);
  assert.equal(plan.week, 5);
});

test('skips recap planning before any paid request when every final is published', () => {
  const plan = planAutomaticEdition({
    edition: 'recap', league: league(3), rosters: rosters(2),
    publishedIds: new Set(['2026-week-01-recap', '2026-week-02-recap']),
    predictionsByWeek: new Map()
  });
  assert.equal(plan.shouldRun, false);
  assert.match(plan.reason, /already has a Recap/);
});

test('plans one waiver report for the current Sleeper leg', () => {
  const first = planAutomaticEdition({ edition: 'waiver', league: league(6), rosters: rosters(5), publishedIds: new Set() });
  assert.equal(first.shouldRun, true);
  assert.equal(first.week, 6);
  assert.equal(first.articleId, '2026-week-06-waiver-recap');
  const duplicate = planAutomaticEdition({ edition: 'waiver', league: league(6), rosters: rosters(5), publishedIds: new Set([first.articleId]) });
  assert.equal(duplicate.shouldRun, false);
});

test('never creates a late outlook over an original preview or prediction ledger', () => {
  const preview = planAutomaticEdition({ edition: 'late-preview', league: league(3), rosters: rosters(2), publishedIds: new Set(['2026-week-03-preview']) });
  assert.equal(preview.shouldRun, false);
  const ledger = planAutomaticEdition({ edition: 'late-preview', league: league(3), rosters: rosters(2), publishedIds: new Set(), predictionsByWeek: new Map([[3, { state: 'published_prelock' }]]) });
  assert.equal(ledger.shouldRun, false);
});

test('supports an explicit manual week without calendar arithmetic', () => {
  const plan = planAutomaticEdition({ edition: 'waiver', league: league(7), rosters: rosters(6), publishedIds: new Set(), requestedWeek: '5' });
  assert.equal(plan.week, 5);
  assert.equal(automaticArticleId('waiver', 2026, 5), '2026-week-05-waiver-recap');
  assert.equal(completedThroughWeek(rosters(6)), 6);
});

test('postseason recaps use verified scoring markers and bracket settlement beyond frozen regular records', () => {
  for (const week of [15, 16, 17]) {
    const fixture = postseasonFactsFixture({ week, phase: 'final' });
    const input = { edition: 'recap', league: fixture.league, rosters: fixture.rawRosters, postseasonByWeek: new Map([[week, fixture.context()]]) };
    const plan = planAutomaticEdition(input);
    assert.equal(plan.shouldRun, true);
    assert.equal(plan.week, week);
    assert.equal(completedThroughWeek(fixture.rawRosters), 14);
    const retry = planAutomaticEdition({ ...input, publishedIds: new Set([plan.articleId]), postseasonByWeek: new Map() });
    assert.equal(retry.published, true);
    assert.equal(retry.shouldRun, false);
    assert.equal(retry.week, week, 'retry cannot backfill a different week');
  }
});

test('postseason planning never trusts a claimed final over unresolved source proof', () => {
  const fixture = postseasonFactsFixture({ mutate: ({ base }) => { base.lastScoredWeek = 15; base.playoffSettings.last_scored_leg = 15; } });
  const claimed = { ...fixture.context(), eligible: true, phase: { key: 'final' }, settlementProof: { weekFinal: true } };
  const plan = planAutomaticEdition({ edition: 'recap', league: fixture.league, rosters: fixture.rawRosters, postseasonByWeek: new Map([[15, claimed]]) });
  assert.equal(plan.shouldRun, false);
  assert.equal(plan.week, 15);
  assert.match(plan.reason, /lacks verified postseason final settlement/);
});

test('postseason outlooks stop after the championship while published previews remain zero-cost substitutes', () => {
  const fixture = postseasonFactsFixture({ week: 17 });
  const input = { edition: 'late-preview', league: fixture.league, rosters: fixture.rawRosters, postseasonByWeek: new Map([[17, fixture.context()]]) };
  assert.equal(planAutomaticEdition(input).shouldRun, true);
  assert.equal(planAutomaticEdition({ ...input, requestedWeek: 18 }).shouldRun, false);
  assert.equal(planAutomaticEdition({ ...input, edition: 'waiver' }).shouldRun, false);
  const substitute = planAutomaticEdition({ ...input, postseasonByWeek: new Map(), publishedIds: new Set(['2026-week-17-preview']) });
  assert.equal(substitute.published, true);
  assert.equal(substitute.articleId, '2026-week-17-preview');
});

test('automatic postseason planner fetches only the needed exact final and both brackets', async (t) => {
  const fixture = postseasonFactsFixture({ week: 16, phase: 'final' });
  const originalFetch = globalThis.fetch, urls = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    const suffix = String(url).split('/').at(-1);
    if (suffix === 'rosters') return Response.json(fixture.rawRosters);
    if (suffix === 'winners_bracket') return Response.json(fixture.sources.winners);
    if (suffix === 'losers_bracket') return Response.json(fixture.sources.losers);
    if (suffix === '16') return Response.json(fixture.base.matchups);
    return Response.json(fixture.league);
  };
  const plan = await buildAutomaticPlan({ edition: 'recap' });
  assert.equal(plan.shouldRun, true);
  assert.equal(plan.week, 16);
  assert.equal(urls.length, 5);
  assert.ok(urls.every((url) => url.startsWith('https://api.sleeper.app/')));
});

test('a postseason Friday can be live with official zero team scores after an NFL game finishes', async (t) => {
  const fixture = postseasonFactsFixture({ phase: 'scheduled' });
  const originalFetch = globalThis.fetch, urls = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes('/scores/nfl/')) return Response.json([{ week: 15, status: 'final', home: 'SEA', away: 'ARI' }]);
    const suffix = String(url).split('/').at(-1);
    if (suffix === 'rosters') return Response.json(fixture.rawRosters);
    if (suffix === 'winners_bracket') return Response.json(fixture.sources.winners);
    if (suffix === 'losers_bracket') return Response.json(fixture.sources.losers);
    if (suffix === '15') return Response.json(fixture.base.matchups);
    return Response.json(fixture.league);
  };
  const plan = await buildAutomaticPlan({ edition: 'late-preview' });
  assert.equal(plan.shouldRun, true);
  assert.equal(plan.week, 15);
  assert.equal(urls.length, 6);
});

test('plan health outcomes distinguish proof outages, edition locks and genuine ineligibility', () => {
  const fixture = postseasonFactsFixture({ week: 17, phase: 'final' });
  const input = { edition: 'recap', league: fixture.league, rosters: fixture.rawRosters };
  assert.equal(planAutomaticEdition(input).healthOutcome, 'data_unavailable');
  const unsupported = { ...fixture.league, settings: { ...fixture.league.settings, playoff_round_type: 1 } };
  assert.equal(planAutomaticEdition({ ...input, league: unsupported }).healthOutcome, 'data_unavailable');
  assert.equal(planAutomaticEdition({ ...input, edition: 'late-preview' }).healthOutcome, 'data_unavailable');
  assert.equal(planAutomaticEdition({ ...input, edition: 'late-preview', predictionsByWeek: new Map([[17, {}]]) }).healthOutcome, 'blocked');
  assert.equal(planAutomaticEdition({ ...input, edition: 'late-preview', requestedWeek: 18 }).healthOutcome, 'skipped');
  assert.equal(planAutomaticEdition({ ...input, edition: 'waiver' }).healthOutcome, 'skipped');
  assert.equal(planAutomaticEdition({ edition: 'recap', league: league(1), rosters: rosters(0) }).healthOutcome, 'skipped');
  const published = planAutomaticEdition({ ...input, publishedIds: new Set(['2026-week-17-recap']) });
  assert.equal(published.published, true);
  assert.equal(published.healthOutcome, undefined, 'published retries are not failure outcomes');
});
