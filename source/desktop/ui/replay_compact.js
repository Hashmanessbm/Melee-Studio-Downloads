// Keep player metadata available for filters and the replay library. Larger
// event lists are only needed while viewing a replay or analyzing a player.
// JSON snapshots on disk and the original replay files are never rewritten.
window.compactReplay=(()=>{
 'use strict';
 const packed=new WeakMap(),recent=new Map();
 let retained=0;
 const moves=[...Replays.attacks],moveCodes=new Map(moves.map((v,i)=>[v,i]));
 const techniques=['L-cancel','Missed L-cancel','Air dodge','Wavedash','Tech in place','Tech roll','Wall or ceiling tech','Missed tech'];
 const moveCode=s=>moveCodes.get(s)??s;
 const moveName=x=>typeof x==='string'?x:moves[x];
 const comboKeys='startFrame endFrame startPercent damage moves killed hits x y events'.split(' ');
 const comboSpeed=[...comboKeys,'speedInputs'];
 const hitKeys=['frame','move','damage','percent'],fighterHit=[...hitKeys,'fighter'],specialHit=[...hitKeys,'attackState'];
 const techKeys=['frame','name'],koKeys=['frame','move','percent','myStocks','myPercent'],stockKeys=['frame','stocks','opponentStocks'];
 // Only replace the exact records produced by the replay reader. Unusual
 // layouts, additional fields and divergent move lists stay untouched.
 function shape(row,keys){
  if(!row||typeof row!=='object')return false;
  const actual=Object.keys(row);
  if(actual.length!==keys.length)return false;
  for(let i=0;i<keys.length;i++)if(actual[i]!==keys[i])return false;
  return true;
 }
 const scalar=v=>Number.isFinite(v)&&!Object.is(v,-0);
 function pack(p){
  const {combos,techniques:tech,kos,stockHistory:stocks}=p;
  if(![combos,tech,kos,stocks].every(Array.isArray))return;
  const data=[combos.length,tech.length,kos.length,stocks.length],counts=[];
  for(const c of combos){
   if(!shape(c,c?.speedInputs===undefined?comboKeys:comboSpeed)||
      !scalar(c.startFrame)||!scalar(c.endFrame)||!scalar(c.startPercent)||!scalar(c.damage)||
      !scalar(c.x)||!scalar(c.y)||typeof c.killed!=='boolean'||!Array.isArray(c.moves)||
      !Array.isArray(c.events)||!c.hits||c.moves.length!==c.hits||c.events.length!==c.hits||
      c.speedInputs!=null&&!scalar(c.speedInputs))return;
   counts.push(c.speedInputs);
   data.push(c.startFrame,c.endFrame,c.startPercent,c.damage,+c.killed,c.hits,c.x,c.y);
   for(let i=0;i<c.hits;i++){
    const h=c.events[i],extra=h?.fighter??h?.attackState;
    if(!shape(h,extra===undefined?hitKeys:typeof extra==='string'?fighterHit:specialHit)||
      typeof h.move!=='string'||h.move!==c.moves[i]||!scalar(h.frame)||!scalar(h.damage)||!scalar(h.percent)||
      extra!==undefined&&typeof extra!=='string'&&!scalar(extra))return;
    data.push(h.frame,moveCode(h.move),h.damage,h.percent,extra??null);
   }
  }
  for(const t of tech){
   if(!shape(t,techKeys)||!scalar(t.frame)||typeof t.name!=='string')return;
   const code=techniques.indexOf(t.name);
   data.push(t.frame,code<0?t.name:code);
  }
  for(const k of kos){
   if(!shape(k,koKeys)||typeof k.move!=='string'||!scalar(k.frame)||!scalar(k.percent)||!scalar(k.myStocks)||!scalar(k.myPercent))return;
   data.push(k.frame,moveCode(k.move),k.percent,k.myStocks,k.myPercent);
  }
  for(const s of stocks){
   if(!shape(s,stockKeys)||!scalar(s.frame)||!scalar(s.stocks)||!scalar(s.opponentStocks))return;
   data.push(s.frame,s.stocks,s.opponentStocks);
  }
  if(data.length<=4||data.length>128*1024)return;
  return {encoded:JSON.stringify(data),counts,size:data.length};
 }
 // A Speed Lab scan can fill in missing counts after Finder already holds
 // a combo. Share the same count across copies, even after cache eviction.
 const slots=Symbol(),index=Symbol();
 const speed={enumerable:true,get(){return this[slots].counts[this[index]]},set(v){this[slots].counts[this[index]]=v}};
 // A Finder row can outlive the detail cache. Holding the row should not
 // pin the expanded event objects for every hit in the entire player view.
 const comboMoves={enumerable:true,get(){return detailFor(this[slots]).moves[this[index]]}};
 const comboEvents={enumerable:true,get(){return detailFor(this[slots]).events[this[index]]}};
 function unpack(info){
  const d=JSON.parse(info.encoded),combos=[],techniquesOut=[],kos=[],stockHistory=[],lists=[],hits=[];
  let a=4;
  for(let i=0;i<d[0];i++){
   const moves=[],events=[];
   lists.push(moves);hits.push(events);
   const c={startFrame:d[a++],endFrame:d[a++],startPercent:d[a++],damage:d[a++]};
   Object.defineProperty(c,'moves',comboMoves);
   c.killed=!!d[a++];c.hits=d[a++];c.x=d[a++];c.y=d[a++];
   Object.defineProperty(c,'events',comboEvents);
   Object.defineProperty(c,slots,{value:info});
   Object.defineProperty(c,index,{value:i});
   Object.defineProperty(c,'speedInputs',speed);
   for(let k=0;k<c.hits;k++){
    const h={frame:d[a++],move:moveName(d[a++]),damage:d[a++],percent:d[a++]};
    const extra=d[a++];
    if(typeof extra==='string')h.fighter=extra;
    else if(extra!==null)h.attackState=extra;
    moves.push(h.move);events.push(h);
   }
   combos.push(c);
  }
  for(let i=0;i<d[1];i++){
   const frame=d[a++],x=d[a++];
   techniquesOut.push({frame,name:typeof x==='string'?x:techniques[x]});
  }
  for(let i=0;i<d[2];i++)kos.push({frame:d[a++],move:moveName(d[a++]),percent:d[a++],myStocks:d[a++],myPercent:d[a++]});
  for(let i=0;i<d[3];i++)stockHistory.push({frame:d[a++],stocks:d[a++],opponentStocks:d[a++]});
  return {combos,techniques:techniquesOut,kos,stockHistory,moves:lists,events:hits};
 }
 function detailFor(info){
  let detail=recent.get(info);
  if(detail)return detail;
  detail=unpack(info);
  // Bound both the number of players and the amount of event data retained.
  while(recent.size&&(recent.size>=64||retained+info.size>128*1024)){
   const first=recent.keys().next().value;
   retained-=first.size;recent.delete(first);
  }
  recent.set(info,detail);retained+=info.size;
  return detail;
 }
 const fields=['techniques','combos','kos','stockHistory'],descriptors={};
 for(const key of fields)descriptors[key]={enumerable:true,get(){return detailFor(packed.get(this))[key]}};
 return function compactReplay(raw){
  if(!Array.isArray(raw?.players))return raw;
  for(const p of raw.players){
   if(!p||packed.has(p)||!fields.every(k=>Object.getOwnPropertyDescriptor(p,k)?.configurable))continue;
   const info=pack(p);
   if(!info)continue;
   packed.set(p,info);
   Object.defineProperties(p,descriptors);
  }
  return raw;
 };
})();
