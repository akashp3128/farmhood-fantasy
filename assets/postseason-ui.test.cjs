const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const {harness,settle}=require('../tests/helpers/site-dom.cjs');
const live=require('./live.js'),historical=require('../tests/fixtures/postseason-2025.json');
const copy=value=>structuredClone(value);
function fixture(week=17){
 const data=copy(historical),snapshot=data.snapshot;snapshot.rosters.forEach(team=>Object.assign(team,{name:'Roster '+team.rosterId,pf:1000,pa:900}));snapshot.rosterPositions=['QB'];snapshot.matchups=copy(data.weeks[17]);snapshot.fetchedAt=Date.now();snapshot.stale=false;
 const h=harness(['postseason-model.js','postseason-view.js','playoff-model.js','app.js','playoffs.js'],{managers:snapshot.rosters,avatars:{},championsByYear:{}});
 const contextFor=(selected,rows=data.weeks[selected])=>h.context.FarmhoodPostseasonModel.context({snapshot,week:selected,rows,winners:data.winners,losers:data.losers,source:{fresh:true,fetchedAt:Date.now()}});
 h.context.FarmhoodLive={...live,load:async()=>snapshot,loadWeek:async selected=>copy(data.weeks[selected]||[]),loadPlayers:async()=>({players:{},games:{},source:'test'}),loadPostseason:async(_snapshot,options)=>contextFor(options.week,options.rows)};
 return{...h,data,snapshot,contextFor,postseason:contextFor(week),rows:copy(data.weeks[week]),feed:{players:{},games:{},source:'test'}};
}

test('preliminary populated playoff rows never become named official opponents or byes',()=>{
 const h=fixture(15);h.snapshot.currentWeek=12;h.snapshot.lastScoredWeek=11;
 const pending=h.contextFor(15),view=h.context.FarmhoodPostseasonView.render(pending,h.snapshot.rosters);
 assert.equal(pending.bracketStatus,'preliminary');assert.equal(view.querySelectorAll('.postseason-team').length,0);assert.match(view.textContent,/regular season is still in progress/);
 assert.ok(h.snapshot.rosters.every(team=>!view.textContent.includes(team.name)));
 const forged={...pending,bracketStatus:'ready',eligible:true,brackets:{winners:[{slots:[{rosterId:1},{rosterId:2}]}],consolation:[]}};
 assert.equal(h.context.FarmhoodPostseasonView.render(forged,h.snapshot.rosters).querySelectorAll('.postseason-team').length,0,'claimed ready flag cannot override captured proof');
});

test('reported brackets keep all rounds, official advancement and consolation separate without invented seeds',()=>{
 const h=fixture(),view=h.context.FarmhoodPostseasonView.render(h.postseason,h.snapshot.rosters);
 assert.equal(view.querySelectorAll('.postseason-field').length,2);assert.equal(view.querySelectorAll('.postseason-round').length,6);assert.equal(view.querySelectorAll('.postseason-game').length,14);
 assert.match(view.textContent,/Championship bracket/);assert.match(view.textContent,/Consolation bracket/);assert.match(view.textContent,/Sleeper advancement: Roster 2/);assert.match(view.textContent,/can differ from the higher-scoring side/);
 assert.doesNotMatch(view.textContent,/Seed \d|#1 Roster/);assert.ok(view.querySelectorAll('a').every(link=>/^matchups\.html#week-1[567]$/.test(link.href)));
});

test('first-round byes and championship-week idle teams are distinct',()=>{
 const first=fixture(15),summary=first.context.FarmhoodPostseasonView.summary(first.postseason,first.snapshot.rosters);
 assert.match(summary.textContent,/Championship-bracket byes: Roster 4, Roster 6/);assert.match(summary.textContent,/Consolation-bracket byes: Roster 7, Roster 5/);
 const final=fixture(17),finalSummary=final.context.FarmhoodPostseasonView.summary(final.postseason,final.snapshot.rosters);
 assert.doesNotMatch(finalSummary.textContent,/bracket byes/);assert.match(finalSummary.textContent,/No scheduled matchup this week: Roster 1, Roster 8, Roster 10, Roster 11/);
});

test('week selector reaches championship and historical playoff weeks do not reset to current',async()=>{
 const h=fixture();h.context.location=new URL('https://example.test/matchups.html#week-16');h.context.mountLiveMatchups(h.host,h.document.createElement('details'));await settle();
 const select=h.host.querySelector('select');assert.equal(select.querySelectorAll('option').length,17);assert.equal(select.value,'16');assert.match(h.host.textContent,/Week 16 Scoreboard/);assert.equal(h.host.querySelectorAll('.matchup-detail').length,6);
 const next=h.host.querySelectorAll('button').find(button=>button.textContent==='Next →');await next.click();await settle();
 assert.equal(h.host.querySelector('select').value,'17');assert.equal(h.host.querySelectorAll('button').find(button=>button.textContent==='Next →').disabled,true);
 assert.equal(h.host.querySelectorAll('.matchup-detail').length,4);assert.equal(h.host.querySelectorAll('.mw-bye').length,0,'idle rosters must not be shown as playoff byes');
 assert.match(h.host.textContent,/Consolation · Consolation Final/);assert.match(h.host.textContent,/Sleeper advancement: Roster 2/);
});

test('complete Week 18 opens latest Week 17 rather than inventing another game week',async()=>{
 const h=fixture();h.snapshot.currentWeek=18;h.snapshot.matchups=[];h.context.mountLiveMatchups(h.host,h.document.createElement('details'));await settle();
 assert.equal(h.host.querySelector('select').value,'17');assert.match(h.host.textContent,/Week 17 Scoreboard/);assert.ok(h.host.querySelectorAll('button').some(button=>button.textContent==='Latest'&&button.disabled));
});

test('preliminary playoff navigation is immediate and never loads future player projections or opponent rows',async()=>{
 const h=fixture();h.snapshot.currentWeek=12;h.snapshot.lastScoredWeek=11;h.snapshot.status='in_season';
 h.snapshot.playoffSettings.leg=12;h.snapshot.playoffSettings.last_scored_leg=11;
 h.context.location=new URL('https://example.test/matchups.html#week-15');
 h.context.FarmhoodLive.loadWeek=async()=>assert.fail('Preliminary future opponents must not be loaded');
 h.context.FarmhoodLive.loadPlayers=async()=>assert.fail('Preliminary future projections must not be loaded');
 h.context.mountLiveMatchups(h.host,h.document.createElement('details'));await settle();
 assert.match(h.host.textContent,/Week 15 Scoreboard/);assert.match(h.host.textContent,/regular season is still in progress/);
 assert.equal(h.host.querySelectorAll('.matchup-detail').length,0);assert.equal(h.host.querySelector('select').value,'15');
});

test('wrong-week proof, changed scores, duplicate rows and cross-league proof cannot certify a scoreboard',()=>{
 for(const mutate of [h=>{h.postseason=h.contextFor(16);},h=>{h.rows[0].points+=1;},h=>{h.rows[1]=copy(h.rows[0]);},h=>{h.snapshot.leagueId='wrong';}]){
  const h=fixture();mutate(h);
  h.context.renderLiveMatchups(h.host,h.snapshot,17,h.rows,h.feed,new Set(),()=>{},()=>{},h.postseason);
  assert.equal(h.host.querySelectorAll('.matchup-detail').length,0);
  assert.match(h.host.textContent,/Awaiting verification/);
  assert.match(h.host.textContent,/No matchup result or bye has been assumed/);
 }
});

test('postseason machine closes hypothetical controls and renders the verified reported bracket',()=>{
 const h=fixture();const bundle={snapshot:h.snapshot,postseason:h.postseason,weeks:{},model:{regularSeasonWeeks:14,completedThrough:14,playoffTeams:6},shape:{leagueSettings:h.snapshot.playoffSettings}};
 const view=h.context.FarmhoodPlayoffs.render(bundle);
 assert.match(view.element.textContent,/closed for the postseason/);assert.equal(view.element.querySelectorAll('.postseason-game').length,14);assert.equal(view.element.querySelectorAll('.pm-pick').length,0);
});

test('shipped routes load verification before UI and retain the existing navigation footprint',()=>{
 for(const file of ['playoffs.html','matchups.html']){
  const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  assert.ok(html.indexOf('assets/postseason-model.js')<html.indexOf('assets/postseason-view.js'));assert.ok(html.indexOf('assets/postseason-view.js')<html.indexOf('assets/app.js'));assert.match(html,/assets\/postseason\.css/);
 }
});
