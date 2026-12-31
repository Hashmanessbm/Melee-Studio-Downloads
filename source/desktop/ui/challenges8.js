// Existing IDs are shared between tiers (including two Falcon Punch goals).
const falconGoals=new Set(['air','double','punch','falcon3']);
const allFighters=Object.keys(routeSpecs).sort((a,b)=>a.localeCompare(b));
// These positions keep the existing route IDs stable. Hit and damage
// thresholds apply to the entire punish containing the displayed string.
const routeRules=[
  {tier:'Silver',icon:'target'},
  {tier:'Gold',icon:'bolt'},
  {tier:'Master',icon:'flame'},
  {tier:'Gold',icon:'flag',games:3},
  {tier:'Platinum',icon:'trophy',hits:3},
  {tier:'Diamond',icon:'gem',hits:4},
  {tier:'Master',icon:'crown',damage:40}
];
const routesByFighter=new Map(allFighters.map(fighter=>[fighter,routeSpecs[fighter].map(([title,route,ko],i)=>{
  const rule=routeRules[i];
  const extra=rule.games?' in '+rule.games+' different games':rule.hits?' · '+rule.hits+'+ hits in the punish':rule.damage?' · '+rule.damage+'%+ damage in the punish':'';
  return {...rule,id:'route/'+fighter+'/'+i,fighter,title,route,ko,
    desc:route.join(' → ')+(ko?' → KO':'')+extra,goal:rule.games||1,unit:rule.games?'games':'combo'};
})]));
// Only consider routes that finish with this move, regardless of roster size.
const routesEnding=new Map();
for(const [fighter,badges] of routesByFighter){
  const finishers=new Map();
  for(const b of badges){
    const key=b.route.at(-1);
    if(!finishers.has(key))finishers.set(key,[]);
    finishers.get(key).push(b);
  }
  routesEnding.set(fighter,finishers);
}
function boardSummary(s,board,chosen){
  const bag=s.bag.filter(b=>b.fighter?board!=='base'&&chosen.has(b.fighter):board!=='fighters');
  // Group legacy awards with each fighter's new challenges.
  if(board!=='base')bag.sort((a,b)=>a.fighter.localeCompare(b.fighter));
  return {...s,bag,badges:bag.filter(b=>b.earned).length};
}
// Match within a single punish. Repeated contacts from a multihit count as
// one move. An unrecognized move breaks the sequence, as does a form change.
function checkRoutes(p,c,event,played,qualifyingGames,match){
  const moves=c.moves||[];
  if(moves.length<2&&p.character!=='Zelda'&&p.character!=='Sheik')return;
  let run=[],actor;
  for(let i=0;i<moves.length;i++){
    const fighter=c.events?.[i]?.fighter||p.character;
    if(actor!==fighter){actor=fighter;run=[];played.add(actor)}
    const move=moveName(moves[i]);
    if(!move){run=[];continue}
    if(run.at(-1)?.move!==move)run.push({move,frame:c.events?.[i]?.frame??c.startFrame});
    if(run.length<2||moves[i+1]===move&&(c.events?.[i+1]?.fighter||p.character)===actor)continue;
    const options=routesEnding.get(actor)?.get(move);
    if(!options)continue;
    for(const {route,ko,id,hits,damage,games} of options){
      if(ko&&(!c.killed||i!==moves.length-1))continue;
      const from=run.length-route.length;
      if(from<0||!route.every((m,k)=>m===run[from+k].move))continue;
      if(hits&&Math.max(+c.hits||0,moves.length)<hits)continue;
      if(damage&&!(Number(c.damage)>=damage))continue;
      if(games){
        // A repeated conversion, a duplicated replay or two linked tags in
        // the same match must not advance the multi-game requirement twice.
        if(!qualifyingGames.has(id))qualifyingGames.set(id,new Set());
        const seen=qualifyingGames.get(id);
        if(seen.size>=games||seen.has(match))continue;
        seen.add(match);
      }
      event(id,1,run[from].frame);
    }
  }
}
