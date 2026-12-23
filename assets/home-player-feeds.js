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
  function compactChicago(date){
    const day=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric'}).format(date);
    const time=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'}).format(date);
    return day+' · '+time;
  }
  function mount(host){
    if(!host||typeof host.appendChild!=='function')throw new TypeError('A player-news host is required.');
    const document=host.ownerDocument||host.document||root.document,cleanup=[];
    const state={manager:'all'};
    let disposed=false,requestVersion=0,bundle=null,loadFailed=false,snapshotKey=null,model=null,media=null,managerSignature='';
    let activeEntry=null,pinned=false,modal=false,previewHovered=false,previewFocused=false,openTimer=null,closeTimer=null,pendingEntry=null,suppressFocus=false,previewPhone=false;
    function element(tag,className,content){
      const node=document.createElement(tag);if(className)node.className=className;if(content!=null)node.textContent=content;return node;
    }
    function listen(node,type,callback,options){
      if(!node||typeof node.addEventListener!=='function')return;
      node.addEventListener(type,callback,options);cleanup.push(()=>node.removeEventListener(type,callback,options));
    }
    function isWide(){return media?media.matches:Number(root.innerWidth)>=900;}
    function isPhone(){return Number(root.innerWidth)<=800;}
    function stopOpen(){if(openTimer!=null&&typeof root.clearTimeout==='function')root.clearTimeout(openTimer);openTimer=null;pendingEntry=null;}
    function stopClose(){if(closeTimer!=null&&typeof root.clearTimeout==='function')root.clearTimeout(closeTimer);closeTimer=null;}
    function delay(callback,ms){if(typeof root.setTimeout==='function')return root.setTimeout(callback,ms);callback();return null;}
    try{if(typeof root.matchMedia==='function')media=root.matchMedia('(min-width: 900px)');}catch(_error){}
    host.textContent='';host.classList.add('home-player-feeds');
    // One body-level preview cannot be clipped by either scrollable side rail.
    const preview=element('dialog','home-news-preview');preview.id='home-news-preview-'+(++nextId);preview.hidden=true;preview.setAttribute('role','dialog');
    const previewHeader=element('div','home-news-preview-header'),previewPhoto=element('span','home-news-preview-photo home-feed-photo');previewPhoto.setAttribute('aria-hidden','true');
    const previewFallback=element('span','home-feed-initials'),previewCopy=element('div','home-news-preview-copy');
    const previewName=element('strong','home-news-preview-name'),previewMeta=element('p','home-news-preview-meta');
    const previewTitle=element('h3','home-news-preview-title');previewTitle.id=preview.id+'-title';preview.setAttribute('aria-labelledby',previewTitle.id);
    const previewExcerpt=element('p','home-news-preview-excerpt');previewExcerpt.id=preview.id+'-excerpt';preview.setAttribute('aria-describedby',previewExcerpt.id);
    const previewChecked=element('p','home-news-preview-checked');previewChecked.id=preview.id+'-checked';preview.setAttribute('aria-describedby',previewExcerpt.id+' '+previewChecked.id);
    const previewPublished=element('p','home-news-preview-published'),previewSource=element('a','home-news-preview-source','Read original report on RotoWire →');
    previewSource.target='_blank';previewSource.rel='noopener noreferrer';
    const previewClose=element('button','home-news-preview-close','×');previewClose.type='button';previewClose.style.minHeight='44px';previewClose.setAttribute('aria-label','Close player report');
    previewPhoto.appendChild(previewFallback);previewCopy.appendChild(previewName);previewCopy.appendChild(previewMeta);previewHeader.appendChild(previewPhoto);previewHeader.appendChild(previewCopy);previewHeader.appendChild(previewClose);
    [previewHeader,previewTitle,previewExcerpt,previewPublished,previewChecked,previewSource].forEach(node=>preview.appendChild(node));
    (document.body||host.parentNode||host).appendChild(preview);
    const previewImage={photo:previewPhoto,fallback:previewFallback,image:null,imageURL:'',removeImageListeners:null};
    function publishedText(node,item,compact){
      const date=dateOf(item.publishedAt);node.textContent=compact?'':'RotoWire · ';
      if(date){
        const full='Published '+chicago(date),time=element('time','',compact?compactChicago(date):full);time.dateTime=date.toISOString();time.title=full;time.setAttribute('aria-label',full);node.appendChild(time);
      }else node.appendChild(element('span','','Publication time unavailable'));
    }
    function fillPreview(entry){
      const item=entry.item,name=text(item.name)||'NFL player';previewName.textContent=name;previewFallback.textContent=initials(name);
      previewMeta.textContent=[text(item.position),text(item.team),text(item.manager)?'On '+text(item.manager):''].filter(Boolean).join(' · ');previewMeta.hidden=!previewMeta.textContent;
      previewTitle.textContent=text(item.headline)||'Player update';previewExcerpt.textContent=text(item.summary);previewExcerpt.hidden=!previewExcerpt.textContent;
      publishedText(previewPublished,item,false);
      checkedText({checked:previewChecked},entry.view.feed||{});
      const url=safeStory(item.url);previewSource.hidden=!url;if(url)previewSource.href=url;else previewSource.removeAttribute('href');
      setImage(previewImage,safeImage(item.image));
    }
    function positionPreview(){
      if(disposed||!activeEntry||preview.hidden)return;
      if(modal||isPhone()){preview.style.left='';preview.style.top='';preview.style.width='';preview.style.maxHeight='';return;}
      if(typeof activeEntry.button.getBoundingClientRect!=='function')return;
      const anchor=activeEntry.button.getBoundingClientRect(),vw=Number(root.innerWidth)||1024,vh=Number(root.innerHeight)||800;
      const width=Math.min(340,Math.max(1,vw-24));preview.style.width=width+'px';
      const nav=typeof document.querySelector==='function'?document.querySelector('.nav'):null;
      const navBottom=nav&&typeof nav.getBoundingClientRect==='function'?nav.getBoundingClientRect().bottom:0;
      const topBound=Math.max(12,Math.min(vh-24,Number(navBottom)||0)+12);
      preview.style.maxHeight=Math.max(1,vh-topBound-12)+'px';
      const measured=typeof preview.getBoundingClientRect==='function'?preview.getBoundingClientRect().height:400,height=Math.min(measured||400,Math.max(1,vh-topBound-12));
      let x=(anchor.left+anchor.right)/2<vw/2?anchor.right+12:anchor.left-width-12;
      if(x+width>vw-12&&anchor.left-width-12>=12)x=anchor.left-width-12;
      else if(x<12&&anchor.right+12+width<=vw-12)x=anchor.right+12;
      x=Math.max(12,Math.min(x,vw-width-12));
      const y=Math.max(topBound,Math.min(anchor.top,vh-height-12));preview.style.left=Math.round(x)+'px';preview.style.top=Math.round(y)+'px';
    }
    function dismissPreview(restoreFocus,summaryOnly){
      stopOpen();stopClose();const prior=activeEntry;if(!prior)return;
      const wasModal=modal;activeEntry=null;pinned=false;modal=false;previewHovered=false;previewFocused=false;prior.button.setAttribute('aria-expanded','false');
      suppressFocus=true;
      if(wasModal&&typeof preview.close==='function'){try{preview.close();}catch(_error){}}
      preview.hidden=true;preview.removeAttribute('open');preview.open=false;preview.setAttribute('aria-modal','false');preview.setAttribute('data-mode','hidden');
      if(restoreFocus){
        const target=!summaryOnly&&prior.view.rows.get(prior.key)===prior&&!prior.view.list.hidden&&prior.view.details.open?prior.button:prior.view.summary;
        target.focus();
      }
      suppressFocus=false;
    }
    function openPreview(entry,pin){
      if(disposed||!entry||entry.view.rows.get(entry.key)!==entry)return;
      if(pinned&&activeEntry!==entry&&!pin)return;
      stopOpen();stopClose();
      if(activeEntry&&activeEntry!==entry)activeEntry.button.setAttribute('aria-expanded','false');
      const wasModal=modal;activeEntry=entry;pinned=!!pin;modal=pinned&&isPhone();previewPhone=isPhone();previewHovered=false;previewFocused=false;
      fillPreview(entry);preview.hidden=false;entry.button.setAttribute('aria-expanded','true');preview.setAttribute('aria-modal',String(modal));preview.setAttribute('data-mode',modal?'modal':pinned?'pinned':'hover');
      if(modal){
        if(!wasModal){preview.removeAttribute('open');preview.open=false;try{if(typeof preview.showModal==='function')preview.showModal();else preview.open=true;}catch(_error){preview.open=true;}}
      }else{preview.setAttribute('open','');preview.open=true;}
      positionPreview();if(pin)previewClose.focus();
    }
    function scheduleClose(){
      stopClose();if(!activeEntry||pinned||activeEntry.hovered||activeEntry.focused||previewHovered||previewFocused)return;
      closeTimer=delay(()=>{closeTimer=null;if(activeEntry&&!pinned&&!activeEntry.hovered&&!activeEntry.focused&&!previewHovered&&!previewFocused)dismissPreview(false);},250);
    }
    function hoverEntry(entry,event){
      if(isPhone()||event&&event.pointerType==='touch'||pinned)return;entry.hovered=true;stopClose();stopOpen();pendingEntry=entry;
      openTimer=delay(()=>{openTimer=null;const pending=pendingEntry;pendingEntry=null;if(pending&&pending.hovered)openPreview(pending,false);},200);
    }
    listen(preview,'pointerenter',()=>{previewHovered=true;stopClose();});
    listen(preview,'pointerleave',()=>{previewHovered=false;scheduleClose();});
    listen(preview,'focusin',()=>{previewFocused=true;stopClose();});
    listen(preview,'focusout',event=>{if(!preview.contains(event.relatedTarget)){previewFocused=false;scheduleClose();}});
    listen(previewClose,'click',()=>dismissPreview(true));
    listen(preview,'cancel',event=>{event.preventDefault();dismissPreview(true);});
    listen(preview,'close',()=>{if(activeEntry&&!preview.open)dismissPreview(true);});
    listen(preview,'click',event=>{
      if(!modal||event.target!==preview||typeof preview.getBoundingClientRect!=='function'||!Number.isFinite(event.clientX)||!Number.isFinite(event.clientY))return;
      const rect=preview.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dismissPreview(true);
    });
    listen(document,'keydown',event=>{
      if(!activeEntry)return;
      if(event.key==='Escape'){event.preventDefault();dismissPreview(true);return;}
      if(modal&&event.key==='Tab'){
        const first=previewSource.hidden?previewClose:previewSource,last=previewClose,active=document.activeElement;
        if(event.shiftKey&&(active===first||!preview.contains(active))){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&(active===last||!preview.contains(active))){event.preventDefault();first.focus();}
      }
    });
    listen(document,'pointerdown',event=>{if(activeEntry&&!preview.contains(event.target)&&!activeEntry.button.contains(event.target))dismissPreview(false);});
    listen(root,'scroll',positionPreview,true);
    listen(root,'resize',()=>{
      if(activeEntry&&isPhone()!==previewPhone){const focusOwned=preview.contains(document.activeElement)||activeEntry.button.contains(document.activeElement);dismissPreview(focusOwned,true);}
      else positionPreview();
    });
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
      const teaser=element('span','home-feed-teaser');
      const view={details,summary,teaser,controls,message,metadata,list,showAll,checked,rows:new Map(),all:false,userOpen:false,autoOpen:isWide()};
      details.open=view.autoOpen;
      listen(summary,'click',()=>{if(!disposed)view.userOpen=true;});
      listen(summary,'keydown',event=>{if(!disposed&&(event.key==='Enter'||event.key===' '))view.userOpen=true;});
      listen(details,'toggle',()=>{
        if(!disposed&&details.open!==view.autoOpen)view.userOpen=true;
        if(!details.open&&pendingEntry&&pendingEntry.view===view)stopOpen();
        if(!details.open&&activeEntry&&activeEntry.view===view)dismissPreview(preview.contains(document.activeElement),true);
      });
      listen(showAll,'click',()=>{if(!disposed){view.all=!view.all;render();}});
      return view;
    }
    const league=panel('left','Farmhood player news','Latest reports about rostered players');
    const nfl=panel('right','Other NFL updates','More recent player reports');
    const managerLabel=element('label','','Manager '),managerSelect=element('select','home-feed-select');
    managerSelect.setAttribute('aria-label','Farmhood news manager');managerSelect.style.minHeight='44px';
    const allManagers=element('option','','All managers');allManagers.value='all';managerSelect.appendChild(allManagers);managerSelect.value='all';
    managerLabel.appendChild(managerSelect);league.controls.appendChild(managerLabel);nfl.controls.hidden=true;
    listen(managerSelect,'change',()=>{
      if(disposed)return;
      dismissPreview(false);
      const value=text(managerSelect.value);
      state.manager=value==='all'||/^\d{1,3}$/.test(value)?value:'all';managerSelect.value=state.manager;rebuild();
    });
    function updateTeaser(view){
      // Only attach an excerpt on small screens. The wide rails retain their original summaries.
      if(root.innerWidth<=720&&view.teaser.textContent){
        if(!view.summary.contains(view.teaser))view.summary.appendChild(view.teaser);
      }else view.teaser.remove();
    }
    listen(root,'resize',()=>{updateTeaser(league);updateTeaser(nfl);});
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
        const button=element('button','home-news-card'),headline=element('span','home-feed-headline'),published=element('span','home-feed-published');
        button.type='button';button.style.minHeight='44px';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',preview.id);
        photo.appendChild(fallback);copy.appendChild(name);copy.appendChild(meta);player.appendChild(photo);player.appendChild(copy);
        button.appendChild(player);button.appendChild(headline);button.appendChild(published);node.appendChild(button);
        entry={node,button,view,key,item,photo,fallback,name,meta,headline,published,image:null,imageURL:'',removeImageListeners:null,hovered:false,focused:false};view.rows.set(key,entry);
        const bindings=[];
        const bind=(type,handler)=>{button.addEventListener(type,handler);bindings.push(()=>button.removeEventListener(type,handler));};
        bind('pointerenter',event=>hoverEntry(entry,event));
        bind('pointerleave',()=>{entry.hovered=false;if(pendingEntry===entry)stopOpen();if(activeEntry===entry)scheduleClose();});
        bind('focus',()=>{entry.focused=true;if(!suppressFocus&&!isPhone()&&!pinned)openPreview(entry,false);});
        bind('blur',()=>{entry.focused=false;if(activeEntry===entry)scheduleClose();});
        bind('click',()=>{if(activeEntry===entry&&pinned)dismissPreview(true);else openPreview(entry,true);});
        entry.removeCardListeners=()=>bindings.forEach(remove=>remove());
      }
      entry.item=item;
      const name=text(item.name)||'NFL player';entry.name.textContent=name;entry.fallback.textContent=initials(name);
      entry.meta.textContent=[text(item.position),text(item.team),text(item.manager)?'On '+text(item.manager):''].filter(Boolean).join(' · ');entry.meta.hidden=!entry.meta.textContent;
      const fullHeadline=text(item.headline)||'Player update',prefix=name+':';entry.headline.textContent=fullHeadline.startsWith(prefix)?fullHeadline.slice(prefix.length).trim():fullHeadline;
      entry.button.setAttribute('aria-label','Read player update: '+fullHeadline);publishedText(entry.published,item,true);
      setImage(entry,safeImage(item.image));if(activeEntry===entry){fillPreview(entry);positionPreview();}return entry.node;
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
      view.feed=feed;
      const unavailable=!feed.state||/^(unavailable|error|unknown)$/i.test(feed.state);
      const items=(!unavailable&&Array.isArray(feed.items)?feed.items:[]).filter(item=>item&&text(item.id)&&text(item.headline))
        .slice().sort((a,b)=>(dateOf(b.publishedAt)?.getTime()||0)-(dateOf(a.publishedAt)?.getTime()||0));
      view.teaser.textContent=items.length?(feed.stale?'Saved report · ':'')+text(items[0].headline):'';
      updateTeaser(view);
      const fallback=feed.state==='loading'?'Checking player-news reports…':unavailable?'Player news is temporarily unavailable.':items.length?'':kind==='league'?'No reports in the latest public feed match the selected Farmhood roster.':'No recent player reports were supplied by RotoWire.';
      let message=text(feed.message)||fallback;
      if(feed.stale&&!unavailable&&dateOf(feed.fetchedAt))message+=(message?' ':'')+'Showing saved reports; a fresh feed check is unavailable.';
      view.message.textContent=message;view.message.hidden=!message;
      const missing=kind==='league'?nonnegativeCount(feed.missingMetadataCount):0;
      view.metadata.textContent=missing?'Details are unavailable for '+missing.toLocaleString('en-US')+' rostered '+(missing===1?'player':'players')+'; related news may be missing.':'';view.metadata.hidden=!missing;
      const shown=view.all?items:items.slice(0,VISIBLE_ITEMS),keep=new Set(),desired=[];
      const active=document.activeElement,hadListFocus=!!active&&view.list.contains(active);
      shown.forEach(item=>{const key=text(item.id);if(!keep.has(key)){keep.add(key);desired.push(row(view,item,key));}});
      view.rows.forEach((entry,key)=>{
        if(keep.has(key))return;
        const focusOwned=preview.contains(document.activeElement)||entry.button.contains(document.activeElement);
        if(entry.removeImageListeners)entry.removeImageListeners();if(entry.removeCardListeners)entry.removeCardListeners();entry.node.remove();view.rows.delete(key);
        if(activeEntry===entry)dismissPreview(focusOwned,true);
      });
      // Do not remove/reinsert unchanged stories during polling: that drops focus
      // from a headline in real browsers, even if it is the same DOM element.
      desired.forEach((node,index)=>{const current=view.list.children[index];if(current!==node)view.list.insertBefore(node,current||null);});
      view.list.hidden=shown.length===0;view.showAll.hidden=items.length<=VISIBLE_ITEMS;view.showAll.textContent=view.all?'Show fewer':'Show all '+items.length;view.showAll.setAttribute('aria-expanded',String(view.all));
      if(hadListFocus){
        const retained=desired.length&&(active===view.list||view.list.contains(active));
        if(!retained)view.summary.focus();else if(document.activeElement!==active){suppressFocus=true;active.focus();suppressFocus=false;}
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
      if(disposed)return;disposed=true;requestVersion++;dismissPreview(false);stopOpen();stopClose();cleanup.forEach(remove=>remove());
      [league,nfl].forEach(view=>{view.rows.forEach(entry=>{if(entry.removeImageListeners)entry.removeImageListeners();if(entry.removeCardListeners)entry.removeCardListeners();});view.rows.clear();});
      if(previewImage.removeImageListeners)previewImage.removeImageListeners();preview.remove();
    }
    render();return {update,dispose};
  }
  return {mount};
});
