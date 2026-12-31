  // Visible results and opt-in automatic picks use this same predicate and sort.
  // Ready and Selected are transient view states, never automatic render rules.
  const sorters=[['date','Newest games'],['damage','Most damage'],['hits','Most hits'],
    ['ko','KOs first'],['variety','Most distinct moves'],['time','Match order'],['style','Style points']];
  const fields={search:'',who:'',mine:'',rival:'',stage:'',min:'',type:'all',sort:'date',
    route:'',spacing:'exact',first:'',lastMove:'',hits:'',distinct:'',startLow:'',startHigh:'',since:'',until:''};
  const defaultFilters=()=>({...fields,only:false,more:false});
  // Suggestions are learned from this replay list. One opening counts once
  // per pair (multi-hit attacks should not outweigh the rest of a game).
  function suggestions(items,mine){
    const every=[['4+ hits · 50%+',{hits:'4',min:'50'}],['KO from ≤ 30%',{type:'ko',startHigh:'30'}]];
    const pairs=new Map(),finishes=new Map(),openers=new Map();
    const valid=m=>!!m&&!/^(?:unknown|miscellaneous|move [0-9]+|other|none)$/i.test(m);
    const count=(map,m)=>map.set(m,(map.get(m)||0)+1);
    const order=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    for(const h of items){
      if(mine&&h.game.me.character!==mine)continue;
      const moves=h.moves;
      if(valid(moves[0]))count(openers,moves[0]);
      if(h.c.killed&&valid(moves.at(-1)))count(finishes,moves.at(-1));
      const seen=new Set();
      for(let k=1;k<moves.length;k++)if(valid(moves[k-1])&&valid(moves[k])){
        const pair=moves[k-1]+' > '+moves[k];
        if(!seen.has(pair)){count(pairs,pair);seen.add(pair)}
      }
    }
    const picks=order(pairs).slice(0,2).map(([route,n])=>[route.replace(' > ',' → '),{route},n]);
    if(finishes.size){
      const [lastMove,n]=order(finishes)[0];
      picks.push([lastMove+' KO',{type:'ko',lastMove},n]);
    }
    if(!pairs.size)for(const [first,n] of order(openers).slice(0,2))picks.push([first+' opener',{first},n]);
    return [...every,...picks];
  }
  const labels={who:'vs ',mine:'',rival:'vs ',stage:'',min:'Damage ≥ ',hits:'Hits ≥ ',distinct:'Distinct moves ≥ ',startLow:'Start ≥ ',startHigh:'Start ≤ ',since:'From ',until:'To ',first:'Starts with ',lastMove:'Ends with ',route:'',search:'Search '};
  function day(date){
    const d=date?new Date(date):null;
    if(!d||!Number.isFinite(d.getTime()))return '';
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }
  function matchName(f,api){
    const opponent=api.accountGroups.find(g=>api.groupKey(g)===f.who);
    const parts=[];
    if(f.type!=='all')parts.push(presets.find(([key])=>key===f.type)?.[1]||'');
    for(const [key,prefix] of Object.entries(labels)){
      if(!f[key])continue;
      let value=key==='who'?(opponent?.name||f[key].replace(/^code:/,'')):f[key];
      if(key==='route')value+=f.spacing==='loose'?' (gaps allowed)':'';
      if(['min','startLow','startHigh'].includes(key))value+='%';
      parts.push(prefix+value);
    }
    return parts.join('  ·  ');
  }
  function serialize(f){
    return JSON.stringify(Object.fromEntries(Object.keys(fields).map(k=>[k,f[k]])));
  }
  function parseRules(text){
    if(!text)return null;
    try{
      const r={distinct:'',...JSON.parse(text)};
      if(!r||!Object.keys(fields).every(k=>typeof r[k]==='string')||
        !['exact','loose'].includes(r.spacing)||!sorters.some(([key])=>key===r.sort)||
        !presets.some(([key])=>key===r.type))return null;
      return JSON.parse(serialize(r));
    }catch{return null}
  }
  const compact=x=>clean(x).replace(/\s+/g,'');
  const alias=new Map(Object.entries({...mini,
    'Up Tilt':'utilt','Down Tilt':'dtilt','Forward Tilt':'ftilt','Down Special':'downb',
    'Up Special':'upb','Side Special':'sideb','Neutral Special':'neutralb','Dash Attack':'da'
  }).map(([k,v])=>[v,compact(k)]));
  for(const [k,name] of Object.entries({nb:'Neutral Special',fb:'Side Special',sb:'Side Special',db:'Down Special',ub:'Up Special',fthrow:'Forward Throw',j1:'Jab 1',j2:'Jab 2',j3:'Jab 3',jab:'Jab 1',getup:'Get-up Attack',ledge:'Ledge Attack'}))alias.set(k,compact(name));
  // These nicknames are shortcuts for broad attack categories only. Keep
  // abbreviations such as dair, fair, utilt and down-b available to all.
  const namesByFighter={
    'Captain Falcon':{stomp:'Down Air',knee:'Forward Air',falconpunch:'Neutral Special',raptorboost:'Side Special'},
    'Donkey Kong':{giantpunch:'Neutral Special',spinningkong:'Up Special'},
    'Fox':{shine:'Down Special',laser:'Neutral Special',firefox:'Up Special'},
    'Mr. Game & Watch':{judge:'Side Special',chef:'Neutral Special'},
    'Kirby':{hammer:'Side Special',stone:'Down Special'},
    'Bowser':{whirlingfortress:'Up Special',bowserbomb:'Down Special'},
    'Link':{boomerang:'Side Special',spinattack:'Up Special'},
    'Luigi':{fireball:'Neutral Special',greenmissile:'Side Special'},
    'Mario':{fireball:'Neutral Special',cape:'Side Special'},
    'Marth':{shieldbreaker:'Neutral Special',dancingblade:'Side Special'},
    'Mewtwo':{shadowball:'Neutral Special',confusion:'Side Special'},
    'Ness':{pkfire:'Side Special',pkthunder:'Up Special'},
    'Peach':{turnip:'Down Special',peachbomber:'Side Special'},
    'Pikachu':{thunder:'Down Special',thunderjolt:'Neutral Special'},
    'Ice Climbers':{blizzard:'Down Special',squallhammer:'Side Special',iceshot:'Neutral Special'},
    'Jigglypuff':{rest:'Down Special',pound:'Side Special',rollout:'Neutral Special'},
    'Samus':{chargeshot:'Neutral Special',missile:'Side Special',screwattack:'Up Special'},
    'Yoshi':{eggthrow:'Up Special',yoshibomb:'Down Special'},
    'Zelda':{dinsfire:'Side Special',nayruslove:'Neutral Special'},
    'Sheik':{needles:'Neutral Special',needle:'Neutral Special',vanish:'Up Special'},
    'Falco':{shine:'Down Special',laser:'Neutral Special',firebird:'Up Special'},
    'Young Link':{boomerang:'Side Special',spinattack:'Up Special'},
    'Dr. Mario':{pill:'Neutral Special',pills:'Neutral Special',supersheet:'Side Special'},
    'Roy':{flareblade:'Neutral Special',doubleedgedance:'Side Special'},
    'Pichu':{thunder:'Down Special',thunderjolt:'Neutral Special'},
    'Ganondorf':{warlockpunch:'Neutral Special',wizardsfoot:'Down Special'}
  };
  const nicknames=new Map();
  for(const [character,dict] of Object.entries(namesByFighter)){
    for(const [word,move] of Object.entries(dict)){
      if(!nicknames.has(word))nicknames.set(word,{name:compact(move),fighters:new Set()});
      nicknames.get(word).fighters.add(character);
    }
  }
  function aliasesFor(moves,character){
    const tags=moves.map(m=>mini[m]||'');
    const names=namesByFighter[character];
    if(names)for(const [key,v] of Object.entries(names))if(moves.includes(v))tags.push(key);
    return tags;
  }
  function parsePath(text){
    if(!text.trim())return [];
    const route=text.normalize('NFKC').toLowerCase().replace(/\s*(?:->|→|›|>|,|\bthen\b)\s*/g,'>');
    let tokens=route.split('>');
    if(tokens.length===1){
      const pieces=route.trim().split(/\s+/);
      if(pieces.length>1&&pieces.every(m=>alias.has(compact(m))||nicknames.has(compact(m))))tokens=pieces;
    }
    return tokens.map(word=>{const v=compact(word);return nicknames.get(v)||{name:alias.get(v)||v}});
  }
  function follows(moves,tokens,loose){
    if(!tokens.length)return true;
    if(moves.length<tokens.length)return false;
    if(loose){
      let pos=0;for(const m of moves)if(compact(m)===tokens[pos].name&&++pos===tokens.length)return true;
      return false;
    }
    for(let i=0;i<=moves.length-tokens.length;i++){
      if(tokens.every((token,k)=>token.name===compact(moves[i+k])))return true;
    }
    return false;
  }
  function issue(f){
    if(f.since&&f.until&&f.since>f.until)return 'The first date must come before or on the last date.';
    if(f.startLow&&f.startHigh&&+f.startLow>+f.startHigh)return 'Minimum start % exceeds maximum.';
    if(['hits','min','distinct','startLow','startHigh'].some(k=>f[k]!==''&&(!Number.isFinite(+f[k])||+f[k]<0||+f[k]>999)))return 'Enter values between 0 and 999.';
    if(f.hits&&!Number.isInteger(+f.hits)||f.distinct&&!Number.isInteger(+f.distinct))return 'Use whole numbers for hits and distinct moves.';
    if(parsePath(f.route).some(t=>!t.name))return 'Add a move on both sides of each arrow.';
    return '';
  }
  function selectHighlights(items,f,api){
    if(issue(f))return [];
    const searches=clean(f.search).split(/[,;]+/).map(x=>x.split(/\s+/).filter(Boolean)).filter(a=>a.length);
    const group=api.accountGroups.find(g=>api.groupKey(g)===f.who);
    const against=group?new Set(api.groupMembers(group)):null;
    const route=parsePath(f.route),restricted=route.filter(token=>token.fighters);
    const dates=new Map();
    const results=items.filter(h=>{
      const {game,c}=h;
      if(against?!against.has(api.identity(game.opp)):f.who&&(f.who.startsWith('code:')?f.who!==api.identity(game.opp):f.who!==(game.opp.tag||game.opp.code)))return false;
      if(f.mine&&f.mine!==game.me.character||f.rival&&f.rival!==game.opp.character||f.stage&&f.stage!==game.stage)return false;
      if(h.hits<+f.hits||h.damage<+f.min||h.variety<+f.distinct)return false;
      if(f.type==='ko'&&!c.killed||f.type==='live'&&c.killed||f.type==='zero'&&!h.zero||f.type==='chain'&&h.hits<4)return false;
      if(f.type==='clutch'&&(!c.killed||!game.me.kos?.some(k=>k.frame===c.endFrame&&k.myStocks===1)))return false;
      if(f.first&&h.moves[0]!==f.first||f.lastMove&&h.moves.at(-1)!==f.lastMove)return false;
      if(f.startLow||f.startHigh){
        if(!Number.isFinite(c.startPercent)||c.startPercent<+f.startLow||f.startHigh&&c.startPercent>+f.startHigh)return false;
      }
      if(f.since||f.until){
        if(!dates.has(game))dates.set(game,day(game.date));
        const stamp=dates.get(game);
        if(!stamp||f.since&&stamp<f.since||f.until&&stamp>f.until)return false;
      }
      if(restricted.some(t=>!t.fighters.has(game.me.character))||!follows(h.moves,route,f.spacing==='loose'))return false;
      return !searches.length||searches.some(terms=>terms.every(s=>h.tags.includes(s)||h.common.includes(s)));
    });
    const order={
      date:(a,b)=>b.stamp-a.stamp, damage:(a,b)=>b.damage-a.damage, hits:(a,b)=>b.hits-a.hits,
      ko:(a,b)=>Number(b.c.killed)-Number(a.c.killed),variety:(a,b)=>b.variety-a.variety,
      time:(a,b)=>a.rank-b.rank,style:(a,b)=>b.score-a.score
    }[f.sort];
    return results.sort((a,b)=>order(a,b)||b.damage-a.damage||a.rank-b.rank);
  }
