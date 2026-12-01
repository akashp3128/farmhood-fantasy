/* Pure publication deadlines and identity checks. No requests or timers. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.FarmhoodPublicationHealth=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const TIMEZONE='America/Chicago',DAY=86400000,GRACE=15*60000;
  const SLOTS={preview:{edition:'late-preview',day:5,hour:9,minute:7,finalHour:10},waivers:{edition:'waiver',day:3,hour:14,minute:7,finalHour:15},recap:{edition:'recap',day:2,hour:9,minute:7,finalHour:10}};
  function integer(value,min,max){const n=Number(value);return typeof value!=='boolean'&&value!==null&&value!==''&&Number.isInteger(n)&&n>=min&&n<=max?n:null;}
  function date(value){const n=new Date(value).getTime();return typeof value!=='boolean'&&value!==null&&value!==undefined&&Number.isFinite(n)?n:null;}
  function centralParts(value){
    const result={};new Intl.DateTimeFormat('en-US',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).forEach(p=>{if(p.type!=='literal')result[p.type]=Number(p.value);});return result;
  }
  function centralInstant(ymd,hour,minute){
    const target=Date.UTC(ymd.year,ymd.month-1,ymd.day,hour,minute),p=centralParts(target);
    const offset=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-target;
    return target-offset;
  }
  function isoDay(value){const parsed=date(value+'T12:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&parsed!==null&&new Date(parsed).toISOString().slice(0,10)===value?parsed:null;}
  function deadlines(snapshot,week,key){
    const season=integer(snapshot&&snapshot.season,2000,2200),start=isoDay(snapshot&&snapshot.startDate);
    if(start===null||integer(week,1,18)===null||!season||!SLOTS[key])return null;
    const first=new Date(start);
    // NFL's supplied season start can be Wednesday; its first Thursday anchors
    // game weeks. Never infer a week/date from an old article timestamp.
    if(first.getUTCFullYear()!==season||first.getUTCMonth()!==8||first.getUTCDate()>15||![3,4].includes(first.getUTCDay()))return null;
    const thursday=start+((4-first.getUTCDay()+7)%7)*DAY;
    const shift=key==='recap'?5:key==='waivers'?-1:1;
    const slot=SLOTS[key],day=new Date(thursday+(week-1)*7*DAY+shift*DAY);
    const ymd={year:day.getUTCFullYear(),month:day.getUTCMonth()+1,day:day.getUTCDate()};
    return {dueAt:new Date(centralInstant(ymd,slot.hour,slot.minute)).toISOString(),finalRetryAt:new Date(centralInstant(ymd,slot.finalHour,7)).toISOString()};
  }
  function kind(article){
    const mode=String(article&&article.forecastContext&&article.forecastContext.mode||'').toLowerCase().replace(/[-\s]+/g,'_');
    if(mode==='results_only'||article&&article.source&&article.source.predictionKind==='results_only')return 'recap';
    const type=String(article&&article.type||'');
    return type==='week_preview'||type==='week_late_preview'?'preview':type==='week_waiver_recap'?'waivers':type==='week_recap'?'recap':null;
  }
  function articleMatches(article,{season,week,key}){
    return !!article&&Number(article.season)===season&&Number(article.week)===week&&kind(article)===key&&article.status==='published'&&typeof article.articleId==='string'&&!!article.articleId;
  }
  function validateArticle(article,meta){
    return !!article&&!!meta&&article.articleId===meta.articleId&&Number(article.season)===Number(meta.season)&&Number(article.week)===Number(meta.week)&&article.type===meta.type&&article.status==='published';
  }
  function finalWeek(snapshot,currentWeek,regularWeeks){
    const rosters=Array.isArray(snapshot.rosters)?snapshot.rosters:[];
    const games=rosters.map(r=>{const counts=[r.wins??r.settings?.wins,r.losses??r.settings?.losses,r.ties??r.settings?.ties].map(v=>integer(v,0,18));return counts.every(v=>v!==null)?counts.reduce((sum,n)=>sum+n,0):NaN;});
    let completed=rosters.length===12&&games.every(n=>Number.isInteger(n)&&n>=0)?Math.min(regularWeeks,...games):null;
    const scored=integer(snapshot.lastScoredWeek,0,18);
    if(currentWeek>regularWeeks&&scored!==null)completed=Math.max(completed||0,scored);
    return completed;
  }
  function evaluate({now=Date.now(),snapshot,index,status,format,verifiedArticles={},expectedSeason=2026,expectedLeagueId='1377086848295260160'}={}){
    const time=date(now),season=integer(snapshot&&snapshot.season,2000,2200),week=integer(snapshot&&snapshot.currentWeek,1,18),fetched=date(snapshot&&snapshot.fetchedAt);
    const sourceKnown=!!snapshot&&season===expectedSeason&&String(snapshot.leagueId||'')===String(expectedLeagueId)&&week!==null&&fetched!==null&&time!==null&&fetched<=time+60000;
    const stale=!!snapshot&&(snapshot.stale===true||fetched===null||time-fetched>5*60000);
    const regular=integer(snapshot&&snapshot.regularSeasonWeeks,1,18)||14;
    const end=format&&format.supported===true?integer(format.endWeek??format.playoffEndWeek??format.championshipWeek,regular,18):regular;
    let completed=sourceKnown?finalWeek(snapshot,week,regular):null;
    if(week>regular&&format&&format.supported===true&&end!==null&&completed!==null)completed=Math.min(completed,end);
    const articles=Array.isArray(index&&index.articles)?index.articles:[];
    const attempts=status&&status.schemaVersion===1&&Array.isArray(status.latestAttempts)?status.latestAttempts:[];
    const editions={};
    Object.keys(SLOTS).forEach(key=>{
      const target=key==='recap'?completed:week,slot=SLOTS[key];
      const result={key,edition:slot.edition,season,week:target||null,status:'data_unavailable',reasonCode:'source_unavailable',message:'Checking the current league week. Older editions remain in the Archive.',stale,deployment:'unknown',dueAt:null,finalRetryAt:null,article:null,articleId:null};
      editions[key]=result;
      if(!sourceKnown)return;
      if(target===null){result.message='The finalized week could not be verified.';return;}
      if(key==='waivers'&&target>regular){result.status='skipped';result.reasonCode='regular_season_only';result.message='The scheduled Waiver Wire covers the regular season only.';return;}
      if(target>regular&&(!format||format.supported!==true||end===null)){result.reasonCode='unsupported_format';result.message='The playoff format needs verification before this edition can be scheduled.';return;}
      if(target===0||target>end){result.status='skipped';result.reasonCode='outside_season';result.message=target===0?'The first recap follows the first finalized week.':'This edition is outside the supported season.';return;}
      const matching=articles.filter(a=>articleMatches(a,{season,week:target,key}));
      result.article=matching.find(a=>a.type==='week_preview')||matching[0]||null;
      result.articleId=result.article&&result.article.articleId;
      const attempt=attempts.filter(a=>a.edition===slot.edition&&Number(a.season)===season&&Number(a.week)===target).sort((a,b)=>(date(b.finishedAt)||0)-(date(a.finishedAt)||0))[0];
      if(attempt&&['verified','failed','pending'].includes(attempt.deployment&&attempt.deployment.status))result.deployment=attempt.deployment.status;
      const due=deadlines(snapshot,target,key);
      if(due)Object.assign(result,due);
      if(result.article){
        const verification=verifiedArticles[result.articleId];
        if(verification==='failed'){result.status='blocked';result.reasonCode='article_identity_unavailable';result.message='The current article file could not be verified. No older edition has been substituted.';return;}
        if(verification&&validateArticle(verification,result.article)){result.status='published';result.reasonCode='article_verified';result.message='Published for Week '+target+'.';return;}
        result.status='pending';result.reasonCode='verifying_article';result.message='Verifying the published Week '+target+' article file.';return;
      }
      if(stale){result.reasonCode='source_stale';result.message='The league check is stale. The current publication target needs a fresh check.';return;}
      if(attempt&&attempt.outcome==='blocked'){result.status='blocked';result.reasonCode=attempt.reasonCode||'review_required';result.message='Publication is blocked pending review or recovery.';return;}
      if(attempt&&attempt.outcome==='skipped'){result.status='skipped';result.reasonCode=attempt.reasonCode||'not_eligible';result.message='The scheduled edition was not eligible for publication.';return;}
      if(attempt&&attempt.outcome==='data_unavailable'){result.reasonCode='source_unavailable';result.message='Required publication data could not be verified.';return;}
      if(key==='recap'&&target>regular&&!(snapshot.settlementProof&&snapshot.settlementProof.weekFinal===true&&Number(snapshot.settlementProof.week)===target)){
        result.reasonCode='settlement_unavailable';result.message='The playoff result needs its verified bracket and weekly-score settlement before a recap can be declared due.';return;
      }
      if(!due){result.reasonCode='calendar_unavailable';result.message='The publication calendar could not be verified. No deadline is assumed.';return;}
      result.status=time>date(due.finalRetryAt)+GRACE?'overdue':'pending';
      result.reasonCode=result.status==='overdue'?'deadline_passed':'awaiting_publication';
      result.message=result.status==='overdue'?'Week '+target+' has not been published after the scheduled retry window.':'Week '+target+' is awaiting its scheduled publication.';
    });
    return {sourceState:sourceKnown?(stale?'stale':'fresh'):'unavailable',stale,editions};
  }
  return Object.freeze({evaluate,deadlines,centralInstant,centralParts,validateArticle,articleMatches,TIMEZONE,GRACE});
});
