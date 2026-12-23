/* Phone home is a reader of the existing live snapshot, not a second scoreboard feed. */
(function(root){
  'use strict';
  function score(points){return typeof points==='number'&&Number.isFinite(points)?points.toFixed(1):'—';}
  function latest(index){
    return (Array.isArray(index?.articles)?index.articles:[]).filter(a=>a?.status==='published'&&typeof a.title==='string'&&a.title.trim()&&typeof a.articleId==='string'&&
      /^[a-z0-9-]+$/.test(a.articleId)&&Number.isFinite(Date.parse(a.publishedAt)))
      .slice().sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))[0]||null;
  }
  function gameLink(week,id){
    return Number.isInteger(week)&&week>0&&week<=18&&/^[1-9]\d*$/.test(String(id))&&Number.isSafeInteger(Number(id))
      ?'matchups.html?week='+week+'&matchup='+id:'matchups.html';
  }
  function paired(group){
    return group.sides.length===2&&group.sides[0].rosterId!==group.sides[1].rosterId&&
      /^[1-9]\d*$/.test(group.id)&&Number.isSafeInteger(Number(group.id));
  }
  function gameState(group,phase,stale){
    if(!paired(group))return group.id.startsWith('bye-')?'No opponent posted':'Pairing unavailable';
    if(stale)return 'Saved scores';
    if(!group.sides.every(side=>Number.isFinite(side.points)))return 'Scores pending';
    if(phase.key==='final')return 'Final';
    if(phase.key==='live')return root.FarmhoodLive.hasScoring(group.sides)?'Live':'Week in progress';
    return 'Scheduled';
  }
  function mount(app){
    if(typeof root.matchMedia!=='function')return null;
    const mq=root.matchMedia('(max-width: 720px)'),original=Array.from(app.children);
    function make(tag,cls,value){const e=document.createElement(tag);e.className=cls||'';if(value!=null)e.textContent=value;return e;}
    const week=make('section','mh-week'),press=make('section','mh-press');
    const historyHeading=app.querySelector('.hero-head');
    const phoneHistory=historyHeading&&make('h2','hero-head',historyHeading.textContent);
    const heading=make('h1','mh-heading','This week'),
      info=make('p','mh-info','Connecting to the league…'),label=make('label','mh-manager','Follow a manager'),
      select=make('select'),sub=make('h2','mh-subhead','League scoreboard'),games=make('div','mh-games'),
      all=make('a','mh-link','Full scoreboard →');
    const actions=make('div','mh-actions'),standings=make('details','mh-standings'),toggle=make('summary','','Standings'),table=make('table');
    standings.append(toggle,table);standings.hidden=true;actions.append(all,standings);
    standings.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&standings.open){event.preventDefault();standings.open=false;toggle.focus();}
    });
    info.setAttribute('role','status');
    all.href='matchups.html';select.disabled=true;label.append(select);week.append(heading,info,label,sub,games,actions);
    const pressLink=make('a','mh-story','Read the latest edition →');pressLink.href='press.html';
    press.append(make('h2','mh-kicker','THE FARMHOOD PRESS'),pressLink);
    let snapshot=null,received=false,scope='',picked='',optionsKey='',cardsKey='',standingsKey='',pressBusy=false,pressChecked=0;
    function showStandings(){
      const rows=root.FarmhoodLive.standings(snapshot);
      const sig=JSON.stringify(rows.map(r=>[r.name,r.wins,r.losses,r.ties,r.pf]));
      standings.hidden=!rows.length;
      if(sig===standingsKey)return;
      standingsKey=sig;
      const head=make('tr');
      for(const title of ['Manager','W–L–T','Points for']){
        const th=make('th','',title);th.scope='col';head.appendChild(th);
      }
      const body=make('tbody');
      for(const row of rows){
        const tr=make('tr'),name=make('th','',row.name);name.scope='row';
        const record=[row.wins,row.losses,row.ties];
        tr.append(name,make('td','',record.every(Number.isInteger)?record.join('–'):'—'),make('td','',score(row.pf)));body.appendChild(tr);
      }
      const thead=make('thead');thead.appendChild(head);
      table.replaceChildren(make('caption','','Regular-season standings'),thead,body);
    }
    function setInfo(value){if(info.textContent!==value)info.textContent=value;}
    async function refreshPress(){
      if(pressBusy||Date.now()-pressChecked<300000)return;
      pressBusy=true;pressChecked=Date.now();
      try{
        const res=await root.fetch('content/articles/index.json',{credentials:'same-origin',cache:'no-cache'});
        if(!res.ok)return;
        const article=latest(await res.json());if(!article)return;
        pressLink.textContent=article.title;pressLink.href='press.html?edition='+encodeURIComponent(article.articleId);
      }catch(_error){/* The Press link works even if its index is temporarily offline. */}
      finally{pressBusy=false;}
    }
    function render(){
      if(!mq.matches)return;
      refreshPress();
      if(!snapshot){
        if(!received)return;
        setInfo('Live scores are unavailable right now.');select.disabled=true;
        standings.hidden=true;games.replaceChildren();cardsKey='';return;
      }
      const key='farmhood:mobile-manager:'+snapshot.season+':'+snapshot.leagueId;
      if(key!==scope){scope=key;picked='';try{picked=root.localStorage.getItem(key)||'';}catch(_err){}}
      const options=snapshot.rosters.map(r=>[String(r.rosterId),r.name]).sort((a,b)=>a[1].localeCompare(b[1]));
      if(!options.some(([id])=>id===picked))picked='';
      const sig=JSON.stringify(options);
      if(optionsKey!==sig){
        const choices=[['','All managers'],...options].map(([value,name])=>{const option=make('option','',name);option.value=value;return option;});
        select.replaceChildren(...choices);optionsKey=sig;
      }
      if(select.value!==picked)select.value=picked;
      select.disabled=!options.length;showStandings();
      const phase=root.FarmhoodLive.phase(snapshot);
      const checked=Number.isFinite(snapshot.fetchedAt)?new Date(snapshot.fetchedAt).toLocaleString(undefined,
        {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
      setInfo(snapshot.stale?'Week '+snapshot.currentWeek+' · Last available scores'+(checked?' from '+checked:''):phase.label.replace(/(?: ·)? live$/i,''));
      const groups=root.FarmhoodLive.groupMatchups(snapshot.matchups,snapshot.rosters);
      const relevant=picked?groups.filter(g=>g.sides.some(s=>String(s.rosterId)===picked)):groups.filter(paired).slice(0,2);
      sub.textContent=picked?'My matchup':'League scoreboard';
      const signature=JSON.stringify([scope,snapshot.currentWeek,phase.key,!!snapshot.stale,picked,relevant.map(g=>[g.id,g.sides.map(s=>[s.rosterId,s.name,s.points])])]);
      if(signature===cardsKey)return;
      cardsKey=signature;
      const focusHref=games.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
      const cards=relevant.map(g=>{
        const linked=paired(g),card=make(linked?'a':'div','mh-scorecard');
        if(linked)card.href=gameLink(snapshot.currentWeek,g.id);
        const head=make('div','mh-cardhead');
        const label=gameState(g,phase,snapshot.stale);
        head.append(make('span','mh-state',label),make('span','','Actual points'));card.append(head);
        for(const side of g.sides){
          const row=make('div','mh-side');
          if(root.avatarImg){
            const avatar=make('span','mh-avatar');avatar.setAttribute('aria-hidden','true');
            avatar.innerHTML=root.avatarImg(side.name,28);row.appendChild(avatar);
          }
          row.append(make('span','mh-name',side.name),make('strong','',score(side.points)));card.append(row);
        }
        if(linked)card.append(make('span','mh-open','View starting lineups →'));
        return card;
      });
      games.replaceChildren(...(cards.length?cards:[make('p','mh-empty',picked?'No matchup posted for this manager.':'Matchups have not been posted yet.')]));
      if(focusHref)(Array.from(games.children).find(c=>c.getAttribute('href')===focusHref)||all).focus({preventScroll:true});
    }
    select.addEventListener('change',()=>{picked=select.value;try{if(picked)root.localStorage.setItem(scope,picked);else root.localStorage.removeItem(scope);}catch(_err){}render();});
    function layout(){
      const active=document.activeElement;
      if(!mq.matches){
        if(week.isConnected){
          const leavingDashboard=week.contains(active)||press.contains(active);
          week.remove();press.remove();phoneHistory?.replaceWith(historyHeading);app.append(...original);
          if(leavingDashboard)app.focus({preventScroll:true});
          else if(active&&app.contains(active))active.focus({preventScroll:true});
        }
        return;
      }
      historyHeading?.replaceWith(phoneHistory);
      const news=original.find(e=>e.classList.contains('home-player-feeds'));
      const live=original.find(e=>e.classList.contains('live-home'));
      // Reorder real nodes so reading and tab order match the visual hierarchy.
      app.prepend(week,...(news?[news]:[]),press,...(live?[live]:[]));render();
      if(active&&app.contains(active)&&active!==document.activeElement)active.focus({preventScroll:true});
    }
    mq.addEventListener('change',layout);layout();
    return {update(value){received=true;snapshot=value||(snapshot&&{...snapshot,stale:true});render();}};
  }
  const api={mount,score,latest,gameLink,gameState};root.FarmhoodMobileHome=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
