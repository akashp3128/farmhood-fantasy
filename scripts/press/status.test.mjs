import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,rm,mkdir,copyFile,realpath,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import os from 'node:os';
import path from 'node:path';
import {classifyAttempt,mergeStatus,publishStatus,syncOwnerIssue,issueIdentity,verifiedPublishedArticle,STATUS_PATH} from './status.mjs';
import {writeJsonAtomic} from './utils.mjs';
const input={edition:'late-preview',season:2026,week:'12',schedule:'7 10 * 1,9-12 5',runId:'123',runAttempt:'1',repository:'akashp3128/farmhood-fantasy',planOutcome:'success',shouldRun:'true',now:'2026-11-27T16:10:00Z'};
test('the real CLI dry run writes only a safe diagnostic with no publishing or notification',async()=>{
  const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'farmhood-status-cli-')));
  try{
    await mkdir(path.join(root,'scripts/press'),{recursive:true});
    for(const name of ['status.mjs','utils.mjs'])await copyFile(new URL(name,import.meta.url),path.join(root,'scripts/press',name));
    const {stdout}=await promisify(execFile)(process.execPath,[path.join(root,'scripts/press/status.mjs')],{env:{PRESS_SCHEDULE:input.schedule,PRESS_WEEK:'',PRESS_PLAN_OUTCOME:'failure',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',GITHUB_REPOSITORY:input.repository}});
    assert.equal(JSON.parse(stdout).outcome,'data_unavailable');
    const diagnostic=JSON.parse(await readFile(path.join(root,'.github/press-diagnostics/outcome.json'),'utf8'));
    assert.equal(diagnostic.stage,'planning');assert.equal(diagnostic.week,null);assert.equal(diagnostic.runUrl,'https://github.com/'+input.repository+'/actions/runs/123');
    await assert.rejects(readFile(path.join(root,STATUS_PATH)),/ENOENT/);
    await mkdir(path.join(root,'content/articles'),{recursive:true});
    await mkdir(path.join(root,'content/press'),{recursive:true});
    await writeFile(path.join(root,'content/articles/index.json'),'{ invalid json');
    await writeFile(path.join(root,STATUS_PATH),'{ invalid old health');
    await promisify(execFile)(process.execPath,[path.join(root,'scripts/press/status.mjs')],{env:{PRESS_SCHEDULE:input.schedule,PRESS_EDITION:'late-preview',PRESS_WEEK:'12',PRESS_PLAN_OUTCOME:'success',PRESS_PLAN_PUBLISHED:'true',GITHUB_RUN_ID:'124',GITHUB_RUN_ATTEMPT:'1',GITHUB_REPOSITORY:input.repository}});
    const failure=JSON.parse(await readFile(path.join(root,'.github/press-diagnostics/outcome.json'),'utf8'));
    assert.equal(failure.reasonCode,'article_verification_unavailable');assert.equal(failure.stage,'publication');assert.doesNotMatch(JSON.stringify(failure),/invalid json|invalid old health/);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('safe outcomes distinguish unknown, blocked, skipped, paid failure and deployed publication',()=>{
  assert.equal(classifyAttempt({...input,planOutcome:'failure',week:''}).outcome,'data_unavailable');
  assert.equal(classifyAttempt({...input,shouldRun:'false',planPublished:'true'}).reasonCode,'article_verification_unavailable');
  assert.equal(classifyAttempt({...input,reviewBlocked:'true'}).outcome,'blocked');
  assert.equal(classifyAttempt({...input,shouldRun:'false',planHealth:'data_unavailable'}).outcome,'data_unavailable');
  assert.equal(classifyAttempt({...input,shouldRun:'false',planHealth:'blocked'}).outcome,'blocked');
  assert.equal(classifyAttempt({...input,shouldRun:'false'}).outcome,'skipped');
  const paid=classifyAttempt({...input,requestStarted:'true',paidResponseRecorded:'true',generationOutcome:'failure'});
  assert.equal(paid.stage,'generation');assert.equal(paid.reasonCode,'attempt_needs_recovery');
  assert.match(paid.recoveryUrl,/compare\/main\.\.\.press%2Fattempt-late-preview-2026-week-12/);
  assert.equal(classifyAttempt({...input,validationOutcome:'failure'}).stage,'validation');
  assert.equal(classifyAttempt({...input,reservationOutcome:'failure'}).stage,'reservation');
  assert.equal(classifyAttempt({...input,publicationOutcome:'failure'}).stage,'publication');
  assert.equal(classifyAttempt({...input,pagesOutcome:'failure'},{articleId:'a'}).deployment.status,'failed');
  assert.equal(classifyAttempt({...input,pagesOutcome:'success'},{articleId:'a'}).deployment.status,'verified');
});
test('public health contains no raw error text, copy, credential, or unsafe run URL',()=>{
  const row=classifyAttempt({...input,error:'secret api key and raw response',repository:'evil.example/a?secret',runId:'123\nsecret'});
  assert.equal(row.runUrl,null);assert.doesNotMatch(JSON.stringify(row),/secret|api key|raw response/);
});
test('status merge is idempotent per target and unknown target remains per-run',()=>{
  const row=classifyAttempt(input),first=mergeStatus(null,row),again=mergeStatus(first,row);
  assert.deepEqual(again,first);assert.equal(again.latestAttempts.length,1);
  const unknown=classifyAttempt({...input,week:'',planOutcome:'failure'});
  assert.equal(mergeStatus(again,unknown).latestAttempts.length,2);
  const sanitized=mergeStatus({schemaVersion:1,latestAttempts:[{...row,week:11,rawApiError:'secret',copy:{body:'secret'},runUrl:'https://evil.example/secret'}]},unknown);
  assert.doesNotMatch(JSON.stringify(sanitized),/secret|evil\.example|rawApiError/);
});
test('publication verification checks fresh main article identity and safe exact paths',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'farmhood-status-'));
  try{
    const row={articleId:'2026-week-12-preview',type:'week_preview',season:2026,week:12,status:'published',path:'content/articles/2026/week-12-preview.json'};
    await writeJsonAtomic(path.join(root,'content/articles/index.json'),{articles:[row]});
    await writeJsonAtomic(path.join(root,row.path),row);
    assert.equal((await verifiedPublishedArticle(root,input)).articleId,row.articleId);
    await writeJsonAtomic(path.join(root,row.path),{...row,week:11});
    assert.equal(await verifiedPublishedArticle(root,input),null);
    await writeJsonAtomic(path.join(root,'content/articles/index.json'),{articles:[{...row,path:'../../private.json'}]});
    assert.equal(await verifiedPublishedArticle(root,input),null);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('health commit stages only exact status path and refuses unrelated staged files',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'farmhood-health-stage-')),calls=[];
  const status=mergeStatus(null,classifyAttempt(input));
  const run=async(command,args)=>{calls.push([command,...args]);return {stdout:args.includes('--name-only')?STATUS_PATH+'\n':args[0]==='rev-parse'?'a'.repeat(40)+'\n':''};};
  try{
    assert.equal((await publishStatus(root,status,run)).changed,true);
    assert.deepEqual(calls[0],['git','add','--',STATUS_PATH]);
    assert.ok(!calls.some(call=>call.includes('content/')||call.includes('--all')));
    assert.equal(JSON.parse(await readFile(path.join(root,STATUS_PATH),'utf8')).latestAttempts.length,1);
    await assert.rejects(publishStatus(root,status,async(command,args)=>({stdout:args.includes('--name-only')?STATUS_PATH+'\ncontent/articles/unvalidated.json\n':''})),/unrelated/);
    const clean=await publishStatus(root,status,async()=>({stdout:''}));assert.equal(clean.changed,false);
  }finally{await rm(root,{recursive:true,force:true});}
});
function mockApi(initial=[]){const issues=structuredClone(initial),calls=[];return {issues,calls,async api(method,url,body){calls.push({method,url,body});if(method==='GET')return issues;const number=Number(url.split('/').pop());if(method==='POST'){issues.push({number:99,state:'open',...body});return issues.at(-1);}Object.assign(issues.find(i=>i.number===number),body);return {};}};}
test('owner alert waits for dedicated final retry and deduplicates exact owned issue',async()=>{
  const first=classifyAttempt({...input,schedule:'7,37 9 * 1,9-12 5'}),mock=mockApi();
  assert.equal((await syncOwnerIssue(first,{repository:input.repository,api:mock.api})).action,'none');assert.equal(mock.calls.length,0);
  const earlyDeploymentFailure=classifyAttempt({...input,schedule:'7,37 9 * 1,9-12 5',pagesOutcome:'failure'},{articleId:'a'});
  assert.equal((await syncOwnerIssue(earlyDeploymentFailure,{repository:input.repository,api:mock.api})).action,'none');assert.equal(mock.calls.length,0);
  const final=classifyAttempt(input);
  assert.equal((await syncOwnerIssue(final,{repository:input.repository,api:mock.api})).action,'created');
  assert.equal((await syncOwnerIssue(final,{repository:input.repository,api:mock.api})).action,'updated');
  assert.equal(mock.calls.filter(c=>c.method==='POST').length,1);
  assert.match(mock.issues[0].body,/never authorizes another paid/);
});
test('published but pending/failed deployment never closes an alert; verified closes only matching issue',async()=>{
  const failed=classifyAttempt(input),marker=issueIdentity(failed),mock=mockApi([{number:1,state:'open',body:marker},{number:2,state:'open',body:'unrelated'}]);
  const pending=classifyAttempt(input,{articleId:'a'});
  await syncOwnerIssue(pending,{repository:input.repository,api:mock.api});assert.equal(mock.issues[0].state,'open');
  const success=classifyAttempt({...input,pagesOutcome:'success'},{articleId:'a'});
  await syncOwnerIssue(success,{repository:input.repository,api:mock.api});assert.equal(mock.issues[0].state,'closed');assert.equal(mock.issues[1].state,'open');
});
test('unknown final target alerts with per-run identity and never invents a week',async()=>{
  const unknown=classifyAttempt({...input,week:'',planOutcome:'failure'}),mock=mockApi();
  await syncOwnerIssue(unknown,{repository:input.repository,api:mock.api});
  assert.match(mock.issues[0].body,/target week unavailable/);assert.match(mock.issues[0].body,/run-123/);assert.doesNotMatch(mock.issues[0].body,/Week 12/);
});
test('report job is isolated, always runs, retains schedules and stages no generated content',async()=>{
  const workflow=await readFile(new URL('../../.github/workflows/farmhood-press-auto.yml',import.meta.url),'utf8');
  const report=workflow.split('\n  report:')[1];
  assert.match(report,/needs: publish\n    if: always\(\)/);assert.match(report,/ref: refs\/heads\/main/);assert.match(report,/issues: write/);
  assert.doesNotMatch(report,/git add content\/|generate\.mjs|OPENAI_API_KEY/);assert.match(report,/node scripts\/press\/status\.mjs --publish/);assert.match(report,/pages\/builds/);
  assert.equal((workflow.match(/issues: write/g)||[]).length,1);
});
