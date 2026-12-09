/* A small, read-only news reader. Supplied RSS text is never sent to AI. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.FarmhoodHomePlayerFeeds=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  const VISIBLE_ITEMS=5,SOURCE_URL='https://www.rotowire.com/rss/';
  let nextId=0;
  const text=value=>String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').trim();
  const nonnegativeCount=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?Math.floor(value):0;
  const safeStory=value=>/^https:\/\/(?:www\.)?rotowire\.com\/[^\s<>"\\]*$/i.test(text(value))?text(value):'';
  const safeImage=value=>/^https:\/\/sleepercdn\.com\/[A-Za-z0-9_./-]+$/i.test(text(value))?text(value):'';
  function dateOf(value){
    if(value==null||value==='')return null;
    const raw=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
    const date=new Date(raw);
    return Number.isFinite(date.getTime())&&date.getTime()>0?date:null;
  }
  function chicago(date){
    return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(date);
  }
  function mount(host){
    if(!host||typeof host.appendChild!=='function')throw new TypeError('A player-news host is required.');
    const document=host.ownerDocument||host.document||root.document,cleanup=[];
    const state={manager:'all'};
    let disposed=false,requestVersion=0,bundle=null,loadFailed=false,snapshotKey=null,model=null,media=null,managerSignature='';
    function element(tag,className,content){
      const node=document.createElement(tag);if(className)node.className=className;if(content!=null)node.textContent=content;return node;
    }
    function listen(node,type,callback){node.addEventListener(type,callback);cleanup.push(()=>node.removeEventListener(type,callback));}
    function isWide(){return media?media.matches:Number(root.innerWidth)>=900;}
    try{if(typeof root.matchMedia==='function')media=root.matchMedia('(min-width: 900px)');}catch(_error){}
    host.textContent='';host.classList.add('home-player-feeds');
    function panel(side,title,subtitle){
      const rail=element('aside','home-feed-rail home-feed-'+side);rail.setAttribute('aria-label',title);
      const details=element('details','home-feed-panel'),summary=element('summary','home-feed-summary',title);
      const body=element('div','home-feed-body'),header=element('div','home-feed-header');
      const description=element('p','home-feed-subtitle',subtitle),controls=element('div','home-feed-controls');
      const message=element('p','home-feed-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');message.setAttribute('aria-atomic','true');
      const metadata=element('p','home-feed-message home-feed-missing');metadata.hidden=true;
      const list=element('ul','home-feed-list');list.setAttribute('aria-label',title+' reports');list.setAttribute('tabindex','0');list.id='home-feed-list-'+(++nextId);
      const showAll=element('button','home-feed-show-all','Show all');showAll.type='button';showAll.hidden=true;showAll.style.minHeight='44px';
      showAll.setAttribute('aria-controls',list.id);showAll.setAttribute('aria-expanded','false');
      const checked=element('p','home-feed-checked');
      const attribution=element('p','home-feed-attribution','Player news: '),source=element('a','','RotoWire');
      source.href=SOURCE_URL;source.target='_blank';source.rel='noopener noreferrer';attribution.appendChild(source);
      const limitNote=element('span','home-feed-limit',' · Limited recent reports, not a complete archive.');attribution.appendChild(limitNote);
      summary.style.minHeight='44px';header.appendChild(description);
      [header,controls,message,metadata,checked,list,showAll].forEach(node=>body.appendChild(node));
      details.appendChild(summary);details.appendChild(body);rail.appendChild(details);rail.appendChild(attribution);host.appendChild(rail);
      const view={details,summary,controls,message,metadata,list,showAll,checked,rows:new Map(),all:false,userOpen:false,autoOpen:isWide()};
      details.open=view.autoOpen;
      listen(summary,'click',()=>{if(!disposed)view.userOpen=true;});
      listen(summary,'keydown',event=>{if(!disposed&&(event.key==='Enter'||event.key===' '))view.userOpen=true;});
      listen(details,'toggle',()=>{if(!disposed&&details.open!==view.autoOpen)view.userOpen=true;});
      listen(showAll,'click',()=>{if(!disposed){view.all=!view.all;render();}});
      return view;
    }
    const league=panel('left','Farmhood player news','Latest reports about rostered players');
    const nfl=panel('right','Latest NFL updates','Player news from RotoWire');
    const managerLabel=element('label','','Manager '),managerSelect=element('select','home-feed-select');
    managerSelect.setAttribute('aria-label','Farmhood news manager');managerSelect.style.minHeight='44px';
    const allManagers=element('option','','All managers');allManagers.value='all';managerSelect.appendChild(allManagers);managerSelect.value='all';
    managerLabel.appendChild(managerSelect);league.controls.appendChild(managerLabel);nfl.controls.hidden=true;
    listen(managerSelect,'change',()=>{
      if(disposed)return;
      const value=text(managerSelect.value);
      state.manager=value==='all'||/^\d{1,3}$/.test(value)?value:'all';managerSelect.value=state.manager;rebuild();
    });
    function mediaChanged(){
      if(disposed)return;
      [league,nfl].forEach(view=>{if(!view.userOpen){view.autoOpen=isWide();view.details.open=view.autoOpen;}});
    }
    if(media&&typeof media.addEventListener==='function'){
      media.addEventListener('change',mediaChanged);cleanup.push(()=>media.removeEventListener('change',mediaChanged));
    }else if(media&&typeof media.addListener==='function'){
      media.addListener(mediaChanged);cleanup.push(()=>media.removeListener(mediaChanged));
    }else if(typeof root.addEventListener==='function')listen(root,'resize',mediaChanged);
    function placeholder(phase,message){
      return {managers:[],league:{state:phase,items:[],message:message||(phase==='loading'?'Checking news for Farmhood players…':'Farmhood player news is unavailable.')},
        nfl:{state:phase,items:[],message:message||(phase==='loading'?'Checking the RotoWire player-news feed…':'The player-news feed is temporarily unavailable.')}};
    }
    function rebuild(){
      if(disposed)return;
      if(bundle){
        try{
          model=root.FarmhoodPlayerFeedData.build(bundle,{manager:state.manager});
          if(!model||typeof model!=='object')model=placeholder('unavailable');
          if(loadFailed)model={...model,league:{...model.league,stale:true},nfl:{...model.nfl,stale:true}};
        }catch(_error){model=placeholder('unavailable');}
      }
      render();
    }
    function managerOptions(current){
      const managers=Array.isArray(current.managers)?current.managers.filter(row=>row&&/^\d{1,3}$/.test(String(row.rosterId))&&text(row.name)):[];
      const unique=[...new Map(managers.map(row=>[String(row.rosterId),{id:String(row.rosterId),name:text(row.name)}])).values()];
      managerSelect.disabled=unique.length===0;
      // An outage must not erase the user's last selected manager or its label.
      if(!unique.length)return false;
      let reset=false;
      if(state.manager!=='all'&&!unique.some(row=>row.id===state.manager)){state.manager='all';reset=true;}
      const signature=JSON.stringify(unique);
      if(signature!==managerSignature){
        managerSelect.textContent='';
        const all=element('option','','All managers');all.value='all';managerSelect.appendChild(all);
        unique.forEach(row=>{const option=element('option','',row.name);option.value=row.id;managerSelect.appendChild(option);});
        managerSignature=signature;
      }
      managerSelect.value=state.manager;
      return reset;
    }
    function initials(name){return name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'?';}
    function setImage(entry,url){
      if(url===entry.imageURL)return;
      if(entry.removeImageListeners)entry.removeImageListeners();
      if(entry.image)entry.image.remove();
      entry.image=null;entry.imageURL=url;entry.fallback.hidden=false;
      if(!url)return;
      const image=element('img');image.alt='';image.loading='eager';image.decoding='async';image.referrerPolicy='no-referrer';image.hidden=true;
      const loaded=()=>{if(!disposed&&entry.image===image){image.hidden=false;entry.fallback.hidden=true;}};
      const failed=()=>{if(!disposed&&entry.image===image){image.remove();entry.image=null;entry.fallback.hidden=false;}};
      image.addEventListener('load',loaded);image.addEventListener('error',failed);
      entry.removeImageListeners=()=>{image.removeEventListener('load',loaded);image.removeEventListener('error',failed);};
      entry.image=image;entry.photo.appendChild(image);image.src=url;
    }
    function row(view,item,key){
      let entry=view.rows.get(key);
      if(!entry){
        const node=element('li','home-feed-item'),player=element('div','home-feed-player'),photo=element('span','home-feed-photo');photo.setAttribute('aria-hidden','true');
        const fallback=element('span','home-feed-initials'),copy=element('div','home-feed-copy'),name=element('span','home-feed-name'),meta=element('span','home-feed-meta');
        const headline=element('a','home-feed-headline'),excerpt=element('p','home-feed-excerpt'),published=element('p','home-feed-published');
        headline.target='_blank';headline.rel='noopener noreferrer';
        photo.appendChild(fallback);copy.appendChild(name);copy.appendChild(meta);player.appendChild(photo);player.appendChild(copy);
        node.appendChild(player);node.appendChild(headline);node.appendChild(excerpt);node.appendChild(published);
        entry={node,photo,fallback,name,meta,headline,excerpt,published,image:null,imageURL:'',removeImageListeners:null};view.rows.set(key,entry);
      }
      const name=text(item.name)||'NFL player';entry.name.textContent=name;entry.fallback.textContent=initials(name);
      entry.meta.textContent=[text(item.position),text(item.team),text(item.manager)?'On '+text(item.manager):''].filter(Boolean).join(' · ');entry.meta.hidden=!entry.meta.textContent;
      entry.headline.textContent=text(item.headline)||'Player update';
      const url=safeStory(item.url);
      if(url){entry.headline.href=url;entry.headline.removeAttribute('aria-disabled');}
      else{entry.headline.removeAttribute('href');entry.headline.setAttribute('aria-disabled','true');}
      entry.excerpt.textContent=text(item.summary);entry.excerpt.hidden=!entry.excerpt.textContent;
      entry.published.textContent='RotoWire · ';
      const published=dateOf(item.publishedAt);
      if(published){const time=element('time','','Published '+chicago(published));time.dateTime=published.toISOString();entry.published.appendChild(time);}
      else entry.published.appendChild(element('span','','Publication time unavailable'));
      setImage(entry,safeImage(item.image));return entry.node;
    }
    function checkedText(view,feed){
      const checked=dateOf(feed.fetchedAt);
      if(!checked){view.checked.textContent=feed.state==='loading'?'Waiting for a successful feed check.':'No successful feed check available.';return;}
      view.checked.textContent='Feed checked ';
      const time=element('time','',chicago(checked));time.dateTime=checked.toISOString();view.checked.appendChild(time);
      if(feed.stale)view.checked.appendChild(element('span','',' · may be out of date'));
    }
    function renderPanel(view,input,kind){
      const feed=input&&typeof input==='object'?input:{state:'unavailable'};
      const unavailable=!feed.state||/^(unavailable|error|unknown)$/i.test(feed.state);
      const items=(!unavailable&&Array.isArray(feed.items)?feed.items:[]).filter(item=>item&&text(item.id)&&text(item.headline))
        .slice().sort((a,b)=>(dateOf(b.publishedAt)?.getTime()||0)-(dateOf(a.publishedAt)?.getTime()||0));
      const fallback=feed.state==='loading'?'Checking player-news reports…':unavailable?'Player news is temporarily unavailable.':items.length?'':kind==='league'?'No reports in the latest public feed match the selected Farmhood roster.':'No recent player reports were supplied by RotoWire.';
      let message=text(feed.message)||fallback;
      if(feed.stale&&!unavailable&&dateOf(feed.fetchedAt))message+=(message?' ':'')+'Showing saved reports; a fresh feed check is unavailable.';
      view.message.textContent=message;view.message.hidden=!message;
      const missing=kind==='league'?nonnegativeCount(feed.missingMetadataCount):0;
      view.metadata.textContent=missing?'Details are unavailable for '+missing.toLocaleString('en-US')+' rostered '+(missing===1?'player':'players')+'; related news may be missing.':'';view.metadata.hidden=!missing;
      const shown=view.all?items:items.slice(0,VISIBLE_ITEMS),keep=new Set(),desired=[];
      const active=document.activeElement,hadListFocus=!!active&&view.list.contains(active);
      shown.forEach(item=>{const key=text(item.id);if(!keep.has(key)){keep.add(key);desired.push(row(view,item,key));}});
      view.rows.forEach((entry,key)=>{if(!keep.has(key)){if(entry.removeImageListeners)entry.removeImageListeners();entry.node.remove();view.rows.delete(key);}});
      // Do not remove/reinsert unchanged stories during polling: that drops focus
      // from a headline in real browsers, even if it is the same DOM element.
      desired.forEach((node,index)=>{const current=view.list.children[index];if(current!==node)view.list.insertBefore(node,current||null);});
      view.list.hidden=shown.length===0;view.showAll.hidden=items.length<=VISIBLE_ITEMS;view.showAll.textContent=view.all?'Show fewer':'Show all '+items.length;view.showAll.setAttribute('aria-expanded',String(view.all));
      if(hadListFocus){
        const retained=desired.length&&(active===view.list||view.list.contains(active)&&safeStory(active.getAttribute('href')));
        if(!retained)view.summary.focus();else if(document.activeElement!==active)active.focus();
      }
      if(view.showAll.hidden&&document.activeElement===view.showAll)view.summary.focus();
      checkedText(view,feed);
    }
    function render(){
      if(disposed)return;
      let current=model||placeholder('loading');
      if(managerOptions(current)&&bundle){
        try{current=model=root.FarmhoodPlayerFeedData.build(bundle,{manager:state.manager});}catch(_error){current=model=placeholder('unavailable');}
      }
      renderPanel(league,current.league,'league');renderPanel(nfl,current.nfl,'nfl');
    }
    function failed(version){
      if(disposed||version!==requestVersion)return;
      if(bundle){loadFailed=true;rebuild();return;}
      model=placeholder('unavailable');render();
    }
    function update(snapshot){
      if(disposed)return Promise.resolve();
      const version=++requestVersion,valid=snapshot&&typeof snapshot==='object';
      const key=valid?[snapshot.leagueId,snapshot.season,snapshot.currentWeek].map(text).join(':'):'no-league';
      if(key!==snapshotKey){bundle=null;loadFailed=false;snapshotKey=key;model=placeholder('loading');render();}
      const data=root.FarmhoodPlayerFeedData;
      if(!data||typeof data.load!=='function'||typeof data.build!=='function'){failed(version);return Promise.resolve();}
      let pending;
      // The NFL wire is independent of league loading and can still work offline.
      try{pending=data.load(valid?snapshot:null);}catch(_error){failed(version);return Promise.resolve();}
      return Promise.resolve(pending).then(loaded=>{
        if(disposed||version!==requestVersion)return;
        if(!loaded||typeof loaded!=='object'){failed(version);return;}
        bundle=loaded;loadFailed=false;rebuild();
      },()=>failed(version));
    }
    function dispose(){
      if(disposed)return;disposed=true;requestVersion++;cleanup.forEach(remove=>remove());
      [league,nfl].forEach(view=>{view.rows.forEach(entry=>{if(entry.removeImageListeners)entry.removeImageListeners();});view.rows.clear();});
    }
    render();return {update,dispose};
  }
  return {mount};
});
