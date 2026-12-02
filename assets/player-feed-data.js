/* Read-only player availability and platform trends. No AI or full player-catalog download. */
(function(root,factory){
  const api=factory(root);root.FarmhoodPlayerFeedData=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  const API='https://api.sleeper.app/v1',ROSTER_TTL=60000,FEED_TTL=300000,RETRY_TTL=30000,MAX_AGE=86400000;
  const cache=new Map(),pending=new Map();
  const safeId=value=>typeof value==='string'&&value!=='0'&&/^[A-Za-z0-9_-]{1,24}$/.test(value);
  const text=(value,max=80)=>typeof value==='string'?value.trim().slice(0,max):'';
  const stamp=value=>{
    const n=typeof value==='number'?value:typeof value==='string'&&value.trim()?Date.parse(value):NaN;
    return Number.isFinite(n)&&n>0&&n<=Date.now()+60000?n:null;
  };
  const unavailable=()=>({data:null,fetchedAt:null,stale:true});
  const severity={Out:0,IR:1,PUP:2,Suspended:3,Inactive:4,Doubtful:5,Questionable:6,Probable:7};
  function injury(value){
    const key=text(value,32).toUpperCase().replace(/[ _-]+/g,'');
    return ({O:'Out',OUT:'Out',IR:'IR',INJUREDRESERVE:'IR',PUP:'PUP',SUSP:'Suspended',SUS:'Suspended',SUSPENDED:'Suspended',INACTIVE:'Inactive',D:'Doubtful',DOUBTFUL:'Doubtful',Q:'Questionable',QUESTIONABLE:'Questionable',P:'Probable',PROBABLE:'Probable'})[key]||'';
  }
  function identity(snapshot){
    if(!snapshot||!/^\d{8,24}$/.test(String(snapshot.leagueId||''))||!Number.isInteger(snapshot.season)||snapshot.season<2020||snapshot.season>2100||
      !Number.isInteger(snapshot.currentWeek)||snapshot.currentWeek<1||snapshot.currentWeek>18||!Array.isArray(snapshot.rosters)||snapshot.rosters.length!==12)return null;
    const ids=new Set();
    for(const row of snapshot.rosters){
      if(!row||!Number.isInteger(row.rosterId)||row.rosterId<1||ids.has(row.rosterId)||!text(row.name))return null;
      ids.add(row.rosterId);
    }
    return {leagueId:String(snapshot.leagueId),season:snapshot.season,week:snapshot.currentWeek,
      key:String(snapshot.leagueId)+':'+snapshot.season+':'+snapshot.currentWeek};
  }
  async function getJSON(url){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const response=await root.fetch(url,{signal:controller.signal,credentials:'omit',cache:'no-store'});
      if(!response.ok)throw Error('Sleeper unavailable');
      return await response.json();
    }finally{clearTimeout(timeout);}
  }
  // A separate last-attempt clock bounds manual refreshes and failed-request retries.
  async function resource(key,ttl,force,fetcher){
    if(pending.has(key))return pending.get(key);
    const old=cache.get(key),now=Date.now();
    if(old&&now<old.expiresAt&&(!force||now-old.attemptedAt<RETRY_TTL))return old.result;
    const job=(async()=>{
      let result,failed=false;
      try{
        result=await fetcher();
        if(!result||result.data==null||!stamp(result.fetchedAt))throw Error('Incomplete player feed');
        result={data:result.data,fetchedAt:stamp(result.fetchedAt),stale:!!result.stale};
      }catch(_error){
        failed=true;
        const prior=old&&old.result;
        result=prior&&prior.data!=null&&prior.fetchedAt>now-MAX_AGE?{...prior,stale:true}:unavailable();
      }
      cache.set(key,{result,attemptedAt:now,expiresAt:Date.now()+(failed?RETRY_TTL:ttl)});
      return result;
    })();
    pending.set(key,job);
    try{return await job;}finally{if(pending.get(key)===job)pending.delete(key);}
  }
  function normalizeRosters(rows,snapshot){
    if(!Array.isArray(rows)||rows.length!==snapshot.rosters.length)throw Error('Incomplete roster feed');
    const known=new Map(snapshot.rosters.map(row=>[row.rosterId,row])),seen=new Set(),owned=new Set();
    return rows.map(row=>{
      const manager=row&&known.get(row.roster_id);
      if(!manager||seen.has(row.roster_id)||row.league_id!=null&&String(row.league_id)!==String(snapshot.leagueId)||
        manager.ownerId&&String(row.owner_id||'')!==manager.ownerId||!Array.isArray(row.players)||!Array.isArray(row.starters))throw Error('Roster identity mismatch');
      seen.add(row.roster_id);
      const players=row.players.map(String),starters=row.starters.map(String).filter(id=>id!=='0');
      if(players.some(id=>!safeId(id)||owned.has(id))||new Set(players).size!==players.length||
        starters.some(id=>!safeId(id)||!players.includes(id))||new Set(starters).size!==starters.length)throw Error('Invalid roster players');
      players.forEach(id=>owned.add(id));
      return {rosterId:row.roster_id,manager:text(manager.name),players,starters};
    });
  }
  function normalizePlayers(feed,id){
    if(!feed||feed.season!==id.season||feed.week!==id.week||feed.source==='unavailable'||!stamp(feed.fetchedAt)||
      stamp(feed.fetchedAt)<Date.now()-MAX_AGE||!feed.players||typeof feed.players!=='object')throw Error('Player metadata not available');
    const players={};
    Object.entries(feed.players).forEach(([playerId,row])=>{
      const name=text(row&&row.name),position=text(row&&row.position,12).toUpperCase(),team=text(row&&row.team,4).toUpperCase();
      if(!safeId(playerId)||!name||/^Player\s+[A-Za-z0-9_-]+$/i.test(name)||!['QB','RB','WR','TE','K','DEF','DL','LB','DB','DE','DT','CB','S','OL','P'].includes(position))return;
      players[playerId]={playerId,name,position,team:/^[A-Z]{2,4}$/.test(team)?team:'',injuryStatus:injury(row.injury)};
    });
    if(!Object.keys(players).length)throw Error('Player metadata is empty');
    return {data:players,fetchedAt:stamp(feed.fetchedAt),stale:!!feed.stale};
  }
  function normalizeTrends(rows){
    if(!Array.isArray(rows))throw Error('Invalid trending feed');
    const seen=new Set();
    return rows.filter(row=>row&&safeId(row.player_id)&&typeof row.count==='number'&&Number.isFinite(row.count)&&row.count>=0&&Number.isInteger(row.count)&&!seen.has(row.player_id)&&seen.add(row.player_id))
      .map(row=>({playerId:row.player_id,count:row.count})).sort((a,b)=>b.count-a.count);
  }
  async function load(snapshot,options){
    const id=identity(snapshot);
    if(!id)return {season:null,week:null,identity:null,rosters:unavailable(),players:unavailable(),add:unavailable(),drop:unavailable(),snapshotStale:true};
    const force=!!(options&&options.force);
    const [rosters,players,add,drop]=await Promise.all([
      resource('rosters:'+id.key+':'+snapshot.rosters.map(row=>[row.rosterId,row.ownerId||'',row.name].join('/')).sort().join('|'),ROSTER_TTL,force,async()=>({data:normalizeRosters(await getJSON(`${API}/league/${id.leagueId}/rosters`),snapshot),fetchedAt:Date.now()})),
      resource('players:'+id.key,FEED_TTL,force,async()=>{
        if(!root.FarmhoodLive||typeof root.FarmhoodLive.loadPlayers!=='function')throw Error('Missing player source');
        return normalizePlayers(await root.FarmhoodLive.loadPlayers(snapshot,id.week,{force:true}),id);
      }),
      ...['add','drop'].map(type=>resource('trends:'+type,FEED_TTL,force,async()=>({data:normalizeTrends(await getJSON(`${API}/players/nfl/trending/${type}?lookback_hours=24&limit=12`)),fetchedAt:Date.now()})))
    ]);
    return {season:id.season,week:id.week,identity:id.key,rosters,players,add,drop,snapshotStale:!!snapshot.stale};
  }
  function imageFor(item){
    if(!safeId(item.playerId))return '';
    return item.position==='DEF'?`https://sleepercdn.com/images/team_logos/nfl/${item.playerId.toLowerCase()}.png`:
      `https://sleepercdn.com/content/nfl/players/thumb/${item.playerId}.jpg`;
  }
  function build(bundle,options){
    const b=bundle||{},opts=options||{},scope=opts.scope==='rostered'?'rostered':'starters',trend=opts.trend==='drop'?'drop':'add';
    const rosters=b.rosters||unavailable(),players=b.players||unavailable(),trends=b[trend]||unavailable();
    const watch={state:'unavailable',fetchedAt:null,stale:true,items:[],missingMetadataCount:0,message:'Player availability is temporarily unavailable. Try refreshing the live summary.'};
    const platform={state:'unavailable',fetchedAt:trends.fetchedAt||null,stale:true,items:[],lookbackHours:24,message:'Sleeper trends are temporarily unavailable.'};
    const owners=new Map();
    if(rosters.data)rosters.data.forEach(row=>row.players.forEach(id=>owners.set(id,{manager:row.manager,rosterId:row.rosterId,starter:row.starters.includes(id)})));
    if(rosters.data&&players.data){
      watch.fetchedAt=Math.min(rosters.fetchedAt,players.fetchedAt);
      watch.stale=!!(b.snapshotStale||rosters.stale||players.stale);
      let selected=0;
      for(const [id,owner] of owners){
        if(scope==='starters'&&!owner.starter)continue;
        selected++;
        const player=players.data[id];
        if(!player){watch.missingMetadataCount++;continue;}
        if(player.injuryStatus)watch.items.push({...player,...owner,image:imageFor(player)});
      }
      watch.items.sort((a,c)=>severity[a.injuryStatus]-severity[c.injuryStatus]||a.name.localeCompare(c.name)||a.manager.localeCompare(c.manager));
      watch.state=watch.items.length?'ready':'empty';
      watch.message=!selected?`No current ${scope==='starters'?'starters are selected on':'players are on'} Farmhood rosters.`:watch.items.length?'':watch.missingMetadataCount?'No listed statuses among players with available details.':`No listed injury or availability flags for ${scope==='starters'?'current starters':'current rostered players'}.`;
    }
    if(trends.data&&players.data){
      platform.stale=!!(trends.stale||players.stale);
      let missing=0;
      platform.items=trends.data.flatMap(row=>{
        const player=players.data[row.playerId];
        if(!player){missing++;return [];}
        const owner=!rosters.stale&&!b.snapshotStale&&owners.get(row.playerId);
        return [{...player,count:row.count,image:imageFor(player),ownedBy:owner?owner.manager:null}];
      });
      platform.state=platform.items.length?'ready':'empty';
      platform.message=missing?`${missing} trending ${missing===1?'player has':'players have'} no verified details in this week’s player feed.`:platform.items.length?'':'No trending players returned by Sleeper.';
      platform.metadataFetchedAt=players.fetchedAt;
    }
    return {watch,trends:platform,season:b.season||null,week:b.week||null};
  }
  function clearMemory(){cache.clear();pending.clear();}
  return {load,build,clearMemory,normalizeRosters,normalizePlayers,normalizeTrends,injury};
});
