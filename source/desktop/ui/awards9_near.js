// Hints never update badge progress. Keep at most one replay for each
// candidate. The route index only compares matching starts on the same port.
const routeStarts9=new Map();
for(const [fighter,list] of routesByFighter){
  const index=new Map();
  for(const badge of list)if(badge.route.length===3){
    const step=badge.route[1];
    if(!index.has(step))index.set(step,[]);
    index.get(step).push(badge);
  }
  routeStarts9.set(fighter,index);
}
const fixed9=x=>String(Math.round(x*100)/100);
function routeGap9(b,c,atEnd,notify,frame){
  const damage=Number(c.damage)||0,hits=Math.max(Number(c.hits)||0,c.moves.length);
  const missing=[];
  let partial=b.route.length,total=partial;
  if(b.ko){
    total++;
    if(!atEnd)missing.push('End the punish with '+b.route.at(-1)+' for a KO.');
    else if(!c.killed)missing.push('Finish with a KO.');
    else partial++;
  }
  if(b.hits){
    total++;
    partial+=Math.min(1,hits/b.hits);
    if(hits<b.hits)missing.push(number(hits)+' hits · Need '+number(b.hits-hits)+' more.');
  }
  if(b.damage){
    total++;
    partial+=Math.min(1,damage/b.damage);
    if(damage<b.damage)missing.push(fixed9(damage)+'% · Need '+fixed9(b.damage-damage)+'% more.');
  }
  if(missing.length)notify(b.id,frame,partial/total,'Sequence landed. '+missing.join(' '),c);
}
function signatureGap9(b,c,i,ev,notify,frame){
  if(b.kind==='ko'){
    notify(b.id,frame,(i===c.moves.length-1 ? 0.8 : 0.55),'Landed the move. Use it as the final hit of a KO punish.',c);
  }else if(b.kind==='heavy'||b.kind==='kick'){
    const goal=b.kind==='heavy'?18:12;
    if(ev?.damage>0&&ev.damage<goal)notify(b.id,frame,ev.damage/goal,fixed9(ev.damage)+'% on the hit · Need '+fixed9(goal-ev.damage)+'% more.',c);
  }else if(b.kind==='nine'&&Number.isFinite(ev?.attackState)&&((ev.attackState>=355&&ev.attackState<=363)||(ev.attackState>=364&&ev.attackState<=372))){
    const roll=ev.attackState<364?ev.attackState-354:ev.attackState-363;
    if(roll>0&&roll<9)notify(b.id,frame,0.5,'Landed a '+roll+' on Judgment. This badge needs a 9.',c);
  }
}
function attemptScore9(b){
  return Math.max(b.n/b.goal,b.close9?.score||0);
}
function attemptCard9(b,i){
  const a=b.close9;
  if(!a||b.earned||b.tier==='Secret')return '';
  return '<div class="close9"><span>'+esc(a.hint)+'</span>'+
    '<div><button type="button" class="btn" data-attempt9="'+i+'">Review attempt</button>'+
    '<small>'+esc(date(a.t))+' · F'+a.frame+'</small></div></div>';
}
