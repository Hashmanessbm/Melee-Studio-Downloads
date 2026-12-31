// All statistics use the selected point of view. Never scan the SLP binary again.
const wrapTitles = {
  overview:['Overview','trophy','Gold'],
  pressure:['Under pressure','heart','Secret'],
  punish:['Punish game','bolt','Platinum'],
  movement:['Execution','wing','Gold'],
  habits:['Play habits','clock','Diamond']
};
const wrapCount=(n,word)=>number(n)+' '+word+(n===1?'':'s');
const wrapTime=n=>(n%12||12)+(n<12?' am':' pm');
const wrapScope=s=>s.fighter||(s.characters.size>1?'All fighters':s.main);
function wrapSummary(rows){
  const pressure={close:0,won:0,behind:0,recovered:0,first:0,held:0,red:0,trailing:0,runbacks:0,rematches:0,
    clutch:null,turn:null,revenge:null,matchups:new Map(),stages:new Map(),rivals:new Map()};
  const punish={starts:new Map(),pairs:new Map(),finishers:new Map(),mostHits:null,style:null,earliest:null,
    total:0,three:0,heavy:0,kills:0,extended:0,damage:0};
  const movement={jumps:0,waves:0,tech:0,miss:0,inputs:0,duration:0,landings:0,attempted:0,
    streak:null,dashes:null,fast:null,games:0,bins:Array(7).fill(0),samples:0};
  const habits={hours:Array(24).fill(0),week:Array(7).fill(0),days:new Map(),count:0,streak:0,
    longest:null,active:null,peak:null};
  let prior=null,day=-Infinity,chain=0,session=null;
  const peak=(target,key,at,n,extra={})=>{
    if(Number.isFinite(n)&&(!target[key]||n>target[key].n))target[key]={...at,...extra,n};
  };
  for(const row of rows){
    const {g,t}=row,p=g.me,o=g.opp,win=g.win===true,decided=win||g.win===false;
    const history=p.stockHistory||[],ko=p.kos?.at(-1),id=playerID(o);
    const done=history.at(-1)?.frame??ko?.frame??0;
    const at=frame=>({g,t,frame:Math.max(0,frame||0)});
    if(decided&&history.length){
      if(history.some(a=>a.stocks===1&&a.opponentStocks===1)){
        pressure.close++;
        if(win){
          pressure.won++;add(pressure.matchups,o.character);
          if(p.stocks===1&&o.stocks===0&&ko?.myStocks===1&&ko.frame===done&&Number.isFinite(ko.myPercent)){
            if(ko.myPercent>=100)pressure.red++;
            peak(pressure,'clutch',at(done),ko.myPercent);
          }
        }
      }
      const first=history[0];
      if(first.stocks===p.startStocks&&first.opponentStocks<o.startStocks){
        pressure.first++;
        if(win)pressure.held++;
      }
      const deficit=history.find(a=>a.stocks>0&&a.stocks<a.opponentStocks);
      if(deficit){
        pressure.behind++;
        if(win){pressure.recovered++;add(pressure.stages,g.stage)}
      }
      // A winning game played at one stock against two or more.
      const turn=win&&history.find(a=>a.stocks===1&&a.opponentStocks>=2);
      if(turn){
        pressure.trailing++;peak(pressure,'turn',at(turn.frame),turn.opponentStocks);
      }
    }
    for(const c of p.combos||[]){
      const names=c.moves||[],hits=Math.max(c.hits||0,names.length);
      if(!hits)continue;
      const damage=Math.max(0,Number(c.damage)||0),moves=names.map(moveName);
      const detail={hits,damage,kill:!!c.killed};
      const moment=at(c.startFrame);
      punish.total++;punish.damage+=damage;
      if(hits>=3)punish.three++;
      if(damage>=50)punish.heavy++;
      if(hits>=2)add(punish.starts,moves[0]);
      if(hits>=2)peak(punish,'mostHits',moment,hits,detail);
      const variety=new Set(moves.filter(Boolean)).size;
      if(variety>=2)peak(punish,'style',moment,variety,detail);
      if(!c.killed)continue;
      punish.kills++;
      if(hits>=3)punish.extended++;
      // A recorded damage tick may belong to a longer multi-hit move.
      // Count adjacent repeats as a single move for each route only.
      const route=moves.filter((m,i)=>i===0||m!==moves[i-1]);
      const a=route.at(-2),b=route.at(-1);
      if(a&&b)add(punish.finishers,a+' → '+b);
      if(route[0]&&route[1])add(punish.pairs,route[0]+' → '+route[1]);
      if(c.startPercent===0&&Number.isFinite(c.endFrame)&&Number.isFinite(c.startFrame)&&c.endFrame>c.startFrame){
        const frames=c.endFrame-c.startFrame;
        if(!punish.earliest||frames<punish.earliest.n)punish.earliest={...moment,...detail,n:frames};
      }
    }
    // L-cancel streaks are consecutive recorded landing attempts in one game.
    let clean=0,longest=0,frame=0,land=0,miss=0;
    for(const e of p.techniques||[]){
      if(e.name==='L-cancel'){
        land++;clean++;
        if(clean>longest){longest=clean;frame=e.frame}
      }
      if(e.name==='Missed L-cancel'){clean=0;miss++}
    }
    // Some older summaries and the demo may only have aggregate counts.
    if(longest&&(p.lCancelSuccess==null||p.lCancelSuccess===land)&&
      (p.lCancelAttempts==null||p.lCancelAttempts===land+miss))peak(movement,'streak',at(frame),longest);
    if(p.lCancelAttempts>=10&&p.lCancelSuccess>=0&&p.lCancelSuccess<=p.lCancelAttempts){
      const band=Math.max(0,Math.floor(10*p.lCancelSuccess/p.lCancelAttempts)-4);
      movement.bins[band]++;movement.samples++;
    }
    const acts=p.actions;
    if(acts){
      movement.games++;
      movement.jumps+=acts.jump||0;movement.waves+=acts.wavedash||0;
      movement.tech+=acts.tech||0;movement.miss+=acts.missedTech||0;
      if(acts.wavedash>0)peak(movement,'dashes',at(0),acts.wavedash);
    }
    if(g.duration>0&&Number.isFinite(p.inputs)){
      movement.inputs+=p.inputs;movement.duration+=g.duration;
      if(g.duration>=60)peak(movement,'fast',at(0),60*p.inputs/g.duration);
    }
    movement.landings+=p.lCancelSuccess||0;movement.attempted+=p.lCancelAttempts||0;
    if(!Number.isFinite(t))continue;
    const d=new Date(t),delta=prior?t-prior.t:Infinity;
    // Require a unique connect code, or a non-empty recorded name on both sides.
    if(decided&&prior?.loss&&id&&id===prior.id&&delta>0&&delta<=20*60000){
      pressure.rematches++;
      if(win){pressure.runbacks++;pressure.revenge=at(done);add(pressure.rivals,id)}
    }
    prior={id,t,loss:g.win===false};
    const key=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;
    if(day!==key){
      chain=day+1===key?chain+1:1;day=key;
      habits.streak=Math.max(chain,habits.streak);
    }
    add(habits.days,dayOf(t));habits.count++;habits.hours[d.getHours()]++;habits.week[(d.getDay()+6)%7]++;
    peak(habits,'peak',at(0),habits.days.get(dayOf(t)));
    if(!session||delta>20*60000)session={...at(0),n:0,w:0,l:0};
    session.n++;
    session.w+=Number(win);session.l+=Number(g.win===false);
    if(!habits.active||session.n>habits.active.n)habits.active=session;
    if(g.duration>0)peak(habits,'longest',at(0),g.duration);
  }
  return {pressure,punish,movement,habits};
}
function wrapChapter(s,key){
  if(key==='overview')return null;
  const w=s.chapters[key], [title,icon,tier]=wrapTitles[key];
  const t=w.finishers?ranked(w.finishers)[0]:null;
  const desc=item=>number(item.hits)+' hits · '+number(item.damage)+'%'+(item.kill?' · KO':'');
  const ratio=(x,y)=>y?number(x)+' / '+number(y):'—';
  const data={key,title,icon,tier,color:tiers[tier][0],moments:[],charts:[]};
  const moment=(id,caption,value,extra,mark,shade)=>{
    const a=w[id];
    if(a)data.moments.push({a,caption,value,extra,mark,shade});
  };
  if(key==='pressure'){
    const a=w.clutch,b=w.turn;
    if(a)moment('clutch','Highest % at the final KO',Math.floor(a.n)+'%','One stock left','heart','Secret');
    if(b)moment('turn','Last stock comeback','1 stock vs '+number(b.n),'Jump to the deficit','crown','Gold');
    if(w.revenge)moment('revenge','Latest runback win',date(w.revenge.t),'After a loss to the same opponent','flag','Platinum');
    return Object.assign(data,{
      headline:pc(w.won,w.close),label:'Last-stock win rate',
      narrative:w.close?'You won '+number(w.won)+' of '+wrapCount(w.close,'game')+' that reached one stock each.':'No decided games reached one stock each.',
      stats:[[ratio(w.recovered,w.behind),'Wins after trailing'],[ratio(w.held,w.first),'Wins after taking first stock'],
        [ratio(w.runbacks,w.rematches),'Runbacks won'],[number(w.red),'Final KOs at 100%+ on last stock']],
      footer:'Last-stock comeback wins',detail:wrapCount(w.trailing,'win')+' from 1 vs 2 or worse',
      charts:[['Last-stock wins',w.matchups,'vs. character'],['Comebacks',w.stages,'Stage'],['Runbacks won',w.rivals,'Opponent']],
      note:'Only decided games count. A comeback starts when you trail in stocks. A runback is your next dated game in this selection against the same opponent within 20 minutes after a loss. We match by code, or by name when no code is recorded. Final KO percentages require a credited finishing blow.'
    });
  }
  if(key==='punish'){
    const a=w.mostHits,b=w.style,c=w.earliest;
    if(a)moment('mostHits','Most hits in one punish',number(a.n)+' hits',number(a.damage)+'%'+(a.kill?' · KO':''),'flame','Bronze');
    if(b)moment('style','Most variety',wrapCount(b.n,'move'),desc(b),'gem','Diamond');
    if(c)moment('earliest','Fastest zero-to-death',(c.n/60).toFixed(2)+'s',desc(c),'bolt','Gold');
    return Object.assign(data,{
      headline:number(w.heavy),label:'Punishes dealing 50%+',
      narrative:t?'Your most frequent two-move finish was '+t[0]+' ('+wrapCount(t[1],'KO')+').':'No KOs with two different closing moves were recorded.',
      stats:[[number(w.three),'Punishes with 3+ hits'],[w.total?(w.damage/w.total).toFixed(1)+'%':'—','Mean damage per punish'],[ratio(w.extended,w.kills),'KOs from 3+ hits'],[number(w.finishers.size),'Different KO finishes']],
      footer:'Most frequent two-move finish',detail:t?t[0]+' · '+wrapCount(t[1],'KO'):'No two-move finishes',
      charts:[['Opening moves',w.starts,'2+ hits'],['First two moves',w.pairs,'KO punishes'],['Final two moves',w.finishers,'KO punishes']],
      note:'Hits are damage events and may include multi-hits. Move pairs combine consecutive repeats and skip unknown pairs. A zero-to-death runs from the opening hit at 0% to the opponent losing that stock in one attributed punish.'
    });
  }
  if(key==='movement'){
    const a=w.streak,b=w.dashes,c=w.fast;
    if(a)moment('streak','Longest L-cancel streak',number(a.n)+' in a row','Open the final landing','feather','Platinum');
    if(b)moment('dashes','Most wavedashes',number(b.n)+' in one game',date(b.t),'wave','Diamond');
    if(c)moment('fast','Fastest hands',number(c.n)+' inputs/min',clock(c.g.duration)+' played','bolt','Gold');
    return Object.assign(data,{
      headline:w.duration?number(w.inputs*60/w.duration):'—',label:'Inputs per minute',
      narrative:w.attempted?'You landed '+number(w.landings)+' of '+number(w.attempted)+' L-cancels.'+(a?' Your best streak was '+number(a.n)+' in a row.':''):'No L-cancel attempts were recorded in these games.',
      stats:[[w.games?number(w.waves):'—','Wavedashes'],[w.games?number(w.jumps):'—','Jumps'],
        [pc(w.tech,w.tech+w.miss),'Tech success'],[pc(w.landings,w.attempted),'L-cancel success']],
      bins:w.samples?w.bins:null,footer:'Longest L-cancel streak',detail:a?number(a.n)+' in a row · '+date(a.t):'No recorded streak',
      note:'Input rate uses recorded game time, including the countdown. Fastest hands compares games lasting at least one minute. Streaks reset at a missed L-cancel or the start of each game. Techniques are estimates from replay action states.'
    });
  }
  const a=w.peak,b=w.active,c=w.longest,week=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const high=arr=>arr.indexOf(Math.max(...arr)),hour=high(w.hours),weekday=high(w.week);
  if(a)moment('peak','Busiest day',wrapCount(a.n,'game'),date(a.t),'star','Gold');
  if(b)moment('active','Longest session by games',wrapCount(b.n,'game'),date(b.t)+' · '+number(b.w)+'W · '+number(b.l)+'L','clock','Diamond');
  if(c)moment('longest','Longest dated game',clock(c.n),date(c.t),'hourglass','Silver');
  return Object.assign(data,{
    headline:w.count?wrapTime(hour):'—',label:'Busiest starting hour',
    narrative:w.count?wrapCount(w.hours[hour],'game')+' began between '+wrapTime(hour)+' and '+wrapTime((hour+1)%24)+' local time.':'Play habits need dated replays. Choose a different period or import dated matches.',
    stats:[[w.count?wrapCount(w.streak,'day'):'—','Longest daily streak'],[w.count?week[weekday]:'—','Busiest weekday'],
      [w.count?(w.count/w.days.size).toFixed(1):'—','Games per active day'],[w.count?number(w.hours.slice(0,5).reduce((n,x)=>n+x,0)):'—','Starts from midnight to 5 am']],
    footer:'Longest session by games',detail:b?wrapCount(b.n,'game')+' · '+date(b.t):'No dated sessions',
    histogram:w.count?w.hours:null,week:w.count?w.week:null,
    note:'Uses local start times for dated games in this selection. A gap of more than 20 minutes between starts begins a new session. Tied hours and weekdays show the first in chart order.'
  });
}
function wrapBody(s,period,event){
  const a=s.story;
  const graph=(name,values,labels,unit='Local time')=>'<section class="aw-block">'+heading(name,unit)+
    '<div class="aw-hist wr8-graph">'+values.map((v,i)=>'<div title="'+esc(labels[i]+' · '+wrapCount(v,'game'))+'"><strong>'+number(v)+'</strong><span class="aw-col" style="height:'+Math.max(2,92*v/Math.max(1,...values))+'px;opacity:'+(v?v===Math.max(...values)?1:.52:.12)+'"></span><span>'+esc(labels[i])+'</span></div>').join('')+'</div></section>';
  return '<div class="wr8" style="--story:'+a.color+'">'+
    '<section class="aw-hero"><div class="aw-copy"><span class="aw-kicker">'+esc([period,s.player,wrapScope(s),a.title].join(' · '))+'</span>'+
    '<h2>'+esc(a.headline)+'</h2><b>'+esc(a.label)+'</b><p>'+esc(a.narrative)+'</p></div><div class="aw-tile">'+pixelBadge(a.icon,a.tier)+'</div></section>'+
    '<section class="aw-metrics">'+a.stats.map(([value,label])=>metric(label,value)).join('')+'</section>'+
    (a.moments.length?'<section class="aw-block">'+heading('Replay highlights','Open a moment')+'<div class="aw-plays">'+
      a.moments.map((m,i)=>event(m.caption,m.a,m.value,m.mark,m.shade,'story'+i,m.extra)).join('')+'</div></section>':'')+
    (a.charts.length?'<section class="aw-grid">'+a.charts.map(([label,map,units],i)=>ranking(label,map,s,[a.color,'#66d9ee','#ffb183'][i],units)).join('')+'</section>':'')+
    (a.bins?graph('Games by L-cancel rate',a.bins,['<50%','50–59%','60–69%','70–79%','80–89%','90–99%','100%'],'At least 10 attempts per game'):'')+
    (a.histogram?graph('Games by hour',a.histogram,a.histogram.map((_,i)=>wrapTime(i)))+graph('Games by weekday',a.week,['Mon','Tue','Wed','Thu','Fri','Sat','Sun']):'')+
    '<p class="aw-foot">'+esc(a.note)+'</p></div>';
}
