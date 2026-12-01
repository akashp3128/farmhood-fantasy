import path from 'node:path';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { PRESS_CONFIG } from './config.mjs';
import { assert, fetchJson, parseCli, readJsonIfExists, repoRoot, safeText, weekSlug } from './utils.mjs';

export const AUTOMATIC_EDITIONS = Object.freeze(['recap', 'waiver', 'late-preview']);
const require = createRequire(import.meta.url);

export function automaticArticleId(edition, season, week) {
  const suffix = edition === 'waiver' ? 'waiver-recap' : edition;
  return `${season}-${weekSlug(week)}-${suffix}`;
}

export function completedThroughWeek(rosters, maximum = PRESS_CONFIG.regularSeasonWeeks) {
  assert(Array.isArray(rosters) && rosters.length === PRESS_CONFIG.teamCount, `Expected ${PRESS_CONFIG.teamCount} Sleeper rosters.`);
  const games = rosters.map((roster) => {
    const settings = roster?.settings || {};
    const total = Number(settings.wins || 0) + Number(settings.losses || 0) + Number(settings.ties || 0);
    assert(Number.isInteger(total) && total >= 0, 'Sleeper returned an invalid completed-game count.');
    return total;
  });
  return Math.min(maximum, ...games);
}

function currentWeek(league) {
  assert(String(league?.league_id || '') === PRESS_CONFIG.leagueId, 'Sleeper returned the wrong league.');
  assert(Number(league?.season) === PRESS_CONFIG.season, `Sleeper is not reporting the ${PRESS_CONFIG.season} season.`);
  const week = Number(league?.settings?.leg);
  assert(Number.isInteger(week) && week >= 1 && week <= 18, 'Sleeper returned an invalid current week.');
  return week;
}

function hasPublished(publishedIds, edition, season, week) {
  return publishedIds.has(automaticArticleId(edition, season, week));
}

function verifiedPostseasonContext(contexts, week) {
  const captured = contexts.get(week);
  if (!captured?.proof) return null;
  const verified = require('../../assets/postseason-model.js').context(captured.proof);
  return verified.week === week && verified.season === PRESS_CONFIG.season && verified.leagueId === PRESS_CONFIG.leagueId ? verified : null;
}

export function planAutomaticEdition({
  edition,
  league,
  rosters,
  publishedIds = new Set(),
  predictionsByWeek = new Map(),
  postseasonByWeek = new Map(),
  requestedWeek = null,
  startWeek = 1
}) {
  assert(AUTOMATIC_EDITIONS.includes(edition), `Unsupported automatic Press edition: ${edition}.`);
  const season = PRESS_CONFIG.season;
  const liveWeek = currentWeek(league);
  assert(Number.isInteger(startWeek) && startWeek >= 1 && startWeek <= PRESS_CONFIG.regularSeasonWeeks, 'Automatic Press start week is invalid.');
  const manualWeek = requestedWeek == null || requestedWeek === '' ? null : Number(requestedWeek);
  if (manualWeek !== null) assert(Number.isInteger(manualWeek) && manualWeek >= 1 && manualWeek <= 18, 'Requested week must be an integer from 1 through 18.');

  if (edition === 'recap') {
    let completed = completedThroughWeek(rosters);
    const marker = league?.settings?.last_scored_leg;
    const lastScored = marker == null || marker === '' ? null : Number(marker);
    if (Number.isInteger(lastScored) && lastScored > PRESS_CONFIG.regularSeasonWeeks) {
      const format = require('../../assets/postseason-model.js').format(league);
      if (!format.supported) return { shouldRun: false, published: false, edition, season, week: manualWeek, healthOutcome: 'data_unavailable', reason: format.reason };
      completed = Math.min(lastScored, format.endWeek);
    }
    // Retries all target the same latest final. Backfilling a backlog must be an
    // explicit choice, never a side effect of three scheduled retry triggers.
    const week = manualWeek ?? completed;
    if (week < startWeek || week > completed) {
      return { shouldRun: false, published: false, edition, season, week: week || null, completedThroughWeek: completed, healthOutcome: 'skipped', reason: `Week ${week} is not an eligible finalized week; no AI request is needed.` };
    }
    if (hasPublished(publishedIds, edition, season, week)) return { shouldRun: false, published: true, edition, season, week, articleId: automaticArticleId(edition, season, week), completedThroughWeek: completed, reason: `Week ${week}${manualWeek === null ? ', the latest finalized week,' : ''} already has a Recap. Historical backfills require an explicit week.` };
    if (week > PRESS_CONFIG.regularSeasonWeeks) {
      const context = verifiedPostseasonContext(postseasonByWeek, week);
      if (!context?.eligible || context.phase?.key !== 'final' || context.settlementProof?.weekFinal !== true) return { shouldRun: false, published: false, edition, season, week, completedThroughWeek: completed, healthOutcome: 'data_unavailable', reason: `Week ${week} lacks verified postseason final settlement; no AI request is needed.` };
    }
    return { shouldRun: true, published: false, edition, season, week, articleId: automaticArticleId(edition, season, week), completedThroughWeek: completed, reason: `Week ${week} is final and ready for its Recap.` };
  }

  const week = manualWeek ?? liveWeek;
  if (edition === 'waiver' && week > PRESS_CONFIG.regularSeasonWeeks) {
    return { shouldRun: false, published: false, edition, season, week, healthOutcome: 'skipped', reason: `Week ${week} is outside the configured ${PRESS_CONFIG.regularSeasonWeeks}-week regular season.` };
  }
  if (edition === 'waiver') {
    if (hasPublished(publishedIds, edition, season, week)) return { shouldRun: false, published: true, edition, season, week, articleId: automaticArticleId(edition, season, week), reason: `Week ${week} already has a Waiver Wire report.` };
    return { shouldRun: true, published: false, edition, season, week, articleId: automaticArticleId(edition, season, week), reason: `Week ${week} is ready for its deterministic Waiver Wire report.` };
  }

  const originalId = `${season}-${weekSlug(week)}-preview`;
  if (publishedIds.has(originalId)) return { shouldRun: false, published: true, edition, season, week, articleId: originalId, reason: `Week ${week} already has an original pregame Preview.` };
  if (hasPublished(publishedIds, edition, season, week)) return { shouldRun: false, published: true, edition, season, week, articleId: automaticArticleId(edition, season, week), reason: `Week ${week} already has a Weekend Outlook.` };
  if (predictionsByWeek.has(week)) return { shouldRun: false, published: false, edition, season, week, healthOutcome: 'blocked', reason: `Week ${week} already has a prediction ledger, so a late outlook cannot replace it.` };
  if (week > PRESS_CONFIG.regularSeasonWeeks) {
    const format = require('../../assets/postseason-model.js').format(league);
    if (!format.supported) return { shouldRun: false, published: false, edition, season, week, healthOutcome: 'data_unavailable', reason: format.reason };
    if (week > format.endWeek || week > liveWeek) return { shouldRun: false, published: false, edition, season, week, healthOutcome: 'skipped', reason: `Week ${week} is not an eligible current postseason week; no AI request is needed.` };
    const context = verifiedPostseasonContext(postseasonByWeek, week);
    if (!context?.eligible || context.phase?.key !== 'live') return { shouldRun: false, published: false, edition, season, week, healthOutcome: context?.eligible ? 'skipped' : 'data_unavailable', reason: `Week ${week} is not a verified live postseason week; no AI request is needed.` };
  }
  return { shouldRun: true, published: false, edition, season, week, articleId: automaticArticleId(edition, season, week), reason: `Week ${week} is eligible for a post-Thursday Weekend Outlook timing check.` };
}

async function workflowOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${name}=${safeText(value, 500)}\n`, 'utf8');
}

async function reportPlan(plan) {
  await workflowOutput('should_run', String(plan.shouldRun));
  await workflowOutput('published', String(plan.published === true));
  await workflowOutput('edition', plan.edition);
  await workflowOutput('season', plan.season);
  await workflowOutput('week', plan.week ?? '');
  await workflowOutput('article_id', plan.articleId || '');
  await workflowOutput('reason', plan.reason);
  await workflowOutput('health_outcome', plan.healthOutcome || '');
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Farmhood Press automatic plan\n- Edition: ${plan.edition}\n- Week: ${plan.week ?? 'none'}\n- Run generator: ${plan.shouldRun ? 'yes' : 'no'}\n- ${plan.reason}\n`, 'utf8');
  }
}

export async function buildAutomaticPlan({ edition, requestedWeek = null } = {}) {
  const root = repoRoot(import.meta.url);
  const [league, rosters, index, editorial] = await Promise.all([
    fetchJson(`${PRESS_CONFIG.sleeperV1Root}/league/${PRESS_CONFIG.leagueId}`, { attempts: 3, label: 'Sleeper league' }),
    fetchJson(`${PRESS_CONFIG.sleeperV1Root}/league/${PRESS_CONFIG.leagueId}/rosters`, { attempts: 3, label: 'Sleeper rosters' }),
    readJsonIfExists(path.join(root, 'content', 'articles', 'index.json')),
    readJsonIfExists(path.join(root, 'content', 'canon', 'editorial-policy.json'))
  ]);
  const automation = editorial?.generationRules?.scheduledAutomation;
  assert(automation?.enabled === true && automation?.directMainPublicationAllowed === true, 'Editorial policy does not allow automatic direct publication.');
  assert(automation.timezone === PRESS_CONFIG.timezone, 'Press automation timezone does not match the canonical league timezone.');
  assert(Array.isArray(automation.allowedEditions) && automation.allowedEditions.includes(edition), `${edition} is not approved for scheduled publication.`);
  const publishedIds = new Set((index?.articles || []).map((article) => article.articleId));
  const predictionsByWeek = new Map();
  for (let week = 1; week <= 18; week += 1) {
    const prediction = await readJsonIfExists(path.join(root, 'content', 'predictions', `${PRESS_CONFIG.season}-week-${String(week).padStart(2, '0')}.json`));
    if (prediction) predictionsByWeek.set(week, prediction);
  }
  const postseasonByWeek = new Map();
  const model = require('../../assets/postseason-model.js');
  const format = model.format(league);
  const marker = league?.settings?.last_scored_leg;
  const lastScored = marker == null || marker === '' ? null : Number(marker);
  const targetWeek = requestedWeek == null || requestedWeek === ''
    ? edition === 'recap' ? (Number.isInteger(lastScored) && lastScored > PRESS_CONFIG.regularSeasonWeeks && format.supported ? Math.min(lastScored, format.endWeek) : completedThroughWeek(rosters)) : currentWeek(league)
    : Number(requestedWeek);
  const forecastExists = edition === 'late-preview' && (publishedIds.has(`${PRESS_CONFIG.season}-${weekSlug(targetWeek)}-preview`) || predictionsByWeek.has(targetWeek));
  if (edition !== 'waiver' && targetWeek > PRESS_CONFIG.regularSeasonWeeks && format.supported && targetWeek <= format.endWeek && !forecastExists && !hasPublished(publishedIds, edition, PRESS_CONFIG.season, targetWeek)) {
    const [winners, losers, rows, schedule] = await Promise.all([
      fetchJson(`${PRESS_CONFIG.sleeperV1Root}/league/${PRESS_CONFIG.leagueId}/winners_bracket`, { label: 'Sleeper winners bracket' }),
      fetchJson(`${PRESS_CONFIG.sleeperV1Root}/league/${PRESS_CONFIG.leagueId}/losers_bracket`, { label: 'Sleeper consolation bracket' }),
      fetchJson(`${PRESS_CONFIG.sleeperV1Root}/league/${PRESS_CONFIG.leagueId}/matchups/${targetWeek}`, { label: 'Sleeper postseason matchups' }),
      edition === 'late-preview' ? fetchJson(`${PRESS_CONFIG.sleeperApiRoot}/scores/nfl/regular/${PRESS_CONFIG.season}/${targetWeek}`, { label: 'Sleeper NFL game status' }) : null
    ]);
    const snapshot = { leagueId: PRESS_CONFIG.leagueId, season: PRESS_CONFIG.season, currentWeek: currentWeek(league), lastScoredWeek: marker, status: league.status, playoffSettings: league.settings, rosters };
    const games = schedule ? require('../../assets/live.js').normalizeSchedule(schedule, targetWeek) : undefined;
    postseasonByWeek.set(targetWeek, model.context({ snapshot, week: targetWeek, rows, winners, losers, games, source: { fresh: true, fetchedAt: Date.now() } }));
  }
  return planAutomaticEdition({ edition, league, rosters, publishedIds, predictionsByWeek, postseasonByWeek, requestedWeek });
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  const edition = String(options.edition || '').toLowerCase();
  const plan = await buildAutomaticPlan({ edition, requestedWeek: options.week || null });
  await reportPlan(plan);
  console.log(JSON.stringify(plan, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Farmhood Press planning failed: ${error.message}`);
    process.exitCode = 1;
  });
}
