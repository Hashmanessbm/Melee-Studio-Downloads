window.SpeedStats=(()=>{
  'use strict';
  function combo(game,c){
    if(!c||!game?.me||!Number.isInteger(c.speedInputs)||c.speedInputs<0)return null;
    const {startFrame,endFrame,speedInputs:inputs}=c,frames=endFrame-startFrame+1;
    if(!Number.isInteger(startFrame)||!Number.isInteger(endFrame)||startFrame<0||frames<2)return null;
    return {inputs,frames,startFrame,endFrame,ipm:Math.round(inputs*3600/frames)};
  }
  function check(signal){
    if(signal?.aborted)throw new DOMException('Search cancelled','AbortError');
  }
  // Scan sources without retaining decoded replays or adding them to the editor
  // cache. Only counts on existing combo objects live beyond a library scan.
  async function read(game,api,{signal}={}){
    check(signal);
    const src=await api.speedSource(game);
    check(signal);
    const k=src?.players.findIndex(p=>p.port===game.me.port);
    if(!(k>=0))return null;
    const data=Replays.speedIndex(src,k);
    for(const c of game.me.combos)c.speedInputs=Replays.speedCount(data,c.startFrame,c.endFrame);
    return {data,src};
  }
  async function ensure(game,api,opts={}){
    check(opts.signal);
    const eligible=game.me.combos.filter(c=>c.endFrame>c.startFrame);
    if(!eligible.length)return false;
    if(eligible.some(c=>c.speedInputs===undefined)){
      try{if(!await read(game,api,opts))return false}
      catch(err){check(opts.signal);if(err.name==='AbortError')throw err;return false}
    }
    return eligible.some(c=>combo(game,c)!==null);
  }
  // Rank every whole window at single-frame resolution. Bucket by input count,
  // then discard overlapping windows in descending order. Each accepted span
  // blocks at most twice its length, so even the 1-second scan is linear.
  function peaks({totals,missing},combos,{frames,minimum=0,scope='all',limit=50}){
    const length=totals.length-1-123;
    if(!Number.isInteger(frames)||frames<2||frames>length||limit<1)return [];
    const last=length-frames,buckets=[],blocked=new Uint8Array(last+1);
    let touch=null;
    if(scope!=='all'){
      touch=new Int32Array(last+2);
      for(const c of combos){
        const lo=Math.max(0,c.startFrame-frames+1),hi=Math.min(last,c.endFrame);
        if(lo<=hi){touch[lo]++;touch[hi+1]--}
      }
    }
    let active=0;
    for(let f=0;f<=last;f++){
      if(touch){
        active+=touch[f];
        if((scope==='combos')!==(active>0))continue;
      }
      const a=f+123,b=a+frames,inputs=totals[b]-totals[a];
      if(!inputs||missing[b]!==missing[a]||Math.round(inputs*3600/frames)<minimum)continue;
      (buckets[inputs]??=[]).push(f);
    }
    const out=[];
    for(let inputs=buckets.length-1;inputs>0;inputs--){
      if(!buckets[inputs])continue;
      for(const startFrame of buckets[inputs]){
        if(blocked[startFrame])continue;
        out.push({startFrame,endFrame:startFrame+frames-1,frames,inputs,ipm:Math.round(inputs*3600/frames)});
        if(out.length>=limit)return out;
        blocked.fill(1,Math.max(0,startFrame-frames+1),startFrame+frames);
      }
    }
    return out;
  }
  return {combo,ensure,read,peaks};
})();
