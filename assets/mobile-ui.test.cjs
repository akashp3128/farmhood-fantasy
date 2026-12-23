const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const live = require('./live.js');
const {Element} = require('../tests/helpers/renderer-dom.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));

function snapshot() {
  const rosters = ['Alpha','Bravo','Charlie','Delta','Echo'].map((name,i) =>
    ({rosterId:i+1, name, wins:7, losses:7, ties:0, pf:1200-i}));
  const matchups = rosters.map(({rosterId},i) => ({
    rosterId, matchupId:[29,13,29,13,null][i], points:[102,0,109,null,15][i],
    starters:['p'+rosterId], starterPoints:[i+1]
  }));
  return {leagueId:'league',season:2026,currentWeek:15,regularSeasonWeeks:14,status:'in_season',
    fetchedAt:1796846400000,rosters,matchups,rosterPositions:['QB']};
}

function harness({phone=true, storage=new Map(), url='index.html'}={}) {
  const events={}, timers=[], requests=[], changes=[], prior=[];
  const document={activeElement:null, hidden:false};
  document.createElement=tag=>new Element(tag,document);
  document.createTextNode=text=>Object.assign(document.createElement('text'),{textContent:text});
  document.body=document.createElement('body');
  const app=document.body.appendChild(document.createElement('main'));
  const add=(parent,tag,cls)=>parent.appendChild(Object.assign(document.createElement(tag),{className:cls}));
  const title=add(app,'h1','title'); title.textContent='Desktop scoreboard';
  const on=(type,fn)=>(events[type]||=[]).push(fn);
  const emit=(type,e={})=>(events[type]||[]).forEach(fn=>fn(e));
  const media={matches:phone,addEventListener:(_,fn)=>changes.push(fn)};
  document.addEventListener=on;
  document.querySelector=s=>s==='.page-intro .title'?title:app.querySelector(s);
  let current=snapshot();
  const context={document, URLSearchParams, Intl, Date, LEAGUE:{}, scrollY:0,
    location:new URL(url,'https://example.test/'), matchMedia:()=>media, addEventListener:on,
    scrollTo:({top})=>{context.scrollY=top;},setInterval:fn=>timers.push(fn),clearInterval(){},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    FarmhoodLive:{...live, load:async()=>current, loadWeek:async w=>{requests.push(w);return current.matchups;},
      loadPlayers:async()=>({source:'unavailable',players:{},games:{}})},
    fetch:async path=>{requests.push(path);return {ok:true,json:async()=>({articles:[
      {articleId:'older',title:'Old',publishedAt:'2026-12-02',status:'published'},
      {articleId:'preview-14',title:'Latest',publishedAt:'2026-12-11',status:'published'},
      {articleId:'newer',title:'Not released',publishedAt:'2026-12-12',status:'draft'}]})};}
  };
  context.history={state:null,replaceState(state,_,to){this.state=state;context.location=new URL(to,context.location);},
    pushState(state,_,to){prior.push([this.state,context.location]);this.replaceState(state,_,to);},
    back(){[this.state,context.location]=prior.pop();emit('popstate',{state:this.state});}};
  context.window=context;
  for(const file of ['app.js','mobile-home.js'])vm.runInNewContext(fs.readFileSync(require.resolve('./'+file),'utf8'),context,{filename:file});
  return {context,app,document,requests,emit,resize(matches){media.matches=matches;changes.forEach(fn=>fn(media));},
    set(value){current=value;},async poll(){await timers[0]();await settle();},
    home(){
      title.remove();
      add(app,'section','home-announcement');
      add(add(app,'section','hero'),'h1','hero-head').textContent='History';
      add(app,'section','live-home');
      add(app,'section','home-player-feeds');
      add(app,'section','home-current-section');
      const original=[...app.children], controller=context.FarmhoodMobileHome.mount(app);
      controller.update(current);
      return {original,controller};
    },
    async board(){
      const node=add(app,'section','live-matchups');
      context.mountLiveMatchups(node,add(app,'details','archive-panel'));await settle();return node;
    }};
}

test('phone Home reorders real nodes, restores the exact desktop heading/order, and reads only the Press index',async()=>{
  const h=harness({phone:false}),{original,controller}=h.home();
  const desktop=h.app.querySelector('h1');
  assert.deepEqual(h.requests,[]);
  h.resize(true);await settle();
  assert.deepEqual(h.app.children.slice(0,4).map(n=>n.className),['mh-week','home-player-feeds','mh-press','live-home']);
  assert.deepEqual(h.app.querySelectorAll('h1').map(n=>n.textContent),['This week']);
  assert.equal(h.app.querySelector('.hero-head').tagName,'H2');
  assert.equal(h.app.querySelector('.mh-story').href,'press.html?edition=preview-14');
  const card=h.app.querySelector('.mh-scorecard');card.focus();controller.update(snapshot());
  assert.equal(h.app.querySelector('.mh-scorecard'),card);
  h.resize(false);assert.equal(h.app.querySelector('h1'),desktop);
  assert.ok(h.app.children.every((child,i)=>child===original[i]));
  assert.equal(h.app.children.length,original.length);
  h.resize(true);assert.deepEqual(h.requests,['content/articles/index.json']);
});

test('Home selection survives reload, is scoped by league, and falls back in memory if device storage is blocked',async()=>{
  for(const blocked of [false,true]){
    const storage=blocked?null:new Map(),h=harness({storage}),{controller}=h.home();
    const select=h.app.querySelector('select');select.value='1';await select.emit('change');
    assert.equal(h.app.querySelector('.mh-scorecard').href,'matchups.html?week=15&matchup=29');
    controller.update(snapshot());assert.equal(select.value,'1');
    const fresh=harness({storage});fresh.home();
    assert.equal(fresh.app.querySelector('select').value,blocked?'':'1');
    if(!blocked)assert.equal(storage.get('farmhood:mobile-manager:2026:league'),'1');
    controller.update({...snapshot(),leagueId:'new'});assert.equal(select.value,'');
    select.value='5';await select.emit('change');assert.equal(h.app.querySelector('.mh-scorecard').tagName,'DIV');
    assert.match(h.app.textContent,/No opponent posted/);
    select.value='';await select.emit('change');assert.equal(h.app.querySelectorAll('.mh-scorecard').length,2);
  }
});

test('Home keeps zero, unavailable points and stale snapshots distinct and restores focus after score changes',()=>{
  const h=harness(),{controller}=h.home();
  const card=h.app.querySelector('.mh-scorecard');card.focus();
  assert.deepEqual(card.querySelectorAll('strong').map(n=>n.textContent),['0.0','—']);
  assert.match(card.textContent,/Scores pending/);
  const next=snapshot();next.matchups[3].points=13;controller.update(next);
  assert.equal(h.document.activeElement,h.app.querySelector('.mh-scorecard'));
  controller.update(null);
  assert.match(h.app.querySelector('.mh-info').textContent,/Last available scores/);
  assert.doesNotMatch(h.app.querySelector('.mh-games').textContent,/Live/);
  const offline=harness();offline.set(null);offline.home();
  assert.match(offline.app.textContent,/unavailable/);assert.equal(offline.app.querySelectorAll('.mh-scorecard').length,0);
});

test('matchup routes require one valid week and one positive safe Sleeper ID, including postseason and legacy links',()=>{
  const {context:c}=harness();
  const read=s=>c.matchupRoute(new URL('https://example.test/matchups.html'+s));
  assert.equal(read('?week=18&matchup=29').matchup,'29');
  assert.equal(read('#week-11').week,11);
  for(const search of ['?week=0','?week=19','?week=01','?matchup=2','?week=3&week=4&matchup=1',
    '?week=5&matchup=1&matchup=2','?week=2&matchup=0','?week=3&matchup=9e2','?week=3&matchup=9007199254740992']){
    assert.equal(read(search).invalid,true,search);assert.equal(read(search).matchup,null);
  }
});

test('scoreboard → specific starters → poll → browser and in-page Back restore week, scroll, and focus',async()=>{
  const h=harness({url:'matchups.html?week=14'}),board=await h.board();
  assert.equal(board.querySelectorAll('button.matchup-summary').length,2);
  assert.match(board.querySelector('.matchup-summary').getAttribute('aria-label'),/Delta unavailable/);
  assert.equal(board.querySelector('.matchup-summary').querySelectorAll('.actual')[1].querySelector('b').textContent,'–');
  for(const mode of ['browser','button']){
    h.context.scrollY=441;
    await board.querySelectorAll('.matchup-summary')[1].click();
    assert.equal(h.context.location.search,'?week=14&matchup=29');
    assert.equal(board.querySelectorAll('.matchup-detail').length,1);
    assert.deepEqual(board.querySelectorAll('.duel-player').map(n=>n.dataset.playerId),['p1','p3']);
    assert.equal(h.document.activeElement,board.querySelector('.matchup-back'));
    await h.poll();
    assert.equal(h.document.activeElement,board.querySelector('.matchup-back'));
    assert.equal(board.querySelector('.matchup-detail').dataset.matchupKey,'14:29');
    if(mode==='browser')h.context.history.back();else await board.querySelector('.matchup-back').click();
    assert.equal(h.context.location.search,'?week=14');assert.equal(h.context.scrollY,441);
    assert.equal(h.document.activeElement,board.querySelectorAll('.matchup-summary')[1]);
  }
});

test('invalid or removed games show the scoreboard, current week stays compact, and rotation preserves deep links',async()=>{
  const h=harness({url:'matchups.html?week=15&matchup=29'}),board=await h.board();
  assert.equal(board.querySelectorAll('.lineup-panel').length,1);assert.deepEqual(h.requests,[]);
  h.resize(false);assert.equal(board.querySelectorAll('details.matchup-detail').length,2);
  h.resize(true);assert.equal(board.querySelector('.matchup-detail').dataset.matchupKey,'15:29');
  const next=snapshot();next.matchups=next.matchups.filter(r=>r.matchupId!==29);
  h.set(next);await h.poll();assert.ok(board.querySelector('.matchup-notice'));
  assert.equal(board.querySelector('.matchup-back'),null);
  assert.equal(board.querySelector('.matchup-week-current'),null);
  assert.equal(h.document.activeElement,board.querySelector('select'));
});

test('blank or nonnumeric Sleeper scores remain absent for teams and individual starters', () => {
  const [side] = live.normalizeMatchups([{roster_id:1,points:' ',starters:['a','b','c'],
    starters_points:['',false,0],players_points:{a:null,b:' ',c:'0'}}]);
  assert.equal(side.points,null);
  assert.deepEqual(side.starterPoints,[null,null,0]);
  assert.deepEqual(side.playerPoints,{c:0});
  assert.equal(live.scoreOf({custom_points:0,points:89}),0);
});
