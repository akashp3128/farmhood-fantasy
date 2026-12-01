const assert=require('node:assert/strict');
const test=require('node:test');
const model=require('./publication-health.js');
function snapshot(overrides={}){return {leagueId:'1377086848295260160',season:2026,currentWeek:12,lastScoredWeek:11,regularSeasonWeeks:14,startDate:'2026-09-10',fetchedAt:'2026-11-27T16:00:00Z',stale:false,rosters:Array.from({length:12},()=>({wins:6,losses:5,ties:0})),...overrides};}
function evaluate(options={}){return model.evaluate({now:'2026-11-27T16:00:00Z',snapshot:snapshot(),index:{articles:[]},...options});}
function article(overrides={}){return {articleId:'2026-week-12-late-preview',season:2026,week:12,type:'week_late_preview',status:'published',...overrides};}
test('Chicago deadlines remain 9:07 and 10:07 across CST/CDT rather than fixed UTC',()=>{
  const september=model.deadlines(snapshot(),1,'preview');
  const november=model.deadlines(snapshot(),12,'preview');
  assert.equal(september.dueAt,'2026-09-11T14:07:00.000Z');
  assert.equal(november.dueAt,'2026-11-27T15:07:00.000Z');
  assert.equal(november.finalRetryAt,'2026-11-27T16:07:00.000Z');
  assert.equal(model.deadlines(snapshot({startDate:'2026-09-09'}),12,'preview').dueAt,november.dueAt);
});
test('the same Chicago conversion handles both DST transition dates',()=>{
  assert.equal(new Date(model.centralInstant({year:2026,month:3,day:8},9,7)).toISOString(),'2026-03-08T14:07:00.000Z');
  assert.equal(new Date(model.centralInstant({year:2026,month:11,day:1},9,7)).toISOString(),'2026-11-01T15:07:00.000Z');
});
test('only after final retry plus grace is a missing edition overdue',()=>{
  assert.equal(evaluate().editions.preview.status,'pending');
  assert.equal(evaluate({now:'2026-11-27T16:22:00Z',snapshot:snapshot({fetchedAt:'2026-11-27T16:22:00Z'})}).editions.preview.status,'pending');
  assert.equal(evaluate({now:'2026-11-27T16:22:01Z',snapshot:snapshot({fetchedAt:'2026-11-27T16:22:01Z'})}).editions.preview.status,'overdue');
});
test('future calendar slot stays pending even when there are many old articles',()=>{
  const state=evaluate({now:'2026-11-25T12:00:00Z',snapshot:snapshot({fetchedAt:'2026-11-25T12:00:00Z'}),index:{articles:[article({week:4})]}});
  assert.equal(state.editions.preview.status,'pending');assert.equal(state.editions.preview.article,null);
});
test('Tuesday rollover uses finalized records, including same-leg completed week',()=>{
  const before=snapshot({currentWeek:12,rosters:Array.from({length:12},()=>({wins:6,losses:6,ties:0}))});
  assert.equal(evaluate({snapshot:before}).editions.recap.week,12);
  assert.equal(evaluate({snapshot:snapshot({currentWeek:13,rosters:before.rosters})}).editions.recap.week,12);
});
test('source cold, stale, bad identity, and invalid calendar never guess overdue',()=>{
  assert.equal(evaluate({snapshot:null}).editions.preview.status,'data_unavailable');
  assert.equal(evaluate({snapshot:snapshot({stale:true})}).editions.preview.status,'data_unavailable');
  assert.equal(evaluate({snapshot:snapshot({season:false})}).sourceState,'unavailable');
  assert.equal(evaluate({snapshot:snapshot({leagueId:'wrong'})}).sourceState,'unavailable');
  assert.equal(evaluate({snapshot:snapshot({rosters:Array.from({length:12},()=>({}))})}).editions.recap.status,'data_unavailable');
  for(const startDate of ['2026-09-99','2026-02-30','2025-09-10','2026-09-13',''])assert.equal(evaluate({snapshot:snapshot({startDate})}).editions.preview.status,'data_unavailable');
});
test('published requires the actual identity-checked article, not index metadata',()=>{
  const row=article(),options={index:{articles:[row]}};
  assert.equal(evaluate(options).editions.preview.reasonCode,'verifying_article');
  assert.equal(evaluate({...options,verifiedArticles:{[row.articleId]:row}}).editions.preview.status,'published');
  assert.equal(evaluate({...options,verifiedArticles:{[row.articleId]:'failed'}}).editions.preview.status,'blocked');
  assert.equal(evaluate({...options,verifiedArticles:{[row.articleId]:{...row,week:11}}}).editions.preview.status,'pending');
});
test('current original Preview fulfills Friday without buying an Outlook',()=>{
  const row=article({type:'week_preview',articleId:'2026-week-12-preview'});
  assert.equal(evaluate({index:{articles:[row]},verifiedArticles:{[row.articleId]:row}}).editions.preview.status,'published');
});
test('wrong season, old week, draft, and unrelated article types cannot be current',()=>{
  for(const row of [article({season:2025}),article({week:11}),article({status:'draft'}),article({type:'week_recap'})])assert.equal(evaluate({index:{articles:[row]}}).editions.preview.article,null);
});
test('attempts are exact week identities and missing health JSON is graceful',()=>{
  const blocked={edition:'late-preview',season:2026,week:12,outcome:'blocked',finishedAt:'2026-11-27T15:10:00Z',deployment:{status:'failed'}};
  assert.equal(evaluate({status:null}).editions.preview.status,'pending');
  assert.equal(evaluate({status:{schemaVersion:1,latestAttempts:[blocked]}}).editions.preview.status,'blocked');
  assert.equal(evaluate({status:{schemaVersion:1,latestAttempts:[{...blocked,week:11}]}}).editions.preview.status,'pending');
});
test('published status and stale/deployment flags stay independent',()=>{
  const row=article(),state=evaluate({snapshot:snapshot({stale:true}),index:{articles:[row]},verifiedArticles:{[row.articleId]:row},status:{schemaVersion:1,latestAttempts:[{edition:'late-preview',season:2026,week:12,outcome:'published',deployment:{status:'failed'}}]}});
  assert.equal(state.editions.preview.status,'published');assert.equal(state.editions.preview.stale,true);assert.equal(state.editions.preview.deployment,'failed');
});
test('postseason never invents supported format or settlement from records',()=>{
  const post=snapshot({currentWeek:16,lastScoredWeek:15});
  assert.equal(evaluate({snapshot:post}).editions.preview.status,'data_unavailable');
  const state=evaluate({snapshot:post,format:{supported:true,endWeek:17}});
  assert.equal(state.editions.recap.week,15);assert.equal(state.editions.recap.reasonCode,'settlement_unavailable');
  assert.equal(state.editions.waivers.status,'skipped');
  const finished=evaluate({snapshot:snapshot({currentWeek:18,lastScoredWeek:17}),format:{supported:true,endWeek:17}});
  assert.equal(finished.editions.preview.status,'skipped');assert.equal(finished.editions.recap.week,17);
  assert.equal(evaluate({snapshot:snapshot({currentWeek:18,lastScoredWeek:18}),format:{supported:true,endWeek:17}}).editions.recap.week,17);
});
test('first week no-final recap is not overdue',()=>{
  assert.equal(evaluate({snapshot:snapshot({currentWeek:1,rosters:Array.from({length:12},()=>({wins:0,losses:0,ties:0}))})}).editions.recap.status,'skipped');
});
