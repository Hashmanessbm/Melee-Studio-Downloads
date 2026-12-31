  // Count a transition once per punish, separately for each fighter. Consecutive
  // hits with the same name do not create a pair, and unknown hits break the chain.
  const creativityChoices=[['','Any sequence'],['rare','Rare pairing · 3+ moves'],['unique','One-off pairing · 3+ moves'],['mix','4+ different moves']];
  const creativeHint='Rare and one-off pairings require at least 3 distinct moves and 2 comparable punishes as this fighter. Rare means seen once or in 10% or fewer of your multi-move punishes.';
  const almostHint='No KO and either 3+ hits for 40%+ or 2+ hits for 25%+ reaching 100%. These are possible missed finishes.';
  const validMove=m=>typeof m==='string'&&!!m.trim()&&!/^(?:unknown.*|miscellaneous|move \d+|other|none|n\/a)$/i.test(m);
  function transitions(moves){
    let last='';
    const pairs=new Set();
    for(const m of moves){
      if(!validMove(m)){last='';continue}
      if(last&&last!==m)pairs.add(last+' → '+m);
      last=m;
    }
    return pairs;
  }
  function analyzeOpenings(items){
    const groups=new Map();
    for(const h of items){
      const name=h.game.me.character;
      const data=groups.get(name)||{total:0,counts:new Map()};
      groups.set(name,data);
      const pairs=transitions(h.moves);
      if(pairs.size){
        data.total++;
        for(const p of pairs)data.counts.set(p,(data.counts.get(p)||0)+1);
      }
      const finalHit=h.c.events?.at(-1)?.percent;
      const finish=Number.isFinite(finalHit)?finalHit:Number.isFinite(h.c.startPercent)?h.c.startPercent+h.damage:0;
      h.almost=!h.c.killed&&((h.hits>=3&&h.damage>=40)||(h.hits>=2&&h.damage>=25&&finish>=100));
      h.kinds=new Set(h.moves.filter(validMove)).size;
      const end=h.c.events?.at(-1)?.frame??h.c.endFrame;
      h.hitSpan=Math.max(0,end-h.c.startFrame);
    }
    for(const h of items){
      const {total,counts}=groups.get(h.game.me.character);
      let pair='',used=Infinity;
      if(h.kinds>=2)for(const p of transitions(h.moves)){
        const n=counts.get(p);
        if(n<used){used=n;pair=p}
      }
      h.pair=pair;
      h.comparable=total;
      h.uses=pair?used:0;
      h.unique=!!pair&&h.kinds>=3&&total>=2&&used===1;
      h.rare=h.unique||!!pair&&h.kinds>=3&&total>=2&&used*10<=total;
      h.ratio=pair&&h.kinds>=3&&total>=2?used/total:Infinity;
    }
    return items;
  }
  function reasonFor(h){
    const bits=[];
    if(h.almost)bits.push('Almost greatness · '+h.hits+' hits, +'+pct(h.damage)+', no KO');
    if(h.pair&&h.kinds>=3)bits.push(h.pair+' in '+h.uses+' of '+h.comparable+' multi-move punishes as '+h.game.me.character);
    return bits.join('  /  ');
  }
  // Personal records measure the source sequences, not the editable cut windows.
  function personalRecords(items,character){
    const stats=[
      ['Most damage',h=>h.damage,n=>pct(n)],
      ['Most hits',h=>h.hits,n=>many(n,'hit')],
      ['Longest string',h=>h.hits>=2&&h.hitSpan>0?h.hitSpan:null,n=>seconds(n)],
      ['Most variety',h=>h.kinds||null,n=>many(n,'move')],
      ['Fastest zero-to-death',h=>h.zero&&h.c.endFrame>h.c.startFrame?h.c.endFrame-h.c.startFrame:null,n=>seconds(n),true]
    ];
    return stats.map(([label,value,format,lowest])=>{
      let best=null,n=null,ties=0;
      for(const h of items){
        if(character&&character!==h.game.me.character)continue;
        const v=value(h);
        if(v==null||!Number.isFinite(v))continue;
        if(!best||(lowest?v<n:v>n)){best=h;n=v;ties=1}
        else if(v===n){ties++;if(h.stamp>best.stamp||h.stamp===best.stamp&&h.game===best.game&&h.c.startFrame>best.c.startFrame)best=h}
      }
      return {label,best,ties,value:best?format(n):'No record'};
    });
  }
