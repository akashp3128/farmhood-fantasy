/* The Farmhood Press — published editorial content + live lineup intelligence. */
(function(){
  'use strict';

  const app=document.getElementById('app');
  if(!app)return;

  const pressState={
    index:null,
    healthRecord:null,
    healthMount:null,
    archiveSelection:false,
    indexLoaded:false,
    selectionKey:'',
    activeTab:'preview',
    activeArticle:null,
    articleCache:new Map(),
    articleVerification:{},
    verificationBusy:new Set(),
    panel:null,
    tabs:new Map(),
    watchMount:null,
    watch:null,
    watchSnapshot:null,
    postseasonFinal:null,
    watchPlayers:null,
    watchError:'',
    watchBusy:false,
    watchFocusKey:'',
    watchTimer:null,
    articleRequest:0
  };

  function make(tag,className,text){
    const element=document.createElement(tag);
    if(className)element.className=className;
    if(text!==undefined&&text!==null)element.textContent=String(text);
    return element;
  }

  function clean(value,fallback){
    if(value===undefined||value===null)return fallback||'';
    if(typeof value==='string'||typeof value==='number')return String(value).trim()||(fallback||'');
    return fallback||'';
  }

  function first(){
    for(let index=0;index<arguments.length;index++){
      const value=clean(arguments[index],'');
      if(value)return value;
    }
    return '';
  }

  function list(value){return Array.isArray(value)?value.filter(item=>item!==undefined&&item!==null):[];}
  function finite(value){return value!==null&&value!==''&&Number.isFinite(Number(value))?Number(value):null;}
  function number(value,fallback){const parsed=finite(value);return parsed===null?(fallback===undefined?null:fallback):parsed;}
  function points(value){const parsed=finite(value);return parsed===null?'—':parsed.toFixed(1);}

  function probability(value){
    let parsed=finite(value);
    if(parsed===null)return '—';
    if(Math.abs(parsed)<=1)parsed*=100;
    return Math.max(0,Math.min(100,parsed)).toFixed(parsed%1?1:0)+'%';
  }

  function dateLabel(value,withTime){
    if(!value)return '';
    const raw=clean(value,'');
    const numeric=/^\d{10,13}$/.test(raw)?Number(raw):null;
    const parsed=new Date(numeric===null?value:(raw.length===10?numeric*1000:numeric));
    if(Number.isNaN(parsed.getTime()))return clean(value,'');
    try{
      const options=withTime
        ?{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}
        :{month:'long',day:'numeric',year:'numeric'};
      return new Intl.DateTimeFormat(undefined,options).format(parsed);
    }catch(_error){return clean(value,'');}
  }

  function transactionDateLabel(value,timezone){
    const parsed=new Date(value);
    if(Number.isNaN(parsed.getTime()))return clean(value,'');
    try{
      return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:timezone||'America/Chicago',timeZoneName:'short'}).format(parsed);
    }catch(_error){return dateLabel(value,true);}
  }

  function sentence(value){
    if(typeof value==='string'||typeof value==='number')return clean(value,'');
    if(!value||typeof value!=='object')return '';
    const player=first(value.playerName,value.player,value.name,value.starterName,value.starter);
    const status=first(value.status,value.injury,value.designation);
    const replacement=first(value.benchName,value.replacementName,value.bench,value.replacement,value.pivot);
    const gain=finite(value.projectionGain!==undefined?value.projectionGain:value.projectionDelta!==undefined?value.projectionDelta:value.delta);
    if(replacement){
      const swap=player?player+' → '+replacement:replacement;
      return swap+(gain!==null?' ('+(gain>=0?'+':'')+gain.toFixed(1)+' projected)':'');
    }
    return [player,status].filter(Boolean).join(' — ')||first(value.message,value.label,value.text);
  }

  function joinSentences(value){
    if(Array.isArray(value))return value.map(sentence).filter(Boolean).join(' · ');
    return sentence(value);
  }

  function addNavLink(){
    const links=document.querySelector('.nav-links');
    if(!links||links.querySelector('a[href="press.html"], [data-press-link]'))return;
    const anchor=make('a','link active','Press');
    anchor.href='press.html';
    anchor.dataset.pressLink='true';
    links.appendChild(anchor);
  }

  function buildShell(){
    if(typeof window.mountChrome==='function')window.mountChrome('press');
    addNavLink();
    app.replaceChildren();

    const masthead=make('header','press-masthead');
    const strip=make('div','press-kicker-row');
    strip.append(
      make('span','',"Farmhood's independent fantasy paper"),
      make('span','','Est. 2026'),
      make('span','',new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric'}).format(new Date()))
    );
    masthead.append(strip,make('div','press-name','The Farmhood Press'),make('p','press-tagline','Predictions, transactions, receipts and the stories shaping the season.'));
    app.appendChild(masthead);

    const tabs=make('div','press-tabs');
    tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','Farmhood Press editions');
    [
      ['preview','Preview'],
      ['waivers','Waivers'],
      ['live','Live Desk'],
      ['recap','Recap'],
      ['archive','Archive']
    ].forEach(([key,label])=>{
      const button=make('button','press-tab',label);
      button.type='button';button.id='press-tab-'+key;button.dataset.tab=key;
      button.setAttribute('role','tab');button.setAttribute('aria-controls','press-panel');
      button.setAttribute('aria-selected','false');button.tabIndex=-1;
      button.addEventListener('click',()=>selectTab(key,true));
      button.addEventListener('keydown',event=>moveTabFocus(event,key));
      pressState.tabs.set(key,button);tabs.appendChild(button);
    });
    app.appendChild(tabs);
    const health=make('section','press-publication-health');
    health.setAttribute('aria-label','Publication status');
    health.setAttribute('aria-live','polite');
    app.appendChild(health);pressState.healthMount=health;
    const panel=make('section','press-panel');
    panel.id='press-panel';panel.setAttribute('role','tabpanel');panel.tabIndex=-1;
    app.appendChild(panel);pressState.panel=panel;
    updateTabState();
  }

  function moveTabFocus(event,key){
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const keys=[...pressState.tabs.keys()],current=keys.indexOf(key);
    let next=current;
    if(event.key==='ArrowLeft')next=(current-1+keys.length)%keys.length;
    if(event.key==='ArrowRight')next=(current+1)%keys.length;
    if(event.key==='Home')next=0;
    if(event.key==='End')next=keys.length-1;
    pressState.tabs.get(keys[next]).focus();
  }

  function updateTabState(){
    pressState.tabs.forEach((button,key)=>{
      const selected=key===pressState.activeTab;
      button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
    });
    if(pressState.panel)pressState.panel.setAttribute('aria-labelledby','press-tab-'+pressState.activeTab);
  }

  function indexArticles(){
    const rows=pressState.index&&Array.isArray(pressState.index.articles)?pressState.index.articles:[];
    return rows.filter(row=>row&&typeof row==='object'&&clean(row.status,'published').toLowerCase()!=='draft');
  }

  function forecastMode(article){
    return first(article&&article.forecastContext&&article.forecastContext.mode).toLowerCase().replace(/[-\s]+/g,'_');
  }

  function isResultsOnly(article){
    return forecastMode(article)==='results_only'||first(article&&article.source&&article.source.predictionKind).toLowerCase()==='results_only';
  }

  function isLateOutlook(article){
    if(isResultsOnly(article))return false;
    const mode=forecastMode(article);
    const type=first(article&&article.type,article&&article.edition).toLowerCase().replace(/[-\s]+/g,'_');
    return mode==='late_outlook'||type==='week_late_preview';
  }

  function editionLabel(article,fallback){
    return isResultsOnly(article)?'Results-only Recap':isLateOutlook(article)?'Weekend Outlook':fallback;
  }

  function kindOf(article){
    if(isResultsOnly(article))return 'recap';
    if(isLateOutlook(article))return 'preview';
    const value=first(article&&article.type,article&&article.edition,article&&article.label).toLowerCase();
    if(value.includes('waiver'))return 'waivers';
    if(value.includes('recap')||value.includes('postgame'))return 'recap';
    if(value.includes('live'))return 'live';
    if(value.includes('preview')||value.includes('pregame'))return 'preview';
    return 'feature';
  }

  function articleId(article){return first(article&&article.articleId,article&&article.id,article&&article.slug);}

  function matchingMeta(type){
    const state=publicationHealth();
    return state&&state.editions[type]&&state.editions[type].article||null;
  }

  function publicationHealth(){
    const model=window.FarmhoodPublicationHealth;
    if(!model)return null;
    const base=pressState.watchSnapshot;
    const settlement=verifiedFinalSettlement(base,pressState.postseasonFinal);
    const snapshot=settlement?{...base,settlementProof:settlement}:base;
    const format=snapshot&&window.FarmhoodPostseasonModel&&window.FarmhoodPostseasonModel.format(snapshot);
    return model.evaluate({snapshot,index:pressState.index,status:pressState.healthRecord,format,verifiedArticles:pressState.articleVerification});
  }

  function verifiedFinalSettlement(snapshot,candidate){
    const model=window.FarmhoodPostseasonModel;
    if(!snapshot||!candidate||!candidate.proof||!model||typeof model.context!=='function')return null;
    try{
      const format=model.format(snapshot),marker=snapshot.lastScoredWeek;
      if(!format.supported||typeof marker!=='number'||!Number.isInteger(marker)||marker<=snapshot.regularSeasonWeeks)return null;
      const week=Math.min(marker,format.endWeek),verified=model.context(candidate.proof);
      return verified.eligible&&verified.phase.key==='final'&&verified.settlementProof.weekFinal===true&&verified.week===week&&verified.season===snapshot.season&&String(verified.leagueId)===String(snapshot.leagueId)
        ?{week,weekFinal:true}:null;
    }catch(_error){return null;}
  }

  function statusLabel(value){return ({published:'Published',pending:'Pending',overdue:'Overdue',blocked:'Blocked',skipped:'Not scheduled',data_unavailable:'Checking data'})[value]||'Checking data';}

  function publicationTime(value){
    try{return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));}catch(_error){return '';}
  }

  function renderPublicationHealth(){
    if(!pressState.healthMount)return;
    const state=publicationHealth();pressState.healthMount.replaceChildren();
    ['preview','waivers','recap'].forEach(key=>{
      const result=state&&state.editions[key],card=make('div','press-health-card press-health-'+(result&&result.status||'data_unavailable'));
      card.append(make('strong','',key==='preview'?'Weekend Outlook':key==='waivers'?'Waiver Wire':'Recap'),make('span','press-health-status',statusLabel(result&&result.status)+(result&&result.week?' · Week '+result.week:'')));
      if(result&&result.dueAt&&['pending','overdue'].includes(result.status))card.appendChild(make('span','press-health-note',(result.status==='overdue'?'Final retry: ':'Scheduled: ')+publicationTime(result.status==='overdue'?result.finalRetryAt:result.dueAt)));
      if(result&&['blocked','skipped'].includes(result.status))card.appendChild(make('span','press-health-note',result.message));
      if(result&&result.stale)card.appendChild(make('span','press-health-note','Last verified league week; the current week is unconfirmed'));
      if(result&&result.deployment==='failed')card.appendChild(make('span','press-health-note','Latest deployment needs attention'));
      pressState.healthMount.appendChild(card);
    });
  }

  function renderExpectedEdition(){
    const key=pressState.activeTab,state=publicationHealth(),result=state&&state.editions[key];
    const title=(key==='recap'?'Recap':key==='waivers'?'Waiver Wire':'Weekend Outlook')+' — '+statusLabel(result&&result.status);
    renderEmptyEdition(title,result?result.message:'Checking the current league week. Older editions remain in the Archive.');
    const older=indexArticles().filter(row=>kindOf(row)===key).sort((a,b)=>new Date(b.publishedAt||0)-new Date(a.publishedAt||0))[0];
    if(older){
      const link=make('button','press-older-link','Read older '+(key==='waivers'?'Waiver Wire':key==='recap'?'Recap':'forecast')+' · Week '+older.week);
      link.type='button';link.addEventListener('click',()=>{pressState.archiveSelection=true;loadArticle(older);});pressState.panel.appendChild(link);
    }
    if(key!=='waivers')appendStandaloneWatch();
  }

  async function refreshCurrentEdition(){
    renderPublicationHealth();
    if(!pressState.indexLoaded||pressState.archiveSelection||!['preview','waivers','recap'].includes(pressState.activeTab))return;
    const meta=matchingMeta(pressState.activeTab),key=pressState.activeTab+':'+(meta?articleId(meta):'missing');
    if(key===pressState.selectionKey){if(!meta)renderExpectedEdition();await verifyOtherEditions();return;}
    pressState.selectionKey=key;
    if(meta)await loadArticle(meta);else{pressState.articleRequest++;pressState.activeArticle=null;renderExpectedEdition();}
    await verifyOtherEditions();
  }

  async function verifyOtherEditions(){
    const state=publicationHealth();if(!state)return;
    // Current immutable article files are checked once, not polled. The health
    // strip never treats an index row or a recovery draft as a verified story.
    await Promise.all(Object.values(state.editions).map(async result=>{
      const meta=result.article,id=articleId(meta);
      if(!meta||result.key===pressState.activeTab||pressState.articleVerification[id]||pressState.verificationBusy.has(id))return;
      pressState.verificationBusy.add(id);
      try{
        const url=safeArticleUrl(meta.path);if(!url)throw new Error('Invalid publication path.');
        const article=await fetchJSON(url.href);
        if(!window.FarmhoodPublicationHealth.validateArticle(article,meta))throw new Error('Article identity mismatch.');
        pressState.articleVerification[id]=article;pressState.articleCache.set(id,article);
      }catch(_error){pressState.articleVerification[id]='failed';}
      finally{pressState.verificationBusy.delete(id);}
    }));
    renderPublicationHealth();
  }

  function featuredMeta(){
    const rows=indexArticles();
    if(!rows.length)return null;
    const wanted=first(pressState.index&&pressState.index.featuredArticleId,pressState.index&&pressState.index.featured);
    return rows.find(row=>articleId(row)===wanted)||rows[0];
  }

  function safeArticleUrl(path){
    const raw=clean(path,'');
    if(!raw)return null;
    try{
      const base=new URL('../content/articles/',new URL('assets/press.js',window.location.href));
      const target=new URL(raw,window.location.href);
      if(target.origin!==base.origin||!target.href.startsWith(base.href))return null;
      return target;
    }catch(_error){return null;}
  }

  async function fetchJSON(url){
    const response=await window.fetch(url,{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error('Published edition unavailable ('+response.status+').');
    return response.json();
  }

  async function loadIndex(){
    try{
      const loaded=await Promise.all([fetchJSON('content/articles/index.json'),fetchJSON('content/press/status.json').catch(()=>null)]);
      pressState.index=loaded[0];pressState.healthRecord=loaded[1];pressState.indexLoaded=true;
      const featured=featuredMeta();
      if(!featured){await refreshCurrentEdition();return;}
      const featuredKind=kindOf(featured);
      pressState.activeTab=['preview','recap','waivers'].includes(featuredKind)?featuredKind:'preview';
      updateTabState();
      await refreshCurrentEdition();
    }catch(error){
      renderEmptyEdition('The newsroom is between editions','The published archive could not be opened. Lineup Watch will keep reporting below.');
      appendStandaloneWatch();
    }
  }

  async function loadArticle(meta){
    const request=++pressState.articleRequest;
    const id=articleId(meta)||clean(meta&&meta.path,'');
    if(id&&pressState.articleCache.has(id)){
      pressState.activeArticle=pressState.articleCache.get(id);renderCurrent();renderPublicationHealth();return;
    }
    const url=safeArticleUrl(meta&&meta.path);
    if(!url){if(id)pressState.articleVerification[id]='failed';renderPublicationHealth();renderEmptyEdition('Edition unavailable','This story does not have a valid published file.');appendStandaloneWatch();return;}
    renderLoading('Loading the latest edition…');
    try{
      const article=await fetchJSON(url.href);
      if(request!==pressState.articleRequest)return;
      if(!article||typeof article!=='object'||!window.FarmhoodPublicationHealth||!window.FarmhoodPublicationHealth.validateArticle(article,meta))throw new Error('Article identity does not match the published index.');
      if(id)pressState.articleCache.set(id,article);
      if(id)pressState.articleVerification[id]=article;
      pressState.activeArticle=article;renderCurrent();renderPublicationHealth();
    }catch(_error){
      if(request!==pressState.articleRequest)return;
      if(id)pressState.articleVerification[id]='failed';renderPublicationHealth();
      renderEmptyEdition('Edition unavailable','The story file could not be verified against the published index. No older story has been substituted.');
      appendStandaloneWatch();
    }
  }

  function renderLoading(label){
    pressState.watchMount=null;pressState.panel.replaceChildren();
    const box=make('div','press-empty');box.setAttribute('role','status');
    box.append(make('h1','','Newsroom desk'),make('p','',label));pressState.panel.appendChild(box);
  }

  function renderEmptyEdition(title,description){
    pressState.watchMount=null;pressState.panel.replaceChildren();
    const box=make('div','press-empty');
    box.append(make('h1','',title),make('p','',description));pressState.panel.appendChild(box);
  }

  async function selectTab(key,focusPanel){
    pressState.archiveSelection=false;pressState.selectionKey='';pressState.activeTab=key;updateTabState();
    if(key==='live'){renderLiveDesk();}
    else if(key==='archive'){renderArchive();}
    else{
      await refreshCurrentEdition();
    }
    if(focusPanel){
      const selected=pressState.tabs.get(key);if(selected)selected.focus({preventScroll:true});
    }
  }

  function renderCurrent(){
    if(pressState.activeTab==='live'){renderLiveDesk();return;}
    if(pressState.activeTab==='archive'){renderArchive();return;}
    if(!pressState.activeArticle){renderEmptyEdition('Edition pending','The newsroom is preparing the next story.');appendStandaloneWatch();return;}
    renderArticle(pressState.activeArticle);
  }

  function normalizedArticle(article){
    const lead=article&&article.lead;
    const leadObject=lead&&typeof lead==='object'&&!Array.isArray(lead)?lead:{};
    const meta=indexArticles().find(item=>articleId(item)===articleId(article))||{};
    const leadParagraphs=Array.isArray(lead)?lead:list(leadObject.body||article.body||article.paragraphs);
    const resultsOnly=isResultsOnly(article)||isResultsOnly(meta);
    const late=!resultsOnly&&(isLateOutlook(article)||isLateOutlook(meta));
    const context=article&&article.forecastContext&&typeof article.forecastContext==='object'?article.forecastContext:meta.forecastContext||{};
    const noOriginalReceipt=resultsOnly||context.receiptEligible===false||forecastMode({forecastContext:context})==='late_outlook_baseline';
    const waiverRecap=kindOf(article)==='waivers';
    return {
      raw:article,
      title:first(article.title,leadObject.headline,meta.title,'Untitled edition'),
      dek:first(article.dek,article.deck,leadObject.deck,meta.dek,meta.deck),
      edition:resultsOnly?'Results-only Recap':late?'Weekend Outlook':first(article.edition,article.label,meta.edition,kindOf(article)==='recap'?'Postgame Edition':'Pregame Edition'),
      lateOutlook:late,
      resultsOnly,
      noOriginalReceipt,
      waiverRecap,
      forecastContext:context,
      status:first(article.status,meta.status,'Published'),
      season:number(article.season,number(meta.season,2026)),
      week:number(article.week,number(meta.week,null)),
      byline:first(article.byline,'Farmhood Intelligence Desk'),
      publishedAt:first(article.publishedAt,meta.publishedAt),
      updatedAt:first(article.updatedAt),
      dataAsOf:first(article.dataAsOf,article.factsAsOf,article.source&&article.source.dataAsOf,meta.dataAsOf),
      sourceId:first(article.source&&article.source.snapshotId,article.sourceSnapshotId,article.factCheck&&article.factCheck.snapshotId),
      leadParagraphs:leadParagraphs.map(value=>sentence(value)||first(value&&value.text)).filter(Boolean),
      pullQuote:first(leadObject.pullQuote,article.pullQuote),
      keyStat:first(leadObject.keyStat&&leadObject.keyStat.value,leadObject.keyStat,article.keyStat&&article.keyStat.value,article.keyStat),
      keyStatLabel:first(leadObject.keyStat&&leadObject.keyStat.label,article.keyStat&&article.keyStat.label,'Number to know'),
      keyStatNote:first(leadObject.keyStat&&leadObject.keyStat.note,article.keyStat&&article.keyStat.note),
      matchups:list(article.matchups),
      storylines:list(article.storylines),
      transactions:list(article.transactions),
      managerSummaries:list(article.managerSummaries),
      transactionSummary:article.transactionSummary&&typeof article.transactionSummary==='object'?article.transactionSummary:{},
      transactionContext:article.transactionContext&&typeof article.transactionContext==='object'?article.transactionContext:{},
      receipts:article.receipts||article.accuracy||null,
      awards:list(article.awards),
      factCheck:article.factCheck||null
    };
  }

  function renderArticle(article){
    const data=normalizedArticle(article);pressState.watchMount=null;pressState.panel.replaceChildren();
    if(pressState.archiveSelection){const notice=make('aside','press-archive-notice','Archived edition · '+data.season+' · Week '+data.week+' — this is not a new current-week publication.');notice.setAttribute('role','note');pressState.panel.appendChild(notice);}
    else if(publicationHealth()&&publicationHealth().stale){const notice=make('aside','press-archive-notice','The league check is stale. This is the last verified Week '+data.week+' edition; the current week is unconfirmed.');notice.setAttribute('role','note');pressState.panel.appendChild(notice);}
    const edition=make('div','press-edition-bar');
    const left=make('span','edition-status',[data.edition,data.season,data.week!==null?'Week '+data.week:''].filter(Boolean).join(' · '));
    const right=make('span','edition-date',[data.status,dateLabel(data.publishedAt,false)].filter(Boolean).join(' · '));
    edition.append(left,right);pressState.panel.appendChild(edition);

    const grid=make('article','press-lead-grid');
    const lead=make('div','press-lead');lead.appendChild(make('span','press-overline',data.edition));
    lead.appendChild(make('h1','press-headline',data.title));
    if(data.dek)lead.appendChild(make('p','press-dek',data.dek));
    const byline=make('div','press-byline');
    byline.append(make('span','','By'),make('b','',data.byline));
    if(data.updatedAt||data.publishedAt)byline.append(make('span','',data.waiverRecap?transactionDateLabel(data.updatedAt||data.publishedAt,first(data.transactionContext&&data.transactionContext.timezone,'America/Chicago')):dateLabel(data.updatedAt||data.publishedAt,true)));
    lead.appendChild(byline);
    const copy=make('div','press-copy');
    if(data.leadParagraphs.length)data.leadParagraphs.forEach(paragraph=>copy.appendChild(make('p','',paragraph)));
    else copy.appendChild(make('p','','The newsroom brief for this edition is being finalized. The verified matchup desk appears below.'));
    lead.appendChild(copy);grid.appendChild(lead);
    const aside=make('aside','press-lead-aside');
    if(data.pullQuote)aside.appendChild(make('blockquote','press-pullquote',data.pullQuote));
    if(data.keyStat){
      const stat=make('div','press-key-stat');
      stat.append(make('span','press-key-stat-label',data.keyStatLabel),make('strong','',data.keyStat));
      if(data.keyStatNote)stat.appendChild(make('span','',data.keyStatNote));
      aside.appendChild(stat);
    }
    if(!aside.childNodes.length){
      aside.appendChild(make('blockquote','press-pullquote',data.dek||(data.resultsOnly?'Final results on the record. No published forecast to grade.':'Every prediction stays on the record. Every lineup change gets a timestamp.')));
    }
    grid.appendChild(aside);pressState.panel.appendChild(grid);

    if(data.waiverRecap){
      renderWaiverDesk(data,pressState.panel);
      renderWaiverStorylines(data,pressState.panel);
      renderSource(data,pressState.panel);
      return;
    }

    if(data.resultsOnly)renderResultsOnlyNotice(data,pressState.panel);
    else if(data.lateOutlook)renderLateOutlookNotice(data,pressState.panel);

    const baseline=article.lineupSnapshot||(article.source&&article.source.lineupSnapshot)||null;
    if(baseline&&pressState.watchSnapshot&&pressState.watchPlayers&&window.FarmhoodLive&&typeof window.FarmhoodLive.lineupWatch==='function'){
      pressState.watch=window.FarmhoodLive.lineupWatch(pressState.watchSnapshot,pressState.watchPlayers,baseline);
    }
    const watch=make('section','press-watch press-watch-compact');pressState.panel.appendChild(watch);pressState.watchMount=watch;renderLineupWatch('compact');
    renderMatchupDesk(data,pressState.panel);
    renderEditorialColumns(data,pressState.panel);
    renderSource(data,pressState.panel);
  }

  function renderLateOutlookNotice(data,parent){
    const notice=make('aside','press-late-notice');
    notice.setAttribute('role','note');
    notice.setAttribute('aria-labelledby','press-late-outlook-title');
    const copy=make('div','');
    const title=make('h2','','Weekend Outlook — published after kickoff');title.id='press-late-outlook-title';
    copy.append(make('span','press-late-kicker','Published after kickoff'),title);
    copy.appendChild(make('p','',first(data.forecastContext&&data.forecastContext.disclosure,data.forecastContext&&data.forecastContext.description,'Published after Thursday Night Football. Thursday points are known; Sunday and Monday outcomes remain projections.')));
    const badge=make('span','press-late-badge','No original receipt');
    notice.append(copy,badge);parent.appendChild(notice);
  }

  function renderResultsOnlyNotice(data,parent){
    const notice=make('aside','press-late-notice press-results-only-notice');
    notice.setAttribute('role','note');
    notice.setAttribute('aria-labelledby','press-results-only-title');
    const copy=make('div','');
    const title=make('h2','','Results-only Recap — no published forecast');title.id='press-results-only-title';
    copy.append(make('span','press-late-kicker','Final results only'),title);
    copy.appendChild(make('p','','No Preview or Weekend Outlook forecast was published for this week. This recap reports final results only, without forecast comparisons, prediction receipts or a desk grade.'));
    notice.append(copy,make('span','press-late-badge','No prediction grade'));parent.appendChild(notice);
  }

  function waiverPlayer(row){
    return {
      name:first(row&&row.name,'Unknown player'),
      position:first(row&&row.position),
      team:first(row&&row.team)
    };
  }

  function waiverMoveList(label,rows,tone){
    const group=make('div','waiver-move-group '+tone),heading=make('h4','',label);group.appendChild(heading);
    if(!rows.length){group.appendChild(make('p','waiver-none','None recorded'));return group;}
    const listNode=make('ul','waiver-player-list');
    rows.forEach(raw=>{
      const player=waiverPlayer(raw),item=make('li','waiver-player');
      item.append(make('span','waiver-player-mark',tone==='add'?'+':'−'),make('strong','',player.name));
      const meta=[player.position,player.team].filter(Boolean).join(' · ');if(meta)item.appendChild(make('span','',meta));
      listNode.appendChild(item);
    });
    group.appendChild(listNode);return group;
  }

  function renderWaiverDesk(data,parent){
    const summary=data.transactionSummary||{},stats=make('div','waiver-summary-strip');
    [
      ['Completed',number(summary.completedTransactions,0)],
      ['Waiver claims',number(summary.waiverClaims,0)],
      ['Free agents',number(summary.freeAgentMoves,0)],
      ['Adds / Drops',number(summary.adds,0)+' / '+number(summary.drops,0)]
    ].forEach(([label,value])=>{const item=make('div','waiver-summary-stat');item.append(make('span','',label),make('strong','',value));stats.appendChild(item);});
    parent.appendChild(stats);

    const section=make('section','press-section'),head=make('div','press-section-head');
    head.append(make('h2','','Verified Transaction Wire'),make('p','','Completed Sleeper records only. Trades, failed claims and pending claims are excluded. Times shown in Central time.'));section.appendChild(head);
    if(!data.transactions.length){
      section.appendChild(make('div','watch-empty','Sleeper recorded no completed waiver or free-agent transactions for this week.'));
      parent.appendChild(section);return;
    }
    const board=make('div','waiver-transaction-list'),timezone=first(data.transactionContext&&data.transactionContext.timezone,'America/Chicago');
    data.transactions.forEach(raw=>{
      const adds=list(raw&&raw.adds),drops=list(raw&&raw.drops),card=make('article','waiver-transaction');
      const top=make('div','waiver-transaction-top'),identity=make('div','');
      identity.append(make('span','waiver-type '+(raw.transactionType==='waiver'?'claim':'free-agent'),raw.transactionType==='waiver'?'Waiver claim':'Free agent'),make('h3','',first(raw.manager,'Unknown manager')));
      top.append(identity,make('time','',transactionDateLabel(raw.completedAt,timezone)));card.appendChild(top);
      const moves=make('div','waiver-moves');moves.append(waiverMoveList('Added',adds,'add'),waiverMoveList('Dropped',drops,'drop'));card.appendChild(moves);
      const details=make('div','waiver-transaction-details');
      if(raw.waiverBid!==null&&raw.waiverBid!==undefined)details.appendChild(make('span','waiver-detail-chip bid','$'+number(raw.waiverBid,0)+' bid'));
      if(raw.waiverPriority!==null&&raw.waiverPriority!==undefined)details.appendChild(make('span','waiver-detail-chip','Priority '+number(raw.waiverPriority,0)));
      if(raw.claimSequence!==null&&raw.claimSequence!==undefined)details.appendChild(make('span','waiver-detail-chip','Claim sequence '+number(raw.claimSequence,0)));
      if(details.childNodes.length)card.appendChild(details);
      const action=[adds.length?adds.length+' added':'',drops.length?drops.length+' dropped':''].filter(Boolean).join(', ');
      card.setAttribute('aria-label',[first(raw.manager,'Unknown manager'),raw.transactionType==='waiver'?'waiver claim':'free-agent move',action,transactionDateLabel(raw.completedAt,timezone)].filter(Boolean).join(' · '));
      board.appendChild(card);
    });
    section.appendChild(board);parent.appendChild(section);

    const managers=make('section','press-section waiver-manager-section'),managerHead=make('div','press-section-head');
    managerHead.append(make('h2','','Manager Activity'),make('p','','Counts describe verified activity only; they do not grade the moves.'));managers.appendChild(managerHead);
    const managerGrid=make('div','waiver-manager-grid');
    data.managerSummaries.forEach(row=>{
      const card=make('article','waiver-manager-card');card.append(make('h3','',row.manager));
      const values=make('dl','');
      [['Moves',row.transactionCount],['Claims',row.waiverClaims],['Adds',row.adds],['Drops',row.drops],['FAAB',row.faabSpent===null||row.faabSpent===undefined?'—':'$'+number(row.faabSpent,0)]].forEach(([label,value])=>{const item=make('div','');item.append(make('dt','',label),make('dd','',value));values.appendChild(item);});
      card.appendChild(values);managerGrid.appendChild(card);
    });
    managers.appendChild(managerGrid);parent.appendChild(managers);
  }

  function renderWaiverStorylines(data,parent){
    if(!data.storylines.length)return;
    const section=make('section','press-section'),head=make('div','press-section-head');head.append(make('h2','','Verified Wire Notes'),make('p','','Deterministic summaries of the transaction counts above.'));section.appendChild(head);
    const stories=make('div','press-story-list');
    data.storylines.forEach((raw,index)=>{const row=normalizedStory(raw,index),story=make('article','press-story');story.append(make('h3','',row.title),make('p','',row.body));stories.appendChild(story);});
    section.appendChild(stories);parent.appendChild(section);
  }

  function normalizedMatchup(row,index){
    const teams=list(row&&row.teams);
    const a=teams[0]||{},b=teams[1]||{},pick=row&&row.pick||{};
    const projectedA=number(row&&row.projectedScoreA,number(a.projection,null));
    const projectedB=number(row&&row.projectedScoreB,number(b.projection,null));
    const currentA=number(row&&row.outlookCurrentScoreA,number(row&&row.currentScoreA,number(a.currentScore,null)));
    const currentB=number(row&&row.outlookCurrentScoreB,number(row&&row.currentScoreB,number(b.currentScore,null)));
    const finalA=number(row&&row.finalScoreA,currentA);
    const finalB=number(row&&row.finalScoreB,currentB);
    const managerA=first(row&&row.managerA,a.manager,a.name,'Team A');
    const managerB=first(row&&row.managerB,b.manager,b.name,'Team B');
    const picked=first(row&&row.predictedWinner,pick.manager,pick.winner);
    const winProbability=row&&row.winProbability!==undefined?row.winProbability:pick.winProbability;
    return {
      id:first(row&&row.matchupId,row&&row.id,index+1),managerA,managerB,projectedA,projectedB,finalA,finalB,picked,winProbability,
      currentA,currentB,
      forecastA:number(row&&row.forecastScoreA,number(a.forecastScore,null)),
      forecastB:number(row&&row.forecastScoreB,number(b.forecastScore,null)),
      remainingA:number(row&&row.remainingProjectionA,number(a.remainingProjection,null)),
      remainingB:number(row&&row.remainingProjectionB,number(b.remainingProjection,null)),
      forecastWinner:first(row&&row.forecastWinner),
      forecastProbability:row&&row.forecastProbability,
      forecastStatus:first(row&&row.forecastStatus,'complete').toLowerCase(),
      startedAtCapture:Boolean(row&&row.startedAtCapture),
      lockedStarterCountA:number(row&&row.lockedStarterCountA,0),
      lockedStarterCountB:number(row&&row.lockedStarterCountB,0),
      lockedStarterCount:number(row&&row.lockedStarterCount,number(row&&row.lockedStarterCountA,0)+number(row&&row.lockedStarterCountB,0)),
      missingProjectionPlayers:list(row&&row.missingProjectionPlayers),
      missingGameStatusPlayers:list(row&&row.missingGameStatusPlayers).map(player=>({
        name:first(player&&player.name,player&&player.playerName,player&&player.id,sentence(player),'Unknown starter'),
        manager:first(player&&player.manager),
        side:first(player&&player.side)
      })),
      winner:first(row&&row.winner),predictionCorrect:row&&row.predictionCorrect,
      bracket:first(row&&row.bracket),roundLabel:first(row&&row.label,row&&row.roundLabel),
      advancingManager:first(row&&row.advancingManager),officialWinner:first(row&&row.officialWinner),
      headline:first(row&&row.headline,managerA+' and '+managerB+' meet at the line'),
      body:first(row&&row.analysis,row&&row.body,row&&row.summary),
      keyPlayer:joinSentences(row&&row.keyPlayer||row&&row.keyPlayers),
      upsetPath:joinSentences(row&&row.upsetPath),
      historyNote:joinSentences(row&&row.historyNote||row&&row.history),
      injuryWatch:joinSentences(row&&row.injuryWatch||row&&row.injuries||row&&row.lineupWatch)
    };
  }

  function renderMatchupDesk(data,parent){
    const resultsOnly=data.resultsOnly;
    const recap=resultsOnly||kindOf(data.raw)==='recap';
    const late=data.lateOutlook;
    const receiptlessRecap=recap&&data.noOriginalReceipt&&!resultsOnly;
    const section=make('section','press-section');
    const head=make('div','press-section-head');
    head.append(make('h2','',recap?'The Matchup Reports':late?'The Weekend Matchup Desk':'The Prediction Desk'),make('p','',resultsOnly
      ?'Final scores and verified outcomes only. No published forecast exists for comparison.'
      :recap
      ?'Final scores, turning points and the decisions that shaped the week.'
      :late?'Current scores are official captured totals. Estimated finals are a live outlook and may be unavailable when game-status or projection coverage is incomplete.'
      :'Published picks remain frozen; Live Desk forecasts may move before each player locks.'));
    section.appendChild(head);
    if(!data.matchups.length){
      section.appendChild(make('div','watch-empty','Matchup capsules have not been published for this edition.'));
      parent.appendChild(section);return;
    }
    const board=make('div','press-matchups');
    data.matchups.slice(0,6).forEach((raw,index)=>{
      const row=normalizedMatchup(raw,index),card=make('article','press-matchup');
      const missingStatus=row.missingGameStatusPlayers.map(player=>player.name+(player.manager?' ('+player.manager+')':''));
      const missingProjections=row.missingProjectionPlayers.map(sentence).filter(Boolean);
      const coverageComplete=!missingStatus.length&&!row.missingProjectionPlayers.length;
      const forecastComplete=late&&coverageComplete&&row.forecastStatus==='complete'&&row.forecastA!==null&&row.forecastB!==null&&row.forecastWinner&&finite(row.forecastProbability)!==null;
      const baselineComplete=receiptlessRecap&&coverageComplete&&row.forecastStatus==='complete'&&row.forecastWinner&&finite(row.forecastProbability)!==null;
      if(late)card.classList.add('press-matchup-late');
      const top=make('div','press-matchup-top');
      if(resultsOnly){
        const winner=row.winner||(row.finalA!==null&&row.finalB!==null?(row.finalA===row.finalB?'Tie':row.finalA>row.finalB?row.managerA:row.managerB):'');
        const label=row.bracket==='consolation'?(winner==='Tie'?'Score tied':winner?'Higher score: '+winner:'Final score unavailable'):(row.officialWinner?'Final winner: '+row.officialWinner:winner==='Tie'?'Final result: Tie':winner?'Final winner: '+winner:'Final result unavailable');
        top.append(make('span','',row.roundLabel||'Matchup '+row.id),make('span','result',label));
        if(row.advancingManager)top.appendChild(make('span','press-advancement','Sleeper advancement: '+row.advancingManager));
      }else if(late){
        const captureState=missingStatus.length?'Kickoff status incomplete':row.startedAtCapture?'Started before outlook':'No Thursday action';
        top.append(make('span','','Matchup '+row.id+' · '+captureState),make('span','pick',forecastComplete?'Friday lean: '+row.forecastWinner:'Live outlook incomplete'));
      }else if(receiptlessRecap){
        top.append(make('span','','Matchup '+row.id),make('span','pick','No pre-kickoff pick'));
      }else top.append(make('span','','Matchup '+row.id),make('span','pick',row.picked?'Pick: '+row.picked:'Pick pending'));
      card.append(top,make('h3','',row.headline));
      if(late){
        const stack=make('div','press-score-stack');
        const scores=[['CURRENT',row.currentA,row.currentB]];
        if(forecastComplete)scores.push(['EST. FINAL',row.forecastA,row.forecastB]);
        scores.forEach(([label,valueA,valueB])=>{
          const score=make('div','press-scoreline press-scoreline-late'),sideA=make('div','press-team'),sideB=make('div','press-team');
          sideA.append(make('span','press-team-name',row.managerA),make('strong','press-team-score',points(valueA)));
          sideB.append(make('span','press-team-name',row.managerB),make('strong','press-team-score',points(valueB)));
          score.append(sideA,make('span','press-score-vs',label),sideB);stack.appendChild(score);
        });
        card.appendChild(stack);
      }else{
        const score=make('div','press-scoreline'),sideA=make('div','press-team'),sideB=make('div','press-team');
        sideA.append(make('span','press-team-name',row.managerA),make('strong','press-team-score',points(recap?row.finalA:row.projectedA)));
        sideB.append(make('span','press-team-name',row.managerB),make('strong','press-team-score',points(recap?row.finalB:row.projectedB)));
        score.append(sideA,make('span','press-score-vs',recap?'FINAL':'PROJ'),sideB);card.appendChild(score);
      }
      if(!resultsOnly){
        const odds=make('div','press-odds');
        if(late){
          odds.append(make('span','','Live outlook'),make('strong','',forecastComplete?row.forecastWinner+' · '+probability(row.forecastProbability):'Incomplete'));
        }else if(receiptlessRecap){
          odds.append(make('span','','Frozen Weekend Outlook'),make('strong','',baselineComplete?row.forecastWinner+' · '+probability(row.forecastProbability):'No complete late forecast'));
        }else odds.append(make('span','',recap?'Original pick':'Win probability'),make('strong','',recap?(row.picked+(row.predictionCorrect?' ✓':' ✕')):probability(row.winProbability)));
        card.appendChild(odds);
      }
      if(late&&!forecastComplete){
        if(missingStatus.length)card.appendChild(make('p','press-forecast-incomplete press-game-status-incomplete','Game-status data pending for '+missingStatus.join(', ')+'.'));
        if(missingProjections.length)card.appendChild(make('p','press-forecast-incomplete','Incomplete forecast: missing remaining projections for '+missingProjections.join(', ')+'.'));
        card.appendChild(make('p','press-forecast-incomplete','Estimated finals and winner lean are withheld for this matchup.'));
      }
      if(receiptlessRecap&&!baselineComplete){
        card.appendChild(make('p','press-forecast-incomplete','No original pick was published, and the frozen Weekend Outlook did not have a complete forecast for this matchup.'));
        if(missingStatus.length)card.appendChild(make('p','press-forecast-incomplete press-game-status-incomplete','The frozen Weekend Outlook was missing game-status data for '+missingStatus.join(', ')+'. Its estimated finals and winner lean were withheld.'));
        if(missingProjections.length)card.appendChild(make('p','press-forecast-incomplete','The frozen Weekend Outlook was missing remaining projections for '+missingProjections.join(', ')+'.'));
      }
      if(late&&row.lockedStarterCount){
        const total=row.lockedStarterCount;
        card.appendChild(make('p','press-capture-context',total+' '+(total===1?'starter was':'starters were')+' already locked when this snapshot was captured.'));
      }
      if(row.body)card.appendChild(make('p','press-matchup-body',row.body));
      const notes=make('div','press-matchup-notes');
      [
        ['Key player',row.keyPlayer],['Upset path',resultsOnly?'':row.upsetPath],['From the archive',row.historyNote],['Injury watch',resultsOnly?'':row.injuryWatch]
      ].forEach(([label,value])=>{
        if(!value)return;
        const note=make('div','press-matchup-note');note.append(make('b','',label),make('span','',value));notes.appendChild(note);
      });
      if(notes.childNodes.length){
        const details=make('details','press-matchup-details');
        details.append(make('summary','',notes.childNodes.length+' supporting '+(notes.childNodes.length===1?'note':'notes')),notes);
        card.appendChild(details);
      }
      board.appendChild(card);
    });
    section.appendChild(board);parent.appendChild(section);
  }

  function normalizedStory(row,index){
    if(typeof row==='string')return {title:'Storyline '+(index+1),body:row,subjects:[]};
    return {title:first(row&&row.title,row&&row.headline,'Storyline '+(index+1)),body:first(row&&row.body,row&&row.summary,row&&row.text),subjects:list(row&&row.subjects)};
  }

  function receiptPairs(receipts){
    if(!receipts||typeof receipts!=='object'||Array.isArray(receipts))return [];
    const labels={correctWinners:'Correct winners',winnerAccuracy:'Winner accuracy',scoreError:'Average score error',marginError:'Average margin error',deskGrade:'AI desk grade',graded:'Picks graded'};
    return Object.keys(labels).filter(key=>receipts[key]!==undefined&&receipts[key]!==null).map(key=>[labels[key],clean(receipts[key],'—')]);
  }

  function renderEditorialColumns(data,parent){
    const section=make('section','press-section press-middle-grid');
    const stories=make('div','');
    const head=make('div','press-section-head');head.append(make('h2','','Storylines to Watch'),make('p','','The arcs the newsroom will carry from one edition to the next.'));stories.appendChild(head);
    const storyList=make('div','press-story-list');
    if(data.storylines.length){
      data.storylines.forEach((raw,index)=>{
        const row=normalizedStory(raw,index),story=make('article','press-story');story.append(make('h3','',row.title),make('p','',row.body));
        const subjects=make('div','press-subjects');row.subjects.forEach(subject=>{const value=sentence(subject);if(value)subjects.appendChild(make('span','press-subject',value));});
        if(subjects.childNodes.length)story.appendChild(subjects);storyList.appendChild(story);
      });
    }else storyList.appendChild(make('div','press-story',"Season storylines will accumulate here as the year's evidence arrives."));
    stories.appendChild(storyList);section.appendChild(stories);

    const receipts=make('aside','press-receipts');
    if(data.noOriginalReceipt){
      receipts.classList.add('press-no-receipt');
      receipts.append(make('div','press-receipts-kicker','Transparency note'),make('h3','','No original receipt'));
      if(data.resultsOnly){
        receipts.appendChild(make('p','press-no-receipt-lead','No Preview or Weekend Outlook forecast was published for this week.'));
        receipts.appendChild(make('p','receipt-placeholder','This edition reports final results only; there are no forecast comparisons, prediction receipts or weekly desk grade.'));
      }else if(data.lateOutlook){
        receipts.appendChild(make('p','press-no-receipt-lead','This outlook was published after Thursday’s game began. It is excluded from prediction accuracy and the weekly desk grade.'));
        receipts.appendChild(make('p','receipt-placeholder','The Weekend Outlook snapshot is frozen for transparency, but it is not an original pre-kickoff pick.'));
      }else{
        receipts.appendChild(make('p','press-no-receipt-lead','No pre-kickoff Preview was published for this week, so this recap has no original prediction grade.'));
        receipts.appendChild(make('p','receipt-placeholder','The frozen Weekend Outlook remains available for transparency, but its late forecasts are not counted as original picks.'));
      }
    }else{
      receipts.append(make('div','press-receipts-kicker','Accountability desk'),make('h3','','The Receipts'));
      const pairs=receiptPairs(data.receipts);
      if(pairs.length){
        pairs.forEach(([label,value])=>{const stat=make('div','receipt-stat');stat.append(make('span','',label),make('strong','',value));receipts.appendChild(stat);});
        receipts.appendChild(make('p','','Original picks are immutable. Grades compare those picks with final results.'));
      }else{
        receipts.appendChild(make('p','','The original prediction is frozen at first kickoff. The latest forecast can move with injuries and lineup swaps, but it never rewrites the pick.'));
        receipts.appendChild(make('p','receipt-placeholder','Accuracy, projected-score error and the weekly desk grade appear here after matchups are final.'));
      }
    }
    if(data.awards.length){
      const label=make('div','press-receipts-kicker','Weekly honors');label.style.marginTop='18px';receipts.appendChild(label);
      data.awards.forEach(award=>{const copy=joinSentences(award);if(copy)receipts.appendChild(make('p','',copy));});
    }
    section.appendChild(receipts);parent.appendChild(section);
  }

  function renderSource(data,parent){
    const source=make('div','press-source');
    source.appendChild(make('strong','','Transparent data desk'));
    const details=[];
    if(data.dataAsOf)details.push('Facts verified '+(data.waiverRecap?transactionDateLabel(data.dataAsOf,first(data.transactionContext&&data.transactionContext.timezone,'America/Chicago')):dateLabel(data.dataAsOf,true)));
    if(data.sourceId)details.push('Snapshot '+data.sourceId);
    details.push(data.waiverRecap?'Transactions: Sleeper API':'Scores and lineups: Sleeper API');
    source.append(make('span','',details.join(' · ')),make('span','',data.waiverRecap
      ?'Completed waiver and free-agent records are rendered deterministically; no AI request or transaction judgment is used.'
      :data.resultsOnly
      ?'Final results verified from the published snapshot. No Preview or Weekend Outlook forecast exists; no forecast comparison or prediction grade is assigned.'
      :data.lateOutlook
      ?'Late outlook frozen at publication; it is not graded as an original pick.'
      :data.noOriginalReceipt
        ?'Final recap reconciled against a frozen late outlook; no pre-kickoff grade is assigned.'
        :'Narrative generated from frozen league facts; calculations remain deterministic.'));
    parent.appendChild(source);
  }

  function appendStandaloneWatch(){
    const watch=make('section','press-watch press-watch-compact');pressState.panel.appendChild(watch);pressState.watchMount=watch;renderLineupWatch('compact');
  }

  function renderLiveDesk(){
    pressState.watchMount=null;pressState.panel.replaceChildren();
    const hero=make('div','press-live-hero'),copy=make('div','');
    copy.append(make('span','press-overline','Continuously updated'),make('h1','','Live Desk'),make('p','','Injuries, starter changes and bench pivots update before players lock. Published predictions remain untouched for The Receipts.'));
    const pulse=make('div','press-live-pulse');
    pulse.append(make('b','',pressState.watchSnapshot?'Week '+pressState.watchSnapshot.currentWeek:'Connecting…'),make('span','','Latest forecast · not the frozen pick'));
    hero.append(copy,pulse);pressState.panel.appendChild(hero);
    const watch=make('section','press-watch');pressState.panel.appendChild(watch);pressState.watchMount=watch;renderLineupWatch('expanded');
    const source=make('div','press-source');source.append(make('strong','','How this moves'),make('span','','Official Sleeper starters and league-scoring projections are recomputed on refresh.'),make('span','','A player locks when that player’s game begins.'));
    pressState.panel.appendChild(source);
  }

  function teamName(team){return first(team&&team.name,team&&team.manager,'Roster '+first(team&&team.rosterId,'?'));}
  function teamProjection(team){return number(team&&team.projection,number(team&&team.projectedPoints,null));}
  function teamChanged(team){return Boolean(team&&(team.changed||team.lineupChanged));}
  function teamInjuries(team){return list(team&&team.injuries||team&&team.injuryAlerts);}
  function teamPivots(team){return list(team&&team.pivots||team&&team.benchPivots);}

  function watchTeams(){return list(pressState.watch&&pressState.watch.teams);}
  function findWatchTeam(name,rosterId){
    const teams=watchTeams();
    return teams.find(team=>rosterId!==undefined&&String(team.rosterId)===String(rosterId))||teams.find(team=>teamName(team)===name)||null;
  }

  function teamSlotCount(team,key){
    const value=team&&team[key];
    return Array.isArray(value)?value.length:number(value,0);
  }

  function watchSummary(){
    const teams=watchTeams();
    return teams.reduce((summary,team)=>{
      summary.injuries+=teamInjuries(team).length;
      summary.pivots+=teamPivots(team).length;
      summary.changed+=teamChanged(team)?1:0;
      summary.empty+=teamSlotCount(team,'emptySlots')||0;
      return summary;
    },{injuries:0,pivots:0,changed:0,empty:0});
  }

  function openLiveDeskButton(){
    const button=make('button','watch-open','Open Live Desk');
    button.type='button';
    button.dataset.watchFocusKey='open-live';
    button.addEventListener('click',()=>selectTab('live',true));
    return button;
  }

  function compactWatchMessage(summary){
    if(summary.empty)return summary.empty+' empty starting '+(summary.empty===1?'slot needs':'slots need')+' attention.';
    if(summary.injuries)return summary.injuries+' starter injury '+(summary.injuries===1?'alert is':'alerts are')+' being tracked.';
    if(summary.pivots)return summary.pivots+' bench '+(summary.pivots===1?'pivot is':'pivots are')+' available before player lock.';
    if(summary.changed)return summary.changed+' '+(summary.changed===1?'lineup has':'lineups have')+' changed since the published edition.';
    return 'No new lineup warnings. All six live forecasts remain available at the desk.';
  }

  function renderCompactLineupWatch(mount){
    const shell=make('div','watch-compact-shell');
    const content=make('div','watch-compact-content');
    const label=make('div','watch-compact-label');
    label.append(make('span','watch-dot'),make('span','','Live roster pulse'));
    content.appendChild(label);
    const heading=make('h2','','Lineup Watch');heading.id='press-lineup-watch-title';content.appendChild(heading);

    const updated=pressState.watch&&first(pressState.watch.updatedAt,pressState.watchSnapshot&&pressState.watchSnapshot.fetchedAt);
    const status=make('p','watch-compact-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    if(pressState.watchBusy&&!pressState.watch)status.textContent='Checking starters, injuries and available bench pivots…';
    else if(pressState.watchError&&!pressState.watch)status.textContent=pressState.watchError;
    else if(!pressState.watch)status.textContent='Connecting to the official league feed…';
    else status.textContent=pressState.watchError||compactWatchMessage(watchSummary());
    content.appendChild(status);

    if(pressState.watch){
      const summary=watchSummary();
      const facts=make('div','watch-compact-facts');
      const alerts=[
        [summary.empty,'Empty '+(summary.empty===1?'slot':'slots'),'alert'],
        [summary.injuries,'Injury '+(summary.injuries===1?'alert':'alerts'),'alert'],
        [summary.pivots,'Bench '+(summary.pivots===1?'pivot':'pivots'),'pivot'],
        [summary.changed,'Changed '+(summary.changed===1?'lineup':'lineups'),'changed']
      ].filter(([value])=>value>0);
      (alerts.length?alerts:[['✓','No lineup alerts','clear']]).forEach(([value,labelName,tone])=>{
        const fact=make('span','watch-compact-fact '+tone);
        fact.append(make('strong','',value),make('span','',labelName));facts.appendChild(fact);
      });
      content.appendChild(facts);
    }

    const action=make('div','watch-compact-action');
    action.append(openLiveDeskButton(),make('span','',updated?'Updated '+dateLabel(updated,true):'Updates automatically every minute'));
    shell.append(content,action);mount.appendChild(shell);
  }

  function renderLineupWatch(mode){
    const mount=pressState.watchMount;if(!mount)return;
    const active=document.activeElement;
    if(active&&mount.contains(active)&&active.dataset&&active.dataset.watchFocusKey)pressState.watchFocusKey=active.dataset.watchFocusKey;
    const restoreFocus=()=>{
      if(!pressState.watchFocusKey)return;
      const target=[...mount.querySelectorAll('[data-watch-focus-key]')].find(item=>item.dataset.watchFocusKey===pressState.watchFocusKey);
      if(target&&!target.disabled){target.focus({preventScroll:true});pressState.watchFocusKey='';}
    };
    mount.replaceChildren();
    const compact=mode==='compact'||(!mode&&pressState.activeTab!=='live');
    const expanded=mode==='expanded'||mode===true;
    mount.classList.toggle('press-watch-compact',compact);
    if(compact){renderCompactLineupWatch(mount);restoreFocus();return;}
    const head=make('div','watch-head'),title=make('div','watch-title');
    title.append(make('span','watch-dot'),make('h2','','Lineup Watch'));
    const actions=make('div','watch-actions');
    const updated=pressState.watch&&first(pressState.watch.updatedAt,pressState.watchSnapshot&&pressState.watchSnapshot.fetchedAt);
    actions.appendChild(make('span','',updated?'Updated '+dateLabel(updated,true):'Waiting for the league feed'));
    const refresh=make('button','watch-refresh',pressState.watchBusy?'Refreshing…':'Refresh');refresh.type='button';refresh.disabled=pressState.watchBusy;
    refresh.dataset.watchFocusKey='refresh';
    refresh.addEventListener('click',()=>refreshLineupWatch(true));actions.appendChild(refresh);head.append(title,actions);mount.appendChild(head);
    const status=make('div','watch-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    if(pressState.watchBusy&&!pressState.watch)status.textContent='Checking starters, injuries and available bench pivots…';
    else if(pressState.watchError)status.textContent=pressState.watchError;
    else if(pressState.watch){
      const phase=first(pressState.watch.phase&&pressState.watch.phase.label,pressState.watch.phase,pressState.watchSnapshot&&window.FarmhoodLive&&window.FarmhoodLive.phase(pressState.watchSnapshot).label);
      const coverage=finite(pressState.watch.projectionCoverage);
      status.textContent=[phase,coverage!==null?Math.round(coverage*100)+'% projection coverage':'','Auto-refreshes every minute'].filter(Boolean).join(' · ');
    }else status.textContent='Connecting to the official league feed…';
    mount.appendChild(status);

    if(!pressState.watch){
      mount.appendChild(make('div','watch-empty',pressState.watchError||'Live lineup intelligence is warming up. Published predictions and the archive remain available.'));restoreFocus();return;
    }
    const matchups=list(pressState.watch.matchups);
    const board=make('div','watch-grid');
    if(matchups.length){
      matchups.forEach((row,index)=>board.appendChild(renderWatchMatchup(row,index,expanded)));
    }else{
      const teams=watchTeams();teams.forEach(team=>board.appendChild(renderWatchTeam(team,expanded)));
    }
    if(!board.childNodes.length)mount.appendChild(make('div','watch-empty','Sleeper has not posted this week’s lineups yet. Lineup Watch will populate automatically.'));
    else mount.appendChild(board);
    restoreFocus();
  }

  function renderWatchMatchup(row,index,expanded){
    const managerA=first(row&&row.managerA,row&&row.teamA&&row.teamA.name,'Team A');
    const managerB=first(row&&row.managerB,row&&row.teamB&&row.teamB.name,'Team B');
    const teamA=findWatchTeam(managerA,row&&row.rosterIdA),teamB=findWatchTeam(managerB,row&&row.rosterIdB);
    const projectionA=number(row&&row.projectionA,teamProjection(teamA));
    const projectionB=number(row&&row.projectionB,teamProjection(teamB));
    const injuries=[...teamInjuries(teamA),...teamInjuries(teamB)];
    const pivots=[...teamPivots(teamA),...teamPivots(teamB)];
    const changed=teamChanged(teamA)||teamChanged(teamB)||Boolean(row&&row.changed);
    const card=make('article','watch-card'+(injuries.length?' alert':changed?' changed':''));
    const top=make('div','watch-card-top');top.appendChild(make('h3','',managerA+' vs '+managerB));
    top.appendChild(make('span','watch-badge '+(injuries.length?'alert':changed?'changed':''),injuries.length?injuries.length+' injury '+(injuries.length===1?'alert':'alerts'):changed?'Lineup changed':'No new swaps'));
    card.appendChild(top);
    const numbers=make('div','watch-numbers'),a=make('div','watch-number'),b=make('div','watch-number');
    a.append(make('small','',managerA),make('strong','',points(projectionA)));b.append(make('small','',managerB),make('strong','',points(projectionB)));
    numbers.append(a,make('span','watch-vs','PROJ'),b);card.appendChild(numbers);
    const winner=first(row&&row.predictedWinner,row&&row.pick&&row.pick.manager);
    if(winner){const callout=make('p','watch-callout');callout.append(make('strong','','Latest forecast: '),make('span','',winner+' '+probability(row&&row.winProbability)));card.appendChild(callout);}
    appendWatchDetails(card,injuries,pivots,teamA,teamB,expanded);
    return card;
  }

  function renderWatchTeam(team,expanded){
    const injuries=teamInjuries(team),pivots=teamPivots(team),changed=teamChanged(team);
    const card=make('article','watch-card'+(injuries.length?' alert':changed?' changed':''));
    const top=make('div','watch-card-top');top.append(make('h3','',teamName(team)),make('span','watch-badge '+(injuries.length?'alert':changed?'changed':''),injuries.length?'Injury alert':changed?'Lineup changed':'No new swaps'));card.appendChild(top);
    const numbers=make('div','watch-numbers'),projection=make('div','watch-number');projection.append(make('small','','Current projection'),make('strong','',points(teamProjection(team))));numbers.append(projection,make('span','watch-vs',''));
    const delta=make('div','watch-number');delta.append(make('small','','Since published'),make('strong','',finite(team&&team.projectionDelta)===null?'—':(Number(team.projectionDelta)>=0?'+':'')+Number(team.projectionDelta).toFixed(1)));numbers.appendChild(delta);card.appendChild(numbers);
    appendWatchDetails(card,injuries,pivots,team,null,expanded);return card;
  }

  function appendWatchDetails(card,injuries,pivots,teamA,teamB,expanded){
    const injuryText=injuries.map(sentence).filter(Boolean);
    const pivotText=pivots.map(sentence).filter(Boolean);
    if(injuryText.length){const row=make('p','watch-callout injury');row.append(make('strong','','Injury watch: '),make('span','',injuryText.slice(0,expanded?6:2).join(' · ')));card.appendChild(row);}
    if(pivotText.length){const row=make('p','watch-callout pivot');row.append(make('strong','','Bench pivot: '),make('span','',pivotText.slice(0,expanded?6:2).join(' · ')));card.appendChild(row);}
    const empties=[teamSlotCount(teamA,'emptySlots'),teamSlotCount(teamB,'emptySlots')].reduce((sum,value)=>sum+(value||0),0);
    if(empties){const row=make('p','watch-callout injury');row.append(make('strong','','Lineup warning: '),make('span','',empties+' empty starting '+(empties===1?'slot':'slots')));card.appendChild(row);}
    const locked=[teamSlotCount(teamA,'lockedSlots'),teamSlotCount(teamB,'lockedSlots')].reduce((sum,value)=>sum+(value||0),0);
    if(locked){const row=make('p','watch-callout locked');row.append(make('strong','','Locked: '),make('span','',locked+' starter '+(locked===1?'slot has':'slots have')+' begun play and will not receive bench-pivot suggestions.'));card.appendChild(row);}
  }

  function fallbackWatch(snapshot,playerFeed){
    if(!window.FarmhoodLive||typeof window.FarmhoodLive.groupMatchups!=='function')return null;
    const groups=window.FarmhoodLive.groupMatchups(snapshot.matchups,snapshot.rosters),teams=[];
    groups.forEach(group=>group.sides.forEach(side=>{
      const lineup=window.FarmhoodLive.lineupFor(side,snapshot.rosterPositions,playerFeed);
      const values=lineup.map(player=>finite(player.projection)).filter(value=>value!==null);
      teams.push({rosterId:side.rosterId,name:side.name,projection:values.length?values.reduce((sum,value)=>sum+value,0):null,
        injuries:lineup.filter(player=>player.injury).map(player=>({playerName:player.name,status:player.injury})),
        pivots:[],changed:false,emptySlots:lineup.filter(player=>player.id==='0').length});
    }));
    return {season:snapshot.season,week:snapshot.currentWeek,phase:window.FarmhoodLive.phase(snapshot).label,updatedAt:Date.now(),teams,
      matchups:groups.filter(group=>group.sides.length===2).map(group=>{
        const a=teams.find(team=>team.rosterId===group.sides[0].rosterId),b=teams.find(team=>team.rosterId===group.sides[1].rosterId);
        return {matchupId:group.id,managerA:a&&a.name,managerB:b&&b.name,projectionA:a&&a.projection,projectionB:b&&b.projection,predictedWinner:a&&b&&a.projection!==null&&b.projection!==null?(a.projection>=b.projection?a.name:b.name):''};
      }),source:'basic-live'};
  }

  async function refreshLineupWatch(force){
    if(pressState.watchBusy)return;
    const live=window.FarmhoodLive;
    if(!live||typeof live.load!=='function'){
      pressState.watchError='Live Lineup Watch is unavailable in this browser.';renderLineupWatch(pressState.activeTab==='live'?'expanded':'compact');return;
    }
    pressState.watchBusy=true;pressState.watchError='';renderLineupWatch(pressState.activeTab==='live'?'expanded':'compact');
    try{
      const snapshot=await live.load({force:Boolean(force)});
      const playerFeed=typeof live.loadPlayers==='function'?await live.loadPlayers(snapshot,snapshot.currentWeek,{force:Boolean(force)}):{players:{},source:'unavailable'};
      const article=pressState.activeArticle||{};
      const baseline=article.lineupSnapshot||(article.source&&article.source.lineupSnapshot)||null;
      const watch=typeof live.lineupWatch==='function'?await live.lineupWatch(snapshot,playerFeed,baseline):fallbackWatch(snapshot,playerFeed);
      if(!watch)throw new Error('Lineup intelligence has not initialized.');
      // Reuse the existing refresh and bracket cache. A missing playoff recap
      // needs verified settlement, not a guess based on frozen regular records.
      let postseasonFinal=null;
      const format=window.FarmhoodPostseasonModel&&window.FarmhoodPostseasonModel.format(snapshot);
      if(snapshot.currentWeek>snapshot.regularSeasonWeeks&&format&&format.supported&&typeof snapshot.lastScoredWeek==='number'&&snapshot.lastScoredWeek>snapshot.regularSeasonWeeks&&typeof live.loadPostseason==='function'){
        try{postseasonFinal=await live.loadPostseason(snapshot,{week:Math.min(snapshot.lastScoredWeek,format.endWeek)});}catch(_error){}
      }
      pressState.postseasonFinal=postseasonFinal;
      pressState.watchSnapshot=snapshot;pressState.watchPlayers=playerFeed;pressState.watch=watch;
      await refreshCurrentEdition();
      if(typeof live.lineupWatch!=='function')pressState.watchError='Starter projections are live; injury-aware bench pivots are still warming up.';
    }catch(_error){
      pressState.watchError=pressState.watch?'The newest check failed; showing the last available lineup snapshot.':'The live league feed could not connect. Published reporting is still available.';
    }finally{
      pressState.watchBusy=false;renderLineupWatch(pressState.activeTab==='live'?'expanded':'compact');
      renderPublicationHealth();
    }
  }

  function renderArchive(){
    pressState.watchMount=null;pressState.panel.replaceChildren();
    const heading=make('div','press-live-hero'),copy=make('div','');
    copy.append(make('span','press-overline','Permanent record'),make('h1','','Edition Archive'),make('p','','Pregame previews, Waiver Wire reports, late Weekend Outlooks, final and results-only recaps, and the season stories that survived the week.'));
    heading.appendChild(copy);pressState.panel.appendChild(heading);
    const rows=indexArticles();
    if(!rows.length){pressState.panel.appendChild(make('div','press-empty','No published editions are in the archive yet.'));return;}
    const grid=make('div','press-archive');grid.style.marginTop='24px';
    rows.slice().sort((a,b)=>new Date(b.publishedAt||0)-new Date(a.publishedAt||0)).forEach(meta=>{
      const card=make('button','press-archive-card');card.type='button';
      const top=make('div','press-archive-meta');top.append(make('span','',[editionLabel(meta,first(meta.edition,meta.type,'Feature')),meta.week!==undefined?'Week '+meta.week:''].filter(Boolean).join(' · ')),make('span','',dateLabel(meta.publishedAt,false)));
      card.append(top,make('h3','',first(meta.title,'Untitled edition')),make('p','',first(meta.dek,meta.deck,'Open this edition from the permanent Farmhood record.')));
      if(isResultsOnly(meta))card.appendChild(make('p','press-archive-disclosure','Final results only · No published Preview or Weekend Outlook forecast · No prediction grade'));
      card.appendChild(make('span','press-archive-open','Read edition →'));
      card.addEventListener('click',()=>{const kind=kindOf(meta);pressState.archiveSelection=true;pressState.activeTab=['preview','recap','waivers'].includes(kind)?kind:'preview';updateTabState();loadArticle(meta);window.scrollTo({top:0,behavior:'smooth'});});
      grid.appendChild(card);
    });
    pressState.panel.appendChild(grid);
  }

  function beginPolling(){
    if(pressState.watchTimer)return;
    const refresh=window.FarmhoodLive&&finite(window.FarmhoodLive.refreshMs)||60000;
    pressState.watchTimer=window.setInterval(()=>{if(!document.hidden)refreshLineupWatch(false);},Math.max(30000,refresh));
    window.addEventListener('pagehide',()=>{if(pressState.watchTimer)window.clearInterval(pressState.watchTimer);},{once:true});
  }

  buildShell();
  loadIndex();
  refreshLineupWatch(false);
  beginPolling();
})();
