/* Farmhood Fantasy — shared chrome + page renderers. Reads window.LEAGUE. */
const L = window.LEAGUE;
// Analytics: set GC_CODE to your GoatCounter code (the subdomain you pick at goatcounter.com).
// e.g. GC_CODE="farmhood" -> reports to https://farmhood.goatcounter.com. Empty = disabled.
const GC_CODE = "";
const $ = (s,r=document)=>r.querySelector(s);
const el = (t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!=null)e.innerHTML=h;return e;};
// Make a non-button element behave like one: pointer, keyboard (Enter/Space) and screen-reader role.
const clickable = (node,fn,label)=>{
  node.onclick=fn;
  node.setAttribute('role','button');
  node.setAttribute('tabindex','0');
  if(label) node.setAttribute('aria-label',label);
  node.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();fn();}
  });
  return node;
};
const f1 = n => n.toFixed(1);
const rings = n => n>0 ? '★'.repeat(n) : '';
const winPct = m => (m.wins/(m.wins+m.losses));
const pct = v => (v*100).toFixed(1)+'%';
// Championships span the full league history (Founders 2014–2018 + Sleeper 2019–2025)
const championsAll = () => Object.assign({}, L.foundersChampions||{}, L.championsByYear||{});
const titleCounts = () => { const c={}; Object.values(championsAll()).forEach(n=>{c[n]=(c[n]||0)+1;}); return c; };
const titlesOf = name => titleCounts()[name]||0;
const titleYearsOf = name => { const a=championsAll(); return Object.keys(a).filter(y=>a[y]===name).map(Number).sort((x,y)=>x-y); };

const PRIMARY_PAGES = [
  ['matchups.html','Matchups','matchups','VS'],
  ['power-rankings.html','Power Rankings','power','#'],
  ['press.html','The Press','press','P'],
  ['payouts.html','Payouts','payouts','$']
];
const NAV_GROUPS = [
  {label:'League',pages:[
    ['playoffs.html','Playoff Machine','playoffs'],
    ['schedule.html','Schedule','schedule'],
    ['managers.html','Managers','managers'],
    ['draft.html','Draft','draft'],
    ['trades.html','Trades','trades']
  ]},
  {label:'Archive',pages:[
    ['records.html','Records','records'],
    ['history.html','History','history'],
    ['story.html','The Story','story'],
    ['fun.html','Fun Stats','fun']
  ]}
];

function pageLink(page,active,className){
  const [href,label,key]=page,a=el('a',(className||'')+(key===active?' active':''));
  a.href=href;a.textContent=label;if(key===active)a.setAttribute('aria-current','page');return a;
}

function desktopNavigation(active){
  const links=el('nav','nav-links');links.setAttribute('aria-label','Primary navigation');
  PRIMARY_PAGES.forEach(page=>links.appendChild(pageLink(page,active,'link')));
  NAV_GROUPS.forEach(group=>{
    const isActive=group.pages.some(page=>page[2]===active),details=el('details','nav-group'+(isActive?' active':''));
    const summary=el('summary','nav-group-trigger'),label=el('span','',group.label),cue=el('span','nav-group-cue','⌄');
    cue.setAttribute('aria-hidden','true');summary.append(label,cue);summary.setAttribute('aria-label',`${group.label} pages${isActive?', current section':''}`);details.appendChild(summary);
    const menu=el('div','nav-menu');menu.setAttribute('aria-label',`${group.label} pages`);
    group.pages.forEach(page=>menu.appendChild(pageLink(page,active,'nav-menu-link')));details.appendChild(menu);links.appendChild(details);
    details.addEventListener('toggle',()=>{if(details.open)links.querySelectorAll('.nav-group').forEach(other=>{if(other!==details)other.open=false;});});
  });
  document.addEventListener('click',event=>{if(!links.contains(event.target))links.querySelectorAll('.nav-group[open]').forEach(group=>{group.open=false;});});
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    const group=event.target&&typeof event.target.closest==='function'?event.target.closest('.nav-group[open]'):null;
    if(!group||!links.contains(group))return;
    event.preventDefault();const trigger=group.querySelector('.nav-group-trigger');group.open=false;if(trigger)trigger.focus();
  });
  if(typeof matchMedia==='function'){
    const mobile=matchMedia('(max-width: 900px)');if(typeof mobile.addEventListener==='function')mobile.addEventListener('change',event=>{if(event.matches)links.querySelectorAll('.nav-group[open]').forEach(group=>{group.open=false;});});
  }
  return links;
}

function mobileNavigation(active){
  const nav=el('nav','mobile-nav');nav.setAttribute('aria-label','Mobile navigation');
  PRIMARY_PAGES.forEach(page=>{
    const [href,label,key,mark]=page,a=pageLink(page,active,'mobile-nav-link'),icon=el('span','mobile-nav-icon',mark),copy=el('span','mobile-nav-label',label==='Power Rankings'?'Power':label==='The Press'?'Press':label);
    a.textContent='';icon.setAttribute('aria-hidden','true');a.append(icon,copy);nav.appendChild(a);
  });

  const groupedKeys=new Set(NAV_GROUPS.flatMap(group=>group.pages.map(page=>page[2]))),moreIsActive=groupedKeys.has(active)||active==='home',more=el('button','mobile-nav-link mobile-more-trigger'+(moreIsActive?' active':''));
  more.type='button';more.setAttribute('aria-haspopup','dialog');more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls','mobile-more-dialog');more.setAttribute('aria-label',`More${moreIsActive?', current section':''}`);
  const moreIcon=el('span','mobile-nav-icon','•••'),moreLabel=el('span','mobile-nav-label','More');moreIcon.setAttribute('aria-hidden','true');more.append(moreIcon,moreLabel);nav.appendChild(more);

  const dialog=document.createElement('dialog');dialog.id='mobile-more-dialog';dialog.className='mobile-more-dialog';dialog.setAttribute('aria-labelledby','mobile-more-title');dialog.setAttribute('aria-modal','true');
  const panel=el('div','mobile-more-panel'),head=el('div','mobile-more-head'),heading=el('h2','');heading.id='mobile-more-title';heading.textContent='More from Farmhood';
  const close=el('button','mobile-more-close','Close');close.type='button';head.append(heading,close);panel.appendChild(head);
  const home=pageLink(['index.html','Home','home'],active,'mobile-more-home');home.appendChild(el('span','', 'The Farmhood front page'));panel.appendChild(home);
  const groups=el('div','mobile-more-groups');
  NAV_GROUPS.forEach(group=>{
    const section=el('section','mobile-more-group'),title=el('h3','',group.label),list=el('div','mobile-more-links');section.appendChild(title);
    group.pages.forEach(page=>list.appendChild(pageLink(page,active,'mobile-more-link')));section.appendChild(list);groups.appendChild(section);
  });
  panel.appendChild(groups);dialog.appendChild(panel);
  let desktopMedia=null;
  const restoreMoreFocus=()=>{if(!desktopMedia||!desktopMedia.matches)more.focus();};
  const dialogIsOpen=()=>Boolean(dialog.open||dialog.hasAttribute('open'));
  const openDialog=()=>{if(dialogIsOpen())return;more.setAttribute('aria-expanded','true');document.documentElement.classList.add('mobile-menu-open');if(typeof dialog.showModal==='function')dialog.showModal();else{dialog.setAttribute('open','');close.focus();}};
  const closeDialog=()=>{if(!dialogIsOpen())return;if(typeof dialog.close==='function')dialog.close();else{dialog.removeAttribute('open');more.setAttribute('aria-expanded','false');document.documentElement.classList.remove('mobile-menu-open');restoreMoreFocus();}};
  more.addEventListener('click',openDialog);close.addEventListener('click',closeDialog);
  dialog.addEventListener('close',()=>{more.setAttribute('aria-expanded','false');document.documentElement.classList.remove('mobile-menu-open');restoreMoreFocus();});
  dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&dialogIsOpen()){event.preventDefault();closeDialog();}});
  if(typeof matchMedia==='function'){
    desktopMedia=matchMedia('(min-width: 901px)');if(typeof desktopMedia.addEventListener==='function')desktopMedia.addEventListener('change',event=>{if(event.matches)closeDialog();});
  }
  return {nav,dialog};
}

function mountChrome(active){
  document.body.classList.add(`page-${active}`);
  const main=document.getElementById('app');if(main)main.setAttribute('tabindex','-1');
  // favicon (SVG logo), injected once
  if(document.head && typeof document.createElement==='function'){
    const l=document.createElement('link');l.rel='icon';l.type='image/jpeg';l.href='assets/logo.jpg';document.head.appendChild(l);
  }
  // analytics (GoatCounter) — only if a code is configured
  if(GC_CODE && document.head && typeof document.createElement==='function'){
    const s=document.createElement('script');s.async=true;s.src='//gc.zgo.at/count.js';
    s.setAttribute('data-goatcounter','https://'+GC_CODE+'.goatcounter.com/count');
    document.head.appendChild(s);
  }
  const nav = el('header','nav');
  const inner = el('div','nav-inner');
  const brand=el('a','brand'+(active==='home'?' active':''),
    `<img class="crest-img" src="assets/logo.jpg" alt=""><span><b>Farmhood Fantasy</b><span>The Official Record Book · Est. 2014</span></span>`);
  brand.href='index.html';brand.setAttribute('aria-label','Farmhood Fantasy home');if(active==='home')brand.setAttribute('aria-current','page');inner.appendChild(brand);
  inner.appendChild(el('span','vol','Vol. XIII — The 2026 Season'));
  const links=desktopNavigation(active);
  inner.appendChild(links); nav.appendChild(inner);
  document.body.prepend(nav);
  const skip=el('a','skip-link','Skip to main content');skip.href='#app';document.body.prepend(skip);

  const foot = el('footer','',
    `<div>Farmhood Fantasy · Founded 2014 · Data from the Sleeper API</div>
     <div>Built by <b style="color:var(--gold)">Akash Patel</b> · <span class="ok">✓ verified</span> · sanitized</div>`);
  document.body.appendChild(foot);
  const mobile=mobileNavigation(active);document.body.append(mobile.dialog,mobile.nav);
  easterEgg();
  /* chat assistant removed — Almanac redesign */
}

function clarityDisclosure(title,description,content,options){
  const settings=options||{},details=el('details','clarity-disclosure'+(settings.className?' '+settings.className:''));
  if(settings.open)details.open=true;
  const summary=el('summary',''),copy=el('span','clarity-disclosure-copy'),label=el('strong','',title);copy.appendChild(label);
  if(description)copy.appendChild(el('span','',description));summary.appendChild(copy);details.appendChild(summary);
  const body=el('div','clarity-disclosure-body');
  (Array.isArray(content)?content:[content]).filter(Boolean).forEach(node=>body.appendChild(node));details.appendChild(body);return details;
}

function medalRank(i){
  const cls = i===0?'rank g1':i===1?'rank g2':i===2?'rank g3':'rank';
  return `<span class="${cls}">${i+1}</span>`;
}

/* ---------- LIVE 2026 SHARED UI ---------- */
function liveTime(ts){
  try{return new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(new Date(ts));}
  catch(_err){return 'just now';}
}
function liveDate(value){
  if(!value)return '';
  try{return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(value+'T12:00:00'));}
  catch(_err){return value;}
}
function recordLabel(row){
  return `${row.wins}-${row.losses}${row.ties?'-'+row.ties:''}`;
}
function liveFocusKey(root){
  const active=document.activeElement;
  const focused=active&&root&&root.contains(active)&&active.dataset?active.dataset.liveFocusKey||'':'';
  // A user can keep navigating while a manual refresh is in flight.
  if(active&&active!==document.body&&!root?.contains(active))return '';
  return focused||(root&&root.dataset&&root.dataset.restoreLiveFocus)||'';
}
function restoreLiveFocus(root,key){
  if(!root||!key)return;
  const target=[...root.querySelectorAll('[data-live-focus-key]')].find(item=>item.dataset.liveFocusKey===key);
  if(target&&!target.disabled){target.focus({preventScroll:true});delete root.dataset.restoreLiveFocus;}
}

function matchupScoreStates(left,right,active){
  const leftValue=left===null||left===''?null:Number(left),rightValue=right===null||right===''?null:Number(right);
  if(!active||!Number.isFinite(leftValue)||!Number.isFinite(rightValue))return ['neutral','neutral'];
  if(Math.abs(leftValue-rightValue)<=0.0001)return ['tie','tie'];
  return leftValue>rightValue?['winner','loser']:['loser','winner'];
}

function matchupScoreStateCopy(kind,state,isFinal){
  if(state==='neutral')return {label:'',description:kind==='actual'?'result pending':'forecast comparison unavailable'};
  if(kind==='projected'){
    if(state==='winner')return {label:'',description:'higher estimate'};
    if(state==='loser')return {label:'',description:'lower estimate'};
    return {label:'',description:'equal estimate'};
  }
  if(state==='winner')return {label:isFinal?'Winner':'Leads',description:isFinal?'winner':'leading'};
  if(state==='loser')return {label:isFinal?'Loss':'Trails',description:isFinal?'loss':'trailing'};
  return {label:'Tied',description:'tied'};
}

function matchupScoreTotal(manager,kind,value,state,isFinal,projectionLabel){
  const total=el('span',`matchup-total ${kind} score-${state}`),label=el('small','');
  label.appendChild(document.createTextNode(kind==='actual'?'Pts':projectionLabel||'Proj'));
  const copy=matchupScoreStateCopy(kind,state,isFinal);
  if(copy.label)label.appendChild(el('span','score-state',copy.label));
  const score=el('b','mono'),numeric=value===null||value===''?null:Number(value);
  score.textContent=Number.isFinite(numeric)?numeric.toFixed(1):'–';
  const scoreType=kind==='actual'?'actual score':'projected score';
  total.setAttribute('aria-label',`${manager} ${scoreType} ${score.textContent}, ${copy.description}`);
  total.title=`${copy.label||copy.description}: ${score.textContent}`;
  total.append(label,score);return total;
}

function matchupSummarySide(team,direction,actualState,projectedState,projection,isFinal,projectionLabel){
  const side=el('span',`side matchup-side${direction==='right'?' right':''}`);
  const name=el('span','nm');name.textContent=team.name;
  const totals=el('span','matchup-totals');
  totals.append(matchupScoreTotal(team.name,'projected',projection,projectedState,isFinal,projectionLabel),matchupScoreTotal(team.name,'actual',team.points,actualState,isFinal,projectionLabel));
  side.append(name,totals);return side;
}

function matchupSummaryAria(a,b,actualStates,projectedStates,projected,weekState){
  const actualValue=team=>Number.isFinite(team.points)?team.points.toFixed(1):'unavailable',projectedValue=value=>value==null||!Number.isFinite(Number(value))?'unavailable':Number(value).toFixed(1);
  const aActual=matchupScoreStateCopy('actual',actualStates[0],weekState==='Final').description,bActual=matchupScoreStateCopy('actual',actualStates[1],weekState==='Final').description;
  const aProjected=matchupScoreStateCopy('projected',projectedStates[0],false).description,bProjected=matchupScoreStateCopy('projected',projectedStates[1],false).description;
  const scoreLabel=!Number.isFinite(a.points)||!Number.isFinite(b.points)?'Scores pending':weekState==='Final'?'Final score':weekState==='Live'?'Live score':'Current score',forecastLabel=weekState==='Live'?'Estimated final':'Projection';
  return `${a.name} versus ${b.name}. ${scoreLabel}: ${a.name} ${actualValue(a)}, ${aActual}; ${b.name} ${actualValue(b)}, ${bActual}. ${forecastLabel}: ${a.name} ${projectedValue(projected[0])}, ${aProjected}; ${b.name} ${projectedValue(projected[1])}, ${bProjected}. Open starting lineups.`;
}

function liveStatusBar(snapshot,onRefresh){
  const state=window.FarmhoodLive.phase(snapshot), bar=el('div','live-status '+state.key+(snapshot.stale?' cache':''));
  const main=el('div','live-status-main');
  main.setAttribute('role','status');main.setAttribute('aria-live','polite');
  main.appendChild(el('span','live-dot'));
  const copy=el('span','live-status-copy');copy.textContent=snapshot.stale?state.label.replace(/(?: ·)? live$/i,''):state.label;main.appendChild(copy);
  const detail=el('span','live-checked');
  detail.textContent=(snapshot.stale?'Last good feed · ':'Checked ')+liveTime(snapshot.fetchedAt);
  main.appendChild(detail);bar.appendChild(main);
  if(onRefresh){
    const button=el('button','live-refresh','Refresh');button.type='button';
    button.dataset.liveFocusKey='refresh';
    button.addEventListener('click',async()=>{const host=button.closest('.live-home,.live-power,.live-matchups,.sched-status,.pm-status');
      if(host)host.dataset.restoreLiveFocus='refresh';
      button.disabled=true;button.textContent='Refreshing…';
      try{await onRefresh();}finally{
        if(button.isConnected){button.disabled=false;button.textContent='Refresh';}
        if(host&&host.dataset.restoreLiveFocus){
          if(!document.activeElement||document.activeElement===document.body)restoreLiveFocus(host,'refresh');
          delete host.dataset.restoreLiveFocus;
        }
      }
    });
    bar.appendChild(button);
  }
  return bar;
}
function startLivePolling(refresh){
  if(typeof window==='undefined'||!window.FarmhoodLive)return;
  let busy=false;
  const tick=async()=>{if(document.hidden||busy)return;busy=true;try{await refresh();}finally{busy=false;}};
  const timer=setInterval(tick,window.FarmhoodLive.refreshMs);
  // Cached pages resume their timers on Back. Dispose only on actual unload.
  window.addEventListener('pagehide',event=>{if(!event.persisted)clearInterval(timer);});
}
function liveLoading(label){
  const box=el('div','live-loading');box.setAttribute('role','status');
  box.innerHTML=`<span class="live-spinner" aria-hidden="true"></span><span>${label||'Connecting to Sleeper…'}</span>`;
  return box;
}
function liveError(message){
  const box=el('div','note live-error');
  box.textContent=message||'The live feed is temporarily unavailable. The verified archive is still available below.';
  return box;
}

/* ---------- HOME ---------- */
let homeAnnouncement=null,homePlayerFeeds=null,mobileHome=null;
function renderHome(){
  const m=L.meta, app=$('#app');
  if(window.FarmhoodAnnouncements)homeAnnouncement=window.FarmhoodAnnouncements.mount(app);
  const champ=L.managers.find(x=>x.name===m.reigningChampion);
  const totalSeasons=Object.keys(championsAll()).length;
  const titleLeader=[...L.managers].sort((a,b)=>titlesOf(b.name)-titlesOf(a.name))[0];
  const pfLeader=[...L.managers].sort((a,b)=>b.pf-a.pf)[0];

  // ---- 1a hero: crest left, lede right ----
  const hero=el('section','hero hero-split');
  hero.innerHTML=`<div class="hero-inner">
      <div class="hero-logo-wrap"><img class="hero-logo" src="assets/logo.jpg" alt="Farmwood crest"></div>
      <div class="hero-text">
        <div class="hero-eyebrow">${totalSeasons} seasons · ${m.teams} managers · One tower</div>
        <h1 class="hero-head">Every ring, every curse, every Monday-night collapse.</h1>
        <p class="hero-lede">The complete, reconciled history of the Farmhood — from the Founders Era of 2014 to the ${m.reigningChampion} dynasty of today.</p>
      </div>
    </div>`;
  app.appendChild(hero);

  // ---- stat strip ----
  const cu=(n,suf)=>`<span class="countup" data-to="${n}"${suf?` data-suffix="${suf}"`:''}>0</span>`;
  const stats=el('div','stats');
  [[cu(totalSeasons),'Seasons','Since 2014'],
   [cu(L.managers.length),'Managers','Twelve strong'],
   [cu(titlesOf(titleLeader.name),'×'),'Most Titles',titleLeader.name],
   [cu(Math.round(pfLeader.pf)),'Most Points',pfLeader.name]
  ].forEach(([k,l,sub])=>{
    const s=el('div','stat');
    s.innerHTML=`<div class="k">${k}</div><div class="l">${l}</div><div class="l-sub">${sub||'&nbsp;'}</div>`;
    stats.appendChild(s);
  });

  // 2026 live pulse — historical content remains available if Sleeper is offline.
  if(window.FarmhoodLive){
    const liveMount=el('section','live-home');
    liveMount.appendChild(liveLoading('Loading the 2026 season…'));app.appendChild(liveMount);
    mountHomeLive(liveMount);
  }
  // One stable feed controller: live refreshes preserve filters and open panels.
  if(window.FarmhoodHomePlayerFeeds){
    const feedMount=el('div','home-player-feeds');app.appendChild(feedMount);
    homePlayerFeeds=window.FarmhoodHomePlayerFeeds.mount(feedMount);
    // The NFL wire can load even while league ownership is unavailable.
    homePlayerFeeds.update(null);
  }

  // ---- stat of the day ----
  app.appendChild(el('div','sotd',`<span class="sotd-tag">Stat of the Day</span><span class="sotd-txt">${statOfTheDay()}</span>`)).style.marginTop='16px';

  // ---- title archive + current champion and money ----
  const tcnt=titleCounts();
  const winners=Object.keys(tcnt).sort((a,b)=>tcnt[b]-tcnt[a]||titleYearsOf(a)[0]-titleYearsOf(b)[0]);
  const left=el('div','tl-wrap');
  let lh=`<div class="tl-head"><span>Title count — since 2014</span><span class="tl-key">★ = ring</span></div>`;
  winners.forEach((w,i)=>{
    lh+=`<div class="tl-row"><span class="tl-n">${i+1}</span><span class="tl-name">${w}</span>`+
        `<span class="tl-rings">${rings(tcnt[w])}</span><span class="tl-sp"></span>`+
        `<span class="tl-years">${titleYearsOf(w).join(', ')}</span></div>`;
  });
  lh+=`<div class="tl-note">Founders Era titles (2014–18, NFL.com) counted in full. Yogi, 2014 champion, has left the neighborhood.</div>`;
  left.innerHTML=lh;

  const right=el('div','home-right');
  const cf=el('div','champ-frame');
  cf.innerHTML=`<div class="cf-tag">Reigning Champion · MMXXV</div>
    <div class="cf-body">${avatarImg(champ.name,54)}
      <div><div class="cf-name">${champ.name}</div>
        <div class="cf-meta">${titlesOf(champ.name)}× champion · ${champ.wins}–${champ.losses} all-time · <span class="rings">${rings(titlesOf(champ.name))}</span></div>
      </div></div>
    <div class="cf-quote">“Rarely the best team on paper. Always the one standing at the end.”</div>`;
  right.appendChild(cf);

  const pot=L.pot||{total:3000,buyIn:250,teams:L.managers.length};
  const ledger=el('a','ledger payout-home-card');ledger.href='payouts.html';
  ledger.innerHTML=`<div class="lg-tag">The 2026 Payout Center</div>
     <div class="lg-row"><span class="lg-amt">$${pot.total.toLocaleString()} <span class="lg-of">pot</span></span><span class="lg-count">$${pot.buyIn} × ${pot.teams}</span></div>
     <div class="lg-note">Weekly prizes · rivalry money · championship purse</div>
     <div class="lg-sub">“I pay when he pays.” · Open the verified ledger →</div>`;
  if(window.FarmhoodPayouts)window.FarmhoodPayouts.mountHomeSummary(ledger);
  right.appendChild(ledger);
  right.classList.add('home-current-cards');
  const currentSection=el('section','home-current-section');
  currentSection.appendChild(el('h2','h','<span class="bar"></span>Around the League'));
  currentSection.appendChild(right);app.appendChild(currentSection);

  // all-time records strip (once backfill has run)
  let recordsSection=null;
  if(L.allTime){
    const A=L.allTime, hw=A.highest_weeks[0], b=A.biggest_blowout, lk=A.luck[0], mo=motwLeaders(A);
    recordsSection=el('section','section');
    recordsSection.appendChild(el('h2','h','<span class="bar"></span>League Records'));
    const gr=el('div','grid g2');
    [['Highest week ever',`${hw.name} · ${hw.pts.toFixed(1)}`,`${hw.season}, Week ${hw.week}`],
     ['Biggest blowout ever',`+${b.margin}`,`${b.winner} over ${b.loser}, ${b.season}`],
     ['Luckiest manager',`${lk.name} (+${lk.luck})`,'wins above expected, all-time'],
     ['Most weekly highs',`${mo.names}`,`${mo.count}× Manager of the Week`]
    ].forEach(([t,v,m])=>gr.appendChild(el('a','card hover',
      `<div class="meta" style="font-size:12px;font-weight:700;color:var(--blue-2)">${t}</div>
       <div class="big" style="font-size:22px;margin:5px 0 2px">${v}</div><div class="meta">${m}</div>`)).href='fun.html');
    recordsSection.appendChild(gr);
  }

  const almanac=el('div','home-almanac');almanac.append(stats,left);if(recordsSection)almanac.appendChild(recordsSection);
  app.appendChild(clarityDisclosure('Open Almanac Highlights','Legacy totals, title history and all-time records',almanac,{className:'home-almanac-disclosure'}));
  if(window.FarmhoodMobileHome)mobileHome=window.FarmhoodMobileHome.mount(app);
  animateCounts();
}

function mountHomeLive(node){
  let request=0,hasRendered=false;
  const update=async force=>{
    const token=++request;
    try{
      const snapshot=await window.FarmhoodLive.load({force:!!force});
      if(token!==request)return;
      if(homeAnnouncement)homeAnnouncement.update(snapshot);
      if(homePlayerFeeds)homePlayerFeeds.update(snapshot);
      if(mobileHome)mobileHome.update(snapshot);
      const focusedControl=liveFocusKey(node);
      const phase=window.FarmhoodLive.phase(snapshot);
      const standings=window.FarmhoodLive.standings(snapshot);
      const officialGames=Math.max(0,...standings.map(row=>row.games));
      const current=[...snapshot.matchups].filter(row=>row.points!=null).sort((a,b)=>b.points-a.points)[0];
      const currentManager=current&&snapshot.rosters.find(row=>row.rosterId===current.rosterId);
      const kickoff=snapshot.currentWeek===1&&snapshot.startDate?'Kickoff '+liveDate(snapshot.startDate):'Scores pending';
      node.innerHTML='';node.appendChild(liveStatusBar(snapshot,()=>update(true)));
      const grid=el('div','live-summary-grid');
      const items=officialGames
        ? [
            ['Season leader',standings[0].name,recordLabel(standings[0])+' · '+standings[0].pf.toFixed(1)+' PF'],
            [`Week ${snapshot.currentWeek} high`,currentManager&&window.FarmhoodLive.hasScoring(snapshot.matchups)?currentManager.name:'Awaiting scores',currentManager&&window.FarmhoodLive.hasScoring(snapshot.matchups)?current.points.toFixed(1)+' pts':kickoff],
            ['Live power','Updates automatically','Record · all-play · scoring']
          ]
        : [
            ['2026 draft','Complete','180 picks · 12 managers'],
            ['Next up',`Week ${snapshot.currentWeek}`,phase.key==='scheduled'?kickoff:phase.label],
            ['Power rankings','Preseason baseline','Go live with the first score']
          ];
      items.forEach(([label,value,meta])=>{
        const card=el('div','live-summary-item');
        const a=el('span','live-summary-label'),b=el('strong','live-summary-value'),c=el('span','live-summary-meta');
        a.textContent=label;b.textContent=value;c.textContent=meta;card.append(a,b,c);grid.appendChild(card);
      });
      node.appendChild(grid);
      const actions=el('div','live-actions');
      [['press.html','Read the Farmhood Press'],['matchups.html','Open live scoreboard'],['schedule.html','Schedule & bye radar'],['power-rankings.html','View live power rankings'],['payouts.html','View weekly payouts']].forEach(([href,label])=>{
        const a=el('a','live-link',label+' →');a.href=href;a.dataset.liveFocusKey=href;actions.appendChild(a);
      });
      node.appendChild(actions);restoreLiveFocus(node,focusedControl);hasRendered=true;
    }catch(_err){
      if(token!==request)return;
      if(homePlayerFeeds)homePlayerFeeds.update(null);
      if(mobileHome)mobileHome.update(null);
      if(hasRendered)return;
      node.innerHTML='';node.appendChild(liveError('The 2026 feed could not connect. Historical records remain available.'));
    }
  };
  update(false);
  startLivePolling(()=>update(true));
}

/* ---------- PLAYFUL POLISH ---------- */
function statOfTheDay(){
  const A=L.allTime, f=[
    "martinch94 owns 3 of the last 6 titles — the league's only dynasty.",
    "maco71 has the 2nd-most points in league history and zero championships.",
    "vpitello34 has the best all-time win % (.558) and has never won it all.",
    "Four straight years the best regular-season team failed to win the title.",
    "pgorny is the all-time points leader AND a back-to-back champion (2022–23).",
    "Blumbo won the very first season (2019) going 11-2 wire-to-wire.",
    "akaaashh is tied for the most Manager-of-the-Week honors in league history.",
    "turi70 once won the closest game ever (0.18) and lost the biggest blowout ever — same season.",
    "Archibaldo is the unluckiest manager ever by expected wins, despite scoring like a contender."
  ];
  if(A){
    if(A.highest_weeks&&A.highest_weeks[0]) f.push(`The highest single week ever: ${A.highest_weeks[0].name} dropped ${A.highest_weeks[0].pts.toFixed(1)} in ${A.highest_weeks[0].season}.`);
    if(A.biggest_blowout) f.push(`The biggest blowout ever: ${A.biggest_blowout.winner} beat ${A.biggest_blowout.loser} by ${A.biggest_blowout.margin} in ${A.biggest_blowout.season}.`);
  }
  const d=new Date(), doy=Math.floor((d-new Date(d.getFullYear(),0,0))/864e5);
  return f[doy%f.length];
}
function animateCounts(){
  if(typeof document.querySelectorAll!=='function'||typeof requestAnimationFrame==='undefined')return;
  document.querySelectorAll('.countup').forEach(node=>{
    const to=+node.getAttribute('data-to'), suf=node.getAttribute('data-suffix')||'', t0=performance.now(), dur=950;
    (function step(t){const p=Math.min(1,(t-t0)/dur), e=1-Math.pow(1-p,3);
      node.textContent=Math.round(to*e).toLocaleString()+suf;
      if(p<1)requestAnimationFrame(step);})(t0);
  });
}
function easterEgg(){
  if(typeof document.addEventListener!=='function')return;
  const seq=['arrowup','arrowup','arrowdown','arrowdown','arrowleft','arrowright','arrowleft','arrowright','b','a'];let i=0;
  document.addEventListener('keydown',e=>{
    i = (e.key&&e.key.toLowerCase()===seq[i]) ? i+1 : 0;
    if(i===seq.length){i=0;showToast('🏆 DYNASTY MODE UNLOCKED — martinch94 nods approvingly');}
  });
}
function showToast(msg){
  if(typeof document.createElement!=='function'||!document.body)return;
  const t=document.createElement('div');t.className='toast';t.textContent=msg;
  document.body.appendChild(t);
  setTimeout(()=>{if(t.parentNode)t.parentNode.removeChild(t);},3200);
}

/* ---------- POWER RANKINGS ---------- */
function renderPower(){
  const app=$('#app');
  app.appendChild(header('<span class="power-desktop-prefix">2026 Live </span>Power Rankings','Power Rankings',
    'A live, explainable power board built from the official Sleeper feed — current form, lineup strength, luck, movement and just enough league-approved disrespect.'));
  const mount=el('section','live-power');
  mount.appendChild(liveLoading('Calculating the live power board…'));app.appendChild(mount);
  if(window.FarmhoodLive)mountLivePower(mount);
  else{mount.innerHTML='';mount.appendChild(liveError());}
  renderAllTimePower(app);
}

function mountLivePower(node){
  let request=0,hasRendered=false,journeyController=null,insightsOpen=false;
  const journeyState={focus:undefined,range:null,rangeTouched:false};
  const openManagers=new Set();
  const update=async force=>{
    const token=++request;
    if(hasRendered)node.setAttribute('aria-busy','true');
    try{
      const snapshot=await window.FarmhoodLive.load({force:!!force});
      const [weeks,players]=await Promise.all([
        window.FarmhoodLive.loadSeasonWeeks(snapshot),
        window.FarmhoodLive.loadPlayers(snapshot,snapshot.currentWeek)
      ]);
      const ranking=window.FarmhoodLive.buildPower(snapshot,weeks,L.managers,titleCounts(),players);
      if(token!==request)return;
      const focusedControl=liveFocusKey(node);
      const focused=document.activeElement&&node.contains(document.activeElement)&&document.activeElement.closest&&document.activeElement.closest('.power-rank-item');
      const focusedManager=focused&&focused.dataset.manager;
      if(journeyController){journeyController.dispose();journeyController=null;}
      node.innerHTML='';node.appendChild(liveStatusBar(snapshot,()=>update(true)));
      if(players.source==='unavailable')node.appendChild(liveError('Starter projections are temporarily unavailable, so lineup strength is neutral and the remaining live signals stay unchanged.'));
      if(ranking.provisional)node.appendChild(el('div','note live-provisional',
        '<span class="power-desktop-note">● Provisional: the current week is still in progress, so scores and matchup leaders can move this table until Sleeper finalizes the results.</span>'+
        '<span class="power-phone-note">This week’s ranks can still change.</span>'));
      node.appendChild(renderPowerRankList(ranking,openManagers));
      if(window.FarmhoodPowerJourney){
        const journey=el('div','power-journey-mount');node.appendChild(journey);
        journeyController=window.FarmhoodPowerJourney.mount(journey,{ranking,state:journeyState,colorFor:powerBarColor});
      }
      const insights=el('div','power-insights');insights.appendChild(renderPowerStorylines(ranking));
      if(!ranking.scoredWeeks){
        insights.appendChild(el('div','note','Preseason model: <b>80% all-time foundation + 20% current starting-lineup strength.</b> Results gain another 20 points of weight after each finalized week and fully take over after Week 4.'));
      }
      insights.appendChild(el('div','note live-formula','2026 formula: <b>30% all-play · 25% scoring · 20% record · 15% starting-lineup strength · 10% recent form.</b> Historical weight fades completely by Week 4.'));
      const disclosure=clarityDisclosure('Behind the Rankings','Form, lineup strength, luck and the complete scoring formula',insights,{className:'power-insights-disclosure',open:insightsOpen});
      disclosure.querySelector(':scope>summary').dataset.liveFocusKey='power-insights';
      disclosure.addEventListener('toggle',()=>{insightsOpen=disclosure.open;});
      node.appendChild(disclosure);
      if(focusedManager){
        const focusedItem=[...node.querySelectorAll('.power-rank-item')].find(item=>item.dataset.manager===focusedManager);
        const summary=focusedItem&&focusedItem.querySelector('summary');if(summary)summary.focus({preventScroll:true});
      }else restoreLiveFocus(node,focusedControl);
      node.setAttribute('aria-busy','false');
      hasRendered=true;
    }catch(_err){
      if(token!==request)return;
      node.setAttribute('aria-busy','false');
      if(hasRendered)return;
      node.innerHTML='';node.appendChild(liveError('Live power rankings are temporarily unavailable. The all-time table below is unchanged.'));
    }
  };
  update(false);
  startLivePolling(()=>update(true));
}

function powerMove(row,ranking){
  if(!ranking.scoredWeeks)return {text:'—',label:'Preseason position',cls:'flat'};
  const model=window.FarmhoodPowerJourneyModel,change=model&&model.movement(row,ranking);
  if(change&&!change.available)return {text:'—',label:'Previous checkpoint unavailable',cls:'flat'};
  const delta=change?change.delta:row.movement;
  if(delta>0)return {text:'↑'+delta,label:`Up ${delta} ${delta===1?'spot':'spots'}`,cls:'up'};
  if(delta<0)return {text:'↓'+Math.abs(delta),label:`Down ${Math.abs(delta)} ${Math.abs(delta)===1?'spot':'spots'}`,cls:'down'};
  return {text:'—',label:'No change',cls:'flat'};
}
function powerRankTransition(row,ranking){
  const model=window.FarmhoodPowerJourneyModel,change=model&&model.movement(row,ranking);
  return ranking.scoredWeeks&&change&&change.available?change.text:powerMove(row,ranking).text;
}
function powerMovementContext(ranking){
  const model=window.FarmhoodPowerJourneyModel,comparison=model&&model.comparison(ranking);
  return comparison&&comparison.available?comparison.text:ranking.scoredWeeks?(ranking.movementContext||'vs previous checkpoint'):'Movement begins after the first scoring checkpoint';
}

// Muted manager colors are identities, never a rank or a good/bad signal.
const POWER_BAR_COLORS=Object.freeze({
  cuch:'#357C66',Siccboi:'#547BA0',jwislek_20:'#A17C35',Blumbo:'#8D6F9E',
  maco71:'#B16B50',vpitello34:'#4F858F',Archibaldo:'#7B8450',akaaashh:'#52784C',
  turi70:'#A4667B',sidjunlee:'#92734E',martinch94:'#66729B',pgorny:'#807563'
});
function powerBarColor(name){
  if(Object.hasOwn(POWER_BAR_COLORS,name))return POWER_BAR_COLORS[name];
  const hash=[...String(name)].reduce((value,char)=>(value*31+char.charCodeAt(0))>>>0,0);
  const palette=Object.values(POWER_BAR_COLORS);return palette[hash%palette.length];
}
function powerBarScore(value){
  const available=typeof value==='number'&&Number.isFinite(value);
  return {available,label:available?value.toFixed(1):'—',width:available?Math.max(0,Math.min(100,value)):0};
}

function renderPowerStorylines(ranking){
  const strip=el('div','power-story-strip');
  const riser=[...ranking.rows].sort((a,b)=>b.movement-a.movement||a.rank-b.rank)[0];
  const lineup=[...ranking.rows].filter(row=>row.projected!=null).sort((a,b)=>b.projected-a.projected)[0];
  const luck=[...ranking.rows].sort((a,b)=>Math.abs(b.luckWins)-Math.abs(a.luckWins))[0];
  const stories=ranking.scoredWeeks
    ? [
        ['Biggest riser',riser&&riser.movement>0?riser.name:'Board holding',riser&&riser.movement>0?`Up ${riser.movement} since the last checkpoint`:'No upward movement yet'],
        ['Lineup favorite',lineup?lineup.name:'—',lineup?lineup.projected.toFixed(1)+' projected this week':'Projection feed pending'],
        ['Luck watch',luck&&Math.abs(luck.luckWins)>=.05?luck.name:'Even so far',luck&&Math.abs(luck.luckWins)>=.05?(luck.luckWins>=0?'+':'')+luck.luckWins.toFixed(1)+' wins vs expected':'No schedule edge yet']
      ]
    : [
        ['Board status','Preseason','Movement begins with Week 1'],
        ['Lineup favorite',lineup?lineup.name:'—',lineup?lineup.projected.toFixed(1)+' projected this week':'Projection feed pending'],
        ['Confidence',ranking.confidence,'History + current starters']
      ];
  stories.forEach(([label,value,meta])=>{
    const card=el('div','power-story');
    const a=el('span','power-story-label'),b=el('strong','power-story-value'),c=el('span','power-story-meta');
    a.textContent=label;b.textContent=value;c.textContent=meta;card.append(a,b,c);strip.appendChild(card);
  });
  return strip;
}

function renderPowerRankList(ranking,openManagers){
  const section=el('section','section power-bar-board'),head=el('div','power-bar-heading');
  const title=el('h2','h');title.id='live-power-chart-title';title.appendChild(el('span','power-board-name','Live Power Board'));
  const confidence=el('span','badge blue');confidence.textContent=ranking.confidence;title.appendChild(confidence);
  const hint=el('p','power-bar-hint');hint.textContent='The whole league, at a glance. Open a row for the breakdown.';
  const phoneHint=el('p','power-phone-hint');phoneHint.textContent='Tap for recent ranks.';
  head.append(title,hint,phoneHint);section.appendChild(head);section.setAttribute('aria-labelledby',title.id);
  const comparison=el('p','power-bar-comparison');comparison.textContent='Movement: '+powerMovementContext(ranking);section.appendChild(comparison);
  const axis=el('div','power-bar-axis');axis.setAttribute('aria-hidden','true');
  const managerLabel=el('span','power-bar-axis-manager');managerLabel.textContent='Manager';
  const ticks=el('span','power-bar-ticks');[0,25,50,75,100].forEach(value=>{const tick=el('span','');tick.textContent=String(value);ticks.appendChild(tick);});
  const scoreLabel=el('span','power-bar-axis-score');scoreLabel.textContent='Score';axis.append(managerLabel,ticks,scoreLabel);section.appendChild(axis);
  const list=el('ol','power-bars');
  const recent=window.FarmhoodPowerJourneyModel?.build(ranking,{range:'recent'});
  ranking.rows.forEach(row=>{
    const move=powerMove(row,ranking),score=powerBarScore(row.power),item=el('li',''),details=el('details','power-rank-item power-bar-row');
    details.dataset.manager=row.name;details.open=openManagers.has(row.name);
    const summary=el('summary','power-bar-summary');
    const validRank=Number.isInteger(row.rank)&&row.rank>=1&&row.rank<=12;
    summary.setAttribute('aria-label',`Rank ${validRank?row.rank:'unavailable'}: ${row.name}. Power score ${score.available?score.label+' out of 100':'unavailable'}. Record ${recordLabel(row)}. ${move.label}. ${powerMovementContext(ranking)}. Power score breakdown.`);
    const rank=el('span','power-bar-rank');rank.textContent=validRank?'#'+row.rank:'—';
    const identity=el('span','power-bar-identity'),avatar=el('span','power-bar-avatar');avatar.setAttribute('aria-hidden','true');avatar.innerHTML=avatarImg(row.name,32);
    const copy=el('span','power-bar-copy'),name=el('b','power-bar-name');name.textContent=row.name;
    const meta=el('span','power-bar-meta'),record=el('small','power-bar-record');record.textContent=recordLabel(row)+' record';
    const movement=el('span','power-bar-move power-delta '+move.cls);movement.textContent=powerRankTransition(row,ranking);movement.title=move.label+'. '+powerMovementContext(ranking);
    const shortMove=el('span','power-phone-move power-delta '+move.cls);
    shortMove.textContent=move.label.replace(/^Up /,'↑ ').replace(/^Down /,'↓ ');
    meta.append(record,movement,shortMove);copy.append(name,meta);identity.append(avatar,copy);
    const track=el('span','power-bar-track'),fill=el('span','power-bar-fill');track.setAttribute('aria-hidden','true');
    fill.style.width=score.width+'%';fill.style.backgroundColor=powerBarColor(row.name);track.appendChild(fill);
    if(!score.available)track.classList.add('is-unavailable');
    const value=el('b','power-bar-value mono');value.textContent=score.label;
    const cue=el('span','power-list-cue power-bar-cue');cue.setAttribute('aria-hidden','true');summary.append(rank,identity,track,value,cue);
    details.appendChild(summary);
    if(recent)details.appendChild(renderPhoneRankTrend(row,recent));
    details.appendChild(renderPowerExplanation(row,ranking));
    details.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&details.open){event.preventDefault();details.open=false;summary.focus();}
    });
    details.addEventListener('toggle',()=>{if(details.open)openManagers.add(row.name);else openManagers.delete(row.name);});
    item.appendChild(details);list.appendChild(item);
  });
  const note=el('p','power-bar-note');note.textContent='Power score uses a fixed 0–100 scale, not projected fantasy points. Colors identify managers. Rank changes compare the checkpoints shown above.';
  section.append(list,note);return section;
}

// Use the same recalculated checkpoints as the full journey. A missing rank is a gap, not #0.
function renderPhoneRankTrend(row,model){
  const box=el('figure','power-phone-trend'),caption=el('figcaption','');
  caption.textContent='Recent rank · '+row.name;box.appendChild(caption);
  const ranks=model.series.find(series=>series.name===row.name)?.values||[];
  if(!ranks.some(Number.isInteger)){
    const empty=el('p','');empty.textContent='No model checkpoints available.';box.appendChild(empty);return box;
  }
  const svgNode=(name,attrs)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',name);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));return node;};
  const chart=svgNode('svg',{viewBox:'0 0 250 56','aria-hidden':'true',focusable:'false'}),step=250/ranks.length;
  const x=i=>(i+.5)*step,y=rank=>5+(rank-1)*46/11,color=powerBarColor(row.name);
  const list=el('ol','power-phone-checkpoints');
  model.labels.forEach((label,i)=>{
    const r=ranks[i],valid=Number.isInteger(r),live=i===model.liveIndex;
    if(valid){
      if(i&&Number.isInteger(ranks[i-1]))chart.appendChild(svgNode('line',{x1:x(i-1),y1:y(ranks[i-1]),x2:x(i),y2:y(r),stroke:color,'stroke-width':2,'stroke-dasharray':live?'3 3':'none'}));
      chart.appendChild(svgNode('circle',{cx:x(i),cy:y(r),r:3,stroke:color,fill:live?'var(--surface)':color,'stroke-width':2}));
    }
    const point=el('li',''),when=el('small',''),rank=el('strong','');
    when.textContent=label.replace(/^Preseason$/,'Pre').replace(/^Week (\d+) final$/,'W$1').replace(/^Week (\d+) Live$/,'W$1 Live');
    rank.textContent=valid?'#'+r:'—';point.append(when,rank);list.appendChild(point);
  });
  box.append(chart,list);return box;
}

function renderPowerExplanation(row,ranking){
  const panel=el('div','power-explanation');
  panel.appendChild(el('span',`power-tag ${row.tag.tone}`,row.tag.label));
  const intro=el('p','power-reason');intro.textContent=row.reason;panel.appendChild(intro);
  const stats=el('dl','power-details-stats');
  [['Record',recordLabel(row)],['All-play',ranking.scoredWeeks?pct(row.allPlayPct):'—'],['Points / game',ranking.scoredWeeks?row.ppg.toFixed(1):'—'],['Week points · actual',row.currentPoints==null?'—':row.currentPoints.toFixed(1)],['Week projection',row.projected==null?'—':row.projected.toFixed(1)]].forEach(([label,value])=>{
    const item=el('div',''),key=el('dt',''),number=el('dd','mono');key.textContent=label;number.textContent=value;item.append(key,number);stats.appendChild(item);
  });
  panel.appendChild(stats);
  const factors=el('div','power-factors');
  row.factors.forEach(factor=>{
    const item=el('div','power-factor'),head=el('div','power-factor-head');
    const label=el('span',''),value=el('span','mono');label.textContent=factor.label;value.textContent=`${Math.round(factor.value*100)} · ${Math.round(factor.weight*100)}% weight`;
    head.append(label,value);const track=el('div','power-factor-track'),fill=el('span','power-factor-fill');fill.style.width=Math.max(3,Math.min(100,factor.value*100))+'%';
    fill.style.backgroundColor=powerBarColor(row.name);track.appendChild(fill);item.append(head,track);factors.appendChild(item);
  });
  panel.appendChild(factors);
  const facts=el('div','power-facts');
  const blend=row.historyWeight?`${Math.round(row.historyWeight*100)}% history + ${Math.round((1-row.historyWeight)*100)}% ${ranking.scoredWeeks?'2026':'lineup'}`:'100% 2026 form';
  [
    ['Expected wins',ranking.scoredWeeks?row.expectedWins.toFixed(1):'–'],
    ['Actual wins',ranking.scoredWeeks?(row.wins+row.ties*.5).toFixed(1):'–'],
    ['Luck',ranking.scoredWeeks?(row.luckWins>=0?'+':'')+row.luckWins.toFixed(1):'–'],
    ['Model blend',blend]
  ].forEach(([label,value])=>{const fact=el('div','power-fact'),a=el('span',''),b=el('strong','mono');a.textContent=label;b.textContent=value;fact.append(a,b);facts.appendChild(fact);});
  panel.appendChild(facts);
  const history=el('div','power-rank-history');
  history.textContent='Rank checkpoints: '+(ranking.trendLabels||[]).map((label,index)=>{const r=ranking.trend?.[row.name]?.[index];return label+' '+(Number.isInteger(r)&&r>=1&&r<=12?'#'+r:'—');}).join(' · ');
  panel.appendChild(history);return panel;
}

function renderAllTimePower(app){
  const details=el('details','archive-panel alltime-power');
  const summary=el('summary','archive-summary');summary.textContent='Open the original all-time power index';details.appendChild(summary);
  const body=el('div','archive-body');
  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>All-Time Power Index <span class="badge muted">2019–2025</span>'));
  const ms=L.managers.map(m=>{
    const g=m.wins+m.losses, ppg=m.pf/g, wp=winPct(m);
    return {...m,g,ppg,wp};
  });
  const avgPpg=ms.reduce((s,m)=>s+m.ppg,0)/ms.length;
  ms.forEach(m=>{ m.score = m.wp*100*0.55 + titlesOf(m.name)*7 + (m.ppg-avgPpg)*1.4; });
  ms.sort((a,b)=>b.score-a.score);
  const max=ms[0].score, min=ms[ms.length-1].score;
  const tc=el('div','tablecard');const t=el('table','tbl');
  t.innerHTML='<thead><tr><th>#</th><th>Manager</th><th class="r">Win %</th><th class="r">Pts/Gm</th><th class="r">Rings</th><th class="r">Power</th></tr></thead>';
  const tb=el('tbody');
  ms.forEach((m,i)=>{
    const w=((m.score-min)/(max-min))*100;
    tb.appendChild(el('tr','',
      `<td>${medalRank(i)}</td>
       <td><span class="who-name">${m.name}</span> ${titlesOf(m.name)?'<span class="rings">'+rings(titlesOf(m.name))+'</span>':''}</td>
       <td class="r mono">${pct(m.wp)}</td>
       <td class="r mono">${f1(m.ppg)}</td>
       <td class="r mono" style="color:var(--muted)">${titlesOf(m.name)||'–'}</td>
       <td class="r"><div style="display:flex;align-items:center;gap:10px;justify-content:flex-end">
         <div class="bar-track" style="width:90px"><div class="bar-fill gold" style="width:${w.toFixed(0)}%"></div></div>
         <b class="mono" style="color:var(--gold);min-width:42px;display:inline-block">${m.score.toFixed(1)}</b></div></td>`));
  });
  t.appendChild(tb);tc.appendChild(t);sec.appendChild(tc);body.appendChild(sec);

  // power index chart — gold = has a ring, blue = ringless
  const allTimeCanvas=chartCanvas(body,'Power Index, Visualized',380);
  body.appendChild(el('div','note',`<span style="color:var(--gold)">●</span> champion &nbsp; <span style="color:var(--blue-2)">●</span> ringless &nbsp;·&nbsp; Formula: <b>55%</b> career win-rate + <b>7 pts</b> per championship + scoring rate vs. league average. Pts/Gm normalizes the 13- and 14-game seasons.`)).style.marginTop='16px';
  details.appendChild(body);app.appendChild(details);
  let chartDrawn=false;
  details.addEventListener('toggle',()=>{if(!details.open||chartDrawn)return;chartDrawn=true;
    drawBar(allTimeCanvas,ms.map(m=>m.name),ms.map(m=>+m.score.toFixed(1)),ms.map(m=>titlesOf(m.name)>0?'#B8912E':'#5C6E5F'),true);
  });
}

/* ---------- RECORDS ---------- */
function renderRecords(){
  const app=$('#app');
  app.appendChild(header('All-Time Records','Records',
    'The complete ledger across 2019–2025. Sortable, head-to-head verified (596 wins = 596 losses).'));
  // main standings
  const ms=[...L.managers].sort((a,b)=>b.wins-a.wins||b.pf-a.pf);
  const sec=el('section','');
  const tc=el('div','tablecard');const t=el('table','tbl');
  t.innerHTML='<thead><tr><th>#</th><th>Manager</th><th class="r">W</th><th class="r">L</th><th class="r">Win %</th><th class="r">Points For</th><th class="r">Titles</th></tr></thead>';
  const tb=el('tbody');
  ms.forEach((m,i)=>{
    tb.appendChild(el('tr','',
      `<td>${medalRank(i)}</td>
       <td><span class="who-name">${m.name}</span></td>
       <td class="r mono pos">${m.wins}</td>
       <td class="r mono" style="color:var(--muted)">${m.losses}</td>
       <td class="r mono">${pct(winPct(m))}</td>
       <td class="r mono">${m.pf.toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1})}</td>
       <td class="r"><span class="rings">${rings(titlesOf(m.name))||'<span style=color:var(--muted-2)>–</span>'}</span></td>`));
  });
  t.appendChild(tb);tc.appendChild(t);sec.appendChild(tc);

  // record cards
  const wins=ms[0], pf=[...ms].sort((a,b)=>b.pf-a.pf)[0],
        wp=[...ms].sort((a,b)=>winPct(b)-winPct(a))[0],
        titles=[...ms].sort((a,b)=>titlesOf(b.name)-titlesOf(a.name))[0];
  const sec2=el('section','section');
  sec2.appendChild(el('h2','h','<span class="bar"></span>Record Holders'));
  const g=el('div','grid g2');
  [['Most Wins',wins.name,wins.wins+' career wins','gold'],
   ['Most Points',pf.name,Math.round(pf.pf).toLocaleString()+' all-time','blue'],
   ['Best Win %',wp.name,pct(winPct(wp))+(titlesOf(wp.name)?'':' · still ringless'),'gold'],
   ['Most Titles',titles.name,titlesOf(titles.name)+' championships','blue']
  ].forEach(([t1,who,meta,col])=>{
    g.appendChild(el('div','card',
      `<div class="meta" style="text-transform:uppercase;letter-spacing:1px;font-size:11px;font-weight:700;color:var(--${col==='gold'?'gold':'blue-2'})">${t1}</div>
       <div class="big" style="margin:6px 0 2px">${who}</div>
       <div class="meta">${meta}</div>`));
  });
  sec2.appendChild(g);app.appendChild(sec2);
  app.appendChild(clarityDisclosure('Complete Manager Ledger','All 12 managers · wins, losses, points and championships',sec,{className:'records-ledger-disclosure'}));

  // single-season notes
  const sec3=el('section','section');
  const A=L.allTime;
  sec3.appendChild(el('h2','h',`<span class="bar"></span>${A?'All-Time':'Single-Season'} Marks`));
  const g3=el('div','grid g3');
  const hw=A?A.highest_weeks[0]:{name:'maco71',pts:177.1,season:2025,week:8};
  const lw=A?A.lowest_weeks[0]:{name:'Siccboi',pts:57.6,season:2025,week:7};
  const bl=A?A.biggest_blowout:{winner:'maco71',loser:'cuch',margin:90.8,season:2025};
  [['Best record','Blumbo 11-2','2019 · Sleeper era'],
   ['Most points (season)','maco71 1,827','2025'],
   ['Highest single week',`${hw.name} ${(+hw.pts).toFixed(1)}`,`${hw.season} · Week ${hw.week}`],
   ['Worst record','turi70 2-12','2025'],
   ['Lowest single week',`${lw.name} ${(+lw.pts).toFixed(1)}`,`${lw.season} · Week ${lw.week}`],
   ['Biggest blowout',`+${bl.margin}`,`${bl.winner} over ${bl.loser}, ${bl.season}`]
  ].forEach(([t1,v,m])=>{
    g3.appendChild(el('div','card',`<h3>${t1}</h3><div class="big" style="font-size:24px;margin:4px 0">${v}</div><div class="meta">${m}</div>`));
  });
  sec3.appendChild(g3);app.appendChild(clarityDisclosure('Season & Game Marks','Best records, highest weeks, lowest weeks and biggest blowouts',sec3,{className:'records-marks-disclosure'}));

  // all-time points-for chart
  const charts=el('div','records-chart-archive');
  const chartJobs=[];
  const pfRank=[...L.managers].sort((a,b)=>b.pf-a.pf);
  const pointsCanvas=chartCanvas(charts,'All-Time Points For',380);
  chartJobs.push(()=>drawBar(pointsCanvas,pfRank.map(m=>m.name),pfRank.map(m=>Math.round(m.pf)),pfRank.map(()=>'#B8912E'),true));

  // playoff appearances chart
  if(L.playoffAppearances){
    const pa=Object.entries(L.playoffAppearances).sort((a,b)=>b[1]-a[1]);
    const playoffCanvas=chartCanvas(charts,`Playoff Appearances <span class="badge muted" style="font-weight:600">of ${L.playoffSeasons} seasons (2019–25)</span>`,380);
    chartJobs.push(()=>drawBar(playoffCanvas,pa.map(x=>x[0]),pa.map(x=>x[1]),pa.map(x=>x[1]>=5?'#B8912E':'#5C6E5F'),true));
  }

  // championship-game appearances (stacked won vs lost), all-time
  if(L.finalsAppearances){
    const fa=[...L.finalsAppearances].filter(x=>x.app>0).sort((a,b)=>b.app-a.app||b.won-a.won);
    const finalsCanvas=chartCanvas(charts,`Championship Game Appearances <span class="badge muted" style="font-weight:600">all-time · <span style="color:var(--gold)">won</span> vs <span style="color:var(--loss)">lost</span></span>`,420);
    chartJobs.push(()=>drawStacked(finalsCanvas,fa.map(x=>x.name),fa.map(x=>x.won),fa.map(x=>x.lost)));
    charts.appendChild(el('div','note','Every title game, 2014–present. Includes 2015 (Akash lost to ian) and 2020 (Joe lost to martinch94). The 2014, 2016, 2017 & 2018 runner-ups are still being recovered from the old NFL.com league.')).style.marginTop='14px';
  }

  charts.appendChild(el('div','note', A
    ? `Marks span all 7 seasons (2019–2025). Two managers from the 14-team 2019–2020 era are omitted from the active leaderboard.`
    : `Two managers played only the 14-team 2019–2020 era and are omitted. Single-week marks reflect 2025 until <b>scripts/backfill.py</b> pulls older weekly data.`)).style.marginTop='16px';
  const chartsDisclosure=clarityDisclosure('Charts & Championship Detail','Scoring volume, playoff appearances and title-game results',charts,{className:'records-charts-disclosure'});
  let chartsDrawn=false;chartsDisclosure.addEventListener('toggle',()=>{if(!chartsDisclosure.open||chartsDrawn)return;chartsDrawn=true;chartJobs.forEach(draw=>draw());});
  app.appendChild(chartsDisclosure);
}

/* ---------- HISTORY ---------- */
function renderHistory(){
  const app=$('#app');
  app.appendChild(header('League History','History','A decade of Farmhood — the Founders Era (2014–2018) and the Sleeper Era (2019–present).'));
  const years=Object.keys(L.seasonResults).map(Number).sort((a,b)=>b-a);
  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>Sleeper Era <span class="badge muted" style="font-weight:600">2019–present · full stats</span>'));
  years.forEach(y=>{
    const s=L.seasonResults[y]; const champ=s.champion;
    const hasR=L.championRosters && L.championRosters[String(y)];
    const c=el('div','champ-card'+(hasR?' clickable':''));c.style.marginBottom='14px';
    if(hasR) clickable(c,()=>openRoster(String(y)),`View the ${y} title roster`);
    c.innerHTML=`${avatarImg(champ,46)}
      <div style="flex:1">
        <div class="yr">${y} · ${s.teams} TEAMS · ${s.games} GAMES</div>
        <div class="who">${champ} 🏆</div>
        <div class="meta" style="color:var(--muted);margin-top:3px">${s.runnerNote}</div>
        ${hasR?'<div class="meta" style="color:var(--gold);font-size:12px;margin-top:5px;font-weight:700">View title roster →</div>':''}
      </div>
      <div style="text-align:right" class="mono">
        <div class="badge blue" style="margin-bottom:6px">Top: ${s.topRecord}</div><br>
        <span class="meta" style="color:var(--muted)">Most pts: ${s.mostPoints}</span>
      </div>`;
    sec.appendChild(c);
  });
  app.appendChild(sec);
  if(window.FarmhoodDesk){
    const deskMount=el('div','desk-history');
    window.FarmhoodDesk.mountHistory(deskMount);
    app.appendChild(deskMount);
  }

  // Founders Era — champions only
  const fsec=el('section','section');
  fsec.appendChild(el('h2','sr-only','Founders Era champions, 2014 through 2018'));
  Object.keys(L.foundersChampions||{}).map(Number).sort((a,b)=>b-a).forEach(y=>{
    const champ=L.foundersChampions[y], former=(L.formerChampions||[]).includes(champ);
    const c=el('div','champ-card');c.style.marginBottom='14px';
    c.innerHTML=`${avatarImg(champ,44)}
      <div style="flex:1"><div class="yr">${y} CHAMPION 🏆</div>
      <div class="who">${champ}</div>
      <div class="meta" style="color:var(--muted);margin-top:3px">${former?'Founders-era champion — no longer in the league':'Won it in the NFL.com era'}</div></div>`;
    fsec.appendChild(c);
  });
  fsec.appendChild(el('div','note','The league began in 2014 on the NFL.com app and moved to Sleeper in 2019. Only champions carried over from the Founders Era — detailed stats start in 2019.'));
  app.appendChild(clarityDisclosure('Founders Era','2014–2018 · champions preserved from NFL.com',fsec,{className:'history-founders-disclosure'}));

  // full champions timeline (2014–present)
  const sec2=el('section','section');
  sec2.appendChild(el('h2','sr-only','Complete champions timeline since 2014'));
  const tl=el('div','tablecard');const t=el('table','tbl');
  t.innerHTML='<thead><tr><th>Year</th><th>Champion</th><th class="r">Title #</th></tr></thead>';
  const tb=el('tbody');const seen={};const allC=championsAll();
  Object.keys(allC).map(Number).sort((a,b)=>a-b).forEach(y=>{
    const c=allC[y]; seen[c]=(seen[c]||0)+1;
    tb.appendChild(el('tr','',
      `<td class="mono"><b>${y}</b></td>
       <td><span class="who-name">${c}</span> <span class="rings">${'★'.repeat(seen[c])}</span></td>
       <td class="r mono" style="color:var(--muted)">${seen[c]}${seen[c]===1?'st':seen[c]===2?'nd':seen[c]===3?'rd':'th'} ring</td>`));
  });
  t.appendChild(tb);tl.appendChild(t);sec2.appendChild(tl);
  app.appendChild(clarityDisclosure('Complete Champions Ledger','Every champion and career ring number since 2014',sec2,{className:'history-ledger-disclosure'}));
}

/* ---------- FUN ---------- */
function renderFun(){
  const app=$('#app');
  app.appendChild(header('Fun Stats','Fun Stats',
    'Start with the unforgettable 2025 moments, then open the season tables or the complete all-time archive.'));

  // the curse callout
  app.appendChild(el('section','','')).appendChild(el('div','callout',
    `<div class="lead">The <span class="gold">maco71</span> Curse 📉</div>
     <div class="meta" style="color:var(--muted)">Most points scored, most Manager-of-the-Week honors (4), the single highest week (177.1) — and an 8-6 finish with no title. The unluckiest team in the league by expected wins (−1.8).</div>`));

  // luck index
  const seasonTables=el('div','fun-season-tables');
  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>Luck Index <span class="badge muted" style="font-weight:600">actual − expected wins</span>'));
  const tc=el('div','tablecard');const t=el('table','tbl');
  t.innerHTML='<thead><tr><th>Manager</th><th class="r">Actual W</th><th class="r">Expected W</th><th class="r">Luck</th></tr></thead>';
  const tb=el('tbody');
  L.fun2025.luckIndex.forEach(x=>{
    const cls=x.luck>0.05?'pos':x.luck<-0.05?'neg':'';
    const sign=x.luck>0?'+':'';
    tb.appendChild(el('tr','',
      `<td><span class="who-name">${x.name}</span></td>
       <td class="r mono">${x.actual}</td>
       <td class="r mono" style="color:var(--muted)">${x.expected.toFixed(2)}</td>
       <td class="r mono ${cls}">${sign}${x.luck.toFixed(2)}</td>`));
  });
  t.appendChild(tb);tc.appendChild(t);sec.appendChild(tc);seasonTables.appendChild(sec);

  // blowout + closest
  const sec2=el('section','section');const g=el('div','grid g2');
  const b=L.fun2025.biggestBlowout, c=L.fun2025.closestGame;
  g.appendChild(el('div','card',
    `<div class="meta" style="text-transform:uppercase;letter-spacing:1px;font-size:11px;font-weight:700;color:var(--gold)">Biggest Blowout</div>
     <div class="big" style="margin:6px 0 2px">+${b.margin}</div>
     <div class="meta"><b>${b.winner}</b> ${b.score} over ${b.loser} · Week ${b.week}</div>`));
  g.appendChild(el('div','card',
    `<div class="meta" style="text-transform:uppercase;letter-spacing:1px;font-size:11px;font-weight:700;color:var(--blue-2)">Closest Game</div>
     <div class="big" style="margin:6px 0 2px">${c.margin}</div>
     <div class="meta"><b>${c.winner}</b> ${c.score} over ${c.loser} · Week ${c.week}</div>`));
  sec2.appendChild(g);app.appendChild(sec2);

  // highest weeks + MOTW
  const sec3=el('section','section');const g3=el('div','grid g2');
  const hi=el('div','tablecard');let h='<table class="tbl"><thead><tr><th>Top Weeks</th><th class="r">Pts</th><th class="r">Wk</th></tr></thead><tbody>';
  L.fun2025.highestWeeks.forEach(x=>h+=`<tr><td class="who-name">${x.name}</td><td class="r mono" style="color:var(--gold);font-weight:700">${x.pts.toFixed(1)}</td><td class="r mono" style="color:var(--muted)">${x.week}</td></tr>`);
  hi.innerHTML=h+'</tbody></table>';
  const mo=el('div','tablecard');let mh='<table class="tbl"><thead><tr><th>Manager of the Week</th><th class="r">Wins</th></tr></thead><tbody>';
  Object.entries(L.fun2025.motwCounts).sort((a,b)=>b[1]-a[1]).forEach(([n,c])=>{
    mh+=`<tr><td class="who-name">${n}</td><td class="r"><div style="display:flex;align-items:center;gap:10px;justify-content:flex-end"><div class="bar-track" style="width:${c*22}px"><div class="bar-fill gold" style="width:100%"></div></div><b class="mono">${c}</b></div></td></tr>`;
  });
  mo.innerHTML=mh+'</tbody></table>';
  g3.appendChild(hi);g3.appendChild(mo);sec3.appendChild(g3);
  sec3.insertBefore(el('h2','h','<span class="bar"></span>Weekly Highs & Honors'),g3);
  seasonTables.appendChild(sec3);
  app.appendChild(clarityDisclosure('2025 Tables','Luck index, top weeks and Manager-of-the-Week totals',seasonTables,{className:'fun-season-disclosure'}));

  if(L.allTime){
    const allTimeMount=el('div','fun-alltime-archive');
    const allTimeDisclosure=clarityDisclosure('Open All-Time Fun Stats','Superlatives, luck, record weeks and rivalries from 2019–2025',allTimeMount,{className:'fun-alltime-disclosure'});
    let rendered=false;allTimeDisclosure.addEventListener('toggle',()=>{if(!allTimeDisclosure.open||rendered)return;rendered=true;renderAllTimeFun(allTimeMount);});app.appendChild(allTimeDisclosure);
  }
  else app.appendChild(el('div','note','🔓 All-time fun stats (2019–2025) unlock after running <b>scripts/backfill.py</b>. Showing 2025 for now.')).style.marginTop='22px';
}

function motwLeaders(A){const m=A.motw_counts;const mx=Math.max(...Object.values(m));
  return {names:Object.keys(m).filter(k=>m[k]===mx).join(' & '),count:mx};}
function mostLopsided(A){let best=null;(A.rivalries||[]).forEach(r=>{const d=Math.abs(r.a_wins-r.b_wins);
  if(!best||d>best.d||(d===best.d&&r.games<best.g))best={...r,d,g:r.games};});
  if(!best)return null;const aw=best.a_wins>best.b_wins;
  return {w:aw?best.a:best.b,l:aw?best.b:best.a,ww:Math.max(best.a_wins,best.b_wins),ll:Math.min(best.a_wins,best.b_wins)};}

function renderSuperlatives(app,A){
  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>All-Time Superlatives'));
  const lk=A.luck[0],ul=A.luck[A.luck.length-1],hw=A.highest_weeks[0],
        b=A.biggest_blowout,c=A.closest_game,mo=motwLeaders(A),rv=(A.rivalries||[])[0],ml=mostLopsided(A);
  const cards=[
    ['🍀','Luckiest Ever',lk.name,`+${lk.luck} wins vs expected`],
    ['☠️','Unluckiest Ever',ul.name,`${ul.luck} wins vs expected`],
    ['🎯','Most Consistent',mo.names,`${mo.count}× Manager of the Week`],
    ['📈','Highest Week Ever',`${hw.name} · ${hw.pts.toFixed(1)}`,`${hw.season} · Week ${hw.week}`],
    ['💥','Biggest Blowout',`+${b.margin}`,`${b.winner} over ${b.loser} · ${b.season}`],
    ['🔪','Closest Game',`${c.margin} pts`,`${c.winner} edged ${c.loser} · ${c.season}`]
  ];
  if(rv) cards.push(['⚔️','Biggest Rivalry',`${rv.a} vs ${rv.b}`,`${rv.games} meetings`]);
  if(ml) cards.push(['🥊','Most Lopsided',`${ml.w} ${ml.ww}–${ml.ll} ${ml.l}`,'all-time head-to-head']);
  const g=el('div','grid g3');
  cards.forEach(([ic,lab,val,sub])=>g.appendChild(el('div','card hover',
    `<div style="font-size:22px">${ic}</div>
     <div class="meta" style="text-transform:uppercase;letter-spacing:1px;font-size:11px;font-weight:700;color:var(--gold);margin-top:7px">${lab}</div>
     <div class="big" style="font-size:19px;margin:3px 0;letter-spacing:-.2px">${val}</div>
     <div class="meta">${sub}</div>`)));
  sec.appendChild(g);app.appendChild(sec);
}

function renderAllTimeFun(app){
  const A=L.allTime;
  renderSuperlatives(app,A);
  const sec=el('section','section');
  sec.appendChild(el('h2','h',`<span class="bar"></span>All-Time <span class="badge gold" style="font-weight:600">${A.seasons[0]}–${A.seasons[A.seasons.length-1]}</span>`));

  // records-ever cards
  const g=el('div','grid g3');
  const hw=A.highest_weeks[0], lw=A.lowest_weeks[0], b=A.biggest_blowout;
  [['Highest week ever',`${hw.name} ${hw.pts.toFixed(1)}`,`${hw.season} · Week ${hw.week}`,'gold'],
   ['Biggest blowout ever',`+${b.margin}`,`${b.winner} over ${b.loser} · ${b.season}`,'gold'],
   ['Lowest week ever',`${lw.name} ${lw.pts.toFixed(1)}`,`${lw.season} · Week ${lw.week}`,'blue']
  ].forEach(([t,v,m,c])=>g.appendChild(el('div','card',
    `<div class="meta" style="text-transform:uppercase;letter-spacing:1px;font-size:11px;font-weight:700;color:var(--${c==='gold'?'gold':'blue-2'})">${t}</div>
     <div class="big" style="font-size:24px;margin:6px 0 2px">${v}</div><div class="meta">${m}</div>`)));
  sec.appendChild(g);app.appendChild(sec);

  // all-time luck
  const sec2=el('section','section');
  sec2.appendChild(el('h2','h','<span class="bar"></span>All-Time Luck Index'));
  const tc=el('div','tablecard');let h='<table class="tbl"><thead><tr><th>Manager</th><th class="r">Wins</th><th class="r">Expected</th><th class="r">Luck</th></tr></thead><tbody>';
  A.luck.forEach(x=>{const cls=x.luck>0.5?'pos':x.luck<-0.5?'neg':'';const s=x.luck>0?'+':'';
    h+=`<tr><td class="who-name">${x.name}</td><td class="r mono">${x.actual}</td><td class="r mono" style="color:var(--muted)">${x.expected.toFixed(1)}</td><td class="r mono ${cls}">${s}${x.luck.toFixed(1)}</td></tr>`;});
  tc.innerHTML=h+'</tbody></table>';sec2.appendChild(tc);app.appendChild(sec2);

  // luck chart (diverging)
  const lkSorted=[...A.luck].sort((a,b)=>a.luck-b.luck);
  drawBar(chartCanvas(app,'Luck, Visualized',380),
    lkSorted.map(x=>x.name), lkSorted.map(x=>x.luck),
    lkSorted.map(x=>x.luck>=0?'#2E7D4F':'#A0432E'), true);

  // rivalries
  if(A.rivalries&&A.rivalries.length){
    const sec3=el('section','section');
    sec3.appendChild(el('h2','h','<span class="bar"></span>Biggest Rivalries <span class="badge muted" style="font-weight:600">most meetings</span>'));
    const tc3=el('div','tablecard');let r='<table class="tbl"><thead><tr><th>Matchup</th><th class="r">Series</th><th class="r">Games</th></tr></thead><tbody>';
    A.rivalries.slice(0,10).forEach(x=>{
      const lead=x.a_wins===x.b_wins?'even':(x.a_wins>x.b_wins?x.a:x.b);
      r+=`<tr><td class="who-name">${x.a} <span style="color:var(--muted-2)">vs</span> ${x.b}</td>
          <td class="r mono">${x.a_wins}–${x.b_wins} <span style="color:var(--muted)">${lead==='even'?'(even)':''}</span></td>
          <td class="r mono" style="color:var(--muted)">${x.games}</td></tr>`;});
    tc3.innerHTML=r+'</tbody></table>';sec3.appendChild(tc3);app.appendChild(sec3);
  }
  app.appendChild(el('div','note','All-time fun stats are derived from weekly scores. Older seasons can differ from the official record by about a game — Sleeper retroactively corrects old player scores, which occasionally flips a close result.')).style.marginTop='16px';
}

/* ---------- MATCHUPS ---------- */
function renderMatchups(){
  const app=$('#app');
  app.appendChild(header('2026 Live Scoreboard','Matchups',
    'Official weekly matchups, scores and standings from Sleeper. The board refreshes automatically throughout the season.'));
  const mount=el('section','live-matchups');
  mount.appendChild(liveLoading('Loading the scoreboard…'));app.appendChild(mount);
  const archive=renderArchivedMatchups(app);
  if(window.FarmhoodLive)mountLiveMatchups(mount,archive);
  else{mount.innerHTML='';mount.appendChild(liveError());archive.open=true;}
}

// Keep payout/schedule #week-N links working. Never reinterpret a broken link
// as the same matchup number in a different week.
function matchupRoute(location){
  const query=new URLSearchParams(location.search),legacy=/^#week-(\d+)$/.exec(location.hash);
  const raw=query.has('week')?query.get('week'):legacy?.[1],id=query.get('matchup');
  const week=/^(?:[1-9]|1[0-8])$/.test(raw)&&query.getAll('week').length<=1?Number(raw):null;
  const matchup=week&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id))&&query.getAll('matchup').length===1?id:null;
  return {week,matchup,invalid:(raw!=null&&!week)||(id!=null&&!matchup)};
}

function postedPair(group){
  return /^[1-9]\d*$/.test(group.id)&&Number.isSafeInteger(Number(group.id))&&group.sides.length===2&&group.sides[0].rosterId!==group.sides[1].rosterId;
}

function mountLiveMatchups(node,archive){
  const phone=window.matchMedia('(max-width: 720px)'),openMatchups=new Set();
  const heading=document.querySelector('.page-intro .title'),desktopTitle=heading.textContent;
  let route=matchupRoute(location),request=0,view=null;
  function selectWeek(week){
    route={week};
    history.replaceState(null,'','?week='+week);
    update(false);
  }
  function openGame(matchup){
    const {week}=view;
    if(route.week&&route.week!==week)return; // A different week is still loading.
    history.replaceState({farmhoodBoard:{week,matchup,scroll:window.scrollY}},'','?week='+week);
    route={week,matchup};
    history.pushState({farmhoodFromBoard:true},'','?week='+week+'&matchup='+matchup);
    paint('open');
  }
  function back(){
    if(history.state?.farmhoodFromBoard){history.back();return;}
    // A direct link (including Home) has no prior scoreboard entry.
    const {week}=view,matchup=route.matchup;
    route={week};
    history.replaceState(null,'','?week='+week);
    paint('back',{week,matchup});
  }
  function paint(action,restore){
    const {snapshot,week,rows,players}=view;
    const groups=window.FarmhoodLive.groupMatchups(rows,snapshot.rosters);
    const game=groups.find(group=>group.id===route.matchup&&postedPair(group));
    const focused=phone.matches&&!!game;
    const lostGame=route.matchup&&!game&&node.querySelector('.matchup-back')&&node.contains(document.activeElement);
    heading.textContent=phone.matches?'Week '+week+(focused?' lineups':' scoreboard'):desktopTitle;
    archive.hidden=focused;
    if(!phone.matches&&game&&action)openMatchups.add(week+':'+game.id);
    const navigation={phone:phone.matches,focused,groups:focused?[game]:groups,openGame,back,
      missing:route.invalid||!!(route.matchup&&!game)};
    renderLiveMatchups(node,snapshot,week,rows,players,openMatchups,selectWeek,()=>update(true),navigation);
    if(lostGame)node.querySelector('.matchup-week-select select')?.focus({preventScroll:true});
    if(!action)return;
    if(focused){
      node.querySelector('.matchup-back').focus({preventScroll:true});
      window.scrollTo({top:0,behavior:'instant'});
    }else if(game||restore?.week===week){
      const key=week+':'+(game?.id||restore.matchup);
      const target=[...node.querySelectorAll('.matchup-detail')].find(item=>item.dataset.matchupKey===key)?.querySelector('.matchup-summary');
      target?.focus({preventScroll:true});
      if(Number.isFinite(restore?.scroll))window.scrollTo({top:restore.scroll,behavior:'instant'});
      else target?.scrollIntoView({block:'center',behavior:'instant'});
    }
  }
  async function update(force,action,restore){
    const token=++request;
    node.setAttribute('aria-busy','true');
    try{
      const snapshot=await window.FarmhoodLive.load({force:!!force});
      if(token!==request)return;
      const week=route.week||snapshot.currentWeek;
      const rows=week===snapshot.currentWeek?snapshot.matchups:await window.FarmhoodLive.loadWeek(week);
      if(token!==request)return;
      // The projections feed can take several seconds. Show actual points first.
      if(phone.matches&&view?.week!==week){
        view={snapshot,week,rows,players:{source:'loading',players:{},games:{}}};
        paint(action,restore);action=null;
      }
      const players=await window.FarmhoodLive.loadPlayers(snapshot,week);
      if(token!==request)return;
      view={snapshot,week,rows,players};
      paint(action,restore);
    }catch(_err){
      if(token!==request)return;
      if(view&&view.week===(route.week||view.week)){
        view.snapshot={...view.snapshot,stale:true};
        paint(action,restore);
      }else{
        view=null;archive.hidden=false;
        node.innerHTML='';
        node.appendChild(liveError('Scores could not connect. The complete 2025 archive is available below.'));
        const retry=el('button','live-refresh','Retry');retry.type='button';retry.addEventListener('click',()=>update(true,'retry'));node.appendChild(retry);
        if(route.week){
          const current=el('button','live-refresh','Current week');current.type='button';current.addEventListener('click',()=>{
            route={};history.replaceState(null,'',location.pathname);update(true);
          });node.appendChild(current);
        }
        archive.open=true;
      }
    }finally{if(token===request)node.setAttribute('aria-busy','false');}
  }
  window.addEventListener('popstate',event=>{
    route=matchupRoute(location);
    if(view&&route.week===view.week)paint('back',event.state?.farmhoodBoard);
    else update(false,'back',event.state?.farmhoodBoard);
  });
  phone.addEventListener('change',()=>{if(view)paint('resize');});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.defaultPrevented&&node.querySelector('.matchup-back')&&!document.querySelector('dialog[open]')){
      event.preventDefault();back();
    }
  });
  update(false,'initial',history.state?.farmhoodBoard);
  startLivePolling(()=>update(true));
}

function matchupWeekToolbar(snapshot,selectedWeek,onSelect,phone){
  const lastWeek=Math.max(snapshot.regularSeasonWeeks,snapshot.currentWeek,selectedWeek);
  const selector=el('div','matchup-week-toolbar');selector.setAttribute('role','group');selector.setAttribute('aria-label','Choose fantasy week');
  const previous=el('button','matchup-week-step',phone?'←':'← Previous');previous.type='button';previous.disabled=selectedWeek<=1;
  previous.setAttribute('aria-label','Previous week');previous.dataset.liveFocusKey='previous-week';
  previous.addEventListener('click',()=>onSelect(Math.max(1,selectedWeek-1)));
  const selectWrap=el('label','matchup-week-select'),selectLabel=el('span','','Jump to week'),select=document.createElement('select');
  select.setAttribute('aria-label','Jump to fantasy week');
  select.dataset.liveFocusKey='week-select';
  Array.from({length:lastWeek},(_,index)=>index+1).forEach(week=>{
    const option=document.createElement('option');option.value=String(week);option.textContent=`Week ${week}`;option.selected=week===selectedWeek;select.appendChild(option);
  });
  select.addEventListener('change',()=>onSelect(Number(select.value)));selectWrap.append(selectLabel,select);
  const current=el('button','matchup-week-current','Current');current.type='button';current.disabled=selectedWeek===snapshot.currentWeek;
  current.dataset.liveFocusKey='current-week';
  current.setAttribute('aria-label',`Return to current Week ${snapshot.currentWeek}`);current.addEventListener('click',()=>onSelect(snapshot.currentWeek));
  const next=el('button','matchup-week-step',phone?'→':'Next →');next.type='button';next.disabled=selectedWeek>=lastWeek;
  next.setAttribute('aria-label','Next week');next.dataset.liveFocusKey='next-week';
  next.addEventListener('click',()=>onSelect(Math.min(lastWeek,selectedWeek+1)));
  if(phone){
    selector.append(previous,selectWrap,next);
    if(!current.disabled)selector.appendChild(current);
  }else selector.append(previous,selectWrap,current,next);
  return selector;
}

function renderLiveMatchups(node,snapshot,selectedWeek,rows,playerFeed,openMatchups,onSelect,onRefresh,navigation){
  const {phone,focused,groups,missing}=navigation;
  const active=document.activeElement;
  const desk=node.querySelector('.desk-matchup-host');
  const deskIndex=desk&&desk.contains(active)?[...desk.querySelectorAll('button,summary')].indexOf(active):-1;
  const focusedControl=deskIndex>=0?'desk-'+deskIndex:liveFocusKey(node);
  const standingsOpen=node.querySelector('.matchup-standings-disclosure')?.open||false;
  node.innerHTML='';
  const scopedSnapshot=Object.assign({},snapshot,{currentWeek:selectedWeek,matchups:rows});
  let forecast=null;
  try{if(typeof window.FarmhoodLive.lineupWatch==='function')forecast=window.FarmhoodLive.lineupWatch(scopedSnapshot,playerFeed);}
  catch(_error){forecast=null;}
  const phase=forecast&&forecast.phase||window.FarmhoodLive.phase(scopedSnapshot),scored=window.FarmhoodLive.hasScoring(rows);
  const weekState=selectedWeek<snapshot.currentWeek?(scored?'Final':'No scores'):
    selectedWeek>snapshot.currentWeek?'Scheduled':phase.key==='live'?'Live':phase.key==='final'?'Final':'Scheduled';
  const status=liveStatusBar(snapshot,onRefresh);
  if(phone){
    status.classList.toggle('live',weekState==='Live'&&!snapshot.stale);
    const postseason=selectedWeek>snapshot.regularSeasonWeeks?'Postseason · ':'';
    status.querySelector('.live-status-copy').textContent=postseason+(snapshot.stale?'Saved scores':weekState);
    if(snapshot.stale)status.querySelector('.live-checked').textContent='Last checked '+liveTime(snapshot.fetchedAt);
    if(focused){
      const back=el('button','matchup-back','← Back to scores');back.type='button';back.dataset.liveFocusKey='matchup-back';
      back.addEventListener('click',navigation.back);node.appendChild(back);
    }
    node.appendChild(status);
  }else{
    const title=el('h2','h');
    title.innerHTML=`<span class="bar"></span>Week ${selectedWeek} Scoreboard <span class="badge ${weekState==='Live'?'gold':'muted'}">${weekState}</span>`;
    node.append(status,title);
  }
  if(!focused)node.appendChild(matchupWeekToolbar(snapshot,selectedWeek,onSelect,phone));
  if(missing){
    const notice=el('p','note matchup-notice',`That matchup isn’t available. Showing the Week ${selectedWeek} scoreboard.`);
    notice.setAttribute('role','status');node.appendChild(notice);
  }
  const feedNote=el('div','lineup-feed-note');
  if(phone){
    feedNote.textContent=playerFeed.source==='loading'?'Loading player details…':playerFeed.source==='unavailable'?'Player projections unavailable.':
      playerFeed.stale?'Projections from the last available feed.':'';
  }else{
    feedNote.textContent=playerFeed.source==='unavailable'
      ? 'Player projections are temporarily unavailable. Pts labels show official results.'
      : `League-scoring projections ${playerFeed.stale?'from the last available feed':'refreshed '+liveTime(playerFeed.fetchedAt)} · Pts labels show the official result; ${weekState==='Live'?'Est shows the live forecast':'Proj shows the lineup projection'}`;
  }
  if(feedNote.textContent)node.appendChild(feedNote);
  const payoutMount=el('div','payout-matchup-context'),board=el('div','live-board');
  const prizes=window.FarmhoodPayouts&&selectedWeek<=snapshot.regularSeasonWeeks;
  if(!phone&&window.FarmhoodPayouts){
    // Keep the desktop context line in place after the last weekly prize.
    if(!prizes)payoutMount.appendChild(el('div','payout-context-loading','Weekly prizes cover the regular season. See Payouts for the full ledger.'));
    node.appendChild(payoutMount);
  }
  node.appendChild(board);
  drawLiveWeek(selectedWeek,groups,snapshot,board,weekState,playerFeed,openMatchups,forecast,navigation);
  if(prizes){
    if(phone)node.appendChild(payoutMount);
    window.FarmhoodPayouts.mountMatchupContext(payoutMount,board,selectedWeek);
  }
  if(focused){
    restoreLiveFocus(node,focusedControl);
    return;
  }
  const deskHost=el('div','desk-matchup-host');node.appendChild(deskHost);
  if(window.FarmhoodDesk)window.FarmhoodDesk.mountMatchup(deskHost,{snapshot,selectedWeek,rows,playerFeed,weekState,forecast});
  // Keep focus on the active research control across automatic refreshes.
  deskHost.querySelectorAll('button,summary').forEach((control,i)=>{control.dataset.liveFocusKey='desk-'+i;});

  const standings=window.FarmhoodLive.standings(snapshot);
  const completed=Math.max(0,...standings.map(row=>row.games));
  const sec=el('section','live-standings');
  const tc=el('div','tablecard'),table=el('table','tbl');
  table.innerHTML='<thead><tr><th>#</th><th>Manager</th><th class="r">W-L</th><th class="r">Win %</th><th class="r">Points For</th></tr></thead>';
  const body=el('tbody');
  standings.forEach((row,index)=>body.appendChild(el('tr','',
    `<td>${medalRank(index)}</td><td><span class="who-name">${row.name}</span></td>
     <td class="r mono">${recordLabel(row)}</td><td class="r mono">${row.games?pct(row.winPct):'–'}</td>
     <td class="r mono">${row.games?row.pf.toFixed(1):'–'}</td>`)));
  table.appendChild(body);tc.appendChild(table);sec.appendChild(tc);
  sec.appendChild(el('div','note live-source-note','Scores and official records come directly from Sleeper; standings update after Sleeper finalizes the week.'));
  const standingsDisclosure=clarityDisclosure('Official 2026 Standings',`Through Week ${completed} · open for the full table`,sec,{className:'matchup-standings-disclosure'});
  standingsDisclosure.querySelector(':scope>summary').dataset.liveFocusKey='standings';node.appendChild(standingsDisclosure);
  standingsDisclosure.open=standingsOpen;
  const target=[...node.querySelectorAll('[data-live-focus-key]')].find(control=>control.dataset.liveFocusKey===focusedControl);
  restoreLiveFocus(node,focusedControl&&(!target||target.disabled)?'week-select':focusedControl);
}

function drawLiveWeek(week,groups,snapshot,board,weekState,playerFeed,openMatchups,forecast,navigation){
  board.innerHTML='';
  const {phone,focused}=navigation;
  const forecastTeams=new Map(((forecast&&forecast.teams)||[]).map(team=>[Number(team.rosterId),team]));
  if(!groups.length){board.appendChild(el('div','note',`No matchups are posted for Week ${week} yet.`));return;}
  groups.forEach(group=>{
    if(!postedPair(group)){
      const bye=el('div','mw mw-bye'),name=el('span','nm');
      name.textContent=group.sides.map(side=>side.name).join(', ');
      const side=el('div','side');side.appendChild(name);
      bye.append(side,el('span','vs',!phone&&group.id.startsWith('bye-')?'BYE':'No pairing posted'));
      board.appendChild(bye);return;
    }
    const [a,b]=group.sides;
    const forecastA=forecastTeams.get(Number(a.rosterId)),forecastB=forecastTeams.get(Number(b.rosterId));
    const started=window.FarmhoodLive.hasScoring(group.sides)||Boolean(forecastA&&forecastA.startedAtCapture)||Boolean(forecastB&&forecastB.startedAtCapture);
    const completeScores=Number.isFinite(a.points)&&Number.isFinite(b.points);
    const actualStates=matchupScoreStates(a.points,b.points,started&&completeScores),tied=actualStates[0]==='tie';
    const status=!completeScores?'Pending':snapshot.stale?'Saved':weekState==='Final'?(tied?'FINAL · TIE':'FINAL'):started?(tied?'TIED':'LIVE'):weekState==='Live'?'UP NEXT':weekState.toUpperCase();
    const projectionFor=(team,side)=>{
      if(!team||!side.starters.length||playerFeed.source==='loading'||playerFeed.source==='unavailable')return null;
      if(weekState==='Live'&&!Number.isFinite(side.points))return null;
      const value=weekState==='Live'?team.projection:team.pregameProjection;
      return value==null?null:Number(value);
    };
    const projected=[projectionFor(forecastA,a),projectionFor(forecastB,b)];
    const projectedStates=matchupScoreStates(projected[0],projected[1],projected[0]!==null&&projected[1]!==null),isFinal=weekState==='Final';
    const projectionLabel=phone?(weekState==='Live'?'Est. final':'Projected'):(weekState==='Live'?'Est':'Proj');
    const key=week+':'+group.id,details=el(phone?'article':'details','matchup-detail');details.dataset.matchupKey=key;
    details.dataset.managerA=a.name;details.dataset.managerB=b.name;
    const row=el(phone?(focused?'div':'button'):'summary','mw matchup-summary');
    if(!focused){
      row.dataset.liveFocusKey='game-'+key;
      row.setAttribute('aria-label',matchupSummaryAria(a,b,actualStates,projectedStates,projected,weekState));
      if(phone){row.type='button';row.addEventListener('click',()=>navigation.openGame(group.id));}
    }
    const versus=el('span','vs'),versusLabel=el('span','', 'VS'),statusLabel=el('small','',status);versus.append(versusLabel,statusLabel);
    row.append(matchupSummarySide(a,'left',actualStates[0],projectedStates[0],projected[0],isFinal,projectionLabel),versus,matchupSummarySide(b,'right',actualStates[1],projectedStates[1],projected[1],isFinal,projectionLabel));
    if(!focused){
      const cue=el('span','lineup-cue'),openCue=el('span','cue-open',phone?'View lineups →':'View lineups'),closeCue=el('span','cue-close','Hide lineups'),chevron=el('i','');
      chevron.setAttribute('aria-hidden','true');cue.append(openCue,closeCue,chevron);row.appendChild(cue);
    }
    if(phone)row.querySelectorAll('.matchup-totals').forEach(totals=>totals.prepend(totals.lastElementChild));
    details.appendChild(row);
    if(!phone||focused){
      const lineups=group.sides.map(side=>window.FarmhoodLive.lineupFor(side,snapshot.rosterPositions,playerFeed));
      details.appendChild(renderLineupPanel(group,snapshot,playerFeed,lineups));
    }
    if(!phone){
      details.open=openMatchups.has(key);
      details.addEventListener('toggle',()=>{if(details.open)openMatchups.add(key);else openMatchups.delete(key);});
    }
    board.appendChild(details);
  });
}

function renderLineupPanel(group,snapshot,playerFeed,lineups){
  const panel=el('div','lineup-panel'),sides=group.sides.slice(0,2);
  const head=el('div','lineup-duel-head'),leftName=el('strong',''),rightName=el('strong',''),label=el('span','');
  leftName.textContent=sides[0].name;rightName.textContent=sides[1].name;label.textContent='Starters';
  head.append(leftName,label,rightName);panel.appendChild(head);
  const list=el('div','lineup-duels'),length=Math.max(lineups[0].length,lineups[1].length);
  function playerCard(player,index){
    const side=sides[index];
    const card=renderDuelPlayer(side.starters.length?player:{...player,name:'Not posted'},index?'right':'left');
    card.setAttribute('role','group');card.setAttribute('aria-label',side.name);
    return card;
  }
  if(!length)list.appendChild(el('p','note','Starting lineups have not been posted.'));
  for(let index=0;index<length;index++){
    const slotName=(lineups[0][index]&&lineups[0][index].slot)||(lineups[1][index]&&lineups[1][index].slot)||'FLEX';
    const empty={id:'0',slot:slotName,name:'Empty slot',position:slotName,team:'',opponent:'',injury:'',projection:null,points:null,image:''};
    const left=lineups[0][index]||empty,right=lineups[1][index]||empty;
    const duel=el('div','lineup-duel');duel.setAttribute('role','group');
    duel.setAttribute('aria-label',(left.slot||right.slot||'Starter')+' matchup');
    duel.appendChild(playerCard(left,0));
    const slot=el('span','duel-slot');slot.textContent=left.slot||right.slot||'—';duel.appendChild(slot);
    duel.appendChild(playerCard(right,1));list.appendChild(duel);
  }
  panel.appendChild(list);
  const foot=el('div','lineup-footnote');
  foot.textContent=playerFeed.source==='unavailable'?'Projections unavailable · live points still refresh automatically':"Projections use Farmhood's scoring settings · live points are official Sleeper scores";
  panel.appendChild(foot);return panel;
}

function renderDuelPlayer(player,direction){
  const card=el('div','duel-player '+direction+(player.id==='0'?' empty':''));
  card.dataset.playerId=player.id||'0';
  const photo=el('span','player-photo'),fallback=el('span','player-photo-fallback');
  fallback.textContent=(player.position||player.slot||'—').slice(0,4);photo.appendChild(fallback);
  if(player.image){
    const image=document.createElement('img');image.className='player-headshot';image.src=player.image;image.alt='';image.loading='lazy';
    image.addEventListener('error',()=>image.remove());photo.appendChild(image);
  }
  const text=el('span','starter-copy'),name=el('strong','starter-name'),meta=el('span','starter-meta');
  name.textContent=player.name;
  const opponent=player.opponent?' vs '+player.opponent:'';
  meta.textContent=[player.position,(player.team+opponent).trim(),player.injury].filter(Boolean).join(' · ');
  if(player.injury)meta.classList.add('has-injury');
  text.append(name,meta);
  const numbers=el('span','duel-numbers');
  const points=el('span','duel-number actual'),pointsLabel=el('small',''),pointsValue=el('b','mono');
  pointsLabel.textContent='Pts';pointsValue.textContent=player.points==null?'–':player.points.toFixed(1);points.append(pointsLabel,pointsValue);
  const projection=el('span','duel-number projected'),projectionLabel=el('small',''),projectionValue=el('b','mono');
  projectionLabel.textContent='Proj';projectionValue.textContent=player.projection==null?'–':player.projection.toFixed(1);projection.append(projectionLabel,projectionValue);
  numbers.append(points,projection);
  if(player.points!=null&&Math.abs(player.points)>0.0001)points.classList.add('has-points');
  if(direction==='left')card.append(photo,text,numbers);else card.append(numbers,text,photo);
  return card;
}

function renderArchivedMatchups(app){
  const details=el('details','archive-panel');
  const summary=el('summary','archive-summary');summary.textContent='Open the complete 2025 matchup archive';details.appendChild(summary);
  const body=el('div','archive-body');
  const sel=el('div','weeksel'),board=el('div','');
  const weeks=Object.keys(L.weekly2025).map(Number).sort((a,b)=>a-b);
  weeks.forEach(w=>{const b=el('button',w===14?'on':'',w);b.type='button';
    b.onclick=()=>{[...sel.children].forEach(x=>{x.classList.remove('on');x.setAttribute('aria-pressed','false');});b.classList.add('on');b.setAttribute('aria-pressed','true');drawArchivedWeek(w,board);};
    b.setAttribute('aria-label',`Show archived 2025 Week ${w}`);b.setAttribute('aria-pressed',String(w===14));sel.appendChild(b);});
  body.appendChild(sel);body.appendChild(board);drawArchivedWeek(14,board);

  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>2025 Final Standings'));
  const tc=el('div','tablecard'),t=el('table','tbl');
  t.innerHTML='<thead><tr><th>#</th><th>Manager</th><th class="r">W-L</th><th class="r">Points For</th></tr></thead>';
  const tb=el('tbody');
  L.standings2025.forEach((s,i)=>tb.appendChild(el('tr','',
    `<td>${medalRank(i)}</td><td><span class="who-name">${s.name}</span> ${s.champ?'<span class="badge gold">🏆 Champ</span>':''}</td>
     <td class="r mono">${s.w}-${s.l}</td><td class="r mono">${s.pf.toFixed(1)}</td>`)));
  t.appendChild(tb);tc.appendChild(t);sec.appendChild(tc);body.appendChild(sec);
  details.appendChild(body);app.appendChild(details);return details;
}

function drawArchivedWeek(w,board){
  board.innerHTML='';
  const rows=L.weekly2025[w], names=L.names2025;
  const by={};rows.forEach(([r,m,p])=>{(by[m]=by[m]||[]).push([r,p]);});
  board.appendChild(el('h2','h',`<span class="bar"></span>2025 · Week ${w}`));
  Object.values(by).forEach(([[ra,pa],[rb,pb]])=>{
    const aw=pa>pb;
    const row=el('div','mw');
    row.innerHTML=
      `<div class="side ${aw?'w':'l'}"><span class="nm">${names[ra]}</span><span class="sc">${pa.toFixed(1)}</span></div>
       <span class="vs">VS</span>
       <div class="side right ${!aw?'w':'l'}"><span class="nm">${names[rb]}</span><span class="sc">${pb.toFixed(1)}</span></div>`;
    board.appendChild(row);
  });
}

/* ---------- STORY ---------- */
function renderStory(){
  const app=$('#app');
  app.appendChild(header('The Story of Farmhood Fantasy','The Story',
    'Seven Sleeper-era seasons (2019–2025) of dynasties, collapses, and the cruelest rule in fantasy: the best team rarely wins. Every storyline below is drawn from the verified record.'));

  const tl=el('section','section');
  tl.appendChild(el('h2','h','<span class="bar"></span>Season by Season'));
  L.stories.forEach((s,i)=>{
    const ct = titlesOf(s.champion);
    const ringTxt = ct>1 ? `${rings(ct)} (career)` : 'Champion';
    const card=el('article','storycard');
    card.innerHTML=
      `<div class="story-rail"><span class="story-year">${s.year}</span>
         <span class="story-dot"></span></div>
       <div class="story-body">
         <div class="story-meta">
           <span class="badge gold">🏆 ${s.champion}</span>
           <span class="badge muted">${s.teams} teams</span>
           ${s.tags.map(t=>`<span class="badge blue">${t}</span>`).join('')}
         </div>
         <h3 class="story-head">${s.headline}</h3>
         <p class="story-text">${s.body}</p>
       </div>`;
    tl.appendChild(card);
  });
  app.appendChild(tl);

  const sec=el('section','section');
  sec.appendChild(el('h2','sr-only','Recurring Storylines'));
  const g=el('div','grid g2');
  L.throughlines.forEach(t=>{
    g.appendChild(el('div','card',
      `<div style="font-size:26px;margin-bottom:8px">${t.icon}</div>
       <h3 style="font-size:17px;color:var(--gold);margin-bottom:6px">${t.title}</h3>
       <div class="meta" style="color:var(--muted);line-height:1.6">${t.text}</div>`));
  });
  sec.appendChild(g);app.appendChild(clarityDisclosure('Recurring Storylines','Themes that keep returning across Farmhood seasons',sec,{className:'story-themes-disclosure'}));

  if(L.oddities){
    const so=el('section','section');
    so.appendChild(el('h2','sr-only','All-Time Oddities'));
    const go=el('div','grid g2');
    L.oddities.forEach(o=>go.appendChild(el('div','card',
      `<div style="font-size:26px;margin-bottom:8px">${o.icon}</div>
       <h3 style="font-size:17px;color:var(--gold);margin-bottom:6px">${o.title}</h3>
       <div class="meta" style="color:var(--muted);line-height:1.6">${o.text}</div>`)));
    so.appendChild(go);app.appendChild(clarityDisclosure('All-Time Oddities','The strangest verified patterns in the record',so,{className:'story-oddities-disclosure'}));
  }
}

/* ---------- MANAGERS / PROFILES ---------- */
function avatarImg(name,size){
  size=size||44;const u=(L.avatars||{})[name]||'';const i=(name[0]||'?').toUpperCase();
  const fb=`<span class="av-fb" style="font-size:${Math.round(size*0.42)}px">${i}</span>`;
  return `<span class="av-wrap" style="width:${size}px;height:${size}px">${fb}`+
    (u?`<img class="av" src="${u}" alt="" loading="lazy" onerror="this.style.display='none'">`:'')+`</span>`;
}
function badgesFor(name){
  const m=L.managers.find(x=>x.name===name),A=L.allTime,out=[],t=titlesOf(name);
  if(name===L.commissioner) out.push(['⚖️','Commissioner']);
  if(t>=3) out.push(['👑','Dynasty']);
  if(t>0) out.push(['🏆',`${t}× Champion`]);
  const byWP=[...L.managers].sort((a,b)=>winPct(b)-winPct(a));
  const byPF=[...L.managers].sort((a,b)=>b.pf-a.pf);
  if(byWP[0].name===name) out.push(['🎖️','Best Win %']);
  if(byPF[0].name===name) out.push(['💰','Points King']);
  if(byWP[byWP.length-1].name===name) out.push(['🪑','Cellar Dweller']);
  if(A){
    if(A.luck[0].name===name) out.push(['🍀','Luckiest Ever']);
    if(A.luck[A.luck.length-1].name===name) out.push(['☠️','Unluckiest Ever']);
    if(motwLeaders(A).names.split(' & ').includes(name)) out.push(['🎯','Iron Manager']);
    if(A.highest_weeks[0].name===name) out.push(['📈','Highest Week Ever']);
    if(A.biggest_blowout.winner===name) out.push(['💥','Biggest Blowout']);
  }
  if(t===0 && winPct(m)>=0.5) out.push(['🥈','Bridesmaid']);
  return out;
}
function renderMoneyBoard(target){
  if(!L.winnings)return null;
  const rows=Object.entries(L.winnings).sort((a,b)=>b[1]-a[1]);
  const total=rows.reduce((sum,[,amount])=>sum+amount,0);
  const board=el('aside','money-board');
  board.id='money-board';board.setAttribute('aria-labelledby','money-board-title');

  const head=el('div','money-board-head');
  const title=el('h2','money-board-title','The Money Board');title.id='money-board-title';
  head.append(title,el('span','money-board-kicker','Recorded winnings · 4-season archive'));
  board.appendChild(head);

  const summary=el('div','money-board-summary');
  summary.innerHTML=`<strong>$${total.toLocaleString()}</strong><span>recorded across the league</span>`;
  board.appendChild(summary);

  const makeRow=([name,amount],index)=>{
    const item=el('li','money-board-item'+(index<3?' money-board-podium':''));
    const button=el('button','money-board-row');button.type='button';
    button.setAttribute('aria-label',`Rank ${index+1}: ${name}, $${amount.toLocaleString()} in recorded winnings. View profile.`);
    button.innerHTML=`
      <span class="money-board-rank" aria-hidden="true">${medalRank(index)}</span>
      ${avatarImg(name,index<3?34:28)}
      <span class="money-board-manager">
        <strong>${name}</strong>
        ${titlesOf(name)?`<span class="rings" aria-hidden="true">${rings(titlesOf(name))}</span>`:'<small>Chasing a first ring</small>'}
      </span>
      <span class="money-board-amount">$${amount.toLocaleString()}</span>`;
    button.addEventListener('click',()=>openProfile(name));
    item.appendChild(button);return item;
  };

  const leaders=el('ol','money-board-list money-board-leaders');
  leaders.setAttribute('aria-label','Top three recorded winnings');
  rows.slice(0,3).forEach((row,index)=>leaders.appendChild(makeRow(row,index)));
  board.appendChild(leaders);

  if(rows.length>3){
    const more=el('details','money-board-more');
    const toggle=el('summary','money-board-more-toggle');
    toggle.innerHTML=`<span>Full standings</span><strong>Ranks 4–${rows.length}</strong>`;
    more.appendChild(toggle);
    const rest=el('ol','money-board-list money-board-rest');rest.start=4;
    rest.setAttribute('aria-label',`Recorded winnings ranks 4 through ${rows.length}`);
    rows.slice(3).forEach((row,index)=>rest.appendChild(makeRow(row,index+3)));
    more.appendChild(rest);board.appendChild(more);
  }

  const footer=el('div','money-board-footer');
  footer.appendChild(el('p','','Historical winnings stay separate from current-season awards.'));
  const current=el('a','money-board-payout-link','Open 2026 Payouts →');current.href='payouts.html';
  footer.appendChild(current);board.appendChild(footer);
  if(target)target.appendChild(board);
  return board;
}
function renderManagers(){
  const app=$('#app');
  app.appendChild(header('The Managers','Managers','Meet the twelve owners behind Farmhood Fantasy. Choose a manager for their record, championships, rivalries, badges, and recorded winnings.'));

  const layout=el('div','managers-layout');
  const directory=el('section','manager-directory');directory.setAttribute('aria-labelledby','manager-directory-title');
  const directoryHead=el('div','manager-directory-head');
  const heading=el('h2','h','<span class="bar"></span>Manager Directory');heading.id='manager-directory-title';
  const jump=el('a','manager-money-jump','Jump to Money Board ↓');jump.href='#money-board';
  directoryHead.append(heading,jump);directory.appendChild(directoryHead);
  directory.appendChild(el('p','manager-directory-intro','Ordered by championships, then all-time wins. Select any manager to open their complete league profile.'));

  const ms=[...L.managers].sort((a,b)=>titlesOf(b.name)-titlesOf(a.name)||b.wins-a.wins);
  const grid=el('div','mgr-grid');
  ms.forEach(m=>{
    const card=el('button','mgr-card');card.type='button';
    const winnings=(L.winnings||{})[m.name],titles=titlesOf(m.name);
    card.innerHTML=`${avatarImg(m.name,68)}
      <div class="mgr-nm">${m.name}</div>
      <div class="mgr-rec">${m.wins}-${m.losses} · ${pct(winPct(m))}</div>
      ${m.name===L.commissioner?'<span class="commish-tag">⚖️ Commissioner</span>':''}
      <div class="rings">${rings(titles)||'<span class="mgr-no-rings">No rings yet</span>'}</div>
      ${winnings!=null?`<div class="mgr-win">$${winnings.toLocaleString()} recorded</div>`:''}`;
    card.setAttribute('aria-label',`View ${m.name}'s profile: ${m.wins} wins, ${m.losses} losses${titles?`, ${titles} championship${titles===1?'':'s'}`:', no championships yet'}${winnings!=null?`, $${winnings.toLocaleString()} in recorded winnings`:''}.`);
    card.addEventListener('click',()=>openProfile(m.name));grid.appendChild(card);
  });
  directory.appendChild(grid);
  directory.appendChild(el('div','note manager-directory-note','Profiles include each manager\'s full résumé and head-to-head rivalries. Avatars come from Sleeper.'));
  if(window.FarmhoodDesk)window.FarmhoodDesk.mountManagers(directory);
  layout.appendChild(directory);
  const moneyBoard=renderMoneyBoard();if(moneyBoard)layout.appendChild(moneyBoard);
  app.appendChild(layout);
}
function openProfile(name){
  const m=L.managers.find(x=>x.name===name),A=L.allTime;
  const win=(L.winnings||{})[name];
  const winTotal=Object.keys(L.winnings||{}).length;
  const winRank=win!=null?Object.values(L.winnings).filter(v=>v>win).length+1:null;
  const luck=A&&A.luck.find(x=>x.name===name);
  const motw=A&&A.motw_counts[name];
  const rivs=A?(A.rivalries||[]).filter(r=>r.a===name||r.b===name):[];
  const badges=badgesFor(name).map(([e,l])=>`<span class="pill-badge">${e} ${l}</span>`).join('');
  const rivRows=rivs.map(r=>{const opp=r.a===name?r.b:r.a,w=r.a===name?r.a_wins:r.b_wins,l=r.a===name?r.b_wins:r.a_wins;
    return `<tr><td>${avatarImg(opp,26)} <span class="who-name">${opp}</span></td>
      <td class="r mono ${w>l?'pos':w<l?'neg':''}">${w}–${l}</td></tr>`;}).join('');
  const previousFocus=document.activeElement;
  const dialog=document.createElement('dialog');dialog.className='manager-profile-dialog';
  const safeName=name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  const titleId=`manager-profile-title-${safeName}`,descriptionId=`manager-profile-description-${safeName}`;
  dialog.setAttribute('aria-labelledby',titleId);dialog.setAttribute('aria-describedby',descriptionId);dialog.setAttribute('aria-modal','true');
  const box=el('div','modal manager-profile-panel');
  box.innerHTML=
    `<button class="modal-x" type="button" aria-label="Close ${name}'s profile"><span aria-hidden="true">✕</span></button>
     <div class="prof-head">${avatarImg(name,86)}
       <div><h2 class="prof-nm" id="${titleId}">${name}</h2>
         <div class="rings" style="font-size:16px">${rings(titlesOf(name))}</div>
         <div class="meta" id="${descriptionId}">${titlesOf(name)?titleYearsOf(name).join(', ')+' champion':'Chasing a first ring'}</div></div></div>
     ${win!=null?`<div class="winnings">
       <div><span class="win-label">💰 Recorded Winnings</span><span class="win-cap">4-season archive</span></div>
       <div class="win-right"><span class="win-amt">$${win.toLocaleString()}</span><span class="win-rank">#${winRank} of ${winTotal}</span></div></div>`:''}
     <div class="prof-stats">
       <div><b>${m.wins}-${m.losses}</b><span>Record</span></div>
       <div><b>${pct(winPct(m))}</b><span>Win %</span></div>
       <div><b>${Math.round(m.pf).toLocaleString()}</b><span>Points</span></div>
       <div><b class="${luck&&luck.luck>0?'pos':luck&&luck.luck<0?'neg':''}">${luck?(luck.luck>0?'+':'')+luck.luck:'–'}</b><span>Luck</span></div>
       <div><b>${motw||'–'}</b><span>Wk Highs</span></div>
       <div><b>${(L.playoffAppearances||{})[name]!=null?L.playoffAppearances[name]+'/'+L.playoffSeasons:'–'}</b><span>Playoffs</span></div>
     </div>
     ${badges?`<div class="prof-badges">${badges}</div>`:''}
     ${rivs.length?`<div class="prof-sec">All-Time Rivalries</div><div class="tablecard"><table class="tbl"><tbody>${rivRows}</tbody></table></div>`:''}`;
  dialog.appendChild(box);
  if(window.FarmhoodDesk&&typeof window.FarmhoodDesk.fingerprintFor==='function'){
    const shape=window.FarmhoodDesk.fingerprintFor(name);
    if(shape){
      const section=el('div','prof-sec',`${shape.season||2025} season shape · final regular-season weeks`);
      const line=el('p','desk-fp-line');
      line.textContent=shape.summary;
      box.append(section,line);
    }
  }
  document.body.appendChild(dialog);

  const closeButton=box.querySelector('.modal-x');
  const previousOverflow=document.body.style.overflow;
  let cleaned=false;
  const finishClose=()=>{
    if(cleaned)return;cleaned=true;
    document.documentElement.classList.remove('manager-profile-open');
    document.body.style.overflow=previousOverflow;
    if(dialog.parentNode)dialog.parentNode.removeChild(dialog);
    if(previousFocus&&previousFocus.isConnected&&typeof previousFocus.focus==='function')previousFocus.focus();
  };
  const closeDialog=()=>{
    if(typeof dialog.close==='function'&&dialog.hasAttribute('open'))dialog.close();
    else{dialog.removeAttribute('open');finishClose();}
  };
  const focusable=()=>[...box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
  dialog.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();closeDialog();return;}
    if(event.key!=='Tab')return;
    const nodes=focusable();if(!nodes.length){event.preventDefault();box.focus();return;}
    const first=nodes[0],last=nodes[nodes.length-1],index=nodes.indexOf(document.activeElement);
    if(event.shiftKey&&index<=0){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&(index===-1||index===nodes.length-1)){event.preventDefault();first.focus();}
  });
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
  dialog.addEventListener('close',finishClose,{once:true});
  dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog();});
  closeButton.addEventListener('click',closeDialog);

  document.documentElement.classList.add('manager-profile-open');document.body.style.overflow='hidden';
  if(typeof dialog.showModal==='function'){
    try{dialog.showModal();}catch(_error){dialog.setAttribute('open','');}
  }else dialog.setAttribute('open','');
  if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(()=>closeButton.focus());else closeButton.focus();
}

/* ---------- DRAFT ---------- */
function renderDraftOrder(app){
  const d=L.draft2026; if(!d||!d.order) return;
  const sec=el('section','');
  sec.appendChild(el('h2','h',`<span class="bar"></span>${d.season} Draft Order <span class="badge ${d.status==='complete'?'gold':'blue'}" style="font-weight:600">${d.status==='complete'?'Draft complete':d.type+' · '+d.rounds+' rounds'}</span>`));
  const list=el('div','draft-order');
  d.order.forEach((n,i)=>{
    const row=el('div','do-row'+(i===0?' first':''));
    row.innerHTML=`<span class="do-pick">${i+1}</span>${avatarImg(n,32)}<span class="do-name">${n}</span>
      <span class="do-meta">1.${String(i+1).padStart(2,'0')}</span>`;
    list.appendChild(row);
  });
  sec.appendChild(list);
  let completed='';
  try{completed=d.completedAt?new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',year:'numeric'}).format(new Date(d.completedAt)):'';}catch(_err){}
  sec.appendChild(el('div','note',d.status==='complete'
    ? `All ${d.rounds*d.teams} picks are in${completed?' · completed '+completed:''}. The 2026 rosters now feed the live scoreboard and power rankings.`
    : `Snake format — the order reverses each round, so <b>${d.order[d.order.length-1]}</b> picks 1.${d.teams} and 2.01 back to back.`)).style.marginTop='14px';
  if(window.FarmhoodDesk)window.FarmhoodDesk.mountDraft(sec);
  app.appendChild(sec);
}
function renderDraft(){
  const app=$('#app');
  app.appendChild(header('The Draft','Draft','The 2026 draft is complete — plus every steal and bust in league history, ranked by season points against draft slot.'));
  renderDraftOrder(app);
  const E=L.extra;
  if(!E){app.appendChild(el('div','note','🔓 Run <b>scripts/extras.py</b> to pull draft data (picks + player scoring). This page lights up once it finishes.')).style.marginTop='8px';return;}
  const insights=el('div','draft-insights');
  const tbl=(title,rows,ptsColor)=>{
    const sec=el('section','section');
    sec.appendChild(el('h2','h',`<span class="bar"></span>${title}`));
    const tc=el('div','tablecard');let h='<table class="tbl"><thead><tr><th>Player</th><th>Drafted</th><th class="r">Season Pts</th><th>Manager</th><th class="r">Yr</th></tr></thead><tbody>';
    rows.forEach(p=>h+=`<tr><td class="who-name">${p.player}</td>
      <td class="mono" style="color:var(--muted)">R${p.round} · #${p.pick}</td>
      <td class="r mono" style="color:${ptsColor};font-weight:700">${p.pts.toFixed(1)}</td>
      <td>${avatarImg(p.by,24)} ${p.by}</td>
      <td class="r mono" style="color:var(--muted)">${p.season}</td></tr>`);
    tc.innerHTML=h+'</tbody></table>';sec.appendChild(tc);insights.appendChild(sec);
  };
  tbl('💎 Biggest Steals <span class="badge muted" style="font-weight:600">round 7+</span>', E.steals, 'var(--gold)');
  tbl('🪦 Biggest Busts <span class="badge muted" style="font-weight:600">rounds 1–2</span>', E.busts, 'var(--loss)');
  app.appendChild(clarityDisclosure('Historical Draft Insights','Biggest steals and early-round busts across the archive',insights,{className:'draft-insights-disclosure'}));
}

/* ---------- TRADES ---------- */
function renderTrades(){
  const app=$('#app');
  app.appendChild(header('Trade Tracker','Trades','Every deal in league history — the wheelers, the dealers, and the heists.'));
  const E=L.extra;
  if(!E){app.appendChild(el('div','note','🔓 Run <b>scripts/extras.py</b> to pull the trade history. This page lights up once it finishes.')).style.marginTop='8px';return;}
  const topTrader=Object.entries(E.trader_counts)[0]||['—',0];
  const bt=E.biggest_trade;
  const stats=el('div','stats');
  [['k gold',E.trades_total,'Total Trades'],
   ['k',topTrader[0],'Most Active ('+topTrader[1]+')'],
   ['k blue',bt?bt.assets:'–','Biggest Trade (assets)']
  ].forEach(([c,k,l])=>{const s=el('div','stat');s.appendChild(el('div',c,k));s.appendChild(el('div','l',l));stats.appendChild(s);});
  stats.style.gridTemplateColumns='repeat(3,1fr)';app.appendChild(stats);

  // recent trades
  const sec=el('section','section');
  sec.appendChild(el('h2','h','<span class="bar"></span>Recent Trades'));
  E.recent_trades.forEach(t=>{
    const card=el('div','trade-card');
    const sides=t.sides.map(s=>`<div class="trade-side">
        <div class="trade-mgr">${avatarImg(s.manager,26)} <b>${s.manager}</b> <span class="meta">got</span></div>
        <div class="trade-got">${s.got.length?s.got.map(g=>`<span class="asset">${g}</span>`).join(''):'<span class="meta">—</span>'}</div>
      </div>`).join('<div class="trade-swap">⇄</div>');
    card.innerHTML=`<div class="trade-hd"><span class="badge blue">${t.season} · Wk ${t.week}</span></div><div class="trade-body">${sides}</div>`;
    sec.appendChild(card);
  });
  app.appendChild(sec);

  // trader leaderboard
  const sec2=el('section','section');
  sec2.appendChild(el('h2','h','<span class="bar"></span>Most Active Traders'));
  const tc=el('div','tablecard');let h='<table class="tbl"><thead><tr><th>Manager</th><th class="r">Trades</th></tr></thead><tbody>';
  Object.entries(E.trader_counts).forEach(([n,c])=>h+=`<tr><td>${avatarImg(n,26)} <span class="who-name">${n}</span></td><td class="r"><div style="display:flex;align-items:center;gap:10px;justify-content:flex-end"><div class="bar-track" style="width:${Math.min(120,c*14)}px"><div class="bar-fill gold" style="width:100%"></div></div><b class="mono">${c}</b></div></td></tr>`);
  tc.innerHTML=h+'</tbody></table>';sec2.appendChild(tc);
  app.appendChild(clarityDisclosure('Trader Leaderboard','All-time activity totals by manager',sec2,{className:'trades-leaderboard-disclosure'}));
}

/* ---------- CHARTS (Chart.js, guarded so headless/no-CDN still renders) ---------- */
let chartDescriptionCount=0;
function describeChart(canvas,text){
  if(!canvas||!canvas.parentNode||!text)return;
  let description=canvas.parentNode.querySelector('.chart-data-summary');
  if(!description){description=el('p','sr-only chart-data-summary');description.id=`chart-data-summary-${++chartDescriptionCount}`;canvas.parentNode.appendChild(description);}
  description.textContent=text;canvas.setAttribute('aria-describedby',description.id);
}
function chartCanvas(app,title,height){
  const sec=el('section','section');
  sec.appendChild(el('h2','h',`<span class="bar"></span>${title}`));
  const wrap=el('div','chart-wrap');wrap.style.height=(height||340)+'px';
  const cv=document.createElement('canvas');cv.setAttribute('role','img');cv.setAttribute('aria-label',String(title).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()+' chart');wrap.appendChild(cv);
  sec.appendChild(wrap);app.appendChild(sec);
  return cv;
}
function drawBar(cv,labels,data,colors,horizontal){
  describeChart(cv,labels.map((label,index)=>`${label}: ${data[index]}`).join('. '));
  if(typeof Chart==='undefined'||!cv||!cv.getContext)return;
  new Chart(cv,{type:'bar',
    data:{labels,datasets:[{data,backgroundColor:colors,borderRadius:6,borderWidth:0,maxBarThickness:30}]},
    options:{indexAxis:horizontal?'y':'x',responsive:true,maintainAspectRatio:false,
      plugins:{legend:{display:false},tooltip:{backgroundColor:'#F8F5EB',borderColor:'rgba(23,59,39,.3)',borderWidth:1,titleColor:'#173B27',bodyColor:'#173B27',padding:10}},
      scales:{x:{grid:{color:'rgba(23,59,39,.12)'},ticks:{color:'#8A8064'}},
              y:{grid:{display:false},ticks:{color:'#173B27',font:{weight:'600'}}}}}});
}
function drawStacked(cv,labels,wins,losses){
  describeChart(cv,labels.map((label,index)=>`${label}: ${wins[index]} won, ${losses[index]} lost`).join('. '));
  if(typeof Chart==='undefined'||!cv||!cv.getContext)return;
  new Chart(cv,{type:'bar',
    data:{labels,datasets:[
      {label:'Won',data:wins,backgroundColor:'#B8912E',borderRadius:5,maxBarThickness:26,stack:'s'},
      {label:'Lost',data:losses,backgroundColor:'#A0432E',borderRadius:5,maxBarThickness:26,stack:'s'}]},
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,
      plugins:{legend:{display:true,labels:{color:'#173B27',boxWidth:12,padding:14,font:{size:11}}},
        tooltip:{backgroundColor:'#F8F5EB',borderColor:'rgba(23,59,39,.3)',borderWidth:1,titleColor:'#173B27',bodyColor:'#173B27',padding:10}},
      scales:{x:{stacked:true,grid:{color:'rgba(23,59,39,.12)'},ticks:{color:'#8A8064',precision:0}},
              y:{stacked:true,grid:{display:false},ticks:{color:'#173B27',font:{weight:'600'}}}}}});
}

/* ---------- CHAMPION ROSTER (Sleeper-style) ---------- */
function openRoster(year){
  const r=L.championRosters && L.championRosters[year]; if(!r) return;
  const rows=r.roster.map(p=>{const cls=['QB','RB','WR','TE','K','DEF'].includes(p.slot)?p.slot:'FLEX';
    return `<div class="rsl"><span class="rsl-slot ${cls}">${p.slot}</span>
      <span class="rsl-name">${p.name}</span>
      <span class="rsl-meta">${[p.pos,p.team].filter(Boolean).join(' · ')}</span></div>`;}).join('');
  const previousFocus=document.activeElement,dialog=document.createElement('dialog'),box=el('div','modal manager-profile-panel roster-profile-panel');
  dialog.className='manager-profile-dialog roster-profile-dialog';dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby',`roster-profile-${year}`);
  box.innerHTML=`<button class="modal-x" type="button" aria-label="Close ${year} championship roster"><span aria-hidden="true">✕</span></button>
    <div class="prof-head">${avatarImg(r.champion,74)}<div>
      <div class="yr">${year} CHAMPION 🏆</div>
      <h2 class="prof-nm" id="roster-profile-${year}">${r.champion}</h2>
      <div class="meta">Title-winning starting lineup</div></div></div>
    <div class="prof-sec">Starters</div>
    <div class="roster-list">${rows}</div>`;
  dialog.appendChild(box);document.body.appendChild(dialog);
  const closeButton=box.querySelector('.modal-x'),previousOverflow=document.body.style.overflow;
  const finish=()=>{document.documentElement.classList.remove('manager-profile-open');document.body.style.overflow=previousOverflow;if(dialog.parentNode)dialog.remove();if(previousFocus&&previousFocus.isConnected)previousFocus.focus();};
  const closeDialog=()=>{if(typeof dialog.close==='function'&&dialog.hasAttribute('open'))dialog.close();else{dialog.removeAttribute('open');finish();}};
  dialog.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();closeDialog();return;}if(event.key!=='Tab')return;
    const nodes=[...box.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')];if(!nodes.length)return;
    const first=nodes[0],last=nodes[nodes.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog();});dialog.addEventListener('close',finish,{once:true});dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog();});closeButton.addEventListener('click',closeDialog);
  document.documentElement.classList.add('manager-profile-open');document.body.style.overflow='hidden';if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');closeButton.focus();
}

/* ---------- CHAT ASSISTANT (client-side, no backend) ---------- */
const FF_ALIAS={akash:'akaaashh',akaaashh:'akaaashh',pat:'pgorny',pgorny:'pgorny',marty:'martinch94',martin:'martinch94',martinch94:'martinch94',martinch:'martinch94',vince:'vpitello34',vinny:'vpitello34',vpitello34:'vpitello34',vpitello:'vpitello34',sid:'sidjunlee',sidjunlee:'sidjunlee',jim:'jwislek_20',jwislek_20:'jwislek_20',jwislek:'jwislek_20',albert:'Blumbo',blumbo:'Blumbo',dom:'cuch',cuch:'cuch',sal:'turi70',turi70:'turi70',marco:'maco71',maco71:'maco71',ian:'Siccboi',siccboi:'Siccboi',sasha:'Archibaldo',archibaldo:'Archibaldo',yogi:'Yogi',joe:'Joe'};
function ffResolve(q){
  const hits=[];
  Object.keys(FF_ALIAS).forEach(a=>{const m=q.match(new RegExp('\\b'+a+'\\b'));if(m)hits.push([m.index,FF_ALIAS[a]]);});
  const out=[];hits.sort((a,b)=>a[0]-b[0]).forEach(([,n])=>{if(!out.includes(n))out.push(n);});
  return out;
}
function ffResume(name){
  const m=L.managers.find(x=>x.name===name), t=titlesOf(name);
  if(!m){ return t?`${name} is a Founders-era champion (${titleYearsOf(name).join(', ')}) — no longer in the league.`:`I don't have stats for ${name}.`; }
  const luck=L.allTime&&L.allTime.luck.find(x=>x.name===name), win=(L.winnings||{})[name];
  let s=`<b>${name}</b> — ${m.wins}-${m.losses} all-time (${(winPct(m)*100).toFixed(1)}%), ${Math.round(m.pf).toLocaleString()} pts, ${t} ring${t!==1?'s':''}`;
  s+= t?` (${titleYearsOf(name).join(', ')}).`:'.';
  if(win!=null) s+=` Winnings $${win.toLocaleString()}.`;
  if(luck) s+=` Luck ${luck.luck>0?'+':''}${luck.luck} wins vs expected.`;
  return s;
}
function ffH2H(a,b){
  const r=((L.allTime&&L.allTime.rivalries)||[]).find(x=>(x.a===a&&x.b===b)||(x.a===b&&x.b===a));
  if(!r) return `I don't have a tracked all-time head-to-head for ${a} and ${b} (needs the all-time data loaded).`;
  const aw=r.a===a?r.a_wins:r.b_wins, bw=r.a===a?r.b_wins:r.a_wins;
  return `<b>${a} vs ${b}</b>: ${aw}–${bw} all-time${aw===bw?' (dead even)':', '+(aw>bw?a:b)+' leads'} across ${r.games} meetings.`;
}
function ffHelp(pre){return (pre||'Try asking:')+' <span class="chat-eg">“who won 2021?”</span> <span class="chat-eg">“how many titles does Blumbo have?”</span> <span class="chat-eg">“Akash vs cuch”</span> <span class="chat-eg">“who won the most money?”</span> <span class="chat-eg">“biggest blowout ever”</span> <span class="chat-eg">“tell me about maco71”</span>';}
function ffAnswer(raw){
  const q=(raw||'').toLowerCase().trim();
  if(!q) return ffHelp();
  if(/\b(help|examples?|what can you|how do you work)\b/.test(q)) return ffHelp();
  if(/commissioner|commish|who runs|who.?s in charge/.test(q)) return `⚖️ <b>${L.commissioner}</b> is the league commissioner.`;
  if(/\bfinal|championship (game|appearance)|title game|runner.?up/.test(q)){
    const fa=L.finalsAppearances||[], nm=ffResolve(q);
    if(nm.length) return nm.map(n=>{const x=fa.find(f=>f.name===n);return x?`<b>${n}</b> has reached ${x.app} championship game${x.app!==1?'s':''} all-time (${x.won}-${x.lost}).`:`No finals data for ${n}.`;}).join('<br>');
    const top=[...fa].sort((a,b)=>b.app-a.app);
    return `🏆 Most title-game appearances: ${top.slice(0,3).map(x=>`<b>${x.name}</b> (${x.app}, ${x.won}-${x.lost})`).join(', ')}.`;
  }
  const A=L.allTime, years=(q.match(/\b(20\d{2})\b/g)||[]).map(Number).filter(y=>y>=2014&&y<=2025), names=ffResolve(q);
  const mgrsByPf=[...L.managers].sort((a,b)=>b.pf-a.pf), mgrsByW=[...L.managers].sort((a,b)=>b.wins-a.wins), mgrsByWp=[...L.managers].sort((a,b)=>winPct(b)-winPct(a));
  const tc=titleCounts(), champAll=championsAll();

  // head-to-head
  if(names.length>=2 && (/\b(vs|versus|against|head.?to.?head|h2h|beat|series)\b/.test(q) || names.length===2)) return ffH2H(names[0],names[1]);
  // champion of a year
  if(years.length && /(win|won|champ|winner|title|took|first)/.test(q))
    return years.map(y=>champAll[y]?`🏆 <b>${champAll[y]}</b> won the ${y} championship${(L.formerChampions||[]).includes(champAll[y])?' (Founders Era)':''}.`:`I don't have a champion on record for ${y}.`).join('<br>');
  if(years.length && /\bwho\b/.test(q))
    return years.map(y=>champAll[y]?`🏆 <b>${champAll[y]}</b> won ${y}.`:`No ${y} champion on record.`).join('<br>');
  // titles / rings for a name
  if(names.length && /(title|ring|champ|how many)/.test(q) && !/playoff|postseason|point|money|winning|earn|luck|rival|trade|steal|bust/.test(q))
    return names.map(n=>{const t=titlesOf(n);return t?`<b>${n}</b> has ${t} title${t>1?'s':''} — ${titleYearsOf(n).join(', ')}.`:`<b>${n}</b> has no championships yet.`;}).join('<br>');
  // winnings / money
  if(/\b(money|winning|winnings|earn|earnings|paid|cash|bankroll|\$|richest)\b/.test(q)){
    if(names.length) return names.map(n=>(L.winnings||{})[n]!=null?`<b>${n}</b> has won $${L.winnings[n].toLocaleString()} (4-season total).`:`No winnings on record for ${n}.`).join('<br>');
    const top=Object.entries(L.winnings||{}).sort((a,b)=>b[1]-a[1]);
    return `💰 Money leaders: ${top.slice(0,3).map(([n,v])=>`<b>${n}</b> $${v.toLocaleString()}`).join(', ')}. Total pot: $${top.reduce((s,x)=>s+x[1],0).toLocaleString()}.`;
  }
  // superlatives
  if(/\bmost (titles|rings|champ)/.test(q)){const n=Object.keys(tc).sort((a,b)=>tc[b]-tc[a])[0];return `👑 <b>${n}</b> has the most titles: ${tc[n]} (${titleYearsOf(n).join(', ')}).`;}
  if(/\bmost points|points leader|highest scoring|most pf\b/.test(q)){const m=mgrsByPf[0];return `<b>${m.name}</b> has the most points all-time: ${Math.round(m.pf).toLocaleString()}.`;}
  if(/\bmost wins|best record\b/.test(q)){const m=mgrsByW[0];return `<b>${m.name}</b> has the most wins: ${m.wins}-${m.losses}.`;}
  if(/\bbest win|highest win|win %|win percent/.test(q)){const m=mgrsByWp[0];return `<b>${m.name}</b> has the best win %: ${(winPct(m)*100).toFixed(1)}%${titlesOf(m.name)?'':' (and no title)'}.`;}
  if(A&&/\bhighest (week|score)|most in a week|single.?week high/.test(q)){const h=A.highest_weeks[0];return `📈 Highest week ever: <b>${h.name}</b> — ${h.pts.toFixed(1)} (${h.season}, Week ${h.week}).`;}
  if(A&&/\bblowout|biggest win|beatdown|destroyed\b/.test(q)){const b=A.biggest_blowout;return `💥 Biggest blowout ever: <b>${b.winner}</b> ${b.score} over ${b.loser} (${b.season}, +${b.margin}).`;}
  if(A&&/\bclos(e|est)|nail.?biter|narrow/.test(q)){const c=A.closest_game;return `🔪 Closest game ever: <b>${c.winner}</b> edged ${c.loser} by ${c.margin} (${c.season}).`;}
  if(A&&/luck/.test(q)){
    if(names.length){return names.map(n=>{const x=A.luck.find(y=>y.name===n);return x?`<b>${n}</b> luck: ${x.luck>0?'+':''}${x.luck} (won ${x.actual}, expected ${x.expected}).`:`No luck data for ${n}.`;}).join('<br>');}
    return `🍀 Luckiest ever: <b>${A.luck[0].name}</b> (+${A.luck[0].luck}). ☠️ Unluckiest: <b>${A.luck[A.luck.length-1].name}</b> (${A.luck[A.luck.length-1].luck}).`;
  }
  if(A&&/\brival/.test(q)){const r=(A.rivalries||[])[0];return r?`⚔️ Biggest rivalry: <b>${r.a} vs ${r.b}</b> — ${r.games} meetings (${r.a_wins}-${r.b_wins}).`:`No rivalry data loaded.`;}
  // draft / trades (need data_extra)
  if(/draft order|draft position|draft slot|draft pick|when.*\bpick\b|what pick|who picks|first pick/.test(q)){
    const d=L.draft2026; if(!d) return 'No draft order is set yet.';
    const nm=ffResolve(q);
    if(nm.length) return nm.map(n=>{const i=d.order.indexOf(n);
      return i>=0?`<b>${n}</b> has pick #${i+1} (1.${String(i+1).padStart(2,'0')}) in the ${d.season} ${d.type.toLowerCase()} draft.`:`${n} isn't in the ${d.season} draft order.`;}).join('<br>');
    return `<b>${d.season} draft order:</b> `+d.order.map((n,i)=>`${i+1}. ${n}`).join(' · ');
  }
  if(/\bsteal/.test(q)){if(!L.extra)return 'Draft data isn\'t loaded yet — run extras.py, or open the Draft page.';const s=L.extra.steals[0];return `💎 Biggest draft steal: <b>${s.player}</b> (R${s.round}, #${s.pick}) scored ${s.pts.toFixed(1)} for ${s.by} in ${s.season}.`;}
  if(/\bbust/.test(q)){if(!L.extra)return 'Draft data isn\'t loaded yet — run extras.py.';const b=L.extra.busts[0];return `🪦 Biggest bust: <b>${b.player}</b> (R${b.round}, #${b.pick}) scored just ${b.pts.toFixed(1)} for ${b.by} in ${b.season}.`;}
  if(/\btrade|deal|active trader\b/.test(q)){if(!L.extra)return 'Trade data isn\'t loaded yet — run extras.py, or open the Trades page.';const t=Object.entries(L.extra.trader_counts)[0];return `🤝 ${L.extra.trades_total} trades all-time. Most active: <b>${t[0]}</b> (${t[1]}).`;}
  if(/playoff|postseason/.test(q)){
    if(names.length) return names.map(n=>{const p=(L.playoffAppearances||{})[n];return p!=null?`<b>${n}</b> has made the playoffs ${p} time${p!==1?'s':''} in ${L.playoffSeasons} seasons (2019–25).`:`No playoff data for ${n}.`;}).join('<br>');
    const top=Object.entries(L.playoffAppearances||{}).sort((a,b)=>b[1]-a[1]);
    return `🏟️ Most playoff appearances: ${top.slice(0,3).map(([n,v])=>`<b>${n}</b> (${v})`).join(', ')} of ${L.playoffSeasons} seasons.`;
  }
  // standings / last place
  if(years.includes(2025) && /\b(standing|finish|last|place|record|toilet|worst)\b/.test(q)){
    if(/last|toilet|worst/.test(q)){const s=L.standings2025[L.standings2025.length-1];return `In 2025, <b>${s.name}</b> finished last at ${s.w}-${s.l}.`;}
    return '2025 final: '+L.standings2025.slice(0,3).map(s=>`${s.rank}. ${s.name} (${s.w}-${s.l})`).join(', ')+'… (full table on the Matchups page).';
  }
  // list champions
  if(/\bchampions|title history|all winners|list.*win/.test(q))
    return 'Champions: '+Object.keys(champAll).sort().map(y=>`${y} ${champAll[y]}`).join(' · ');
  // single manager résumé
  if(names.length===1) return ffResume(names[0]);
  return ffHelp("I didn't catch that.");
}
function mountChat(){
  if(typeof document.addEventListener!=='function' || !document.body) return;
  const fab=document.createElement('button');fab.className='chat-fab';fab.innerHTML='💬';fab.setAttribute('aria-label','Ask the league bot');
  const panel=document.createElement('div');panel.className='chat-panel';
  panel.innerHTML=`<div class="chat-head"><img src="assets/logo.jpg" alt="" style="width:24px;height:24px;border-radius:50%"><b>Farmwood Bot</b><span class="chat-sub">ask about the league</span><button class="chat-close" aria-label="Close">✕</button></div>
    <div class="chat-msgs"></div>
    <form class="chat-form"><input class="chat-in" placeholder="Ask about a season, manager, record…" autocomplete="off"><button class="chat-send">➤</button></form>`;
  document.body.appendChild(fab);document.body.appendChild(panel);
  const msgs=panel.querySelector('.chat-msgs'), form=panel.querySelector('.chat-form'), input=panel.querySelector('.chat-in');
  const add=(html,who)=>{const d=document.createElement('div');d.className='chat-msg '+who;d.innerHTML=html;msgs.appendChild(d);msgs.scrollTop=msgs.scrollHeight;};
  add('👋 I\'m the Farmwood bot. '+ffHelp(),'bot');
  const ask=t=>{if(!t.trim())return;add(t.replace(/</g,'&lt;'),'user');setTimeout(()=>add(ffAnswer(t),'bot'),120);};
  const toggle=o=>{panel.classList.toggle('open',o);if(o)setTimeout(()=>input.focus(),50);};
  fab.addEventListener('click',()=>toggle(!panel.classList.contains('open')));
  panel.querySelector('.chat-close').addEventListener('click',()=>toggle(false));
  form.addEventListener('submit',e=>{e.preventDefault();const v=input.value;input.value='';ask(v);});
  msgs.addEventListener('click',e=>{if(e.target.classList.contains('chat-eg')){ask(e.target.textContent.replace(/[“”]/g,''));}});
}

function header(title,eyebrow,sub){
  const s=el('header','page-intro');
  s.innerHTML=`<div class="eyebrow">${eyebrow}</div><h1 class="title">${title}</h1><p class="sub">${sub}</p>`;
  return s;
}
