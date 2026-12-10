/* Read-only reported brackets. Hypothetical picks never enter this renderer. */
(function(root,factory){
  const api=factory(root);root.FarmhoodPostseasonView=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  function node(tag,cls,text){const el=root.document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=String(text);return el;}
  function verified(input){
    if(input&&input.proof&&root.FarmhoodPostseasonModel){
      try{return root.FarmhoodPostseasonModel.context(input.proof);}catch(_error){}
    }
    return {bracketStatus:'unavailable',eligible:false,issues:['Verified postseason data is unavailable.'],format:{},brackets:{winners:[],consolation:[]},byes:[],byeEntries:[],idleRosterIds:[],source:{}};
  }
  function title(context){
    if(context.bracketStatus==='preliminary')return 'Playoff pairings are still preliminary';
    if(context.bracketStatus==='ready')return 'Latest reported Sleeper bracket';
    if(context.bracketStatus==='invalid')return 'The playoff format or bracket needs review';
    return 'Waiting for verified playoff data';
  }
  function byId(rosters){return new Map((rosters||[]).map(team=>[Number(team.rosterId),team.name]));}
  function name(names,id){return names.get(Number(id))||'Roster '+id;}
  function checkedAt(value){
    if(typeof value!=='number'||!Number.isFinite(value))return '';
    try{return new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));}catch(_error){return '';}
  }
  function notes(context,rosters){
    const host=node('div','postseason-week-notes'),names=byId(rosters);
    if(context.bracketStatus!=='ready')return host;
    for(const [kind,label] of [['winners','Championship-bracket byes'],['consolation','Consolation-bracket byes']]){
      const entries=(context.byeEntries||[]).filter(entry=>entry.bracket===kind);
      if(entries.length)host.appendChild(node('p','',label+': '+entries.map(entry=>name(names,entry.rosterId)).join(', ')+'. No opponent or game is invented for a bye.'));
    }
    if((context.idleRosterIds||[]).length)host.appendChild(node('p','','No scheduled matchup this week: '+context.idleRosterIds.map(id=>name(names,id)).join(', ')+'.'));
    return host;
  }
  function summary(input,rosters){
    const context=verified(input),host=node('section','postseason-context');
    host.setAttribute('aria-label','Postseason verification');
    const heading=node('h3','',context.roundLabel&&context.bracketStatus==='ready'?context.roundLabel:title(context));host.appendChild(heading);
    if(context.bracketStatus==='ready'){
      host.appendChild(node('p','',context.eligible
        ?'Weekly opponent pairs match the reported Sleeper bracket. Advancement and score results are separate in the consolation bracket.'
        :'The bracket is reported, but this week’s participants or scores are not fully verified yet. No result is assumed.'));
      const link=node('a','postseason-link','Open the reported bracket →');link.href='playoffs.html';host.appendChild(link);
      host.appendChild(notes(context,rosters));
    }else{
      host.classList.add('postseason-pending');
      host.appendChild(node('p','',context.bracketStatus==='preliminary'
        ?'The regular season is still in progress. Future roster entries are not locked playoff opponents or byes.'
        :(context.issues||[])[0]||'The reported playoff bracket is not ready.'));
    }
    return host;
  }
  function render(input,rosters){
    const context=verified(input),host=node('section','postseason-bracket');host.setAttribute('aria-label','Reported playoff bracket');
    host.appendChild(node('h2','',title(context)));
    if(context.bracketStatus!=='ready'){
      host.appendChild(node('p','postseason-pending',context.bracketStatus==='preliminary'
        ?'The regular season is still in progress. The official view will wait for completed regular-season scoring and a fresh postseason bracket; current scenario picks remain hypothetical.'
        :(context.issues||[])[0]||'No playoff pairing or seed has been inferred. Check back when Sleeper’s sources are verified.'));
      return host;
    }
    host.appendChild(node('p','postseason-source','Reported by Sleeper'+(checkedAt(context.source&&context.source.fetchedAt)?' · checked '+checkedAt(context.source.fetchedAt):'')+'. Commissioner updates can change pairings. No official seed numbers are inferred.'));
    if(!context.eligible)host.appendChild(node('p','postseason-pending','The selected week’s opponents or scores are not fully verified. The bracket below shows reported progression only; no weekly result is assumed.'));
    const names=byId(rosters),start=context.format.playoffWeekStart,lastScored=context.settlementProof.lastScoredWeek;
    for(const [kind,label] of [['winners','Championship bracket'],['consolation','Consolation bracket']]){
      const bracket=node('section','postseason-field');bracket.appendChild(node('h3','',label));
      if(kind==='consolation')bracket.appendChild(node('p','postseason-caption','Advancement follows Sleeper’s reported bracket. It can differ from the higher-scoring side; it is not a championship-place award.'));
      const rounds=node('div','postseason-rounds');
      for(let round=1;round<=context.format.rounds;round++){
        const column=node('section','postseason-round'),week=start+round-1;
        column.appendChild(node('h4','','Week '+week+' · '+(round===1?'Opening round':round===2?'Semifinals':'Finals')));
        const matches=(context.brackets[kind]||[]).filter(match=>match.round===round);
        for(const match of matches){
          const card=node('article','postseason-game');card.dataset.bracket=kind;
          card.appendChild(node('p','postseason-game-label',match.label));
          const list=node('ul','postseason-teams');
          for(const slot of match.slots){
            const text=slot.rosterId!=null?name(names,slot.rosterId):slot.from
              ?(kind==='winners'?(slot.from.result==='winner'?'Winner':'Loser'):(slot.from.result==='winner'?'Advancing side':'Other side'))+' from '+(kind==='consolation'?'consolation ':'')+'game '+slot.from.matchId
              :'Participant not reported';
            const team=node('li','postseason-team',text);list.appendChild(team);
          }
          card.appendChild(list);
          const settled=match.settled&&lastScored>=week;
          card.appendChild(node('p','postseason-game-state',settled?'Sleeper advancement: '+name(names,match.advancingRosterId??match.winnerRosterId):'No advancement reported as final'));
          const link=node('a','postseason-link','View Week '+week+' matchups →');link.href='matchups.html#week-'+week;card.appendChild(link);
          column.appendChild(card);
        }
        rounds.appendChild(column);
      }
      bracket.appendChild(rounds);host.appendChild(bracket);
    }
    host.appendChild(notes(context,rosters));
    return host;
  }
  return {render,summary,verified};
});
