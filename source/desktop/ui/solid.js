// SPDX-License-Identifier: GPL-3.0-or-later
// Lives in the bridge closure, so only the active local app can read
// the user's selected disc. No game data is embedded or written to storage.
(() => {
  'use strict';
  const codes='Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp Nn Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe'.split(' ');
  const names=['Mario','Fox','Captain Falcon','Donkey Kong','Kirby','Bowser','Link','Sheik',
    'Ness','Peach','Ice Climbers','Nana','Pikachu','Samus','Yoshi','Jigglypuff','Mewtwo','Luigi',
    'Marth','Zelda','Young Link','Dr. Mario','Falco','Pichu','Mr. Game & Watch','Ganondorf','Roy'];
  const rigs=new Map(),pending=new Map(),matches=new Map(),fetches=new Map();
  let compiled;
  const prefs='studio-solid-colors-v1',palette=['','#65edff','#ff7898','#ffe16a','#86f29f'];
  const valid=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
  try{
    const saved=JSON.parse(localStorage.getItem(prefs));
    for(let n=1;n<=4;n++)if(valid(saved?.[n]))palette[n]=saved[n];
  }catch{}
  function color(port,v){
    if(valid(v)&&Number.isInteger(+port)&&port>=1&&port<=4){
      palette[port]=v.toLowerCase();
      try{localStorage.setItem(prefs,JSON.stringify(palette))}catch{}
    }
    return palette[port]||palette[1];
  }
  function compile(){
    if(!compiled){
      const binary=atob('__SOLID_WASM__');
      const bytes=new Uint8Array(binary.length);
      for(let n=0;n<bytes.length;n++)bytes[n]=binary.charCodeAt(n);
      compiled=WebAssembly.compile(bytes).catch(()=>{compiled=null;throw Error('Open the desktop edition in a recent version of Edge or Chrome.')});
    }
    return compiled;
  }
  function read(file){
    if(!fetches.has(file)){
      const call=request('solid?name='+encodeURIComponent(file),null,true)
        .then(blob=>blob.arrayBuffer()).finally(()=>fetches.delete(file));
      fetches.set(file,call);
    }
    return fetches.get(file);
  }
  async function load(id){
    const prefix='Pl'+codes[id], motion=id===11?'PlPp':prefix;
    const files=['PlCo.dat',prefix+'.dat',motion+'AJ.dat'];
    if(id===11)files.push('PlPp.dat');
    files.push(prefix+'Nr.dat');
    const [module,...parts]=await Promise.all([compile(),...files.map(read)]);
    const wasm=new WebAssembly.Instance(module).exports;
    for(let k=0;k<parts.length;k++){
      const part=parts[k],ptr=wasm.reserve(part.byteLength);
      if(!ptr)throw Error('Unexpected size for '+names[id]+' on the selected disc.');
      new Uint8Array(wasm.memory.buffer,ptr,part.byteLength).set(new Uint8Array(part));
      if(k<parts.length-1&&!wasm.add_reference())throw Error('Incomplete animation data for '+names[id]+'.');
    }
    if(wasm.attach(id)!==1 || !wasm.render(2,2,0,5,1,0,0,0xffffff)){
      throw Error('Could not pose '+names[id]+'. Select an original NTSC 1.02 image under Capture setup.');
    }
    return {wasm};
  }
  function ensure(id){
    if(rigs.has(id))return Promise.resolve();
    if(!pending.has(id)){
      pending.set(id,load(id).then(r=>{rigs.set(id,r)}).finally(()=>{pending.delete(id);scheduleRelease()}));
    }
    return pending.get(id);
  }
  async function prepare(game){
    if(!game||game.demo||!game.id||!game.players?.length)throw Error('Select a real .slp replay first.');
    const needed=new Set(),ports=new Map();
    for(const p of game.players){
      const id=names.indexOf(p.character);
      if(id<0)throw Error('This fighter is not supported by the original game viewer.');
      ports.set(+p.port,id);needed.add(id);
      if(id===7||id===19){needed.add(7);needed.add(19)}
      if(id===10)needed.add(11);
    }
    try{await Promise.all([...needed].map(ensure))}
    catch(e){
      if(e instanceof WebAssembly.RuntimeError)throw Error('Unable to read this model. Check your NTSC 1.02 image under Capture setup.');
      throw e;
    }
    matches.set(game.id,ports);
  }
  // Older replays and some skip-animation states lack a submotion ID.
  // Map common action states to their motion slots. A recorded motion
  // always wins, including fighter-specific attacks and transformations.
  const fallback={12:2,13:2,14:2,21:13,22:13,23:14,24:15,41:34,42:35,43:36,
    92:78,93:89,174:89,175:90,176:91,177:10,
    178:37,179:38,180:39,181:40,182:37,211:205,212:242,213:242,214:243,215:243,
    233:42,234:43,235:41,236:44,237:45,238:45,247:212,248:212,
    264:239,265:240,277:277,279:278,281:279,282:280,284:281,286:282,287:283,
    290:285,291:284,297:206,298:207,299:208,303:292,304:293,307:132,
    322:238,323:238,324:238,332:294};
  function motion(s){
    if(s>=15&&s<=20)return s-8;
    if(s>=25&&s<=40)return s-9;
    if(s>=44&&s<=62)return s+2;
    if(s>=63&&s<=74)return s+3;
    if(s>=75&&s<=91)return s+90;
    if(s>=94&&s<=103)return s-15;
    if(s>=104&&s<=143)return s-12;
    if(s>=144&&s<=155)return s-10;
    if(s>=158&&s<=173)return s-9;
    if(s>=183&&s<=204)return s;
    if(s>=205&&s<=210)return s+81;
    if(s>=216&&s<=232)return s+28;
    if(s>=239&&s<=243)return s+23;
    if(s>=244&&s<=246)return s-35;
    if(s>=249&&s<=253)return s-36;
    if(s>=254&&s<=263)return s-35;
    if(s>=266&&s<=275)return s+1;
    return fallback[s]??2;
  }
  // Keep a small working set across the player, comparison panes and editor.
  // Peers of the same character can share the rig, but never its last bitmap.
  const surfaces=new Map();
  // Keep the working set through short navigation and handoffs. A paused
  // viewer or ongoing export still owns its rigs. Once everyone leaves,
  // release the WASM instances and backing stores together with their IDs.
  let owners=0,idleTimer=null;
  function scheduleRelease(){
    if(owners||pending.size||idleTimer!==null||!rigs.size)return;
    idleTimer=setTimeout(()=>{
      idleTimer=null;
      if(owners||pending.size)return;
      matches.clear();rigs.clear();
      for(const {cv} of surfaces.values())cv.width=cv.height=1;
      surfaces.clear();
    },30000);
  }
  function retain(){
    if(idleTimer!==null){clearTimeout(idleTimer);idleTimer=null}
    owners++;
    let held=true;
    return ()=>{
      if(!held)return;
      held=false;owners--;scheduleRelease();
    };
  }
  function surface(id,port){
    const key=id*8+port;
    let slot=surfaces.get(key);
    if(slot)surfaces.delete(key);
    else{
      if(surfaces.size>=8){
        const oldest=surfaces.keys().next().value;
        slot=surfaces.get(oldest);surfaces.delete(oldest);slot.last=null;
      }else{
        const cv=document.createElement('canvas');
        slot={cv,ctx:cv.getContext('2d'),last:null};
      }
    }
    surfaces.set(key,slot);
    return slot;
  }
  const validAnim=a=>Number.isInteger(a)&&a>=0&&a<4096;
  // Replay positions are world origins. Keep the sampled pose in local
  // coordinates, then apply camera scale and the fractional world origin
  // exactly once. Moving or panning a frozen pose must not change its shape.
  function sampleScale(scale){
    if(scale<=5)return 8;
    if(scale<=8)return 12;
    if(scale<=12)return 16;
    if(scale<=18)return 24;
    return 32;
  }
  function renderPose(wasm,slot,anim,alternative,time,zoom,facing,ink,transition){
    const {cv,ctx}=slot;
    if(transition)wasm.transition?.(transition.animation,transition.frame,transition.age);
    let ptr=wasm.render(anim,alternative,time,zoom,facing,0,0,ink);
    // If an unsupported pose cannot be evaluated, retry the state at
    // its start, then use the verified neutral pose. Never use an old
    // bitmap from an unrelated frame, viewer, port or replay.
    if(!ptr)ptr=wasm.render(alternative,2,0,zoom,facing,0,0,ink);
    if(!ptr&&alternative!==2)ptr=wasm.render(2,2,0,zoom,facing,0,0,ink);
    if(!ptr)return false;
    const memory=wasm.memory.buffer;
    const [left,top,w,h]=new Int32Array(memory,wasm.bounds(),5);
    if(w<1||h<1||w>1536||h>1536||ptr+w*h*4>memory.byteLength)return false;
    // Grow in blocks. Changing canvas size on every frame allocated and
    // cleared a new backing store even for a one-pixel change in outline.
    // A transparent gutter prevents clamped edge samples and stale
    // pixels from a larger pose from shifting the apparent outline.
    const pad=2,sw=w+2*pad,sh=h+2*pad;
    if(!(cv.width>=sw))cv.width=Math.ceil(sw/32)*32;
    if(!(cv.height>=sh))cv.height=Math.ceil(sh/32)*32;
    ctx.clearRect(0,0,sw+pad,sh+pad);
    const pixels=new Uint8ClampedArray(memory,ptr,w*h*4);
    ctx.putImageData(new ImageData(pixels,w,h),pad,pad);
    slot.left=left-pad;slot.top=top-pad;slot.w=sw;slot.h=sh;
    return true;
  }
  function draw(ctx,p,info,x,y,scale){
    const port=+p.port,base=matches.get(info.gameId)?.get(port);
    if(base==null||!Number.isFinite(scale)||scale<=0)return false;
    if(p.state>=0&&p.state<11)return true;
    let id=base;
    if((base===7||base===19)&&(p.internal===7||p.internal===19))id=p.internal;
    if(base===10&&p.internal===11)id=11;
    const r=rigs.get(id);
    if(!r)return false;
    const rgb=parseInt(color(port).slice(1),16),ink=((rgb&255)<<16)|(rgb&0xff00)|(rgb>>>16);
    const facing=(p.renderFacing??p.facing)<0?-1:1;
    const anim=validAnim(p.poseAnimation)?p.poseAnimation:validAnim(p.animation)?p.animation:0xffffffff;
    const alternative=motion(p.state),sample=p.poseFrame??p.actionFrame;
    // Guard's subframes are stick directions, not elapsed ticks. Without
    // a recorded submotion, use its neutral sample instead of spinning.
    const time=anim===0xffffffff&&p.state===179?0:
      Number.isFinite(sample)&&sample>=0?sample:Math.max(0,p.stateAge||0);
    const t=p.transition,transition=validAnim(t?.animation)&&Number.isFinite(t.frame)&&
      Number.isFinite(t.age)&&t.frame>=0&&t.age>=0&&anim!==0xffffffff?t:null;
    const zoom=sampleScale(scale),slot=surface(id,port);
    const key=[anim,alternative,time,zoom,facing,ink,transition?.animation,transition?.frame,transition?.age].join('/');
    if(slot.last!==key){
      slot.last=null;
      try{
        if(!renderPose(r.wasm,slot,anim,alternative,time,zoom,facing,ink,transition))return false;
      }catch(e){
        // A bad pose must not end playback for the other player. Let
        // ReplayStage place a dot on this fighter's measured position.
        if(e instanceof WebAssembly.RuntimeError||e instanceof RangeError)return false;
        throw e;
      }
      slot.last=key;
    }
    const unit=scale/zoom,{cv,left,top,w,h}=slot;
    ctx.save();
    try{
      ctx.globalAlpha=1;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
      ctx.drawImage(cv,0,0,w,h,x+left*unit,y+top*unit,w*unit,h*unit);
    }finally{ctx.restore()}
    return true;
  }
  // A replay can use the ISO viewer without Dolphin, FFmpeg or any capture.
  // Remember failed automatic loads until setup changes. Manual retries still work.
  const failed=new Set();
  const ready=game=>!!game&&matches.has(game.id);
  function preferred(game){
    if(!game||game.demo)return 'dots';
    return ready(game)||(config?.paths?.iso&&!config.issues?.iso&&!failed.has(game.id))?'silhouette':'dots';
  }
  async function loadMatch(game){
    if(ready(game))return;
    const release=retain();
    try{await prepare(game);failed.delete(game.id)}
    catch(e){if(game?.id)failed.add(game.id);throw e}
    finally{release()}
  }
  window.addEventListener('studio-settings',()=>failed.clear());
  window.Solid=Object.freeze({prepare:loadMatch,ready,preferred,draw,color,retain});
})();
