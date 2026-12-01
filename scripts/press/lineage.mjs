import { createRequire } from 'node:module';
import { assert, stableStringify } from './utils.mjs';
import { PRESS_CONFIG } from './config.mjs';

const require = createRequire(import.meta.url);

// Frozen postseason claims are recomputed from captured public source evidence.
// Regular-season archives retain their original schema and validation contract.
export function assertPostseasonSnapshot(snapshot, { requireFinal = false, label = 'Snapshot' } = {}) {
  if (Number(snapshot?.week) <= PRESS_CONFIG.regularSeasonWeeks) {
    assert(!snapshot.postseason, `${label} cannot attach playoff context to a regular-season week.`);
    return null;
  }
  const context = snapshot?.postseason;
  assert(context?.proof, `${label} requires captured postseason source proof.`);
  const rebuilt = require('../../assets/postseason-model.js').context(context.proof);
  for (const field of new Set([...Object.keys(context), ...Object.keys(rebuilt)].filter((key) => key !== 'proof'))) {
    assert(stableStringify(context[field]) === stableStringify(rebuilt[field]), `${label} postseason ${field} does not match captured source proof.`);
  }
  assert(rebuilt.eligible === true && rebuilt.bracketStatus === 'ready', `${label} postseason is not eligible: ${(rebuilt.issues || []).join('; ') || rebuilt.bracketStatus}.`);
  assert(rebuilt.season === snapshot.season && rebuilt.week === snapshot.week && String(rebuilt.leagueId) === PRESS_CONFIG.leagueId, `${label} postseason season, league or week mismatch.`);
  assert(snapshot.phase?.key === rebuilt.phase.key, `${label} postseason phase does not match source proof.`);
  if (requireFinal) assert(snapshot.kind === 'final' && snapshot.immutable === true && rebuilt.phase.key === 'final' && rebuilt.settlementProof?.weekFinal === true, `${label} postseason requires verified immutable final settlement.`);
  const actualTeams = (snapshot.teams || []).map((team) => team.rosterId).sort((a, b) => a - b);
  assert(stableStringify(actualTeams) === stableStringify([...rebuilt.activeRosterIds].sort((a, b) => a - b)), `${label} postseason lineup teams must equal verified active participants.`);
  snapshot.teams.forEach((team) => assert(team.manager === PRESS_CONFIG.rosterNames[team.rosterId], `${label} postseason roster/manager identity mismatch.`));
  assert(snapshot.matchups?.length === rebuilt.pairings.length && rebuilt.pairings.length > 0, `${label} postseason must cover exactly the verified matchups.`);
  const seen = new Set();
  snapshot.matchups.forEach((row) => {
    const pair = rebuilt.pairings.find((item) => Number(item.matchupId) === Number(row.matchupId));
    assert(pair && !seen.has(Number(row.matchupId)), `${label} postseason has an unknown or duplicate matchup.`);
    seen.add(Number(row.matchupId));
    for (const field of ['rosterIdA', 'rosterIdB']) assert(row[field] === pair[field], `${label} postseason ${field} mismatch.`);
    const expected = postseasonMatchupFields(pair, snapshot.teams);
    for (const [field, value] of Object.entries(expected)) assert(row[field] === value, `${label} postseason matchup ${row.matchupId} ${field} mismatch.`);
    for (const side of ['A', 'B']) {
      const rosterId = row[`rosterId${side}`], team = snapshot.teams.find((item) => item.rosterId === rosterId);
      assert(team && row[`manager${side}`] === team.manager, `${label} postseason manager mismatch.`);
      const source = context.proof.rows.find((item) => Number(item.rosterId ?? item.roster_id) === rosterId);
      const score = source?.custom_points ?? source?.points;
      assert(typeof score === 'number' && Number.isFinite(score) && row[`currentScore${side}`] === Math.round((score + Number.EPSILON) * 100) / 100, `${label} postseason actual score is missing or mismatched.`);
    }
    if (requireFinal) assert(pair.settled === true && [row.managerA, row.managerB].includes(row.advancingManager), `${label} postseason matchup requires official reported advancement.`);
  });
  return rebuilt;
}

export function matchupWinner(matchup) {
  if (matchup.officialWinner) return matchup.officialWinner;
  return matchup.currentScoreA === matchup.currentScoreB ? 'Tie' : matchup.currentScoreA > matchup.currentScoreB ? matchup.managerA : matchup.managerB;
}

export function postseasonMatchupFields(pair, teams) {
  assert(pair, 'A matchup is missing its verified postseason pair.');
  const winner = pair.winnerRosterId == null ? null : teams.find((team) => team.rosterId === pair.winnerRosterId)?.manager;
  return {
    bracket: pair.bracket, bracketMatchId: pair.bracketMatchId,
    round: pair.round, placement: pair.placement, label: pair.label,
    settled: pair.settled, winnerRosterId: pair.winnerRosterId,
    advancingRosterId: pair.winnerRosterId, advancingManager: winner || null,
    officialWinner: pair.bracket === 'winners' ? winner || null : null
  };
}

export function assertMatchupMembership(actual, expected, label = 'Matchups') {
  assert(Array.isArray(actual) && actual.length === expected.length, `${label} must cover exactly the verified matchups.`);
  const ids = new Set();
  actual.forEach((row) => {
    const id = Number(row.matchupId), source = expected.find((item) => Number(item.matchupId) === id);
    assert(source && !ids.has(id), `${label} has an unknown or duplicate matchup ${id}.`);
    ids.add(id);
    for (const field of ['managerA', 'managerB']) assert(row[field] === source[field], `${label} matchup ${id} ${field} mismatch.`);
  });
}

export function hasPublishedForecastLedger(ledger) {
  // A malformed published ledger must fail lineage, never become results-only.
  return Boolean(ledger && (['locked_original', 'locked_late', 'graded'].includes(ledger.state) || ledger.lockedAt || ledger.gradedAt || ledger.recapRecordedAt));
}

export function assertResultsOnlyRecap({ articleType, publishedSnapshot, ledger, hasPublishedForecast = false, label = 'Article' }) {
  assert(articleType === 'week_recap', `${label} results-only mode is available only for a recap.`);
  assert(publishedSnapshot?.id && publishedSnapshot?.kind === 'final' && publishedSnapshot?.phase?.key === 'final' && publishedSnapshot?.immutable === true, `${label} results-only recap requires an immutable final snapshot.`);
  assert(!hasPublishedForecast && !hasPublishedForecastLedger(ledger), `${label} results-only recap cannot discard a published forecast.`);
  return publishedSnapshot.id;
}

export function isLateForecastLedger(ledger) {
  return ledger?.predictionKind === 'late_forecast'
    || ledger?.state === 'locked_late'
    || (Array.isArray(ledger?.predictions) && ledger.predictions.length > 0 && ledger.predictions.every((item) => item?.predictionKind === 'late_forecast'));
}

export function expectedPredictionSnapshot(articleType, publishedSnapshot, originalSnapshot, lateSnapshot = null, ledger = null) {
  if (String(articleType).includes('recap')) {
    if (originalSnapshot) return originalSnapshot;
    if (isLateForecastLedger(ledger)) return lateSnapshot;
    return null;
  }
  return publishedSnapshot;
}

export function assertPredictionLineage({ articleType, publishedSnapshot, originalSnapshot, lateSnapshot = null, ledger, resultsOnly = false, hasPublishedForecast = false, label = 'Article' }) {
  if (Number(publishedSnapshot?.week) > PRESS_CONFIG.regularSeasonWeeks) assertPostseasonSnapshot(publishedSnapshot, { requireFinal: articleType === 'week_recap', label });
  if (resultsOnly) return assertResultsOnlyRecap({ articleType, publishedSnapshot, ledger, hasPublishedForecast, label });
  const expected = expectedPredictionSnapshot(articleType, publishedSnapshot, originalSnapshot, lateSnapshot, ledger);
  assert(expected?.id, `${label} is missing the prediction source snapshot.`);
  assert(ledger?.sourceSnapshotId === expected.id, `${label} prediction snapshot mismatch.`);
  if (Number(publishedSnapshot?.week) > PRESS_CONFIG.regularSeasonWeeks) {
    assertPostseasonSnapshot(expected, { label: `${label} forecast baseline` });
    if (articleType === 'week_recap') assert(expected.immutable === true, `${label} postseason forecast baseline must be immutable.`);
    assertMatchupMembership(expected.matchups, publishedSnapshot.matchups, `${label} forecast baseline`);
    assertMatchupMembership(ledger.predictions, expected.matchups, `${label} prediction ledger`);
    ledger.predictions.forEach((row) => {
      const source = expected.matchups.find((item) => Number(item.matchupId) === Number(row.matchupId));
      for (const field of ['rosterIdA', 'rosterIdB']) assert(row[field] === source[field], `${label} prediction ${field} mismatch.`);
    });
  }
  return expected.id;
}
