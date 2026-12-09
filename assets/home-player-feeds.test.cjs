const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');

test('homepage preserves the hero, starts the news wire independently, and feeds it later league snapshots',()=>{
  const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
  const scripts=['assets/live.js','assets/player-feed-data.js','assets/home-player-feeds.js','assets/app.js'].map(name=>html.indexOf('src="'+name));
  assert.ok(scripts.every((offset,index)=>offset>=0&&(!index||offset>scripts[index-1])));assert.match(html,/home-player-feeds\.css/);
  const home=app.slice(app.indexOf('function renderHome()'),app.indexOf('function mountHomeLive('));
  assert.ok(home.indexOf('app.appendChild(hero)')<home.indexOf('mountHomeLive(liveMount)'));
  assert.ok(home.indexOf('mountHomeLive(liveMount)')<home.indexOf('FarmhoodHomePlayerFeeds.mount(feedMount)'));
  assert.ok(home.indexOf('FarmhoodHomePlayerFeeds.mount(feedMount)')<home.indexOf('homePlayerFeeds.update(null)'));
  assert.ok(home.indexOf('homePlayerFeeds.update(null)')<home.indexOf('// ---- stat of the day ----'));
  const live=app.slice(app.indexOf('function mountHomeLive('),app.indexOf('/* ----------',app.indexOf('function mountHomeLive(')+1));
  assert.match(live,/homePlayerFeeds\.update\(snapshot\)/);assert.match(live,/homePlayerFeeds\.update\(null\)/);
  assert.ok(live.indexOf('homePlayerFeeds.update(null)')<live.indexOf('if(hasRendered)return'));
});

// Dependency-free DOM contract; fixtures are invented reports, not copied articles.
class Element{
  constructor(tag,document){Object.assign(this,{tagName:tag.toLowerCase(),ownerDocument:document,children:[],attributes:{},listeners:{},style:{},className:'',hidden:false,_text:'',_open:false});this.classList={add:(...names)=>{this.className=[...new Set(this.className.split(' ').filter(Boolean).concat(names))].join(' ');}};}
  set textContent(value){this._text=String(value);this.children.forEach(child=>child.parentNode=null);this.children=[];}get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
  set innerHTML(_){throw Error('Player-news strings must not become HTML.');}
  appendChild(child){if(child.parentNode)child.parentNode.removeChild(child);child.parentNode=this;this.children.push(child);return child;}
  insertBefore(child,before){this.moves=(this.moves||0)+1;if(child.parentNode)child.parentNode.removeChild(child);child.parentNode=this;const index=before?this.children.indexOf(before):-1;if(index<0)this.children.push(child);else this.children.splice(index,0,child);return child;}
  removeChild(child){if(this.ownerDocument.activeElement&&child.contains(this.ownerDocument.activeElement))this.ownerDocument.activeElement=null;this.children=this.children.filter(item=>item!==child);child.parentNode=null;return child;}remove(){if(this.parentNode)this.parentNode.removeChild(this);}
  setAttribute(name,value){this.attributes[name]=String(value);}getAttribute(name){return this.attributes[name]??(['id','href','src'].includes(name)?this[name]:null);}removeAttribute(name){delete this.attributes[name];if(['href','src'].includes(name))delete this[name];}
  addEventListener(type,listener){(this.listeners[type]||=[]).push(listener);}removeEventListener(type,listener){this.listeners[type]=(this.listeners[type]||[]).filter(item=>item!==listener);}
  emit(type,event={}){(this.listeners[type]||[]).slice().forEach(listener=>listener({target:this,preventDefault(){},...event}));}
  click(){this.emit('click');if(this.tagName==='summary'&&this.parentNode?.tagName==='details')this.parentNode.open=!this.parentNode.open;}
  set open(value){const changed=this._open!==!!value;this._open=!!value;if(changed)this.emit('toggle');}get open(){return this._open;}
  focus(){this.ownerDocument.activeElement=this;}contains(node){return this===node||this.children.some(child=>child.contains(node));}
  querySelectorAll(selector){
    const match=selector.match(/^([a-z]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i);if(!match)throw Error('Unsupported selector '+selector);
    const accepts=node=>(!match[1]||node.tagName===match[1])&&(!match[2]||node.className.split(' ').includes(match[2]))&&(!match[3]||(match[4]!=null?node.getAttribute(match[3])===match[4]:node.getAttribute(match[3])!=null));
    return this.children.flatMap(child=>[...(accepts(child)?[child]:[]),...child.querySelectorAll(selector)]);
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
}
const CHECKED=Date.parse('2026-12-01T18:00:00Z'),PUBLISHED=Date.parse('2026-12-01T16:30:00Z'),SUMMER=Date.parse('2026-07-01T18:00:00Z');
const report=(id,extra={})=>({id,playerId:'100',name:'Example Runner',position:'RB',team:'CHI',manager:'Manager 1',rosterId:1,image:'https://sleepercdn.com/content/nfl/players/thumb/100.jpg',headline:'Example Runner: Practices fully',summary:'The runner completed a full practice. Visit RotoWire.com for more analysis on this update.',publishedAt:PUBLISHED,url:'https://www.rotowire.com/football/player/example-runner-100',source:'RotoWire',...extra});
const feed=(items,extra={})=>({state:items.length?'ready':'empty',items,fetchedAt:CHECKED,stale:false,message:'',...extra});
function source(extra={}){return {season:2026,week:1,managers:[{rosterId:1,name:'Manager 1'},{rosterId:2,name:'Manager 2'}],league:feed([report('one'),report('two',{rosterId:2,manager:'Manager 2',playerId:'200',name:'Example Receiver'})]),nfl:feed([report('nfl-one',{manager:undefined,rosterId:undefined})]),...extra};}
const snapshot=(week=1)=>({leagueId:'123456789012345678',season:2026,currentWeek:week});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function harness(options={}){
  const document={activeElement:null};document.createElement=tag=>new Element(tag,document);const host=document.createElement('div'),loads=[],builds=[],mediaListeners=[],rootListeners={};
  const media={matches:options.wide!==false,addEventListener:(_type,listener)=>mediaListeners.push(listener),removeEventListener:(_type,listener)=>{const index=mediaListeners.indexOf(listener);if(index>=0)mediaListeners.splice(index,1);}};
  const context={document,innerWidth:options.wide===false?390:1600,module:{exports:{}},matchMedia:()=>{if(options.blockedMedia)throw Error('blocked');return media;},addEventListener:(type,listener)=>(rootListeners[type]||=[]).push(listener),removeEventListener:(type,listener)=>{rootListeners[type]=(rootListeners[type]||[]).filter(item=>item!==listener);},
    fetch(){throw Error('UI must not fetch.');},setInterval(){throw Error('UI must not poll.');},setTimeout(){throw Error('UI must not create timers.');},
    FarmhoodPlayerFeedData:{load(input){loads.push(input);return options.load?options.load(input):Promise.resolve(source());},build(input,selection){builds.push({...selection});return options.build?options.build(input,selection):{...input,league:{...input.league,items:input.league.items.filter(item=>selection.manager==='all'||String(item.rosterId)===selection.manager)}};}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('./home-player-feeds.js'),'utf8'),context);const controller=context.FarmhoodHomePlayerFeeds.mount(host);assert.equal(context.module.exports,context.FarmhoodHomePlayerFeeds);
  return {context,host,controller,document,loads,builds,mediaListeners,rootListeners,left:()=>host.querySelector('.home-feed-left'),right:()=>host.querySelector('.home-feed-right'),changeWidth(wide){media.matches=wide;context.innerWidth=wide?1600:390;mediaListeners.slice().forEach(listener=>listener({matches:wide}));}};
}

test('renders actual chronological news cards, not status alerts or add/drop trends',async()=>{
  const h=harness(),initial=h.host.children.slice();await h.controller.update(snapshot());
  assert.deepEqual(h.host.children,initial);assert.equal(h.left().querySelector('summary').textContent,'Farmhood player news');assert.equal(h.right().querySelector('summary').textContent,'Latest NFL updates');
  assert.match(h.left().textContent,/Practices fully/);assert.match(h.left().textContent,/completed a full practice/);assert.match(h.left().textContent,/On Manager 1/);
  assert.equal(h.host.querySelectorAll('.home-feed-status').length,0);assert.equal(h.host.querySelectorAll('.home-feed-toggle').length,0);assert.doesNotMatch(h.host.textContent,/trending|Listed Questionable| adds| drops/i);
  const row=h.left().querySelector('.home-feed-item');assert.deepEqual(row.children.map(child=>child.className),['home-feed-player','home-feed-headline','home-feed-excerpt','home-feed-published']);
  const headline=row.querySelector('.home-feed-headline');assert.equal(headline.href,report('one').url);assert.equal(headline.target,'_blank');assert.equal(headline.rel,'noopener noreferrer');
  assert.equal(row.querySelector('.home-feed-excerpt').textContent,report('one').summary);assert.equal(h.left().querySelector('ul').getAttribute('tabindex'),'0');
  assert.equal(h.loads.length,1);assert.equal(h.loads[0].currentWeek,1);assert.equal(h.builds[0].manager,'all');
});
test('manager filtering preserves the control, options, focus and current choice across refreshes',async()=>{
  const h=harness();await h.controller.update(snapshot());const select=h.left().querySelector('select'),options=select.children.slice();select.focus();select.value='2';select.emit('change');
  assert.equal(h.left().querySelectorAll('.home-feed-item').length,1);assert.match(h.left().textContent,/Example Receiver/);assert.equal(h.document.activeElement,select);
  await h.controller.update(snapshot());assert.equal(h.left().querySelector('select'),select);assert.deepEqual(select.children,options);assert.equal(select.value,'2');assert.equal(h.document.activeElement,select);assert.equal(h.builds.at(-1).manager,'2');
});
test('phone disclosures begin closed and retain explicit choices across refresh and width changes',async()=>{
  const h=harness({wide:false});assert.ok(h.host.querySelectorAll('details').every(node=>!node.open));
  h.left().querySelector('summary').click();await h.controller.update(snapshot());h.changeWidth(true);assert.equal(h.left().querySelector('details').open,true);assert.equal(h.right().querySelector('details').open,true);
  h.left().querySelector('summary').click();h.changeWidth(false);h.changeWidth(true);assert.equal(h.left().querySelector('details').open,false);assert.equal(h.right().querySelector('details').open,true);
});
test('native disclosures remain useful if matchMedia is blocked',async()=>{
  const h=harness({wide:false,blockedMedia:true});assert.equal(h.left().querySelector('details').open,false);h.left().querySelector('summary').click();await h.controller.update(snapshot());assert.equal(h.left().querySelector('details').open,true);h.controller.dispose();assert.equal(h.rootListeners.resize.length,0);
});
test('publication and feed-check times remain distinct and use actual Chicago CST/CDT offsets',async()=>{
  const h=harness();await h.controller.update(snapshot());const published=h.right().querySelector('.home-feed-published'),checked=h.right().querySelector('.home-feed-checked');
  assert.match(published.textContent,/Published Dec 1, 2026, 10:30 AM CST/);assert.match(checked.textContent,/Feed checked Dec 1, 2026, 12:00 PM CST/);assert.equal(published.querySelector('time').dateTime,new Date(PUBLISHED).toISOString());assert.equal(checked.querySelector('time').dateTime,new Date(CHECKED).toISOString());
  const summer=harness({load:()=>Promise.resolve(source({nfl:feed([report('summer',{publishedAt:SUMMER-3600000})],{fetchedAt:SUMMER})}))});await summer.controller.update(snapshot());assert.match(summer.right().textContent,/Published Jul 1, 2026, 12:00 PM CDT/);assert.match(summer.right().textContent,/Feed checked Jul 1, 2026, 1:00 PM CDT/);
});
test('null league snapshots still load NFL news and never claim current Farmhood ownership',async()=>{
  const h=harness({load:input=>Promise.resolve(input?source():source({managers:[],league:feed([],{state:'unavailable',fetchedAt:null,message:'Current ownership unavailable.'}),nfl:feed([report('independent',{manager:undefined,rosterId:undefined,playerId:undefined,image:undefined})])}))});
  await h.controller.update(null);assert.equal(h.loads[0],null);assert.match(h.left().textContent,/Current ownership unavailable/);assert.equal(h.left().querySelector('select').disabled,true);assert.equal(h.right().querySelectorAll('.home-feed-item').length,1);assert.doesNotMatch(h.right().textContent,/On Manager/);
});
test('empty source results, incomplete ownership and unavailable feeds have different messages',async()=>{
  for(const [input,want] of [[source({league:feed([],{message:'No selected roster reports in the latest five items.'})}),/latest five items/],[source({league:feed([],{missingMetadataCount:2,message:'Player matching is incomplete.'})}),/2 rostered players; related news may be missing/],[source({league:feed([],{state:'unavailable',fetchedAt:null,stale:true})}),/temporarily unavailable/]]){
    const h=harness({load:()=>Promise.resolve(input)});await h.controller.update(snapshot());assert.match(h.left().textContent,want);assert.doesNotMatch(h.left().textContent,/healthy|no injuries|saved reports/i);
  }
});
test('first failures and absent sources never invent saved reports or successful timestamps',async()=>{
  for(const setup of ['reject','throw','missing']){
    const h=harness({load:()=>setup==='throw'?(()=>{throw Error('offline');})():Promise.reject(Error('offline'))});if(setup==='missing')h.context.FarmhoodPlayerFeedData=undefined;
    await h.controller.update(snapshot());assert.match(h.right().textContent,/unavailable/);assert.doesNotMatch(h.right().textContent,/Showing saved|1970|Feed checked Dec/);
  }
});
test('same-week refresh failures retain reports and original check times through filter changes',async()=>{
  let failed=false;const h=harness({load:()=>failed?Promise.reject(Error('offline')):Promise.resolve(source())});await h.controller.update(snapshot());failed=true;await h.controller.update(snapshot());
  assert.match(h.left().textContent,/Showing saved reports/);assert.match(h.left().textContent,/Dec 1, 2026, 12:00 PM CST/);
  const select=h.left().querySelector('select');select.value='2';select.emit('change');assert.match(h.left().textContent,/Example Receiver/);assert.match(h.left().textContent,/may be out of date/);assert.equal(select.value,'2');
});
test('an older null/weekly completion cannot replace a newer league snapshot',async()=>{
  const first=deferred(),second=deferred();let count=0;const h=harness({load:()=>++count===1?first.promise:second.promise});
  const older=h.controller.update(null),newer=h.controller.update(snapshot(2));second.resolve(source({week:2,league:feed([report('current',{headline:'Current roster report'})])}));await newer;
  first.resolve(source({week:1,league:feed([report('old',{headline:'Old roster report'})])}));await older;assert.match(h.left().textContent,/Current roster report/);assert.doesNotMatch(h.left().textContent,/Old roster report/);
});
test('the newest reports sort first and multiple updates about one player remain separate',async()=>{
  const items=[report('older',{headline:'Older report',publishedAt:PUBLISHED-1000}),report('newer',{headline:'Newer report',publishedAt:PUBLISHED})];const h=harness({load:()=>Promise.resolve(source({league:feed(items)}))});await h.controller.update(snapshot());
  assert.deepEqual(h.left().querySelectorAll('.home-feed-headline').map(node=>node.textContent),['Newer report','Older report']);
});
test('unchanged polling does not move story rows or lose headline focus; reordering restores retained focus',async()=>{
  let items=[report('first',{publishedAt:PUBLISHED}),report('second',{publishedAt:PUBLISHED-1000})];
  const h=harness({load:()=>Promise.resolve(source({league:feed(items)}))});await h.controller.update(snapshot());const list=h.left().querySelector('ul'),headline=h.left().querySelector('.home-feed-headline'),moves=list.moves;headline.focus();
  await h.controller.update(snapshot());assert.equal(list.moves,moves);assert.equal(h.document.activeElement,headline);
  items=[report('first',{publishedAt:PUBLISHED-2000}),report('second',{publishedAt:PUBLISHED})];await h.controller.update(snapshot());assert.ok(list.moves>moves);assert.equal(h.document.activeElement,headline);assert.equal(list.children[1].querySelector('.home-feed-headline'),headline);
});
test('when a focused report leaves the recent feed, focus returns to its visible panel summary',async()=>{
  let items=[report('first')];const h=harness({load:()=>Promise.resolve(source({league:feed(items)}))});await h.controller.update(snapshot());h.left().querySelector('.home-feed-headline').focus();items=[];await h.controller.update(snapshot());assert.equal(h.document.activeElement,h.left().querySelector('summary'));
});
test('show-all and unchanged report nodes survive refresh; hiding a focused control restores visible focus',async()=>{
  let items=Array.from({length:7},(_,i)=>report('story-'+i,{publishedAt:PUBLISHED-i*1000}));const h=harness({load:()=>Promise.resolve(source({league:feed(items)}))});await h.controller.update(snapshot());
  const button=h.left().querySelector('.home-feed-show-all'),first=h.left().querySelector('.home-feed-item');assert.equal(h.left().querySelectorAll('.home-feed-item').length,5);assert.equal(button.textContent,'Show all 7');button.click();await h.controller.update(snapshot());
  assert.equal(h.left().querySelectorAll('.home-feed-item').length,7);assert.equal(h.left().querySelector('.home-feed-item'),first);assert.equal(button.getAttribute('aria-expanded'),'true');
  button.focus();items=items.slice(0,2);await h.controller.update(snapshot());assert.equal(button.hidden,true);assert.equal(h.document.activeElement,h.left().querySelector('summary'));
});
test('source attribution and limited-coverage notice stay visible outside collapsed panels',async()=>{
  const h=harness({wide:false});await h.controller.update(snapshot());for(const side of [h.left(),h.right()]){
    const note=side.querySelector('.home-feed-attribution');assert.equal(note.parentNode,side);assert.match(note.textContent,/RotoWire/);assert.match(note.textContent,/Limited recent reports, not a complete archive/);assert.equal(note.querySelector('a').href,'https://www.rotowire.com/rss/');assert.equal(note.querySelector('a').rel,'noopener noreferrer');
  }
});
test('all report text is plain text; untrusted story/image hosts are not fetched or linked',async()=>{
  const items=[report('unsafe',{name:'<script>Name</script>',headline:'<img src=x onerror=alert(1)>',summary:'<b>Supplied text only</b>',manager:'<b>Manager</b>',url:'javascript:alert(1)',image:'https://evil.test/track.jpg'}),report('same-host',{url:'https://www.rotowire.com@evil.test/football/player/fake',image:'javascript:alert(1)'})];
  const h=harness({load:()=>Promise.resolve(source({league:feed(items)}))});await h.controller.update(snapshot());assert.match(h.left().textContent,/<img src=x/);assert.match(h.left().textContent,/<b>Supplied text only<\/b>/);assert.equal(h.host.querySelectorAll('script').length,0);assert.equal(h.left().querySelectorAll('img').length,0);
  for(const link of h.left().querySelectorAll('.home-feed-headline')){assert.equal(link.getAttribute('href'),undefined);assert.equal(link.getAttribute('aria-disabled'),'true');}
});
test('images load eagerly beneath an initials fallback and failed URLs never break the card',async()=>{
  const h=harness();await h.controller.update(snapshot());const row=h.left().querySelector('.home-feed-item'),image=row.querySelector('img'),fallback=row.querySelector('.home-feed-initials');assert.equal(image.loading,'eager');assert.equal(image.hidden,true);assert.equal(fallback.hidden,false);assert.equal(image.alt,'');assert.equal(image.referrerPolicy,'no-referrer');image.emit('load');assert.equal(image.hidden,false);assert.equal(fallback.hidden,true);image.emit('error');assert.equal(row.querySelector('img'),null);assert.equal(fallback.hidden,false);
});
test('invalid dates are explicitly unavailable and never borrowed from the feed-check time',async()=>{
  const h=harness({load:()=>Promise.resolve(source({nfl:feed([report('invalid',{publishedAt:'invalid'})],{fetchedAt:null})}))});await h.controller.update(snapshot());assert.match(h.right().textContent,/Publication time unavailable/);assert.match(h.right().textContent,/No successful feed check available/);assert.equal(h.right().querySelectorAll('time').length,0);
});
test('removed managers fall back to all; transient missing manager data retains the previous selection',async()=>{
  let current=source();const h=harness({load:()=>Promise.resolve(current)});await h.controller.update(snapshot());const select=h.left().querySelector('select');select.value='2';select.emit('change');
  current=source({managers:[],league:feed([],{state:'unavailable',message:'Ownership unavailable.'})});await h.controller.update(snapshot());assert.equal(select.value,'2');assert.equal(select.disabled,true);
  current=source({managers:[{rosterId:1,name:'Manager 1'}]});await h.controller.update(snapshot());assert.equal(select.value,'all');assert.equal(select.disabled,false);assert.equal(h.builds.at(-1).manager,'all');
});
test('dispose removes media/control/photo listeners and ignores pending or later updates',async()=>{
  const pending=deferred();let current=Promise.resolve(source());const h=harness({load:()=>current});await h.controller.update(snapshot());const image=h.left().querySelector('img'),select=h.left().querySelector('select');current=pending.promise;const update=h.controller.update(snapshot()),before=h.host.textContent;h.controller.dispose();h.controller.dispose();
  assert.equal(h.mediaListeners.length,0);assert.equal(image.listeners.load.length,0);assert.equal(image.listeners.error.length,0);select.value='2';select.emit('change');pending.resolve(source({league:feed([report('late',{headline:'Late report'})])}));await update;await h.controller.update(snapshot(2));assert.equal(h.host.textContent,before);assert.equal(h.loads.length,2);
});
