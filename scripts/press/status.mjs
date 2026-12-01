import path from 'node:path';
import { appendFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readJsonIfExists, repoRoot, writeJsonAtomic } from './utils.mjs';

const exec = promisify(execFile);
export const STATUS_PATH = 'content/press/status.json';
export const FINAL_SCHEDULES = new Set(['7 10 * 1,9-12 2', '7 15 * 1,9-12 3', '7 10 * 1,9-12 5']);
const EDITIONS = new Set(['recap', 'waiver', 'late-preview']);
const OUTCOMES = new Set(['published','blocked','skipped','failed','data_unavailable']);
const REASONS = new Set(['article_verified','article_verification_unavailable','planning_unavailable','review_or_recovery_required','not_eligible','attempt_needs_recovery','publication_failed']);
const STAGES = new Set(['planning','review','complete','deployment','validation','publication','generation','reservation','preflight']);
const safeId = (value) => /^[0-9]+$/.test(String(value || '')) ? String(value) : '';
const validWeek = (value) => /^[0-9]{1,2}$/.test(String(value || '')) && Number(value) >= 1 && Number(value) <= 18 ? Number(value) : null;
export function safeRepository(value) { return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(value || '')) ? String(value) : null; }
export function scheduleEdition(schedule) {
  if (/^7(?:,37)? (?:9|10) \* 1,9-12 2$/.test(schedule || '')) return 'recap';
  if (/^7(?:,37)? (?:14|15) \* 1,9-12 3$/.test(schedule || '')) return 'waiver';
  if (/^7(?:,37)? (?:9|10) \* 1,9-12 5$/.test(schedule || '')) return 'late-preview';
  return null;
}
export function classifyAttempt(input = {}, published = null) {
  const edition = EDITIONS.has(input.edition) ? input.edition : scheduleEdition(input.schedule);
  const season = Number(input.season || 2026), week = validWeek(input.week), runId = safeId(input.runId), runAttempt = safeId(input.runAttempt);
  const repository = safeRepository(input.repository);
  const runUrl = repository && runId ? `https://github.com/${repository}/actions/runs/${runId}` : null;
  let outcome, reasonCode;
  if (published) { outcome = 'published'; reasonCode = 'article_verified'; }
  else if(input.verificationUnavailable===true||input.planPublished==='true'){outcome='data_unavailable';reasonCode='article_verification_unavailable';}
  else if (!week || input.planOutcome !== 'success') { outcome = 'data_unavailable'; reasonCode = 'planning_unavailable'; }
  else if (input.reviewBlocked === 'true') { outcome = 'blocked'; reasonCode = 'review_or_recovery_required'; }
  else if(input.shouldRun!=='true'&&input.planHealth==='data_unavailable'){outcome='data_unavailable';reasonCode='planning_unavailable';}
  else if(input.shouldRun!=='true'&&input.planHealth==='blocked'){outcome='blocked';reasonCode='review_or_recovery_required';}
  else if (input.shouldRun !== 'true') { outcome = 'skipped'; reasonCode = 'not_eligible'; }
  else { outcome = 'failed'; reasonCode = input.requestStarted === 'true' ? 'attempt_needs_recovery' : 'publication_failed'; }
  return {
    edition, season, week, outcome, reasonCode,
    stage: reasonCode==='article_verification_unavailable'?'publication':input.planOutcome !== 'success'||input.planHealth==='data_unavailable' ? 'planning' : outcome==='blocked' ? 'review' : published ? (input.pagesOutcome === 'success' ? 'complete' : 'deployment') : input.validationOutcome === 'failure' ? 'validation' : input.publicationOutcome === 'failure' ? 'publication' : input.generationOutcome === 'failure'||input.requirementOutcome === 'failure' ? 'generation' : input.reservationOutcome === 'failure' ? 'reservation' : 'preflight',
    runId, runAttempt, runUrl,
    recoveryUrl:repository&&week&&edition&&edition!=='waiver'&&input.requestStarted==='true'?`https://github.com/${repository}/compare/main...${encodeURIComponent(`press/attempt-${edition}-${season}-week-${week}`)}?expand=1`:null,
    finishedAt: new Date(input.now || Date.now()).toISOString(),
    finalRetry: FINAL_SCHEDULES.has(input.schedule),
    requestStarted: input.requestStarted === 'true', paidResponseRecorded: input.paidResponseRecorded === 'true',
    articleId: published?.articleId || null,
    publicationCommit: /^[a-f0-9]{40}$/.test(input.publicationCommit || '') ? input.publicationCommit : null,
    deployment: { status: published ? (input.pagesOutcome === 'success' ? 'verified' : input.pagesOutcome === 'failure' ? 'failed' : 'pending') : 'unknown' }
  };
}
export function mergeStatus(previous, attempt) {
  const history = previous?.schemaVersion === 1 && Array.isArray(previous.latestAttempts) ? previous.latestAttempts : [];
  const prior=history.filter(row=>row&&EDITIONS.has(row.edition)&&row.season===2026&&(row.week===null||validWeek(row.week)!==null)&&OUTCOMES.has(row.outcome)&&REASONS.has(row.reasonCode)&&STAGES.has(row.stage)&&Number.isFinite(new Date(row.finishedAt).getTime())).map(row=>{
    const match=/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/actions\/runs\/([0-9]+)$/.exec(row.runUrl||'');
    const runId=safeId(row.runId),runAttempt=safeId(row.runAttempt),week=validWeek(row.week);
    const runUrl=match&&match[2]===runId?row.runUrl:null;
    return {edition:row.edition,season:2026,week,outcome:row.outcome,reasonCode:row.reasonCode,stage:row.stage,runId,runAttempt,runUrl,
      recoveryUrl:runUrl&&week&&row.requestStarted===true&&row.edition!=='waiver'?`https://github.com/${match[1]}/compare/main...${encodeURIComponent(`press/attempt-${row.edition}-2026-week-${week}`)}?expand=1`:null,
      finishedAt:new Date(row.finishedAt).toISOString(),finalRetry:row.finalRetry===true,requestStarted:row.requestStarted===true,paidResponseRecorded:row.paidResponseRecorded===true,
      articleId:/^[A-Za-z0-9_-]{1,80}$/.test(row.articleId||'')?row.articleId:null,publicationCommit:/^[a-f0-9]{40}$/.test(row.publicationCommit||'')?row.publicationCommit:null,
      deployment:{status:['verified','failed','pending','unknown'].includes(row.deployment?.status)?row.deployment.status:'unknown'}};
  });
  // Idempotent per run, and bounded by the season's exact edition identities.
  const identity = (row) => `${row.edition}:${row.season}:${row.week ?? `run-${row.runId}`}`;
  const latestAttempts = [attempt, ...prior.filter(row => identity(row) !== identity(attempt))].slice(0, 60);
  return { schemaVersion: 1, timezone: 'America/Chicago', updatedAt: attempt.finishedAt, latestAttempts };
}
export async function verifiedPublishedArticle(root, { edition, season = 2026, week }) {
  week = validWeek(week); if (!week || !EDITIONS.has(edition)) return null;
  const index = await readJsonIfExists(path.join(root, 'content/articles/index.json'));
  const types = edition === 'recap' ? ['week_recap'] : edition === 'waiver' ? ['week_waiver_recap'] : ['week_preview', 'week_late_preview'];
  for (const meta of index?.articles || []) {
    if (meta.status !== 'published' || Number(meta.season) !== Number(season) || Number(meta.week) !== week || !types.includes(meta.type)) continue;
    if (typeof meta.path !== 'string' || !/^content\/articles\/2026\/week-\d{2}-(?:preview|late-preview|recap|waiver-recap)\.json$/.test(meta.path)) continue;
    const article = await readJsonIfExists(path.join(root, meta.path));
    if (article?.articleId === meta.articleId && article.status === 'published' && article.type === meta.type && Number(article.season) === Number(season) && Number(article.week) === week) return meta;
  }
  return null;
}
export async function publishStatus(root, status, run = exec) {
  await writeJsonAtomic(path.join(root, STATUS_PATH), status);
  const options = { cwd: root };
  // The reporting job has its own fresh checkout. Never stage recovery output,
  // articles, the usage ledger, or the failed generation job's working tree.
  await run('git', ['add', '--', STATUS_PATH], options);
  const { stdout: staged } = await run('git', ['diff', '--cached', '--name-only'], options);
  if (staged.trim() !== STATUS_PATH) {
    if (!staged.trim()) return { changed: false };
    throw new Error('Refusing a health commit containing unrelated files.');
  }
  await run('git', ['diff', '--cached', '--check'], options);
  await run('git', ['commit', '-m', 'Update Farmhood Press publication health'], options);
  await run('git', ['push', 'origin', 'HEAD:main'], options);
  const { stdout } = await run('git', ['rev-parse', 'HEAD'], options);
  return { changed: true, sha: stdout.trim() };
}
export function issueIdentity(attempt) {
  const target = attempt.week == null ? `run-${attempt.runId || 'unknown'}` : `week-${attempt.week}`;
  return `<!-- farmhood-press-health:${attempt.season}:${target}:${attempt.edition || 'unknown'} -->`;
}
export async function syncOwnerIssue(attempt, { repository, api }) {
  if (!safeRepository(repository)) throw new Error('Invalid report repository.');
  if (!attempt.finalRetry && !(attempt.outcome === 'published'&&attempt.deployment.status==='verified')) return { action: 'none' };
  if (!attempt.edition || !attempt.runUrl) return { action: 'none' };
  const marker = issueIdentity(attempt);
  const issues=[];
  for(let page=1;page<=100;page++){
    const batch=await api('GET', `repos/${repository}/issues?state=all&per_page=100&page=${page}`);
    if(!Array.isArray(batch))throw new Error('Invalid issue listing.');
    issues.push(...batch);if(batch.length<100)break;
    if(page===100)throw new Error('Cannot safely verify every prior health notification.');
  }
  const owned = issues.filter(issue => !issue.pull_request && typeof issue.body === 'string' && issue.body.includes(marker));
  if (attempt.outcome === 'published' && attempt.deployment.status === 'verified') {
    for (const issue of owned.filter(issue=>issue.state!=='closed')) await api('PATCH', `repos/${repository}/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    return { action: owned.length ? 'closed' : 'none' };
  }
  if (attempt.outcome === 'skipped') return { action: 'none' };
  const target = attempt.week == null ? 'target week unavailable' : `Week ${attempt.week}`;
  const body = `${marker}\nThe final scheduled retry needs attention.\n\n- Edition: ${attempt.edition}\n- Target: ${attempt.season} ${target}\n- Status: ${attempt.outcome}\n- Reason: ${attempt.reasonCode}\n- Run: ${attempt.runUrl}\n${attempt.recoveryUrl?'- Recovery reservation (if preserved): '+attempt.recoveryUrl+'\n':''}- Paid request started: ${attempt.requestStarted ? 'yes; recover the saved attempt before retrying' : 'no'}\n\nInspect the run and any recovery review. This alert never authorizes another paid generation request.`;
  if (owned.length) {
    if (owned[0].body !== body||owned[0].state==='closed') await api('PATCH', `repos/${repository}/issues/${owned[0].number}`, { body, state:'open' });
    return { action: 'updated' };
  }
  await api('POST', `repos/${repository}/issues`, { title: `Farmhood Press needs attention: ${attempt.edition} ${attempt.season} ${target}`, body });
  return { action: 'created' };
}
export async function githubApi(method, endpoint, body, run = exec) {
  const args = ['api', '--method', method, endpoint];
  if (body) { args.push('--input', '-'); const child = execFile('gh', args, { maxBuffer: 1024 * 1024 }); child.stdin.end(JSON.stringify(body)); return new Promise((resolve, reject) => { let output = ''; child.stdout.on('data', data => { output += data; }); child.on('error', reject); child.on('close', code => { if (code) reject(new Error('GitHub notification request failed.')); else { try { resolve(output ? JSON.parse(output) : null); } catch { reject(new Error('GitHub returned an invalid notification response.')); } } }); }); }
  const { stdout } = await run('gh', args); return stdout ? JSON.parse(stdout) : null;
}
async function main() {
  const env = process.env, root = repoRoot(import.meta.url);
  const input = { edition: env.PRESS_EDITION, season: 2026, week: env.PRESS_WEEK, schedule: env.PRESS_SCHEDULE, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, repository: env.GITHUB_REPOSITORY, planOutcome: env.PRESS_PLAN_OUTCOME,planPublished:env.PRESS_PLAN_PUBLISHED,planHealth:env.PRESS_PLAN_HEALTH, reviewBlocked: env.PRESS_REVIEW_BLOCKED, shouldRun: env.PRESS_SHOULD_RUN, requestStarted: env.PRESS_REQUEST_STARTED, paidResponseRecorded: env.PRESS_PAID_RESPONSE, publicationCommit: env.PRESS_PUBLICATION_SHA, pagesOutcome: env.PRESS_PAGES_OUTCOME,generationOutcome:env.PRESS_GENERATION_OUTCOME,publicationOutcome:env.PRESS_PUBLICATION_OUTCOME,validationOutcome:env.PRESS_VALIDATION_OUTCOME,requirementOutcome:env.PRESS_REQUIREMENT_OUTCOME,reservationOutcome:env.PRESS_RESERVATION_OUTCOME };
  let published=null;
  try{published=await verifiedPublishedArticle(root,input);}catch{input.verificationUnavailable=true;}
  const attempt = classifyAttempt(input, published);
  let previous=null;
  try{previous=await readJsonIfExists(path.join(root,STATUS_PATH));}catch{/* A malformed old report cannot prevent a new safe diagnostic. */}
  const status = mergeStatus(previous, attempt);
  await writeJsonAtomic(path.join(root, '.github/press-diagnostics/outcome.json'), { schemaVersion: 1, ...attempt });
  if (process.argv.includes('--publish')) {
    const result = await publishStatus(root, status);
    if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `sha=${result.sha || ''}\n`, 'utf8');
    await syncOwnerIssue(attempt, { repository: env.GITHUB_REPOSITORY, api: githubApi });
  }
  console.log(JSON.stringify({ outcome: attempt.outcome, reasonCode: attempt.reasonCode, week: attempt.week }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(() => { console.error('Farmhood Press health reporting needs attention. See the safe diagnostic artifact and workflow steps.'); process.exitCode = 1; });
