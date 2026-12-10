import { createRequire } from 'node:module';
import { PRESS_CONFIG } from '../../scripts/press/config.mjs';
import { lateFactsFixture } from './press-outlook.mjs';

const require = createRequire(import.meta.url);
const model = require('../../assets/postseason-model.js');

export const PLAYOFF_SETTINGS = Object.freeze({ start_week: 1, playoff_teams: 6, playoff_week_start: 15,
  playoff_round_type: 0, playoff_seed_type: 0, playoff_type: 0, league_average_match: 0 });

const PAIRS = {
  15: [[6, 3], [4, 5], [12, 9], [10, 11]],
  16: [[1, 4], [2, 6], [3, 5], [7, 10], [8, 12], [9, 11]],
  17: [[1, 2], [4, 6], [7, 8], [10, 12]]
};

function bracket(offset, settledThrough) {
  const nodes = [
    { m: 1, r: 1, t1: offset + 6, t2: offset + 3 },
    { m: 2, r: 1, t1: offset + 4, t2: offset + 5 },
    { m: 3, r: 2, t1: offset + 1, t2_from: { w: 2 } },
    { m: 4, r: 2, t1: offset + 2, t2_from: { w: 1 } },
    { m: 5, r: 2, p: 5, t1_from: { l: 1 }, t2_from: { l: 2 } },
    { m: 6, r: 3, p: 1, t1_from: { w: 3 }, t2_from: { w: 4 } },
    { m: 7, r: 3, p: 3, t1_from: { l: 3 }, t2_from: { l: 4 } }
  ];
  const resolved = new Map();
  nodes.forEach((node) => {
    if (node.r > settledThrough) return;
    const side = (key) => node[key] ?? resolved.get(Object.values(node[`${key}_from`])[0])[Object.keys(node[`${key}_from`])[0]];
    node.w = side('t1'); node.l = side('t2');
    resolved.set(node.m, node);
  });
  return nodes;
}

// Deliberately reverse the first weekly/bracket orientation and use weekly IDs
// unrelated to bracket IDs. No network, persistent writes, or paid requests.
export function postseasonFactsFixture({ week = 15, phase = 'live', unknown = [], tied = false, mutate } = {}) {
  const fixture = lateFactsFixture({ unknown });
  const { base, playerFeed } = fixture;
  base.currentWeek = week;
  base.lastScoredWeek = phase === 'final' ? week : week - 1;
  base.playoffSettings = { ...PLAYOFF_SETTINGS, leg: week, last_scored_leg: base.lastScoredWeek };
  base.rosters.forEach((row) => { row.wins = 14; row.losses = 0; row.ties = 0; });
  const pairs = PAIRS[week];
  base.matchups.forEach((row) => { row.matchupId = null; row.points = 999; });
  pairs.forEach(([a, b], index) => {
    for (const [side, rosterId] of [[0, a], [1, b]]) {
      const row = base.matchups.find((item) => item.rosterId === rosterId);
      row.matchupId = 21 + index;
      row.points = phase === 'scheduled' ? 0 : tied && index === 0 ? 100 : phase === 'final' ? 120 + index * 10 - side * 10 : side === 0 ? 15 + index : 0;
    }
  });
  playerFeed.week = week;
  playerFeed.source = 'live';
  if (phase !== 'live') Object.values(playerFeed.games).forEach((game) => { game.status = phase === 'final' ? 'final' : 'pre_game'; });
  const round = week - 14;
  const sources = { winners: bracket(0, phase === 'final' ? round : round - 1), losers: bracket(6, phase === 'final' ? round : round - 1) };
  const input = { snapshot: base, week, rows: base.matchups, ...sources,
    source: { fresh: true, fetchedAt: Date.parse('2026-12-30T15:07:00Z') }, games: playerFeed.games };
  if (mutate) mutate({ base, playerFeed, sources, input });
  const live = fixture.loadRuntime().live;
  live.loadPostseason = async () => model.context(input);
  const context = () => model.context(input);
  const buildFacts = (overrides = {}) => fixture.buildFacts({ week, now: '2026-12-30T15:07:00.000Z', edition: phase === 'final' ? 'recap' : phase === 'scheduled' ? 'preview' : 'late-preview', ...overrides });
  const league = { league_id: PRESS_CONFIG.leagueId, season: '2026', status: 'in_season', settings: base.playoffSettings };
  return { ...fixture, sources, input, context, buildFacts, league, rawRosters: base.rosters.map((row) => ({ roster_id: row.rosterId, settings: { wins: row.wins, losses: row.losses, ties: row.ties } })) };
}
