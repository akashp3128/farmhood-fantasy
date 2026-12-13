/* Official short RSS player reports, not generated news or Sleeper trends. */
(function(root,factory){
  const api=factory(root);root.FarmhoodPlayerFeedData=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  const API='https://api.sleeper.app/v1',NEWS_URL='https://www.rotowire.com/rss/news.php?sport=NFL';
  const NEWS_MIN_TTL=600000,ROSTER_TTL=60000,PLAYER_TTL=300000,RETRY_TTL=30000,MAX_AGE=86400000,MAX_XML=262144;
  const cache=new Map(),pending=new Map();
  const safeId=value=>typeof value==='string'&&value!=='0'&&/^[A-Za-z0-9_-]{1,24}$/.test(value);
  const text=(value,max=100)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max):'';
  const stamp=value=>{
    const n=typeof value==='number'?value:typeof value==='string'&&value.trim()?Date.parse(value):NaN;
    return Number.isFinite(n)&&n>0&&n<=Date.now()+60000?n:null;
  };
  const unavailable=()=>({data:null,fetchedAt:null,stale:true});
  const usable=value=>!!(value&&value.data!=null&&stamp(value.fetchedAt)&&value.fetchedAt>Date.now()-MAX_AGE);
  function normalizeName(value){
    return text(value,120).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/['’`.]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+(?:jr|sr|ii|iii|iv|v)$/,'').trim();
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
  // Bounded XML reader for RSS 2.0. No DOM insertion, DTDs, custom entities or network resolution.
  function xmlText(value){
    if(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[a-f\d]{1,6});)/i.test(value))throw Error('Invalid XML entity');
    return value.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[a-f\d]{1,6});/gi,(_match,key)=>{
      const known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
      if(known[key])return known[key];
      const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
      if(!Number.isInteger(n)||n>0x10ffff||n>=0xd800&&n<=0xdfff||n<32&&![9,10,13].includes(n))throw Error('Invalid XML character');
      return String.fromCodePoint(n);
    });
  }
  function parseXML(xml){
    if(typeof xml!=='string'||!xml.trim()||xml.length>MAX_XML||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Invalid RSS document');
    const base={name:'document',children:[],text:''},stack=[base];let at=0,nodes=0;
    while(at<xml.length){
      if(xml[at]!=='<'){
        const end=xml.indexOf('<',at),to=end<0?xml.length:end,value=xmlText(xml.slice(at,to));
        if(stack.length===1&&value.trim())throw Error('Text outside RSS');
        stack[stack.length-1].text+=value;at=to;continue;
      }
      if(xml.startsWith('<!--',at)){
        const end=xml.indexOf('-->',at+4);if(end<0)throw Error('Unclosed comment');at=end+3;continue;
      }
      if(xml.startsWith('<![CDATA[',at)){
        const end=xml.indexOf(']]>',at+9);if(end<0||stack.length===1)throw Error('Invalid CDATA');
        stack[stack.length-1].text+=xml.slice(at+9,end);at=end+3;continue;
      }
      if(xml.startsWith('<?xml',at)){
        const end=xml.indexOf('?>',at+5);if(end<0||base.children.length||stack.length!==1)throw Error('Invalid XML declaration');at=end+2;continue;
      }
      const end=xml.indexOf('>',at+1);if(end<0)throw Error('Unclosed XML tag');
      const tag=xml.slice(at+1,end),closing=/^\//.test(tag),selfClosing=/\/$/.test(tag);
      if(closing){
        const name=tag.slice(1).trim();if(stack.length<2||name!==stack[stack.length-1].name)throw Error('Mismatched XML tag');
        const closed=stack.pop();stack[stack.length-1].text+=closed.text;
      }else{
        const match=/^([A-Za-z_][\w:.-]*)([\s\S]*?)\/?$/.exec(tag);if(!match)throw Error('Invalid XML tag');
        const attrs=match[2].trim();
        if(attrs&&!/^(?:[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<>]*"|'[^'<>]*')(?:\s+|$))*$/.test(attrs))throw Error('Invalid XML attributes');
        if(++nodes>4096||stack.length>16)throw Error('RSS document too complex');
        const node={name:match[1],children:[],text:''};stack[stack.length-1].children.push(node);if(!selfClosing)stack.push(node);
      }
      at=end+1;
    }
    if(stack.length!==1||base.children.length!==1||base.children[0].name!=='rss')throw Error('Incomplete RSS document');
    return base.children[0];
  }
  function field(node,name,required=false){
    const rows=node.children.filter(child=>child.name===name);
    if(rows.length>1||required&&rows.length!==1)throw Error('Invalid RSS field');
    return rows.length?rows[0].text.trim():'';
  }
  function storyURL(value){
    try{
      const url=new URL(value);
      return url.protocol==='https:'&&url.hostname==='www.rotowire.com'&&!url.username&&!url.password&&!url.port&&/^\/+football\/player\/[a-z0-9-]+$/i.test(url.pathname)&&!url.search&&!url.hash?url.href:'';
    }catch(_error){return '';}
  }
  function plain(value,max){
    return text(value.replace(/<[^>]*>/g,'').replace(/&(nbsp|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi,(_m,key)=>({nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—'})[key.toLowerCase()]).replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'"),max);
  }
  function parseRSS(xml){
    const rootNode=parseXML(xml),channels=rootNode.children.filter(node=>node.name==='channel');
    if(channels.length!==1)throw Error('Missing RSS channel');
    const channel=channels[0];
    if(!/^RotoWire\.com Latest NFL News$/i.test(field(channel,'title',true))||!/^https:\/\/(?:www\.)?rotowire\.com\/?$/.test(field(channel,'link',true)))throw Error('Unexpected news source');
    const rows=channel.children.filter(node=>node.name==='item');if(rows.length>50)throw Error('Too many RSS items');
    const items=[],seen=new Set();
    for(const row of rows){
      const id=field(row,'guid',true),headline=plain(field(row,'title',true),300),summary=plain(field(row,'description',true),1800);
      const date=field(row,'pubDate',true),url=storyURL(field(row,'link',true));
      const publishedAt=/^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{1,2}:\d{2}(?::\d{2})?(?: [AP]M)? (?:GMT|UTC|[ECMP][SD]T|[+-]\d{4})$/.test(date)?stamp(date):null;
      const name=headline.includes(':')?headline.slice(0,headline.indexOf(':')).trim():'';
      if(!/^nfl\d{1,18}$/.test(id)||!url||!publishedAt||!headline||!summary||!name||!normalizeName(name).includes(' '))throw Error('Invalid player report');
      if(seen.has(id))continue;seen.add(id);items.push({id,name,headline,summary,publishedAt,url,source:'RotoWire'});
    }
    items.sort((a,b)=>b.publishedAt-a.publishedAt||a.id.localeCompare(b.id));
    const ttl=field(channel,'ttl'),minutes=/^\d{1,4}$/.test(ttl)?Number(ttl):10;
    return {items,ttlMs:Math.max(NEWS_MIN_TTL,Math.min(1440,minutes)*60000)};
  }
  async function fetchSource(url,kind){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const response=await root.fetch(url,{signal:controller.signal,credentials:'omit',cache:kind==='rss'?'default':'no-store',redirect:'error'});
      if(!response.ok)throw Error('Source unavailable');
      if(kind!=='rss')return await response.json();
      const declared=Number(response.headers&&response.headers.get('content-length'));
      if(Number.isFinite(declared)&&declared>MAX_XML)throw Error('RSS document too large');
      let xml='';
      if(response.body&&typeof response.body.getReader==='function'&&typeof root.TextDecoder==='function'){
        const reader=response.body.getReader(),decoder=new root.TextDecoder('utf-8',{fatal:true});let bytes=0;
        try{
          for(;;){
            const chunk=await reader.read();if(chunk.done)break;
            bytes+=chunk.value.byteLength;
            if(bytes>MAX_XML){await reader.cancel();throw Error('RSS document too large');}
            xml+=decoder.decode(chunk.value,{stream:true});
          }
          xml+=decoder.decode();
        }finally{if(typeof reader.releaseLock==='function')reader.releaseLock();}
      }else xml=await response.text();
      if(xml.length>MAX_XML)throw Error('RSS document too large');return parseRSS(xml);
    }finally{clearTimeout(timeout);}
  }
  async function resource(key,ttl,force,fetcher,news=false){
    if(pending.has(key))return pending.get(key);
    const old=cache.get(key),now=Date.now();
    if(old&&now<old.expiresAt&&(news||!force||now-old.attemptedAt<RETRY_TTL))return old.result;
    const job=(async()=>{
      let result,failed=false,nextTTL=ttl;
      try{
        const loaded=await fetcher();if(!loaded||loaded.data==null||!stamp(loaded.fetchedAt))throw Error('Incomplete player feed');
        if(news)nextTTL=Math.max(NEWS_MIN_TTL,loaded.ttlMs||NEWS_MIN_TTL);
        result={data:loaded.data,fetchedAt:stamp(loaded.fetchedAt),stale:!!loaded.stale};
      }catch(_error){failed=true;result=old&&usable(old.result)?{...old.result,stale:true}:unavailable();}
      cache.set(key,{result,attemptedAt:now,expiresAt:Date.now()+(failed?(news?NEWS_MIN_TTL:RETRY_TTL):nextTTL)});return result;
    })();
    pending.set(key,job);try{return await job;}finally{if(pending.get(key)===job)pending.delete(key);}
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
      players.forEach(id=>owned.add(id));return {rosterId:row.roster_id,manager:text(manager.name),players,starters};
    });
  }
  function normalizePlayers(feed,id){
    if(!feed||feed.season!==id.season||feed.week!==id.week||feed.source==='unavailable'||!stamp(feed.fetchedAt)||
      stamp(feed.fetchedAt)<Date.now()-MAX_AGE||!feed.players||typeof feed.players!=='object')throw Error('Player metadata not available');
    const players={};
    Object.entries(feed.players).forEach(([playerId,row])=>{
      const name=text(row&&row.name),position=text(row&&row.position,12).toUpperCase(),team=text(row&&row.team,4).toUpperCase();
      if(!safeId(playerId)||!name||/^Player\s+[A-Za-z0-9_-]+$/i.test(name)||!['QB','RB','WR','TE','K','DEF','DL','LB','DB','DE','DT','CB','S','OL','P'].includes(position))return;
      players[playerId]={playerId,name,position,team:/^[A-Z]{2,4}$/.test(team)?team:''};
    });
    if(!Object.keys(players).length)throw Error('Player metadata is empty');return {data:players,fetchedAt:stamp(feed.fetchedAt),stale:!!feed.stale};
  }
  async function load(snapshot,options){
    const id=identity(snapshot),force=!!(options&&options.force);
    const newsJob=resource('rotowire:nfl',NEWS_MIN_TTL,false,async()=>{
      const feed=await fetchSource(NEWS_URL,'rss');return {data:feed.items,ttlMs:feed.ttlMs,fetchedAt:Date.now()};
    },true);
    if(!id)return {season:null,week:null,identity:null,news:await newsJob,rosters:unavailable(),players:unavailable(),snapshotStale:true};
    const [news,rosters,players]=await Promise.all([
      newsJob,
      resource('rosters:'+id.key+':'+snapshot.rosters.map(row=>[row.rosterId,row.ownerId||'',row.name].join('/')).sort().join('|'),ROSTER_TTL,force,
        async()=>({data:normalizeRosters(await fetchSource(`${API}/league/${id.leagueId}/rosters`,'json'),snapshot),fetchedAt:Date.now()})),
      resource('players:'+id.key,PLAYER_TTL,force,async()=>{
        if(!root.FarmhoodLive||typeof root.FarmhoodLive.loadPlayers!=='function')throw Error('Missing player source');
        return normalizePlayers(await root.FarmhoodLive.loadPlayers(snapshot,id.week,{force:true}),id);
      })
    ]);
    return {season:id.season,week:id.week,identity:id.key,news,rosters,players,snapshotStale:!!snapshot.stale};
  }
  function imageFor(item){
    if(!safeId(item.playerId))return '';
    return item.position==='DEF'?`https://sleepercdn.com/images/team_logos/nfl/${item.playerId.toLowerCase()}.png`:
      `https://sleepercdn.com/content/nfl/players/thumb/${item.playerId}.jpg`;
  }
  function build(bundle,options){
    const b=bundle||{},news=usable(b.news)?b.news:unavailable(),rosters=usable(b.rosters)?b.rosters:unavailable(),players=usable(b.players)?b.players:unavailable();
    const selected=options&&String(options.manager||'all')||'all',managers=rosters.data?rosters.data.map(row=>({rosterId:row.rosterId,name:row.manager})):[];
    const league={state:'unavailable',fetchedAt:null,stale:true,items:[],missingMetadataCount:0,message:'Farmhood player news cannot be matched until current roster details are available.'};
    const nfl={state:'unavailable',fetchedAt:null,stale:true,items:[],message:'Player news is temporarily unavailable. No new report has been confirmed.'};
    const byName=new Map(),owners=new Map();
    Object.values(players.data||{}).forEach(player=>{
      const key=normalizeName(player.name);if(!key.includes(' '))return;byName.set(key,byName.has(key)?null:player);
    });
    (rosters.data||[]).forEach(row=>row.players.forEach(playerId=>owners.set(playerId,{manager:row.manager,rosterId:row.rosterId})));
    if(news.data){
      nfl.fetchedAt=news.fetchedAt;nfl.stale=!!news.stale;
      nfl.items=news.data.map(item=>{
        const player=byName.get(normalizeName(item.name));
        return player&&!players.stale?{...item,playerId:player.playerId,position:player.position,team:player.team,image:imageFor(player)}:{...item};
      });
      if(rosters.data&&players.data){
        league.fetchedAt=Math.min(news.fetchedAt,rosters.fetchedAt,players.fetchedAt);league.stale=!!(news.stale||rosters.stale||players.stale||b.snapshotStale);
        league.missingMetadataCount=[...owners.entries()].filter(([id,owner])=>(selected==='all'||String(owner.rosterId)===selected)&&!players.data[id]).length;
        for(const item of news.data){
          const player=byName.get(normalizeName(item.name)),owner=player&&owners.get(player.playerId);
          if(!player||!owner||selected!=='all'&&String(owner.rosterId)!==selected)continue;
          league.items.push({...item,playerId:player.playerId,position:player.position,team:player.team,image:imageFor(player),...owner});
        }
        league.state=league.items.length?'ready':'empty';
        league.message=league.items.length?'':'No matching report in the latest public feed for '+(selected==='all'?'current Farmhood rosters.':'this manager’s current roster.');
      }
      // Partition stories, not players: selecting a manager moves only that
      // manager's reports to Farmhood news; every other source report stays here.
      const shownInLeague=new Set(league.items.map(item=>item.id));
      nfl.items=nfl.items.filter(item=>!shownInLeague.has(item.id));
      nfl.state=nfl.items.length?'ready':'empty';
      nfl.message=nfl.items.length?'':shownInLeague.size?'All recent reports are shown in Farmhood news.':'RotoWire’s public feed currently contains no player reports.';
    }else if(rosters.data&&players.data)league.message='RotoWire player news is temporarily unavailable; this is not confirmation that there are no updates.';
    return {league,nfl,managers,season:b.season||null,week:b.week||null};
  }
  function clearMemory(){cache.clear();pending.clear();}
  return {load,build,clearMemory,parseRSS,normalizeName,normalizeRosters,normalizePlayers,NEWS_URL};
});
