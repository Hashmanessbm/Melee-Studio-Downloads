// New pages work from the same selected-player, linked-group and year scope as
// Wrapped. These are replay events, never estimates based on simulated inputs.
const seasonFields={
  evolution:['Playstyle evolution','wave','Diamond'],
  records:['Fighter records','crown','Gold'],
  signature:['Your signature combo','bolt','Secret']
};
Object.assign(wrapTitles,seasonFields);
const seasonPoint=(row,c)=>({g:row.g,t:row.t,frame:c.startFrame,c});
const seasonHits=c=>Math.max(c.hits||0,c.moves?.length||0);
const seasonDamage=c=>Math.max(0,Number(c.damage)||0);
const seasonRate=(n,d)=>d?100*n/d:null;
const seasonNum=(v,suffix='')=>v==null?'—':Number(v.toFixed(1))+suffix;
const seasonRoute=x=>x.moves.join(' → ');
const seasonTime=f=>Math.max(0,f/60).toFixed(2)+'s';
const seasonDetail=c=>number(seasonDamage(c))+'% · '+wrapCount(seasonHits(c),'hit')+(c.killed?' · KO':'');
const seasonPeriods={month:'Month',week:'Week',day:'Day',session:'Session'};
function seasonTrend(rows,mode){
  const bins=new Map();
  const dates=new Intl.DateTimeFormat(undefined,{month:'short',year:'numeric',...(mode==='month'?{}:{day:'numeric'})});
  const times=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
  let session=0,prev=-Infinity;
  for(const {g,t} of rows){
    if(!Number.isFinite(t))continue;
    const d=new Date(t);
    if(mode==='month')d.setDate(1);
    else if(mode==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);
    d.setHours(0,0,0,0);
    if(t-prev>1200000)session++;
    prev=t;
    const key=mode==='session'?session:d.getTime();
    let b=bins.get(key);
    if(!b){
      const name=dates.format(d);
      b={name:mode==='session'?name+' · '+times.format(t):name,
        games:0,decided:0,wins:0,ip:0,secs:0,waves:0,lc:0,attempts:0,total:0,damage:0,extend:0,air:0,known:0};
      bins.set(key,b);
    }
    const p=g.me;
    b.games++;if(typeof g.win==='boolean'){b.decided++;if(g.win)b.wins++}
    if(Number.isFinite(p.inputs)&&g.duration>0){b.ip+=p.inputs;b.secs+=g.duration}
    b.waves+=p.actions?.wavedash||0;
    b.lc+=p.lCancelSuccess||0;b.attempts+=p.lCancelAttempts||0;
    for(const c of p.combos||[]){
      if(!seasonHits(c))continue;
      b.total++;b.damage+=seasonDamage(c);if(seasonHits(c)>=3)b.extend++;
      const m=moveName(c.moves?.[0]);
      if(m){b.known++;if(/ Air$/.test(m))b.air++}
    }
  }
  return [...bins.values()].map(b=>({...b,values:[
    seasonRate(b.wins,b.decided),b.total?b.damage/b.total:null,seasonRate(b.extend,b.total),
    seasonRate(b.air,b.known),seasonRate(b.lc,b.attempts),b.secs?b.ip*60/b.secs:null,b.waves/b.games
  ]}));
}
function seasonGrouping(rows,requested){
  const dated=rows.filter(x=>Number.isFinite(x.t));
  // Rows are chronological. Keep the suggested grouping first even after a manual change.
  let suggested='month';
  if(dated.length>1){
    const a=new Date(dated[0].t),b=new Date(dated.at(-1).t);
    if(a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth())suggested=a.getDate()===b.getDate()?'session':'day';
  }
  return {suggested,mode:Object.hasOwn(seasonPeriods,requested)?requested:suggested,count:dated.length};
}
function seasonEvolution(rows,requested,metric,page=0){
  const {mode,suggested,count}=seasonGrouping(rows,requested),bins=seasonTrend(rows,mode);
  const periods=Object.entries(seasonPeriods).sort(([a],[b])=>Number(b===suggested)-Number(a===suggested));
  const first=bins[0],last=bins.at(-1),pair=bins.length>=2;
  const labels=['Win rate','Damage / punish','3+ hit rate','Aerial starts','L-cancel','Inputs / min','Waves / game'];
  const units=['%','%','%','%','%','',''];
  const delta=i=>pair&&first.values[i]!=null&&last.values[i]!=null?Math.round(10*(last.values[i]-first.values[i]))/10:null;
  const d=i=>delta(i)==null?'—':(delta(i)>0?'+':'')+delta(i)+([0,2,3,4].includes(i)?' pp':i===1?'%':'');
  const val=(b,i)=>seasonNum(b?.values[i],units[i]);
  const recommended=[2,1,3,4,5,6,0].find(i=>last?.values[i]!=null)??2;
  const primary=Number.isInteger(metric)&&metric>=0&&metric<labels.length?metric:recommended;
  const metrics=Array.from(labels.keys()).sort((a,b)=>Number(b===recommended)-Number(a===recommended));
  const shown=bins.slice(-12),peak=Math.max(1,...shown.map(b=>b.values[primary]||0));
  const trend=shown.length>1?'<div class="w9-trend" tabindex="0" aria-label="Latest periods">'+shown.map(b=>{
    const v=b.values[primary],h=v==null?0:Math.max(1,Math.round(56*v/peak));
    return '<div title="'+esc(b.name+' · '+wrapCount(b.games,'game'))+'"><b>'+val(b,primary)+'</b><span style="height:'+h+'px"></span><small>'+esc(b.name)+'</small></div>';
  }).join('')+'</div>':'';
  const choose='<label class="aw-year">Track <select data-season-metric aria-label="Track metric">'+
    metrics.map(i=>'<option value="'+i+'" '+(primary===i?'selected':'')+'>'+esc(labels[i])+'</option>').join('')+'</select></label>';
  const size=60,pages=Math.ceil(bins.length/size);
  const current=Math.max(0,Math.min(page,pages-1));
  const paging=pages>1?'<div class="row"><button class="btn" data-season-page="'+(current-1)+'" '+(!current?'disabled':'')+'>Previous</button><span>Page '+(current+1)+' of '+pages+'</span><button class="btn" data-season-page="'+(current+1)+'" '+(current+1===pages?'disabled':'')+'>Next</button></div>':'';
  const history=bins.slice(current*size,(current+1)*size).map(b=>'<tr><th scope="row">'+esc(b.name)+'</th><td>'+number(b.games)+'</td>'+b.values.map((_,i)=>'<td>'+val(b,i)+'</td>').join('')+'</tr>').join('');
  const more='<section class="aw-block w9"><div class="w9-head"><h3>How you played</h3>'+choose+'<label class="aw-year">Group by <select data-season-step aria-label="Group by">'+periods.map(([v,label])=>'<option value="'+v+'" '+(v===mode?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div>'+trend+
    (history?'<div class="w9-scroll" tabindex="0" role="region" aria-label="Playstyle by period"><table><thead><tr>'+[seasonPeriods[mode],'Games',...labels].map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+history+'</tbody></table></div>'+paging:'<p>No dated replays in this selection.</p>')+'</section>';
  return {
    headline:pair?d(primary):val(last,primary),label:labels[primary]+(pair?' change':' baseline'),
    narrative:!last?'Select a year containing dated replays.':!pair?'Only one active period. Choose All years or a shorter grouping to compare periods.':
      first.name+' to '+last.name+' · '+val(first,primary)+' → '+val(last,primary)+'. '+(delta(primary)==null?'Attempts are missing in a comparison period.':Math.min(first.games,last.games)<5?'Small sample. Check the game counts below.':'Compare the other periods below.'),
    stats:[[1,'Damage per punish'],[3,'Aerial start rate'],[4,'L-cancel rate'],[5,'Inputs per minute']].map(([i,name])=>[pair?d(i):val(last,i),name]),
    footer:pair?'First and latest active periods':'Dated matches',
    detail:pair?first.name+' → '+last.name:wrapCount(count,'game'),more,
    note:'The chart shows up to 12 recent active periods. Changes compare the first and last active periods in the full selection. pp means percentage points. Aerial starts use known first hits. Win rate excludes unresolved games. Waves count wavedashes. Sessions split after a gap over 20 minutes between starts. Weeks start on Monday. Undated games are excluded.'
  };
}
function seasonRecords(rows){
  const byFighter=new Map(),all={};
  function mark(r,key,score,at){
    if(!Number.isFinite(score))return;
    if(!r[key]||score>r[key].score)r[key]={score,at};
    if(!all[key]||score>all[key].score)all[key]={score,at};
  }
  for(const row of rows){
    const {g,t}=row,p=g.me,name=p.character||'Unknown';
    if(!byFighter.has(name))byFighter.set(name,{name,games:0,wins:0,losses:0,kos:0,zero:0});
    const r=byFighter.get(name);r.games++;
    if(g.win===true)r.wins++;if(g.win===false)r.losses++;
    for(const c of p.combos||[]){
      if(!seasonHits(c))continue;
      const at=seasonPoint(row,c);
      mark(r,'damage',seasonDamage(c),at);mark(r,'hits',seasonHits(c),at);
      if(c.killed&&c.startPercent===0)r.zero++;
    }
    for(const k of p.kos||[]){
      r.kos++;
      if(Number.isFinite(k.frame)&&k.frame>=0)mark(r,'ko',-k.frame,{g,t,frame:k.frame});
    }
    if(p.lCancelAttempts>=10&&p.lCancelSuccess>=0&&p.lCancelSuccess<=p.lCancelAttempts)
      mark(r,'landing',100*p.lCancelSuccess/p.lCancelAttempts,{g,t,frame:0});
  }
  const list=[...byFighter.values()].sort((a,b)=>b.games-a.games||a.name.localeCompare(b.name));
  const value=(r,k)=>r[k]?(k==='ko'?seasonTime(-r[k].score):seasonNum(r[k].score,k==='hits'?'':'%')):'—';
  const labels={damage:'Biggest punish',hits:'Most hits',ko:'Fastest KO',landing:'Best L-cancel rate'};
  const moments=Object.keys(labels).filter(k=>all[k]).map((k,i)=>({
    a:all[k].at,caption:labels[k],value:value(all,k),extra:all[k].at.g.me.character,mark:['flame','bolt','clock','feather'][i],shade:['Bronze','Gold','Diamond','Platinum'][i]
  }));
  const links=[];
  const cell=(r,k)=>{
    if(!r[k])return '<td>—</td>';
    const index=links.push(r[k].at)-1;
    return '<td><button class="w9-link" data-w9-open="'+index+'" title="Open '+esc(r.name+' · '+labels[k])+'">'+value(r,k)+'</button></td>';
  };
  return {
    headline:value(all,'damage'),label:all.damage?all.damage.at.g.me.character+' · biggest punish':'Biggest punish',
    narrative:(list.length===1?'Your personal bests with '+list[0].name+'.':'Compare personal bests across '+wrapCount(list.length,'fighter')+'.')+' Select a record to review the play.',
    stats:[[value(all,'hits'),'Most hits'],[value(all,'ko'),'Fastest KO'],[value(all,'landing'),'Best L-cancel rate'],[number(list.reduce((n,r)=>n+r.zero,0)),'Zero-to-deaths']],
    footer:'Most played',detail:list.length?list[0].name+' · '+wrapCount(list[0].games,'game'):'No games',
    moments,links,
    more:'<section class="aw-block w9">'+heading('Records by fighter','Open a highlighted value')+
    '<div class="w9-scroll" role="region" aria-label="Fighter records" tabindex="0"><table><thead><tr>'+['Fighter','Games','W–L','KOs','Biggest punish','Most hits','Fastest KO','Best L-cancel','Zero-to-deaths'].map(v=>'<th scope="col">'+v+'</th>').join('')+'</tr></thead><tbody>'+
    list.map(r=>'<tr><th scope="row">'+esc(r.name)+'</th><td>'+number(r.games)+'</td><td>'+number(r.wins)+'–'+number(r.losses)+'</td><td>'+number(r.kos)+'</td>'+Object.keys(labels).map(k=>cell(r,k)).join('')+'<td>'+number(r.zero)+'</td></tr>').join('')+'</tbody></table></div></section>',
    note:'Uses the fighter at the start of each game. Best L-cancel rate needs 10 or more attempts in one game. KO time starts at the match timer. Damage events include multiple contacts from the same move. Unresolved games are not counted as wins or losses.'
  };
}
// Rank exact two- and three-step runs separately per fighter. A sequence can
// add at most one count per punish, even if it repeats within that punish.
function seasonStrings(rows){
  const strings=new Map();
  for(const row of rows){
    const {g}=row,p=g.me;
    for(const c of p.combos||[]){
      if(c.moves?.length<2)continue;
      let run=[],prevActor,seen;
      for(let i=0;i<(c.moves?.length||0);i++){
        const move=moveName(c.moves[i]),actor=c.events?.[i]?.fighter||p.character||'Unknown';
        if(!move||actor!==prevActor){run=[];prevActor=actor}
        if(!move||run.at(-1)===move)continue;
        run.push(move);if(run.length>3)run.shift();
        for(let length=2;length<=run.length;length++){
          const steps=run.slice(-length),key=actor+'|'+steps.join('|');
          if(!seen)seen=new Set();
          if(seen.has(key))continue;
          seen.add(key);
          if(!strings.has(key))strings.set(key,{actor,moves:steps,n:0,kos:0,games:0,damage:0,best:null});
          const s=strings.get(key);s.n++;s.damage+=seasonDamage(c);
          if(c.killed)s.kos++;
          if(s.game!==g.id){s.games++;s.game=g.id}
          if(!s.best||Number(c.killed)>Number(s.best.c.killed)||!!c.killed===!!s.best.c.killed&&seasonDamage(c)>seasonDamage(s.best.c))
            s.best=seasonPoint(row,c);
        }
      }
    }
  }
  return [...strings.values()].filter(s=>s.n>=2).sort((a,b)=>b.n-a.n||b.moves.length-a.moves.length||b.games-a.games||b.kos-a.kos||b.damage-a.damage||a.actor.localeCompare(b.actor)||seasonRoute(a).localeCompare(seasonRoute(b)));
}
function seasonSignature(rows){
  const list=seasonStrings(rows),top=list[0],links=list.slice(0,8).map(s=>s.best);
  return {
    headline:top?number(top.n)+' punishes':'—',label:top?top.actor+' · your signature combo':'No repeat yet',
    narrative:top?seasonRoute(top)+' · '+wrapCount(top.games,'game')+'.':'Land the same two- or three-move sequence in at least two separate punishes with one fighter.',
    stats:[[number(top?.games),'Games featuring it'],[number(top?.kos),'Punishes with a KO'],[top?seasonNum(top.damage/top.n,'%'):'—','Avg. full punish'],[number(list.length),'Repeated strings']],
    footer:top?top.actor+' · signature combo':'Your signature combo',detail:top?seasonRoute(top):'No repeated sequence yet',links,
    moments:top?[{a:top.best,caption:'Best example',value:seasonDetail(top.best.c),extra:seasonRoute(top),mark:'bolt',shade:'Secret'}]:[],
    more:list.length?'<section class="aw-block w9">'+heading('Recurring sequences','Open a replay')+'<div class="w9-strings">'+list.slice(0,8).map((r,i)=>
      '<button data-w9-open="'+i+'"><span><small>'+esc(r.actor)+'</small><b>'+esc(seasonRoute(r))+'</b></span><span><strong>'+number(r.n)+'×</strong><small>'+wrapCount(r.kos,'KO')+'</small></span></button>').join('')+'</div></section>':'',
    note:'A string counts once per punish, even when it appears twice. Identical consecutive hits merge. Unknown moves and form changes break the string. Longer strings win frequency ties. Damage and KOs refer to the entire punish containing the sequence. These are recorded patterns, not proof of a guaranteed combo.'
  };
}
function seasonChapter(s,key){
  const [title,icon,tier]=seasonFields[key],rows=s.chapters.rows9;
  return {key,title,icon,tier,color:tiers[tier][0],charts:[],moments:[],
    ...(key==='records'?seasonRecords(rows):key==='signature'?seasonSignature(rows):seasonEvolution(rows,s.seasonStep,s.seasonMetric,s.seasonPage))};
}
