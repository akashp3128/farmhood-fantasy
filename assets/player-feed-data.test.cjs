const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('./player-feed-data.js'),'utf8');
const BASE=Date.parse('2026-12-08T20:00:00Z');
function item(id='1',name='Kenneth Walker',date=BASE-60000,extra={}){
 return {id:'nfl'+id,name,headline:name+': Ready after practice',summary:'The player practiced fully Tuesday. Visit RotoWire.com for more analysis on this update.',publishedAt:date,url:'https://www.rotowire.com//football/player/player-'+id,...extra};
}
function rss(items=[item(),item('2','Unknown Athlete',BASE-120000)],ttl=10){
 return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>RotoWire.com Latest NFL News</title><link>https://www.rotowire.com</link><ttl>'+ttl+'</ttl><image><title>Other title in image</title><link>https://www.rotowire.com</link></image>'+items.map(row=>'<item><guid>'+row.id+'</guid><title><![CDATA['+row.headline+']]></title><description><![CDATA['+row.summary+']]></description><link>'+row.url+'</link><pubDate>'+new Date(row.publishedAt).toUTCString()+'</pubDate></item>').join('')+'</channel></rss>';
}
function harness(){
 let now=BASE,newsFail=false,rosterFail=false,metaFail=false,wrongWeek=false,newsText=rss(),rosterGate=null;const calls=[],metaCalls=[];
 const snapshot={leagueId:'1377086848295260160',season:2026,currentWeek:14,rosters:Array.from({length:12},(_,i)=>({rosterId:i+1,ownerId:'owner'+i,name:'Manager '+(i+1)}))};
 const rosters=snapshot.rosters.map((row,i)=>({roster_id:row.rosterId,owner_id:row.ownerId,league_id:snapshot.leagueId,players:[String(100+i*2),String(101+i*2)],starters:[String(100+i*2),'0']}));
 const players=Object.fromEntries(Array.from({length:24},(_,i)=>[String(100+i),{name:i?'Named Athlete '+i:'Kenneth Walker III',position:i%2?'WR':'RB',team:'KC'}]));
 class Clock extends Date{static now(){return now;}}
 const context={Date:Clock,URL,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
   calls.push({url,options});
   if(url.endsWith('/rosters')){if(rosterFail)throw Error('offline');if(rosterGate)await rosterGate;return {ok:true,json:async()=>structuredClone(rosters)};}
   if(newsFail)throw Error('offline');return {ok:true,headers:{get:()=>null},text:async()=>newsText};
 },FarmhoodLive:{loadPlayers:async(s,w,options)=>{
   metaCalls.push({week:w,options});if(metaFail)throw Error('offline');return {season:s.season,week:wrongWeek?w-1:w,players:structuredClone(players),fetchedAt:now,stale:false,source:'live'};
 }}};
 vm.runInNewContext(source,context);
 return {api:context.FarmhoodPlayerFeedData,snapshot,rosters,players,calls,metaCalls,context,advance:n=>now+=n,now:()=>now,
   setNewsFail:x=>newsFail=x,setRosterFail:x=>rosterFail=x,setMetaFail:x=>metaFail=x,setWrongWeek:x=>wrongWeek=x,setRSS:x=>newsText=x,setGate:x=>rosterGate=x};
}
test('official RSS fields preserve report text, published time and original link, sorted newest first',()=>{
 const h=harness(),feed=h.api.parseRSS(rss([item('2','Unknown Athlete',BASE-120000),item()]));
 assert.equal(feed.items.length,2);assert.equal(feed.items[0].id,'nfl1');assert.equal(feed.items[0].headline,'Kenneth Walker: Ready after practice');
 assert.equal(feed.items[0].summary,item().summary);assert.equal(feed.items[0].publishedAt,BASE-60000);assert.equal(feed.items[0].url,item().url);assert.equal(feed.ttlMs,600000);
 assert.equal(feed.items[0].source,'RotoWire');
});
test('PST publication dates parse correctly and are not replaced with fetch time',()=>{
 const h=harness(),xml=rss([item()]).replace(new Date(BASE-60000).toUTCString(),'Tue, 08 Dec 2026 5:38:00 AM PST');
 assert.equal(h.api.parseRSS(xml).items[0].publishedAt,Date.parse('2026-12-08T13:38:00Z'));
});
test('source names map only unique normalized full names, tolerating punctuation, accents and suffixes',()=>{
 const h=harness();for(const [a,b] of [['Kenneth Walker III','Kenneth Walker'],["Ja’Marr Chase","Ja'Marr Chase"],['D.J. Moore','DJ Moore'],['José Athlete Jr.','Jose Athlete'],['Amon-Ra St. Brown','Amon Ra St Brown']])assert.equal(h.api.normalizeName(a),h.api.normalizeName(b));
 assert.notEqual(h.api.normalizeName('Josh Allen'),h.api.normalizeName('Keenan Allen'));
});
test('league reports use verified current ownership and include bench players, not old matchup ownership',async()=>{
 const h=harness();h.rosters[0].starters=['101'];h.snapshot.matchups=[{rosterId:12,players:['100'],starters:['100']}];
 const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.league.state,'ready');assert.equal(view.league.items.length,1);
 assert.equal(view.league.items[0].rosterId,1);assert.equal(view.league.items[0].manager,'Manager 1');assert.equal(view.league.items[0].playerId,'100');assert.match(view.league.items[0].image,/sleepercdn\.com/);
 assert.equal(view.nfl.items.length,1);assert.equal(view.nfl.items[0].name,'Unknown Athlete');assert.equal(view.managers.length,12);
});
test('manager filters partition selected reports into league news while retaining every other NFL report',async()=>{
 const h=harness(),bundle=await h.api.load(h.snapshot),view=h.api.build(bundle,{manager:'2'});assert.equal(view.league.state,'empty');assert.match(view.league.message,/No matching report.*latest public feed/);assert.equal(view.nfl.items.length,2);
 assert.equal(h.api.build(bundle,{manager:'1'}).league.items.length,1);
});
test('ambiguous names never produce a guessed player photo or ownership match',async()=>{
 const h=harness();h.players['102'].name='Kenneth Walker';const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.league.items.length,0);assert.equal(view.nfl.items[0].playerId,undefined);assert.equal(view.nfl.items[0].name,'Kenneth Walker');
});
test('surname-only, partial and unknown names are never matched to Farmhood rosters',async()=>{
 const h=harness();h.players['100'].name='Kenny Walker';const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.league.items.length,0);assert.equal(view.nfl.items[0].playerId,undefined);assert.equal(view.nfl.items[1].name,'Unknown Athlete');assert.equal(view.nfl.items[1].image,undefined);
});
test('all twelve roster IDs, league IDs, owners and unique ownership are checked',()=>{
 const h=harness();for(const mutate of [r=>r.pop(),r=>r[0].roster_id=12,r=>r[0].owner_id='stranger',r=>r[0].league_id='99999999999999',r=>r[0].players.push('102'),r=>r[0].starters.push('999')]){
   const rows=structuredClone(h.rosters);mutate(rows);assert.throws(()=>h.api.normalizeRosters(rows,h.snapshot));
 }
});
test('roster identity changes invalidate cached ownership during the one-minute TTL',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.snapshot.rosters[0].ownerId='replacement';h.rosters[0].owner_id='replacement';h.snapshot.rosters[0].name='Replacement';
 assert.equal(h.api.build(await h.api.load(h.snapshot)).league.items[0].manager,'Replacement');assert.equal(h.calls.filter(c=>c.url.endsWith('/rosters')).length,2);
});
test('missing or malformed league identity still loads NFL news but makes no roster/player requests',async()=>{
 for(const mutation of [()=>null,s=>({...s,leagueId:'../bad'}),s=>({...s,currentWeek:null}),s=>({...s,season:'2026'}),s=>({...s,rosters:[]})]){
   const h=harness(),view=h.api.build(await h.api.load(mutation(h.snapshot)));assert.equal(view.nfl.state,'ready');assert.equal(view.league.state,'unavailable');assert.equal(view.nfl.items.length,2);assert.equal(h.calls.length,1);assert.equal(h.metaCalls.length,0);
 }
});
test('metadata failures and roster outages do not suppress NFL news or invent league ownership',async()=>{
 for(const type of ['meta','roster']){
   const h=harness();if(type==='meta')h.setMetaFail(true);else h.setRosterFail(true);
   const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.nfl.state,'ready');assert.equal(view.nfl.items.length,2);assert.equal(view.league.state,'unavailable');assert.equal(view.league.items.length,0);
 }
});
test('wrong-week metadata is rejected without suppressing independent source reports',async()=>{
 const h=harness();h.setWrongWeek(true);const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.week,14);assert.equal(view.league.state,'unavailable');assert.equal(view.nfl.state,'ready');assert.equal(view.nfl.items[0].playerId,undefined);
});
test('missing metadata is disclosed and unknown synthetic Player names never become verified matches',async()=>{
 const h=harness();h.players['100'].name='Player 100';const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.league.missingMetadataCount,1);assert.match(view.league.message,/No matching report/);assert.equal(view.league.items.length,0);assert.equal(view.nfl.items[0].name,'Kenneth Walker');
 assert.equal(h.api.build(await h.api.load(h.snapshot),{manager:'2'}).league.missingMetadataCount,0);
});
test('source calls are read-only, deduplicated, and never query AI, full articles, catalog or Sleeper news',async()=>{
 const h=harness(),[a,b]=await Promise.all([h.api.load(h.snapshot),h.api.load(h.snapshot)]);assert.equal(a.news,b.news);assert.equal(h.calls.length,2);assert.equal(h.metaCalls.length,1);
 for(const call of h.calls){assert.equal(call.options.credentials,'omit');assert.equal(call.options.redirect,'error');assert.equal(call.options.method,undefined);assert.match(call.url,/^(?:https:\/\/www\.rotowire\.com\/rss\/news\.php\?sport=NFL|https:\/\/api\.sleeper\.app\/v1\/league\/\d+\/rosters)$/);assert.doesNotMatch(call.url,/graphql|openai|football\/player|\/players\/nfl/);}
 assert.equal(h.calls[0].options.cache,'default');
});
test('RSS cache respects a minimum ten minutes even for manual force and repeated week changes',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.advance(31000);await h.api.load(h.snapshot,{force:true});
 h.advance(500000);await h.api.load({...h.snapshot,currentWeek:15},{force:true});assert.equal(h.calls.filter(c=>c.url===h.api.NEWS_URL).length,1);
 h.advance(70000);await h.api.load(h.snapshot,{force:true});assert.equal(h.calls.filter(c=>c.url===h.api.NEWS_URL).length,2);
});
test('larger publisher TTL values are honored; smaller or malformed TTLs never hammer the source',async()=>{
 const h=harness();h.setRSS(rss([item()],30));await h.api.load(null);h.advance(600001);await h.api.load(null,{force:true});assert.equal(h.calls.length,1);
 h.advance(1200000);await h.api.load(null);assert.equal(h.calls.length,2);
 assert.equal(h.api.parseRSS(rss([item()],1)).ttlMs,600000);assert.equal(h.api.parseRSS(rss([item()],'invalid')).ttlMs,600000);
});
test('roster and metadata refreshes retain independent one-minute/five-minute TTLs',async()=>{
 const h=harness();await h.api.load(h.snapshot);h.advance(61000);await h.api.load(h.snapshot);assert.equal(h.calls.length,3);assert.equal(h.metaCalls.length,1);
 h.advance(240000);await h.api.load(h.snapshot);assert.equal(h.calls.length,4);assert.equal(h.metaCalls.length,2);
});
test('failed source check retains original check/publication timestamps and visibly stale saved reports',async()=>{
 const h=harness(),first=h.api.build(await h.api.load(h.snapshot));h.advance(600001);h.setNewsFail(true);
 const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.nfl.state,'ready');assert.equal(view.nfl.stale,true);assert.equal(view.nfl.fetchedAt,first.nfl.fetchedAt);assert.equal(view.nfl.items[0].publishedAt,first.nfl.items[0].publishedAt);assert.equal(view.league.stale,true);
 const before=h.calls.length;h.advance(60000);await h.api.load(null,{force:true});assert.equal(h.calls.length,before);
});
test('first source outage is unavailable, not empty, and invents no successful timestamp',async()=>{
 const h=harness();h.setNewsFail(true);const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.nfl.state,'unavailable');assert.equal(view.nfl.fetchedAt,null);assert.equal(view.league.state,'unavailable');assert.match(view.league.message,/not confirmation/);
});
test('legitimately empty RSS channel is distinct from network/parser failure',async()=>{
 const h=harness();h.setRSS(rss([]));const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.nfl.state,'empty');assert.equal(view.league.state,'empty');assert.equal(view.nfl.stale,false);assert.equal(view.nfl.fetchedAt,BASE);
});
test('invalid XML, wrong channel and malformed reports fail closed instead of clearing the feed',()=>{
 const h=harness();for(const xml of ['<html>challenge</html>',rss().replace('</item>','</bad>'),rss().replace('</rss>',''),rss().replace('RotoWire.com Latest NFL News','Other feed'),rss().replace('<link>https://www.rotowire.com</link>','<link>https://attacker.test</link>'),rss().replace('<guid>nfl1</guid>','<guid>bad</guid>'),rss().replace('<pubDate>','<pubDate>bad-')])assert.throws(()=>h.api.parseRSS(xml));
});
test('DTDs, custom entities, excessive depth, oversized documents and too many items are rejected',()=>{
 const h=harness();for(const xml of ['<!DOCTYPE rss SYSTEM "https://attacker.test/entity">'+rss(),rss().replace('RotoWire.com Latest NFL News','RotoWire &unknown; Latest NFL News'),'<rss>'+('<x>'.repeat(20))+('</x>'.repeat(20))+'</rss>','x'.repeat(262145),rss(Array.from({length:51},(_,i)=>item(String(i))))])assert.throws(()=>h.api.parseRSS(xml));
});
test('unsafe links, credentials, ports, foreign hosts and future timestamps are rejected',()=>{
 const h=harness();for(const url of ['javascript:alert(1)','http://www.rotowire.com/football/player/test','https://www.rotowire.com.evil.test/football/player/test','https://evil@www.rotowire.com/football/player/test','https://www.rotowire.com:8080/football/player/test','https://www.rotowire.com/football/player/test?redirect=evil'])assert.throws(()=>h.api.parseRSS(rss([item('1','Kenneth Walker',BASE-60000,{url})])));
 assert.throws(()=>h.api.parseRSS(rss([item('1','Kenneth Walker',BASE+120000)])));
});
test('duplicate story IDs deduplicate, but separate reports for the same player are retained',()=>{
 const h=harness(),feed=h.api.parseRSS(rss([item(),item(),item('2','Kenneth Walker',BASE-120000)]));assert.equal(feed.items.length,2);assert.equal(feed.items[0].name,feed.items[1].name);
});
test('RSS markup is reduced to plain text, entities decoded without executing HTML or fetching resources',()=>{
 const h=harness(),feed=h.api.parseRSS(rss([item('1','Kenneth Walker',BASE-60000,{summary:'<p>Practice &amp; game news <img src="https://attacker.test/tracker" /></p>'})]));
 assert.equal(feed.items[0].summary,'Practice & game news');assert.equal(h.calls.length,0);
});
test('stale league snapshots do not mark independent source reports stale',async()=>{
 const h=harness();h.snapshot.stale=true;const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.league.stale,true);assert.equal(view.nfl.stale,false);
});
test('different weeks retain independent roster/metadata identities while sharing source news',async()=>{
 const h=harness();let release;h.setGate(new Promise(resolve=>release=resolve));const first=h.api.load(h.snapshot),second=h.api.load({...h.snapshot,currentWeek:15});release();
 const [a,b]=await Promise.all([first,second]);assert.equal(a.week,14);assert.equal(b.week,15);assert.notEqual(a.identity,b.identity);assert.equal(h.metaCalls.length,2);assert.equal(a.news,b.news);
});
test('last-good data expires after one day rather than becoming a permanent news archive',async()=>{
 const h=harness(),old=await h.api.load(h.snapshot);h.advance(86400001);h.setNewsFail(true);h.setMetaFail(true);h.setRosterFail(true);
 assert.equal(h.api.build(old).nfl.state,'unavailable');const view=h.api.build(await h.api.load(h.snapshot));assert.equal(view.nfl.state,'unavailable');assert.equal(view.nfl.fetchedAt,null);assert.equal(view.league.items.length,0);
});
test('declared oversized responses are rejected before download and streamed responses have a byte cap',async()=>{
 const h=harness();let read=false;
 h.context.fetch=async()=>({ok:true,headers:{get:()=>String(262145)},text:async()=>{read=true;return rss();}});
 assert.equal(h.api.build(await h.api.load(null)).nfl.state,'unavailable');assert.equal(read,false);
 const streamed=harness();let cancelled=false,released=false;
 streamed.context.TextDecoder=TextDecoder;
 streamed.context.fetch=async()=>({ok:true,headers:{get:()=>null},body:{getReader:()=>({read:async()=>({done:false,value:new Uint8Array(262145)}),cancel:async()=>{cancelled=true;},releaseLock:()=>{released=true;}})}});
 assert.equal(streamed.api.build(await streamed.api.load(null)).nfl.state,'unavailable');assert.equal(cancelled,true);assert.equal(released,true);
});
test('bounded UTF-8 streams parse the same exact RSS report content',async()=>{
 const h=harness(),chunks=[new TextEncoder().encode(rss())];h.context.TextDecoder=TextDecoder;
 h.context.fetch=async()=>({ok:true,headers:{get:()=>null},body:{getReader:()=>({read:async()=>chunks.length?{done:false,value:chunks.shift()}:{done:true},releaseLock(){}})}});
 const view=h.api.build(await h.api.load(null));assert.equal(view.nfl.state,'ready');assert.equal(view.nfl.items[0].summary,item().summary);
});
test('all-manager panels partition every source GUID exactly once without dropping separate same-player reports',async()=>{
 const h=harness(),reports=[item(),item('2','Named Athlete 2',BASE-120000),item('3','Unknown Athlete',BASE-180000),item('4','Kenneth Walker',BASE-240000)];
 h.setRSS(rss(reports));const bundle=await h.api.load(h.snapshot),view=h.api.build(bundle);
 assert.deepEqual(Array.from(view.league.items,row=>row.id),['nfl1','nfl2','nfl4']);assert.deepEqual(Array.from(view.nfl.items,row=>row.id),['nfl3']);
 const combined=[...view.league.items,...view.nfl.items];assert.equal(combined.length,reports.length);assert.equal(new Set(combined.map(row=>row.id)).size,reports.length);
 assert.equal(view.league.items.filter(row=>row.playerId==='100').length,2);
 assert.equal(bundle.news.data.length,4);assert.equal(bundle.news.data[0].headline,reports[0].headline);
});
test('single-manager selection moves only selected GUIDs left and returns other managers reports to NFL news',async()=>{
 const h=harness();h.setRSS(rss([item(),item('2','Named Athlete 2',BASE-120000),item('3','Unknown Athlete',BASE-180000),item('4','Kenneth Walker',BASE-240000)]));
 const bundle=await h.api.load(h.snapshot),first=h.api.build(bundle,{manager:'1'}),second=h.api.build(bundle,{manager:'2'});
 assert.deepEqual(Array.from(first.league.items,row=>row.id),['nfl1','nfl4']);assert.deepEqual(Array.from(first.nfl.items,row=>row.id),['nfl2','nfl3']);
 assert.deepEqual(Array.from(second.league.items,row=>row.id),['nfl2']);assert.deepEqual(Array.from(second.nfl.items,row=>row.id),['nfl1','nfl3','nfl4']);
 for(const view of [first,second])assert.equal(new Set([...view.league.items,...view.nfl.items].map(row=>row.id)).size,4);
 assert.equal(h.calls.length,2);assert.equal(h.metaCalls.length,1);
});
test('all reports displayed in Farmhood produces a deliberate NFL empty state, not a source-empty claim',async()=>{
 const h=harness();h.setRSS(rss([item(),item('2','Kenneth Walker',BASE-120000)]));const bundle=await h.api.load(h.snapshot),view=h.api.build(bundle);
 assert.equal(view.league.items.length,2);assert.equal(view.nfl.items.length,0);assert.equal(view.nfl.state,'empty');assert.equal(view.nfl.message,'All recent reports are shown in Farmhood news.');
 assert.equal(view.nfl.fetchedAt,BASE);assert.equal(view.nfl.stale,false);
 const other=h.api.build(bundle,{manager:'2'});assert.equal(other.league.items.length,0);assert.equal(other.nfl.items.length,2);assert.equal(other.nfl.message,'');
});
test('null snapshots and metadata failures retain all source GUIDs in independent NFL news',async()=>{
 for(const kind of ['null','metadata']){
   const h=harness();h.setRSS(rss([item(),item('2','Kenneth Walker',BASE-120000)]));if(kind==='metadata')h.setMetaFail(true);
   const view=h.api.build(await h.api.load(kind==='null'?null:h.snapshot));assert.equal(view.league.state,'unavailable');assert.equal(view.league.items.length,0);assert.deepEqual(Array.from(view.nfl.items,row=>row.id),['nfl1','nfl2']);
 }
});
test('saved stale reports partition once while preserving both source check and publication timestamps',async()=>{
 const h=harness();h.setRSS(rss([item(),item('2','Kenneth Walker',BASE-120000),item('3','Unknown Athlete',BASE-180000)]));const original=h.api.build(await h.api.load(h.snapshot));
 h.advance(600001);h.setNewsFail(true);h.snapshot.stale=true;const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.league.stale,true);assert.equal(view.nfl.stale,true);assert.deepEqual(Array.from(view.league.items,row=>row.id),['nfl1','nfl2']);assert.deepEqual(Array.from(view.nfl.items,row=>row.id),['nfl3']);
 assert.equal(view.nfl.fetchedAt,original.nfl.fetchedAt);assert.equal(view.league.fetchedAt,original.league.fetchedAt);assert.equal(view.league.items[0].publishedAt,original.league.items[0].publishedAt);
});
test('source-empty message remains distinct from all-guid coverage in Farmhood news',async()=>{
 const h=harness();h.setRSS(rss([]));const view=h.api.build(await h.api.load(h.snapshot));
 assert.equal(view.nfl.state,'empty');assert.equal(view.nfl.message,'RotoWire’s public feed currently contains no player reports.');assert.equal(view.league.items.length,0);assert.equal(view.nfl.items.length,0);
});
