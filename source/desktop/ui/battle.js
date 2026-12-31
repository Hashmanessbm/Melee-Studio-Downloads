  let battleSession=null;
  const dataViews=['silhouette','dots'];
  const waitingForSolid=x=>!!x&&battleSession?.request?.item===x;
  function replayDefault(x){
    if(x.video)return x.giGenerated||x.dolphinSegment?'dolphin':'video';
    return window.Solid.preferred(gameOf(x));
  }
  function battleKind(x){
    if(!x?.gameId)return x?.video?'video':'dots';
    const view=x.battleView;
    if(view==='dots')return 'dots';
    // Old saved ranges and projects can still request the removed training view.
    if(view==='models'||view==='silhouette')return window.Solid.preferred(gameOf(x));
    if(view==='dolphin'&&(x.video||api.getReplayFile(x.gameId)))return 'dolphin';
    return replayDefault(x);
  }
  function battleControls(){
    const x=chosen(),g=gameOf(x),slot=$('.bv-switch');
    if(!slot)return;
    if(battleSession.request&&(!waitingForSolid(x)||battleSession.request.id!==g?.id))clearSolidRequest();
    $('.bv-controls').hidden=!x;
    if(!g){slot.replaceChildren();return}
    // Explicit handoffs from the library and restored timeline selections may
    // bypass battleChoose. Never display or export an unloaded game model.
    if(battleKind(x)==='silhouette'&&!waitingForSolid(x)&&!window.Solid.ready(g))prepareSilhouettes(x,g,true);
    const choice=waitingForSolid(x)?'silhouette':battleKind(x),data=dataViews.includes(choice);
    const views=[['dots','Dots']];
    if(api.getReplayFile(g.id)){
      views.push(['silhouette','Silhouettes'],['dolphin',x.finderKey?'Dolphin · combo':'Dolphin']);
      if(gi&&mode==='ghost'&&x.dolphinSegment&&x.video)views.push(['dolphin-resync','Dolphin · resync combo']);
      if(gi&&(x.finderKey||x.dolphinSegment))views.push(['dolphin-full','Dolphin · full match']);
      const first=x.giGenerated||x.dolphinSegment?'dolphin':'silhouette';
      views.sort(([a],[b])=>Number(b===first)-Number(a===first));
    }
    if((x.video&&!x.giGenerated&&!x.dolphinSegment)||x.otherTake)views.unshift(['video','My video']);
    slot.innerHTML='<label>View <select data-battle-view aria-label="Battle view">'+selection(choice,views)+'</select></label>'+
      '<label>Camera <select data-battle-camera aria-label="Camera" '+(!data?'disabled ':'')+'title="'+(data?'Fixed keeps the stage still. Follow estimates the camera using recent positions.':'The source determines the camera.')+'">'+
      selection(x.battleCamera||'fixed',data?[['fixed','Fixed'],['follow','Follow']]:[['game',choice==='video'?'Original':'Game camera']])+'</select></label>';
    if(waitingForSolid(x)){
      lockSolidExport();
      queueMicrotask(()=>{if(waitingForSolid(x))lockSolidExport()});
    }else if(choice==='silhouette'){
      const target=document.createElement('div');
      slot.append(target);window.MatchWatch.palette(target,g);
    }
  }
  const solidBlocked='[data-ed=export],[data-ed=play],[data-ed=ds-capture],[data-gt=export-all]';
  function lockSolidExport(){
    for(const el of root.querySelectorAll(solidBlocked))el.disabled=true;
  }
  function clearSolidRequest(){
    const req=battleSession?.request;
    if(!req)return;
    battleSession.request=null;
    req.cover.remove();
    for(const el of root.querySelectorAll(solidBlocked))el.disabled=false;
  }
  async function prepareSilhouettes(x,g,automatic=false){
    // Commit a new source only on success. This keeps the prior take, clip
    // windows and playhead intact if the user cancels or changes matches.
    stop();giCancel();clearSolidRequest();
    const cover=document.createElement('div');
    cover.className='bv-loading bv-solid';cover.setAttribute('role','status');
    cover.innerHTML='<strong>Preparing silhouettes</strong><p>Reading the fighters from your local game image…</p>'+
      '<progress max="1"></progress><div class="ed-row"><button type="button" data-solid-setup hidden>Capture setup</button>'+
      '<button type="button" data-solid-retry hidden>Try again</button><button type="button" data-solid-dots>Use dots</button></div>';
    const req=battleSession.request={item:x,id:g.id,cover,failed:false};
    const current=()=>battleSession?.request===req&&chosen()===x&&x.gameId===g.id;
    cover.querySelector('[data-solid-dots]').onclick=()=>battleChoose('dots');
    cover.querySelector('[data-solid-retry]').onclick=()=>battleChoose('silhouette');
    cover.querySelector('[data-solid-setup]').onclick=()=>Desktop.setup();
    $('.ed-screen').appendChild(cover);
    lockSolidExport();giUpdate();
    try{
      await window.Solid.prepare(g);
      if(!current())return;
      clearSolidRequest();
      x.battleView='silhouette';
      const state=giState(x);
      state.visual=true;state.status=x.video?'ready':'new';
      refresh();
    }catch(e){
      if(!current())return;
      if(automatic){
        clearSolidRequest();
        x.battleView=undefined;
        if(x.video)x.battleView='dots';
        const state=giState(x);state.visual=true;state.status=x.video?'ready':'new';
        refresh();api.toast('Using dots. Check your game image in Capture setup to enable silhouettes.');
        return;
      }
      req.failed=true;
      cover.querySelector('strong').textContent='Couldn’t load silhouettes';
      cover.querySelector('p').textContent=e.message||'Check your game image in Capture setup.';
      cover.querySelector('progress').hidden=true;
      cover.querySelector('[data-solid-setup]').hidden=false;
      cover.querySelector('[data-solid-retry]').hidden=false;
    }
  }
  function battleInit(){
    const holder=document.createElement('div');
    holder.className='bv-controls';
    holder.innerHTML='<div class="bv-switch"></div><div class="bv-sound"></div>';
    $('.ed-screen').before(holder);
    const teardown=GameSound.mount(holder.querySelector('.bv-sound'));
    const session=battleSession={abort:null,teardown,life:new AbortController(),request:null};
    session.life.signal.addEventListener('abort',window.Solid.retain(),{once:true});
    root.addEventListener('click',e=>{
      if(session.request&&e.target.closest(solidBlocked)){e.preventDefault();e.stopImmediatePropagation()}
    },true);
    const updateView=()=>{
      if(session.request?.failed)return battleChoose('silhouette');
      const item=chosen();
      if(item?.gameId&&!item.video&&!session.request&&!job&&!record&&!gi?.exporting&&
        (!item.battleView||item.battleView==='models')&&battleKind(item)==='silhouette')refresh();
    };
    for(const event of ['studio-settings','studio-iso-ready'])
      window.addEventListener(event,updateView,{signal:session.life.signal});
    window.addEventListener('studio-solid-color',event=>{
      if(record||job||gi?.exporting||session.request||battleKind(chosen())!=='silhouette')return;
      window.MatchWatch.syncPalette(holder,event.detail.port);
      if(!active&&!gi?.motion)scrub(project.position);
    },{signal:session.life.signal});
    holder.addEventListener('change',e=>{
      if(job||record||gi?.exporting)return;
      const x=chosen();
      if(e.target.matches('[data-battle-camera]')){
        stop();x.battleCamera=e.target.value;refresh();
      }
      if(e.target.matches('[data-battle-view]'))battleChoose(e.target.value);
    });
  }
  function battleDestroy(){
    clearSolidRequest();battleSession?.life.abort();
    battleSession?.abort?.abort();
    battleSession?.teardown();battleSession=null;
  }
  const takeFields=['file','video','url','audioNode','offset','duration','giGenerated','giAudio','from','to','battleView','mark','dolphinSegment'];
  function battleSnapshot(x){
    const take={};for(const k of takeFields)take[k]=x[k];return take;
  }
  function switchTake(x,take){
    // Preserve user footage when comparing it with a linked full replay.
    const old=battleSnapshot(x),oldState=giState(x);
    const delta=(old.offset||0)-(take.offset||0);
    const n=giTotal(take);
    const shift=f=>clamp(f+Math.round(delta*60),0,n-1);
    const nextState={...oldState,frame:shift(oldState.frame),windows:oldState.windows.map(w=>({...w,from:shift(w.from),to:shift(w.to)})),status:'ready',visual:false,warning:take.warning||''};
    Object.assign(x,take);
    x.otherTake=old;x.from=shift(Math.round(old.from*60))/60;x.to=(shift(Math.round(old.to*60)-1)+1)/60;
    if(old.mark!=null)x.mark=clamp(old.mark+delta,0,x.duration);
    giStore.set(x,nextState);
    if(gi&&gi.item===x)gi.state=nextState;
  }
  async function battleChoose(view){
    const x=chosen();if(!x||job||record)return;
    stop();giCancel();clearSolidRequest();
    const prior=battleKind(x),session=battleSession;
    const g=gameOf(x);
    if((view==='dolphin-full'||view==='dolphin-resync')&&gi&&g){
      const range=giReplayRange(x,g);
      if(range.endFrame<range.startFrame){battleControls();return api.toast('The trim is outside the linked replay.')}
      const playhead=giState(x).frame+Math.round((x.offset||0)*60)-123;
      if(view==='dolphin-resync'){
        // A saved segment can predate the timing fix. Keep the original
        // card and its media intact, even when the new render is canceled.
        const cut=giFinderCut({...x,video:null,finderKey:true},g);
        Desktop.retryMatch(g.id,cut);
        return Desktop.openMatch({...range,playhead,battleView:'dolphin',resync:true,speed:x.speed},true);
      }
      Desktop.retryMatch(g.id);
      return Desktop.openMatch({...range,playhead,battleView:'dolphin'});
    }
    if(view==='dolphin'&&g)Desktop.retryMatch(g.id,giFinderCut(x,g));
    if(view==='silhouette'&&g){
      prepareSilhouettes(x,g);battleControls();return;
    }
    if(view==='video'&&x.giGenerated&&x.otherTake)switchTake(x,x.otherTake);
    if(view==='dolphin'&&x.otherTake?.giGenerated)switchTake(x,x.otherTake);
    x.battleView=view;
    const state=giState(x);
    state.visual=dataViews.includes(view);
    if(view!=='dolphin'||x.giGenerated||x.dolphinSegment){
      state.status=x.video?'ready':'new';refresh();return;
    }
    if(gi&&!x.video){state.status='new';refresh();return}
    if(!g||!api.getReplayFile(g.id)){x.battleView=prior;refresh();return}
    const source=currentSource(x);
    const abort=session.abort=new AbortController();
    const cover=document.createElement('div');cover.className='bv-loading';
    cover.innerHTML='<strong>Preparing match</strong><p>Checking Slippi Playback…</p><progress max="1"></progress><button type="button">Cancel</button>';
    cover.querySelector('button').onclick=()=>abort.abort();
    $('.ed-screen').appendChild(cover);
    for(const t of root.querySelectorAll('[data-battle-view],[data-battle-camera],[data-ed=export]'))t.disabled=true;
    let setup=false;
    await busy('Loading gameplay in this editor…',async()=>{
      try{
        const result=await window.MatchWatch.prepareVideo(cover,g,abort.signal,(msg,pct)=>{
          cover.querySelector('p').textContent=msg;
          if(pct!=null)cover.querySelector('progress').value=pct;
        });
        const video=await loadVideo(result.file);
        if(abort.signal.aborted||session!==battleSession||chosen()!==x){dispose(video);x.battleView=prior;return}
        const take={...battleSnapshot(video),giGenerated:true,giAudio:result.sound,battleView:'dolphin',warning:result.warning,duration:result.frames/60,to:result.frames/60};
        const offset=x.offset||0;
        if(x.video)switchTake(x,take);
        else{
          const from=clamp(x.from,0,(result.frames-1)/60),to=clamp(x.to,from+1/60,take.duration);
          Object.assign(x,take,{from,to,mark:x.mark});
          state.status='ready';state.frame=clamp(Math.round(source*60),0,result.frames-1);
        }
        if(result.warning)api.toast(result.warning);
        rebuild();project.position=fromSource(timeline.clips[index(x)],source+offset);
      }catch(e){
        x.battleView=prior;state.visual=dataViews.includes(prior);
        if(e.name!=='AbortError'&&session===battleSession){
          setup=e.needsSetup;
          if(!setup)api.toast(e.message);
        }
      }finally{session.abort=null;cover.remove()}
    });
    if(setup&&session===battleSession)await Desktop.setup();
  }
  function releaseReplay(x){
    // A generated take belongs to exactly one linked replay. Keep the user's
    // original footage when clearing a link or changing its source game.
    if(x.giGenerated&&x.otherTake)switchTake(x,x.otherTake);
    if(x.otherTake){dispose(x.otherTake);x.otherTake=null}
    x.giGenerated=false;x.dolphinSegment=false;delete x.finderKey;delete x.finderOffset;
    x.battleView=x.video?'video':'dots';
    x.offset=0;x.gameId='';x.clipName='';x.savedClip=null;
    const s=giStore.get(x);
    if(s){s.windows=[];s.active=-1;s.visual=!x.video;s.warning='';s.status=x.video?'ready':'new'}
  }
