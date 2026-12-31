// Higher-difficulty goals use the same per-port, rollback-corrected
// replay summaries as the original awards. Master is a badge tier only.
const masterBadges = [
  ['landings','Stick the Landing','Hit 30 consecutive L-cancels in one game.',30,'Master','wing','L-cancels'],
  ['techs','Bounce Back','Hit 10 consecutive techs in one game.',10,'Master','shield','techs'],
  ['flawless','No Misses','Win with at least 20 L-cancels and 5 techs. Miss neither in that game.',25,'Master','target','checks'],
  ['airset','Air Show','Land all five aerials in a single punish that takes a stock.',5,'Master','feather','aerials'],
  ['freestyle','Freestyle','Use six different moves in a single zero-to-death.',6,'Master','star','moves'],
  ['twin','Double Trouble','Land two zero-to-deaths worth at least 75% each in one game.',2,'Master','flame','stocks'],
  ['falcon3','Third Time’s the Charm','As Captain Falcon, end a KO punish with three consecutive forward airs.',3,'Master','bolt','F-airs'],
  ['quartet','Four Ways Out','Win a four-stock game with four different KO moves.',4,'Master','cross','moves'],
  ['economy','Six Openings','Take all four stocks in six or fewer punishes and win.',4,'Master','gem','KOs'],
  ['pair','Double Take','Score two KOs no more than 12 seconds apart in one game.',2,'Master','clock','KOs'],
  ['minute','Beat the Clock','Win with four credited KOs in the first 60 seconds.',4,'Master','hourglass','KOs'],
  ['survive','Borrowed Time','Win on your last stock at 175% or higher on the final KO.',175,'Master','heart','%'],
  ['lastlife','One Against Three','Come back from one stock against three. Take all three stocks and win.',3,'Master','fighter','KOs'],
  ['reverse','Reverse Sweep','Lose two games, then win three straight against the same code in five consecutive dated games.',3,'Master','arrow','wins'],
  ['gauntlet','The Gauntlet','Win three consecutive dated games with 3+ stocks left against three different codes.',3,'Master','crown','wins'],
  ['tour','Stage Master','Win with 3+ stocks left on each of the six tournament stages.',6,'Master','flag','stages']
];
// Match stage labels as stored by the replay reader, including older
// punctuation variants. Show exactly which stages the player still needs.
const masterStages=['Battlefield','Final Destination','Dream Land','Yoshi’s Story','Fountain of Dreams','Pokémon Stadium'];
const stageKey=s=>s.normalize('NFKD').replace(/[\u0300-\u036f'’]/g,'').toLowerCase();
const stageNames=new Map(masterStages.map(s=>[stageKey(s),s]));
const aerialSet=new Set(['Neutral Air','Forward Air','Back Air','Up Air','Down Air']);
const techSet=new Set(['Tech in place','Tech roll','Wall or ceiling tech']);
function masterTracker(bag){
  const stages=new Set(),tour=bag.find(b=>b.id==='tour');
  const prior=[],rivals=[];
  tour.left=masterStages;
  return (g,t,peak)=>{
    const p=g.me,o=g.opp;
    const kos=p.kos||[],combos=p.combos||[],final=kos.at(-1);
    const four=p.startStocks===4&&o.startStocks===4;
    const win=g.win===true, cleanWin=win&&four&&o.stocks===0&&p.stocks>0;
    const threeUp=cleanWin&&p.stocks>=3;
    // Qualifying streaks reset independently. Other inputs between two
    // eligible actions neither inflate a streak nor end it.
    let lc=0,tech=0,miss=false;
    for(const a of p.techniques||[]){
      if(a.name==='L-cancel')peak('landings',++lc,a.frame);
      else if(a.name==='Missed L-cancel'){lc=0;miss=true}
      else if(techSet.has(a.name))peak('techs',++tech,a.frame);
      else if(a.name==='Missed tech'){tech=0;miss=true}
    }
    if(win&&!miss)peak('flawless',Math.min(lc,20)+Math.min(tech,5),final?.frame);
    let fromZero=0;
    for(const c of combos){
      if(!c.killed)continue;
      const seq=c.moves||[],known=new Set(seq.map(moveName).filter(Boolean));
      peak('airset',[...known].filter(m=>aerialSet.has(m)).length,c.startFrame);
      if(c.startPercent===0){
        peak('freestyle',known.size,c.startFrame);
        if(c.damage>=75)peak('twin',++fromZero,c.startFrame);
      }
      if(isFalcon(p)){
        let n=0;
        for(let i=seq.length-1;i>=0&&air(seq[i]);--i)n++;
        peak('falcon3',n,c.startFrame);
      }
    }
    let previous=null,early=0;
    for(const k of kos){
      if(!Number.isFinite(k.frame)||k.frame<0)continue;
      if(k.frame<=3600&&cleanWin)peak('minute',++early,k.frame);
      peak('pair',previous!=null&&k.frame>previous&&k.frame-previous<=720?2:1,k.frame);
      previous=k.frame;
    }
    if(cleanWin){
      const finishers=new Set(kos.map(k=>moveName(k.move)).filter(Boolean));
      peak('quartet',finishers.size,final?.frame);
      // Count only stock-ending openings among this game's first six.
      const firstSix=combos.slice(0,6).filter(c=>c.killed);
      peak('economy',Math.min(kos.length,firstSix.length),final?.frame);
      const oneLeft=(p.stockHistory||[]).find(s=>s.stocks===1&&s.opponentStocks===3);
      if(oneLeft)peak('lastlife',kos.filter(k=>k.frame>oneLeft.frame&&k.myStocks===1).length,oneLeft.frame);
      if(p.stocks===1&&final?.myStocks===1&&p.stockHistory?.at(-1)?.frame===final.frame)peak('survive',final.myPercent,final.frame);
    }
    if(threeUp){
      const home=stageNames.get(stageKey(g.stage||''));
      if(home&&!stages.has(home)){
        stages.add(home);tour.left=masterStages.filter(s=>!stages.has(s));
        peak('tour',stages.size,final?.frame);
      }
    }
    // These claims concern the selected sequence of dated games. No
    // tournament sets, ladders or external rank data are inferred.
    if(!Number.isFinite(t))return;
    const code=(o.code||'').trim().toUpperCase();
    if(!code||g.win==null||prior.at(-1)?.code!==code)prior.length=0;
    if(code&&g.win!=null){
      prior.push({code,win});
      if(prior.length>5)prior.shift();
      if(win){
        let wins=0;
        for(let i=prior.length-1;i>=0&&prior[i].win;--i)wins++;
        if(prior.length-wins>=2&&!prior.at(-wins-2).win)peak('reverse',wins,final?.frame);
      }
    }
    if(!code||!threeUp)rivals.length=0;
    else{
      const repeated=rivals.indexOf(code);
      if(repeated!==-1)rivals.splice(0,repeated+1);
      rivals.push(code);
      if(rivals.length>3)rivals.shift();
      peak('gauntlet',rivals.length,final?.frame);
    }
  };
}
