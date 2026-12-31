// At scale, keep one 16-byte pointer per completion. The actual clip row
// is only needed when a player opens that badge's history. No count cap.
class CompletionLog {
  constructor(rows){this.rows=rows;this.length=0;this.blocks=[]}
  push(row,index){
    const n=this.length++,k=n&1023;
    if(!k)this.blocks.push(new Int32Array(4096));
    const b=this.blocks[n>>>10],offset=k*4;
    b[offset]=index;b[offset+1]=row.frame;
    b[offset+2]=row.startFrame??-2147483648;b[offset+3]=row.endFrame??-2147483648;
    if(n===0)this[0]=row;
    this.last=row;
  }
  forEach(fn){for(let i=0;i<this.length;i++)fn(this.at(i),i,this)}
  map(fn){return Array.from({length:this.length},(_,i)=>fn(this.at(i),i,this))}
  match(i){return this.rows[this.blocks[i>>>10][(i&1023)*4]]}
  frame(i){return this.blocks[i>>>10][(i&1023)*4+1]}
  at(i){
    if(i===-1)return this.last;
    if(i<0||i>=this.length)return;
    const {g,t}=this.match(i),b=this.blocks[i>>>10],offset=(i&1023)*4;
    const a={g,t,frame:b[offset+1]};
    if(b[offset+2]!==-2147483648)a.startFrame=b[offset+2];
    if(b[offset+3]!==-2147483648)a.endFrame=b[offset+3];
    return a;
  }
}

// Keep the unlock date and score separate from the replay index. Achievement
// cards and Wrapped only need the former. Arcade stores references to the
// existing filtered games, never copies of frame data, videos or file bytes.
function achievementHistory(){
  const groups=new Map();
  const blocks=new Set(['landings','techs','set','rival','twin']);
  const distinct=new Set(['world','players','range','mix','season']);
  function setComplete(key,value,goal){
    if(!value)return false;
    let seen=groups.get(key);
    if(!seen)groups.set(key,seen=new Set());
    seen.add(value);
    if(seen.size<goal)return false;
    seen.clear();
    return true;
  }
  return (g,t,index)=>{
    const end=Math.max(0,Math.round((g.duration||0)*60)-124);
    // There is one summary per match, in oldest-to-newest order. A replay
    // can have several qualifying actions; the same moment counts once.
    let sameMatch;
    function save(b,frame,c,aggregate=false){
      const list=b.completions;
      frame=Number.isFinite(frame)?frame:end;
      const last=list.at(-1);
      if(last?.g===g&&!aggregate){
        if(last.frame===frame||b.id==='comeback')return;
        sameMatch??=new Map();
        if(!sameMatch.has(b))sameMatch.set(b,new Set([last.frame]));
        const found=sameMatch.get(b);
        if(found.has(frame))return;
        found.add(frame);
      }
      const row={g,t,frame};
      if(Number.isFinite(c?.startFrame))row.startFrame=c.startFrame;
      if(Number.isFinite(c?.endFrame))row.endFrame=c.endFrame;
      if(!list.length)b.at=row;
      if(Array.isArray(list))list.push(row);else list.push(row,index);
    }
    return (b,n,frame,peak,was,c,value)=>{
      const {id,goal}=b;
      if(id==='first'){
        if(!b.completions.length)save(b,0);
        return;
      }
      // Distinctness belongs to one complete collection. Extra matches
      // against a repeated opponent do not inflate an unfinished collection.
      if(distinct.has(id)){
        if(id==='season'){
          if(n>was&&n%goal===0)save(b,end);
          return;
        }
        const key=id==='mix'?'mix/'+g.me.character:id;
        const item=id==='world'?(g.stage&&!/unknown/i.test(g.stage)?g.stage:null):
          id==='players'?playerID(g.opp):id==='range'?g.me.character:value;
        if(setComplete(key,item,goal))save(b,frame);
        return;
      }
      if(!b.earned)return;
      if(peak){
        if(n<goal)return;
        // A streak earns another instance after another whole block. Each
        // qualifying punish or game, regardless of its magnitude, earns one.
        if((blocks.has(id)||b.kind==='three')&&n%goal!==0)return;
        save(b,frame,c);
        return;
      }
      // Multiple badges can share an event ID but have different goals.
      // Emit only the new threshold crossings, including several in a game.
      const before=Math.floor((was+1e-8)/goal);
      const after=Math.floor((b.n+1e-8)/goal);
      if(after<=before)return;
      const technique=id==='moves'?'Wavedash':id==='hits'?'L-cancel':null;
      const events=technique?(g.me.techniques||[]).filter(a=>a.name===technique):null;
      for(let step=before+1;step<=after;step++){
        const offset=step*goal-was;
        let at=frame;
        if(events)at=events[offset-1]?.frame;
        if(id==='practice')at=Math.max(0,Math.min(end,Math.round(offset*3600)-124));
        save(b,at,c,events&&!Number.isFinite(at));
      }
    };
  };
}
