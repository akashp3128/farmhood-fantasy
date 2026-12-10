import { createRequire } from 'node:module';
import { LATE_OUTLOOK_MODEL, PRESS_CONFIG, PRESS_SCHEMA_VERSION, PREDICTION_MODEL } from './config.mjs';
import { buildLateMatchupOutlook, buildLateTeamOutlook, hasKnownGameStatus } from './outlook.mjs';
import { assert, digest, isoNow, round } from './utils.mjs';
import { assertPostseasonSnapshot, postseasonMatchupFields } from './lineage.mjs';

const require = createRequire(import.meta.url);

function loadLeagueRuntime() {
  globalThis.window = globalThis;
  if (!globalThis.LEAGUE) require('../../assets/data.js');
  if (!globalThis.LEAGUE.allTime) require('../../assets/data_alltime.js');
  return { league: globalThis.LEAGUE, live: require('../../assets/live.js') };
}

function titleCounts(league) {
  const result = {};
  Object.values({ ...(league.foundersChampions || {}), ...(league.championsByYear || {}) })
    .forEach((name) => { result[name] = (result[name] || 0) + 1; });
  return result;
}

function compactPlayer(player) {
  return {
    id: player.id,
    slot: player.slot,
    name: player.name,
    position: player.position,
    team: player.team,
    opponent: player.opponent,
    projection: player.projection == null ? null : round(player.projection),
    points: player.points == null ? null : round(player.points),
    injuryStatus: player.injury || null,
    gameStatus: player.gameStatus || null,
    gameDate: player.gameDate || null,
    locked: Boolean(player.locked)
  };
}

function compactTeam(team) {
  return {
    rosterId: team.rosterId,
    manager: team.name,
    projectedScore: team.projection == null ? null : round(team.projection),
    lineupHash: team.lineupHash,
    starterIds: team.starterIds,
    starters: team.starters.map(compactPlayer),
    injuries: team.injuries,
    emptySlots: team.emptySlots,
    lockedSlots: team.lockedSlots,
    suggestedSwaps: team.pivots.map((pivot) => ({
      slot: pivot.slot,
      starterId: pivot.starterId,
      starterName: pivot.starter,
      alternativeId: pivot.replacementId,
      alternativeName: pivot.replacement,
      projectionDelta: round(pivot.delta),
      reason: pivot.reason
    }))
  };
}

function factIdsForMatchup(season, week, matchup, edition) {
  if (edition === 'recap') return [
    `${season}:w${week}:m${matchup.matchupId}:final-score:${matchup.managerA}`,
    `${season}:w${week}:m${matchup.matchupId}:final-score:${matchup.managerB}`,
    `${season}:w${week}:m${matchup.matchupId}:starter-scoring`
  ];
  if (edition === 'late-preview') {
    return [
      `${season}:w${week}:m${matchup.matchupId}:live-score:${matchup.managerA}`,
      `${season}:w${week}:m${matchup.matchupId}:live-score:${matchup.managerB}`,
      `${season}:w${week}:m${matchup.matchupId}:remaining:${matchup.managerA}`,
      `${season}:w${week}:m${matchup.matchupId}:remaining:${matchup.managerB}`,
      `${season}:w${week}:m${matchup.matchupId}:late-forecast`
    ];
  }
  return [
    `${season}:w${week}:m${matchup.matchupId}:projection:${matchup.managerA}`,
    `${season}:w${week}:m${matchup.matchupId}:projection:${matchup.managerB}`,
    `${season}:w${week}:m${matchup.matchupId}:pick`
  ];
}

// Recompute coverage from starters, not a feed's summary or a claimed matchup
// status. Unknown kickoff state must never be treated as an unplayed game.
export function lateOutlookCoverage(teams, matchups) {
  const occupied = teams.flatMap((team) => team.starters.filter((player) => player.id !== '0').map((player) => ({ ...player, manager: team.manager })));
  const missing = occupied.filter((player) => !hasKnownGameStatus(player));
  const byManager = new Map(teams.map((team) => [team.manager, team]));
  const complete = matchups.filter((matchup) => [matchup.managerA, matchup.managerB].every((manager) => {
    const team = byManager.get(manager);
    return team && buildLateTeamOutlook(team).forecastStatus === 'complete';
  })).length;
  return {
    occupiedStarterSlots: occupied.length,
    gameStatusOccupiedStarters: occupied.length - missing.length,
    gameStatusCoverage: occupied.length ? round((occupied.length - missing.length) / occupied.length, 4) : 0,
    missingGameStatusStarters: missing.map(({ id, name, team, slot, manager }) => ({ id, name, team, slot, manager })),
    completeForecastMatchups: complete,
    forecastMatchupCoverage: matchups.length ? round(complete / matchups.length, 4) : 0
  };
}

export function assertLateOutlookCoverage(coverage) {
  const minimum = PRESS_CONFIG.minimumLateOutlookCoverage;
  assert(coverage.gameStatusCoverage >= minimum, `Game-status coverage ${(coverage.gameStatusCoverage * 100).toFixed(0)}% is below the ${minimum * 100}% late-outlook gate. No AI request can be sent safely.`);
  assert(coverage.forecastMatchupCoverage >= minimum, `Complete matchup coverage ${(coverage.forecastMatchupCoverage * 100).toFixed(0)}% is below the ${minimum * 100}% late-outlook gate. No AI request can be sent safely.`);
}

export async function buildWeeklyFacts({ season = PRESS_CONFIG.season, week, now, edition = 'preview', loadRuntime = loadLeagueRuntime } = {}) {
  assert(season === PRESS_CONFIG.season, `Only the ${PRESS_CONFIG.season} season is configured.`);
  assert(['preview', 'late-preview', 'recap'].includes(edition), `Unsupported Farmhood Press edition: ${edition}.`);
  const latePreview = edition === 'late-preview';
  const { league, live } = loadRuntime();
  const base = await live.load({ force: true });
  const selectedWeek = week || base.currentWeek;
  assert(selectedWeek <= base.currentWeek, 'Cannot generate facts for a future Sleeper week.');
  const scoped = selectedWeek === base.currentWeek
    ? base
    : { ...base, currentWeek: selectedWeek, matchups: await live.loadWeek(selectedWeek, { force: true }) };
  const [playerFeed, seasonWeeks] = await Promise.all([
    live.loadPlayers(scoped, selectedWeek, { force: true }),
    live.loadSeasonWeeks(scoped)
  ]);
  const postseason = selectedWeek > PRESS_CONFIG.regularSeasonWeeks
    ? await live.loadPostseason(base, { week: selectedWeek, rows: scoped.matchups, players: playerFeed, force: true })
    : null;
  if (postseason) assert(postseason.eligible === true && postseason.bracketStatus === 'ready', `Postseason facts are not verified: ${(postseason.issues || []).join('; ') || postseason.bracketStatus}. No AI request can be sent safely.`);
  if (postseason && edition !== 'recap') assert(playerFeed.source === 'live' && playerFeed.stale !== true, 'Postseason forecasts require a fresh successful player feed; cached projections cannot authorize an AI request.');
  const activeIds = postseason ? new Set(postseason.activeRosterIds) : null;
  const activeScoped = postseason ? { ...scoped, matchups: scoped.matchups.filter((row) => activeIds.has(row.rosterId)) } : scoped;
  const watch = live.lineupWatch(activeScoped, playerFeed);
  if (postseason) watch.phase = postseason.phase;
  // Final results do not need a usable projection feed. Forecast editions still
  // require the existing coverage gate, including when a recap is requested early.
  if (edition !== 'recap' || watch.phase.key !== 'final') assert(watch.projectionCoverage >= PRESS_CONFIG.minimumProjectionCoverage, `Projection coverage ${(watch.projectionCoverage * 100).toFixed(0)}% is below the newsroom gate.`);
  const power = live.buildPower(scoped, seasonWeeks, league.managers, titleCounts(league), playerFeed);
  const generatedAt = isoNow(now);
  const scoreByRoster = new Map(scoped.matchups.map((row) => [row.rosterId, round(row.points || 0)]));
  const teams = watch.teams.map((rawTeam) => {
    const team = compactTeam(rawTeam);
    if (!latePreview) return team;
    const outlook = buildLateTeamOutlook({ currentScore: scoreByRoster.get(team.rosterId) || 0, starters: team.starters });
    const knownStarterIds = new Set(rawTeam.starters.filter(hasKnownGameStatus).map((player) => player.id));
    const knownBenchIds = new Set((rawTeam.bench || []).filter(hasKnownGameStatus).map((player) => player.id));
    return {
      ...team, ...outlook,
      projectedScore: outlook.forecastScore,
      suggestedSwaps: team.suggestedSwaps.filter((swap) => (swap.starterId === '0' || knownStarterIds.has(swap.starterId)) && knownBenchIds.has(swap.alternativeId))
    };
  });
  const occupiedStarters = teams.flatMap((team) => team.starters.filter((player) => player.id !== '0'));
  const missingGameStatusStarters = occupiedStarters.filter((player) => !hasKnownGameStatus(player));
  const teamByName = new Map(teams.map((team) => [team.manager, team]));
  const watchedMatchups = postseason ? postseason.pairings.map((pair) => {
    const raw = watch.matchups.find((row) => Number(row.matchupId) === Number(pair.matchupId));
    assert(raw, 'A verified postseason matchup is missing its lineup data.');
    const managerA = teams.find((team) => team.rosterId === pair.rosterIdA)?.manager;
    const managerB = teams.find((team) => team.rosterId === pair.rosterIdB)?.manager;
    return { ...raw, managerA, managerB,
      pregameProjectionA: raw.managerA === managerA ? raw.pregameProjectionA : raw.pregameProjectionB,
      pregameProjectionB: raw.managerA === managerA ? raw.pregameProjectionB : raw.pregameProjectionA };
  }) : watch.matchups;
  const matchups = watchedMatchups.map((matchup) => {
    const a = teamByName.get(matchup.managerA);
    const b = teamByName.get(matchup.managerB);
    const baseMatchup = {
      matchupId: Number(matchup.matchupId),
      status: watch.phase.key,
      managerA: matchup.managerA,
      managerB: matchup.managerB,
      rosterIdA: a.rosterId,
      rosterIdB: b.rosterId,
      ...(postseason ? postseasonMatchupFields(postseason.pairings.find((pair) => Number(pair.matchupId) === Number(matchup.matchupId)), teams) : {}),
      currentScoreA: round(scoped.matchups.find((row) => row.rosterId === a.rosterId)?.points || 0),
      currentScoreB: round(scoped.matchups.find((row) => row.rosterId === b.rosterId)?.points || 0),
      ...(!latePreview ? {
        projectedScoreA: matchup.pregameProjectionA == null ? null : round(matchup.pregameProjectionA),
        projectedScoreB: matchup.pregameProjectionB == null ? null : round(matchup.pregameProjectionB),
        predictedWinner: watch.phase.key === 'scheduled' ? matchup.predictedWinner : null,
        winProbability: watch.phase.key === 'scheduled' && matchup.winProbability != null ? round(matchup.winProbability, 4) : null
      } : {}),
      injuries: [...a.injuries, ...b.injuries],
      suggestedSwaps: [...a.suggestedSwaps, ...b.suggestedSwaps],
      factIds: factIdsForMatchup(season, selectedWeek, matchup, edition)
    };
    if (!latePreview) return baseMatchup;
    const outlook = buildLateMatchupOutlook({
      matchupId: baseMatchup.matchupId,
      managerA: baseMatchup.managerA,
      managerB: baseMatchup.managerB,
      teamA: a,
      teamB: b
    });
    return {
      matchupId: baseMatchup.matchupId,
      status: baseMatchup.status,
      managerA: baseMatchup.managerA,
      managerB: baseMatchup.managerB,
      rosterIdA: baseMatchup.rosterIdA,
      rosterIdB: baseMatchup.rosterIdB,
      ...(postseason ? postseasonMatchupFields(postseason.pairings.find((pair) => Number(pair.matchupId) === Number(matchup.matchupId)), teams) : {}),
      currentScoreA: outlook.currentScoreA,
      currentScoreB: outlook.currentScoreB,
      remainingProjectionA: outlook.remainingProjectionA,
      remainingProjectionB: outlook.remainingProjectionB,
      forecastScoreA: outlook.forecastScoreA,
      forecastScoreB: outlook.forecastScoreB,
      pregameProjectionA: outlook.pregameProjectionA,
      pregameProjectionB: outlook.pregameProjectionB,
      forecastWinner: outlook.forecastWinner,
      forecastProbability: outlook.forecastProbability,
      probabilityA: outlook.probabilityA,
      startedAtCapture: outlook.startedAtCapture,
      lockedStarterCount: outlook.lockedStarterCount,
      forecastStatus: outlook.forecastStatus,
      missingProjectionPlayers: outlook.missingProjectionPlayers,
      missingGameStatusPlayers: outlook.missingGameStatusPlayers,
      receiptEligible: false,
      injuries: baseMatchup.injuries,
      suggestedSwaps: baseMatchup.suggestedSwaps,
      factIds: baseMatchup.factIds
    };
  });
  const coverage = latePreview ? lateOutlookCoverage(teams, matchups) : null;
  if (latePreview) assertLateOutlookCoverage(coverage);
  const snapshotCore = {
    schemaVersion: PRESS_SCHEMA_VERSION,
    kind: latePreview ? 'live' : watch.phase.key === 'final' ? 'final' : 'pre',
    season,
    week: selectedWeek,
    generatedAt,
    factsAsOf: generatedAt,
    phase: watch.phase,
    ...(postseason ? { postseason } : {}),
    lineupLockPolicy: {
      originalPrediction: latePreview
        ? 'No original pregame prediction exists for this week; the Weekend Outlook begins after scoring started.'
        : 'Frozen when the edition is published and never silently overwritten.',
      latestForecast: latePreview
        ? 'The late outlook combines official points already scored with only the remaining projections at capture time.'
        : 'Updates until each affected NFL player game reports live.',
      postLockBehavior: 'Locked starters receive no bench-pivot suggestions.'
    },
    ...(latePreview ? {
      forecastContext: {
        mode: 'late_outlook',
        knownScoringIncluded: true,
        receiptEligible: false,
        coveragePolicy: 'partial-matchups-v1',
        description: 'Published after the weekly slate began; this is a current-state outlook, not an original pregame prediction.'
      }
    } : {}),
    projectionPolicy: {
      method: 'Farmhood scoring settings applied to Sleeper projected player stat lines.',
      injuryTreatment: 'Questionable status is reported without a second penalty; Out, IR, PUP, Suspended or Inactive starters contribute zero to the latest forecast.',
      minimumCoverage: PRESS_CONFIG.minimumProjectionCoverage
    },
    sourcePolicy: 'Official final Sleeper facts outrank calculations, canon and editorial prose, in that order.',
    league: {
      leagueId: PRESS_CONFIG.leagueId,
      name: league.meta.name,
      scoring: league.meta.scoring,
      teamCount: PRESS_CONFIG.teamCount,
      currentWeek: base.currentWeek
    },
    validation: {
      teamCount: teams.length,
      matchupCount: matchups.length,
      starterSlots: teams.reduce((sum, team) => sum + team.starters.length, 0),
      occupiedStarterSlots: teams.reduce((sum, team) => sum + team.starters.filter((player) => player.id !== '0').length, 0),
      projectedOccupiedStarters: teams.reduce((sum, team) => sum + team.starters.filter((player) => player.id !== '0' && player.projection != null).length, 0),
      gameStatusOccupiedStarters: occupiedStarters.length - missingGameStatusStarters.length,
      gameStatusCoverage: occupiedStarters.length ? round((occupiedStarters.length - missingGameStatusStarters.length) / occupiedStarters.length, 4) : 1,
      missingGameStatusStarters: missingGameStatusStarters.map((player) => ({ id: player.id, name: player.name, team: player.team, slot: player.slot })),
      emptyStarterSlots: teams.reduce((sum, team) => sum + team.emptySlots.length, 0),
      questionableStarters: teams.reduce((sum, team) => sum + team.injuries.filter((injury) => String(injury.status).toLowerCase() === 'questionable').length, 0),
      projectionCoverage: round(watch.projectionCoverage, 4),
      ...(coverage || {})
    },
    powerBoard: power.rows.filter((row) => !postseason || teams.some((team) => team.manager === row.name)).map((row) => ({ rank: row.rank, manager: row.name, score: round(row.power), tag: row.tag.label })),
    teams,
    matchups,
    sources: [
      `https://api.sleeper.app/v1/league/${PRESS_CONFIG.leagueId}`,
      `https://api.sleeper.app/v1/league/${PRESS_CONFIG.leagueId}/rosters`,
      `https://api.sleeper.app/v1/league/${PRESS_CONFIG.leagueId}/matchups/${selectedWeek}`,
      `https://api.sleeper.app/projections/nfl/${season}/${selectedWeek}`,
      ...(postseason ? [`https://api.sleeper.app/v1/league/${PRESS_CONFIG.leagueId}/winners_bracket`, `https://api.sleeper.app/v1/league/${PRESS_CONFIG.leagueId}/losers_bracket`] : [])
    ]
  };
  const snapshotId = `farmhood-${season}-week-${String(selectedWeek).padStart(2, '0')}-${snapshotCore.kind}-${digest(snapshotCore).slice(0, 16)}`;
  const snapshot = { ...snapshotCore, id: snapshotId, immutable: snapshotCore.kind === 'final' || latePreview };
  const predictionSetId = `farmhood-${season}-week-${String(selectedWeek).padStart(2, '0')}-${latePreview ? 'late' : 'original'}`;
  const prediction = latePreview ? {
    schemaVersion: PRESS_SCHEMA_VERSION,
    predictionSetId,
    predictionKind: 'late_forecast',
    receiptEligible: false,
    season,
    week: selectedWeek,
    state: 'locked_late',
    generatedAt,
    factsAsOf: generatedAt,
    sourceSnapshotId: snapshotId,
    immutableAfterKickoff: true,
    model: {
      id: LATE_OUTLOOK_MODEL,
      method: 'Official points already scored plus projections only for starters whose games had not started at capture time.',
      scale: PRESS_CONFIG.projectionLogisticScale,
      minimumProbability: 0.15,
      maximumProbability: 0.85
    },
    predictions: matchups.map((matchup) => ({
      predictionId: `${season}-w${selectedWeek}-m${matchup.matchupId}-late`,
      predictionKind: 'late_forecast',
      receiptEligible: false,
      matchupId: matchup.matchupId,
      managerA: matchup.managerA,
      managerB: matchup.managerB,
      ...(postseason ? { rosterIdA: matchup.rosterIdA, rosterIdB: matchup.rosterIdB } : {}),
      currentScoreA: matchup.currentScoreA,
      currentScoreB: matchup.currentScoreB,
      remainingProjectionA: matchup.remainingProjectionA,
      remainingProjectionB: matchup.remainingProjectionB,
      forecastScoreA: matchup.forecastScoreA,
      forecastScoreB: matchup.forecastScoreB,
      forecastWinner: matchup.forecastWinner,
      forecastProbability: matchup.forecastProbability,
      startedAtCapture: matchup.startedAtCapture,
      lockedStarterCount: matchup.lockedStarterCount,
      forecastStatus: matchup.forecastStatus,
      missingProjectionPlayers: matchup.missingProjectionPlayers,
      missingGameStatusPlayers: matchup.missingGameStatusPlayers,
      factIds: matchup.factIds
    })),
    grading: null,
    lockedAt: generatedAt,
    lockReason: 'Weekend Outlook captured after scoring began; it is immutable and ineligible for original-prediction receipts.'
  } : {
    schemaVersion: PRESS_SCHEMA_VERSION,
    predictionSetId,
    season,
    week: selectedWeek,
    state: watch.phase.key === 'scheduled' ? 'published_prelock' : 'locked',
    generatedAt,
    factsAsOf: generatedAt,
    sourceSnapshotId: snapshotId,
    immutableAfterKickoff: true,
    model: {
      id: PREDICTION_MODEL,
      method: 'Bounded logistic transform of the difference between league-scored starting-lineup projections.',
      scale: PRESS_CONFIG.projectionLogisticScale,
      minimumProbability: 0.15,
      maximumProbability: 0.85
    },
    predictions: matchups.map((matchup) => ({
      predictionId: `${season}-w${selectedWeek}-m${matchup.matchupId}`,
      matchupId: matchup.matchupId,
      managerA: matchup.managerA,
      managerB: matchup.managerB,
      ...(postseason ? { rosterIdA: matchup.rosterIdA, rosterIdB: matchup.rosterIdB } : {}),
      projectedScoreA: matchup.projectedScoreA,
      projectedScoreB: matchup.projectedScoreB,
      predictedWinner: matchup.predictedWinner,
      winProbability: matchup.winProbability,
      factIds: matchup.factIds
    })),
    grading: null
  };
  if (postseason) assertPostseasonSnapshot(snapshot, { requireFinal: edition === 'recap', label: 'Generated snapshot' });
  return { snapshot, prediction, league, playerFeed };
}
