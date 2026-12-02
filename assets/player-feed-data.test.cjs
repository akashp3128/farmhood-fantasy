const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('./player-feed-data.js'),'utf8');
function harness(){
 let now=1800000000000,fail=false,metaFail=false,wrongWeek=false,rosterGate=null;const calls=[],metaCalls=[];
 const snapshot={leagueId:'1377086848295260160',season:2026,currentWeek:13,rosters:Array.from({length:12},(_,i)=>({rosterId:i+1,ownerId:'owner'+i,name:'Manager '+(i+1)}))};
 const rosters=snapshot.rosters.map((row,i)=>({roster_id:row.rosterId,owner_id:row.ownerId,league_id:snapshot.leagueId,players:[String(100+i*2),String(101+i*2)],starters:[String(100+i*2),'0']}));
 const players=Object.fromEntries(Array.from({length:24},(_,i)=>[String(100+i),{name:'Named Athlete '+i,position:i%2?'WR':'RB',team:'CHI',injury:i<2?'Questionable':''}]));
 class Clock extends Date{static now(){return now;}}
 const context={Date:Clock,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
   calls.push({url,options});if(fail)throw Error('offline');
   if(url.endsWith('/rosters')){if(rosterGate)await rosterGate;return {ok:true,json:async()=>structuredClone(rosters)};}
   return {ok:true,json:async()=>[{player_id:'100',count:500},{player_id:'101',count:20}]};
 },FarmhoodLive:{loadPlayers:async(s,w,options)=>{
   metaCalls.push({week:w,options});if(metaFail)throw Error('offline');
   return {season:s.season,week:wrongWeek?w-1:w,players:structuredClone(players),fetchedAt:now,stale:false,source:'live'};
 }}};
 vm.runInNewContext(source,context);
 return {api:context.FarmhoodPlayerFeedData,snapshot,rosters,players,calls,metaCalls,advance:n=>now+=n,now:()=>now,setFail:x=>fail=x,setMetaFail:x=>metaFail=x,setWrongWeek:x=>wrongWeek=x,setGate:x=>rosterGate=x};
}
test('only current starters with a listed availability flag appear by default; bench is opt-in',async()=>{
 const h=harness(),bundle=await h.api.load(h.snapshot),view=h.api.build(bundle);
 assert.equal(view.watch.state,'ready');assert.equal(view.watch.items.length,1);
 assert.equal(view.watch.items[0].name,'Named Athlete 0');assert.equal(view.watch.items[0].manager,'Manager 1');
 assert.equal(view.watch.items[0].starter,true);assert.equal(view.watch.items[0].injuryStatus,'Questionable');
 assert.equal(h.api.build(bundle,{scope:'rostered'}).watch.items.length,2);
 assert.match(view.watch.items[0].image,/sleepercdn\.com/);
});
test('ownership comes from current rosters, never a weekly matchup or old starting roster',async()=>{
 const h=harness();h.snapshot.matchups=[{rosterId:12,players:['100'],starters:['100']}];
 const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.watch.items[0].rosterId,1);assert.equal(view.trends.items[0].ownedBy,'Manager 1');
});
test('all twelve roster IDs, league IDs, owners and unique ownership are checked',()=>{
 const h=harness();
 for(const mutate of [r=>r.pop(),r=>r[0].roster_id=12,r=>r[0].owner_id='stranger',r=>r[0].league_id='99999999999999',r=>r[0].players.push('102'),r=>r[0].starters.push('999')]){
   const rows=structuredClone(h.rosters);mutate(rows);assert.throws(()=>h.api.normalizeRosters(rows,h.snapshot));
 }
});
test('roster identity changes invalidate cached ownership even during the one-minute TTL',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.snapshot.rosters[0].ownerId='replacement';h.rosters[0].owner_id='replacement';h.snapshot.rosters[0].name='Replacement';
 const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.watch.items[0].manager,'Replacement');
 assert.equal(h.calls.filter(c=>c.url.endsWith('/rosters')).length,2);
});
test('malformed snapshot identity causes no network or player requests',async()=>{
 for(const mutation of [s=>s.leagueId='../elsewhere',s=>s.currentWeek=null,s=>s.season='2026',s=>s.rosters.pop(),s=>s.rosters[0].rosterId=12]){
   const h=harness();mutation(h.snapshot);const view=h.api.build(await h.api.load(h.snapshot));
   assert.equal(view.watch.state,'unavailable');assert.equal(view.trends.state,'unavailable');assert.equal(h.calls.length,0);assert.equal(h.metaCalls.length,0);
 }
});
test('statuses are a conservative normalized allowlist, not news inferred from timestamps',()=>{
 const h=harness();for(const [raw,want] of [['Q','Questionable'],['injured reserve','IR'],['Doubtful','Doubtful'],['OUT','Out'],['PUP','PUP'],['Suspended','Suspended'],['Inactive','Inactive'],['Probable','Probable'],['Healthy',''],['breaking news',''],[null,'']])assert.equal(h.api.injury(raw),want);
});
test('unverified names and positions are omitted, counted and never assumed healthy',async()=>{
 const h=harness();h.players['100'].name='Player 100';h.players['102'].position='INVALID';
 const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.watch.items.length,0);assert.equal(view.watch.missingMetadataCount,2);
 assert.match(view.watch.message,/available details/);assert.match(view.trends.message,/no verified details/);assert.equal(view.trends.items.length,1);
});
test('absence of injury flags produces an honest empty state',async()=>{
 const h=harness();Object.values(h.players).forEach(row=>row.injury='');const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.watch.state,'empty');assert.match(view.watch.message,/No listed injury/);assert.equal(view.watch.stale,false);
});
test('empty starter selections are distinguished from a healthy starting lineup',async()=>{
 const h=harness();h.rosters.forEach(row=>row.starters=[]);
 const bundle=await h.api.load(h.snapshot),view=h.api.build(bundle);
 assert.equal(view.watch.state,'empty');assert.match(view.watch.message,/No current starters are selected/);
 assert.equal(h.api.build(bundle,{scope:'rostered'}).watch.items.length,2);
});
test('trends validate IDs and numeric counts without coercing null, strings or NaN to zero',()=>{
 const h=harness(),rows=h.api.normalizeTrends([{player_id:'100',count:0},{player_id:'101',count:100},{player_id:'102',count:null},{player_id:'103',count:'50'},{player_id:'104',count:NaN},{player_id:'105',count:-1},{player_id:'../../x',count:50},{player_id:'101',count:500}]);
 assert.equal(rows.length,2);assert.equal(rows[0].playerId,'101');assert.equal(rows[1].count,0);
});
test('calls are read-only, deduplicated, cached and do not download the catalog or call AI',async()=>{
 const h=harness();const [a,b]=await Promise.all([h.api.load(h.snapshot),h.api.load(h.snapshot)]);await h.api.load(h.snapshot,{force:true});
 assert.equal(a.players,b.players);assert.equal(h.calls.length,3);assert.equal(h.metaCalls.length,1);
 assert.equal(h.metaCalls[0].options.force,true);
 for(const call of h.calls){assert.equal(call.options.credentials,'omit');assert.equal(call.options.cache,'no-store');assert.equal(call.options.method,undefined);assert.match(call.url,/^https:\/\/api\.sleeper\.app\/v1\//);assert.doesNotMatch(call.url,/openai|\/players\/nfl\?/);}
});
test('automatic refresh uses a minute for ownership and five minutes for metadata/trends',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.advance(61000);await h.api.load(h.snapshot);
 assert.equal(h.calls.length,4);assert.equal(h.metaCalls.length,1);
 h.advance(240000);await h.api.load(h.snapshot);assert.equal(h.calls.length,7);assert.equal(h.metaCalls.length,2);
});
test('manual refresh can bypass TTL only after thirty seconds',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.advance(29000);await h.api.load(h.snapshot,{force:true});assert.equal(h.calls.length,3);
 h.advance(1001);await h.api.load(h.snapshot,{force:true});assert.equal(h.calls.length,6);assert.equal(h.metaCalls.length,2);
});
test('network failure retains last-good source timestamps and marks both panels stale',async()=>{
 const h=harness(),first=h.api.build(await h.api.load(h.snapshot)),checked=first.watch.fetchedAt;
 h.advance(310000);h.setFail(true);h.setMetaFail(true);
 const next=h.api.build(await h.api.load(h.snapshot));assert.equal(next.watch.fetchedAt,checked);assert.equal(next.watch.stale,true);assert.equal(next.trends.stale,true);
 assert.equal(next.trends.fetchedAt,first.trends.fetchedAt);assert.equal(next.trends.items[0].ownedBy,null);
});
test('failures without saved data never invent a successful check timestamp',async()=>{
 const h=harness();h.setFail(true);h.setMetaFail(true);const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.watch.state,'unavailable');assert.equal(view.watch.fetchedAt,null);assert.equal(view.trends.fetchedAt,null);assert.equal(view.watch.items.length,0);
});
test('stale snapshot does not freshen the league watch or claim current trend ownership',async()=>{
 const h=harness();h.snapshot.stale=true;const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.watch.stale,true);assert.equal(view.trends.stale,false);assert.equal(view.trends.items[0].ownedBy,null);
});
test('a wrong-week metadata response is rejected rather than attached to the current week',async()=>{
 const h=harness();h.setWrongWeek(true);const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.week,13);assert.equal(view.watch.state,'unavailable');assert.equal(view.trends.items.length,0);
});
test('a week change has independent ownership/player caches, even with a previous request pending',async()=>{
 const h=harness();let release;h.setGate(new Promise(resolve=>release=resolve));const old=h.api.load(h.snapshot);
 const next={...h.snapshot,currentWeek:14};const newer=h.api.load(next);release();const [a,b]=await Promise.all([old,newer]);
 assert.equal(a.week,13);assert.equal(b.week,14);assert.notEqual(a.identity,b.identity);assert.equal(h.metaCalls.length,2);
});
test('saved data older than one day is not served indefinitely on failure',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.advance(86400001);h.setFail(true);h.setMetaFail(true);
 const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.watch.state,'unavailable');assert.equal(view.trends.state,'unavailable');assert.equal(view.watch.fetchedAt,null);
});
