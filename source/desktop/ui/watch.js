/* The highlight browser and full match dialog use the same 60 Hz frame clock.
   Data views can play immediately. Gameplay uses the local match MP4 and its
   own audio clock, so seeking never advances an independent replay timer. */
(() => {
  'use strict';
  const FIRST=-123, FPS=60;
  const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const limit=(v,a,b)=>Math.max(a,Math.min(b,Math.round(v)));
  const lastFrame=g=>Math.max(FIRST,Math.round(g.duration*FPS)+FIRST-1);
  const sec=f=>(f-FIRST)/FPS;
  const sourceName={dots:'Dots',silhouette:'Silhouettes',dolphin:'Dolphin',prepared:'Ready clip'};
  // Colors are tied to the replay's actual ports even when the selected
  // player changes. A match dialog can also be open over Combo finder.
  function palette(host,game){
    host.replaceChildren();
    if(!game)return;
    const pair=document.createElement('div');
    pair.className='solid-pair';pair.setAttribute('role','group');
    pair.setAttribute('aria-label','Silhouette colors');
    for(const player of [...game.players].sort((a,b)=>a.port-b.port)){
      const port=player.port,caption='P'+port;
      const label=document.createElement('label');
      const input=document.createElement('input');
      input.type='color';input.dataset.solidColor=String(port);
      input.value=window.Solid.color(port);
      label.title=caption+' · '+player.character+' silhouette color';
      input.setAttribute('aria-label',caption+' silhouette color');
      input.oninput=input.onchange=()=>{
        if(input.value===window.Solid.color(port))return;
        window.Solid.color(port,input.value);
        window.dispatchEvent(new CustomEvent('studio-solid-color',{detail:{port}}));
      };
      label.append(caption,input);pair.append(label);
    }
    host.append(pair);
  }
  function syncPalette(host,port){
    const input=host.querySelector('[data-solid-color="'+port+'"]');
    if(input)input.value=window.Solid.color(port);
  }
  // A second viewer of this match can borrow its already-loaded File. Blobs
  // leave this map when the last viewer changes matches or unmounts.
  const sources=new Map(), active=new Set();

  // Keep the recording preview separate from the synced player, controller
  // data and export canvas. Only replace a picture after its successor decodes.
  async function prepareVideo(host,game,signal,report,cut=null){
    const reader=new AbortController();
    let source,timer,shown,pending,url;
    function revoke(){
      if(url){URL.revokeObjectURL(url);url=null}
    }
    function releasePreview(){
      if(reader.signal.aborted)return;
      reader.abort();clearTimeout(timer);
      signal.removeEventListener('abort',releasePreview);
      pending?.removeAttribute('src');revoke();
      if(shown){
        shown.removeAttribute('src');shown.remove();
        host.classList.remove('mw-sampling');
      }
    }
    const visible=()=>!reader.signal.aborted&&!signal.aborted&&host.isConnected&&!host.hidden;
    async function sample(){
      if(!visible())return releasePreview();
      if(!document.hidden)try{
        const blob=await source.frame(reader.signal);
        if(!visible())return releasePreview();
        if(blob?.size){
          const image=pending=document.createElement('img');
          image.className='mw-shot';image.alt='';image.draggable=false;
          url=URL.createObjectURL(blob);image.src=url;
          await image.decode();
          if(!visible())return releasePreview();
          if(shown){shown.replaceWith(image);shown.removeAttribute('src')}
          else{host.prepend(image);host.classList.add('mw-sampling')}
          shown=image;pending=null;
        }
      }catch{
        // An unavailable preview must never interrupt the actual recording.
        return releasePreview();
      }finally{revoke()}
      // A slow bridge or decoder cannot accumulate queued requests.
      if(visible())timer=setTimeout(sample,document.hidden?500:125);
    }
    signal.addEventListener('abort',releasePreview,{once:true});
    try{
      return await window.Desktop.prepareGame(game,signal,(text,value,live)=>{
        if(signal.aborted)return;
        report(text,value);
        if(source&&!live)return releasePreview();
        if(!source&&live?.frame&&visible()){source=live;sample()}
      },cut);
    }finally{releasePreview()}
  }

  function attach(stage,settings){
    const {api,onFrame,onPlaying,onReady,getRange,toast}=settings;
    const canvas=stage.querySelector('canvas');
    const context=canvas.getContext('2d',{alpha:false});
    const theme=window.Themes?.active?.();
    const controls=document.createElement('div');
    controls.className='mw-tools';
    controls.innerHTML=`<label>View<select data-watch-view aria-label="Battle view">
      <option value="silhouette">Silhouettes</option><option value="dots">Dots</option><option value="dolphin">Dolphin</option>
      </select></label><label>Camera<select data-watch-camera aria-label="Battle camera">
      <option value="fixed">Fixed</option><option value="follow">Follow</option><option value="game" hidden>Game</option>
      </select></label><div class="mw-colors"></div><small data-watch-note></small><div class="mw-sound" hidden></div>`;
    stage.before(controls);
    const sound=controls.querySelector('.mw-sound'),colors=controls.querySelector('.mw-colors');
    const disposeSound=window.GameSound?.mount?.(sound);
    let releaseAudio=null;
    stage.classList.add('mw-screen');
    const mask=document.createElement('div');
    mask.className='mw-mask';mask.hidden=true;mask.dataset.watchMask='';
    mask.innerHTML=`<div><strong data-watch-title></strong><span role="status" data-watch-message></span>
      <progress max="1"></progress><div class="mw-actions">
        <button type="button" data-watch-retry>Try again</button>
        <button type="button" data-watch-setup>Playback setup</button>
        <button type="button" data-watch-dots>Use dots</button>
      </div></div>`;
    stage.append(mask);
    const view=controls.querySelector('[data-watch-view]'),camera=controls.querySelector('[data-watch-camera]'),hint=controls.querySelector('[data-watch-note]');
    const title=mask.querySelector('strong'),msg=mask.querySelector('[data-watch-message]'),progress=mask.querySelector('progress');
    const retry=mask.querySelector('[data-watch-retry]'),setup=mask.querySelector('[data-watch-setup]'),dots=mask.querySelector('[data-watch-dots]');
    let id=null,game=null,frame=FIRST,cameraMode='fixed',explicit=false,ready=false,playing=false,closed=false,loadToken=0,playToken=0,raf=0;
    let track=null,url='',count=0,controller=null,loading=false,needsSetup=false,cancelRead=null;
    const option=document.createElement('option');
    option.textContent='Ready clip';option.value='prepared';
    if(settings.finder){
      view.value='dots';view.querySelector('[value="dolphin"]').textContent='Dolphin · full match';
    }
    let offered=null,sourceId=null,origin=FIRST;
    const saved=()=>view.value==='prepared';
    const life=new AbortController(),real=()=>saved()||view.value==='dolphin',solid=()=>view.value==='silhouette';
    life.signal.addEventListener('abort',window.Solid.retain(),{once:true});
    const focus=()=>!saved()&&(explicit||solid())?{battleView:view.value,battleCamera:cameraMode}:{};
    const state={focus,gameID:()=>id};
    active.add(state);
    function markReady(value){
      ready=value;
      if(!closed)onReady(value,sourceName[view.value]);
    }
    function updateControls(){
      camera.disabled=real();
      sound.hidden=!real()||!window.GameSound;
      camera.value=real()?'game':cameraMode;
      hint.textContent=real()?'Game camera':cameraMode==='follow'?'Estimated camera':solid()?'ISO silhouettes':'Replay positions';
      hint.title=real()?'The camera comes from the recording.':'Follow estimates a camera from the players’ positions.';
      view.querySelector('[value="dolphin"]').disabled=!!game?.demo;
      view.querySelector('[value="silhouette"]').disabled=!!game?.demo;
      if(!solid())palette(colors,null);
      view.title=game?.demo?'Add a real .slp to enable Dolphin':'Choose a replay display';
      canvas.setAttribute('aria-label',sourceName[view.value]+' battle preview');
    }
    function overlay(type,text,value){
      mask.hidden=!type;
      if(!type)return;
      title.textContent=solid()?(type==='loading'?'Preparing silhouettes':'Couldn’t load silhouettes'):
        type==='loading'?'Preparing Dolphin playback':type==='setup'?'Connect Slippi Playback':'Couldn’t open gameplay';
      msg.textContent=text;
      progress.hidden=type!=='loading';
      if(typeof value==='number'&&Number.isFinite(value))progress.value=value;else progress.removeAttribute('value');
      retry.hidden=type==='loading';
      setup.hidden=type==='loading'||!window.Desktop?.setup;
      setup.textContent=solid()?'Capture setup':'Playback setup';
      dots.textContent=type==='loading'?'Cancel and use dots':'Use dots';
    }
    function stop(){
      playToken++;
      cancelAnimationFrame(raf);
      track?.pause();
      if(playing){playing=false;if(!closed)onPlaying(false)}
    }
    function cancel(){
      loadToken++;controller?.abort();controller=null;
      cancelRead?.();cancelRead=null;
      loading=false;needsSetup=false;overlay('');
    }
    function release(){
      stop();cancel();
      if(track){
        releaseAudio?.();releaseAudio=null;
        track.onseeked=track.onended=track.onerror=null;
        track.removeAttribute('src');track.load();
        URL.revokeObjectURL(url);url='';track=null;count=0;
        const ref=sources.get(sourceId);
        if(ref&&!--ref.users)sources.delete(sourceId);
        sourceId=null;origin=FIRST;
      }
    }
    function bounds(){
      const {start,end}=getRange();
      const upper=Math.min(lastFrame(game),real()&&count?origin+count-1:Infinity,end);
      return {start:Math.min(start,upper),end:upper};
    }
    // The seek tolerance straddles a frame boundary. Never keep the
    // previous image when the requested time falls just inside the next.
    function atSample(v,t){
      return Math.abs(v.currentTime-t)<=.0006&&Math.floor(v.currentTime*FPS)===Math.floor(t*FPS);
    }
    function paint(){
      if(!ready||closed||!game)return;
      const data=api.info(game.id,sec(frame),game)||{};
      onFrame(frame,data);
      if(real()&&(!track||track.readyState<2||track.seeking))return;
      window.Effects.draw(context,real()?track:null,{...data,videoTime:sec(frame),preview:true},
        {theme,hud:!!settings.hud,anatomy:!!settings.anatomy,ghost:false,battleView:saved()?'dolphin':view.value,battleCamera:cameraMode});
    }
    function seek(f){
      stop();
      if(!game)return;
      const {start,end}=bounds();
      frame=limit(f,start,end);
      if(real()&&ready&&track){
        // Sample slightly inside the exact selected image's presentation interval.
        const t=(frame-origin)/FPS+.0004;
        if(!atSample(track,t))track.currentTime=t;
      }
      paint();
    }
    function toggle(){
      if(!ready||closed||!game)return;
      if(playing){stop();return}
      const {start,end}=bounds();
      if(frame>=end)seek(settings.restartFrame??start);
      const first=frame,at=performance.now(),token=++playToken;
      playing=true;onPlaying(true);
      if(real()){
        const v=track;
        v.play().catch(e=>{
          if(token!==playToken||closed||track!==v)return;
          stop();toast(e.name==='NotAllowedError'?'Click play to allow sound.':'Could not play the match video.');
        });
      }
      function advance(now){
        if(!playing||closed||token!==playToken)return;
        // A callback can be stamped just before Play was clicked. Only
        // an explicit seek can take the data clock backwards. Tolerate
        // the rounding of a nominal 60 Hz timestamp (33.33 ms, etc.).
        const n=real()?origin+Math.floor(track.currentTime*FPS+.001):
          Math.max(frame,first+Math.floor((now-at)*FPS/1000+.005));
        if(n>end||(real()&&track.ended)){
          // A late tick may skip the final frame. Video must also rewind
          // its own clock, even when the label still shows the final frame.
          if(!real()&&frame===end)stop();else seek(end);
          return;
        }
        if(n>=start&&frame!==n){frame=n;paint()}
        raf=requestAnimationFrame(advance);
      }
      raf=requestAnimationFrame(advance);
    }
    function readVideo(v,frames){
      return new Promise((resolve,reject)=>{
        let timer;
        const finish=error=>{
          clearTimeout(timer);cancelRead=null;
          v.onloadeddata=v.onerror=v.onseeked=null;
          error?reject(error):resolve();
        };
        cancelRead=()=>finish(new DOMException('Stopped','AbortError'));
        v.onloadeddata=()=>{
          if(!v.videoWidth||!Number.isFinite(v.duration))return finish(Error('This match video could not be read.'));
          count=Math.min(frames,Math.round(v.duration*FPS));
          if(count<1)return finish(Error('The recording contains no playable frames.'));
          // Don't reveal a black canvas between metadata and the first selected image.
          const {start,end}=bounds(),t=(limit(frame,start,end)-origin)/FPS+.0004;
          if(atSample(v,t))return finish();
          v.onseeked=()=>finish();
          v.currentTime=t;
        };
        v.onerror=()=>finish(Error('The recording could not be decoded. Try a recent Chrome or Edge release.'));
        timer=setTimeout(()=>finish(Error('The video took too long to open. Please try again.')),30000);
        v.src=url;
      });
    }
    async function prepare(){
      if(!game||closed||!real()||loading)return;
      if(track&&track.readyState>=1){markReady(true);seek(frame);return}
      cancel();markReady(false);
      const token=loadToken,match=game;
      controller=new AbortController();
      const valid=()=>!closed&&loadToken===token&&game===match&&real();
      const report=(text,n)=>{if(valid())overlay('loading',String(text).replace('into Ghost Inputs','into the player'),n)};
      loading=true;
      report('Opening your match…');
      try{
        if(match.demo)throw Error('Sample games contain replay data only. Import a real .slp file for Dolphin.');
        if(!window.Desktop?.prepareGame)throw Error('Open the desktop edition to load gameplay.');
        if(saved()&&!offered)throw Error('This cut is no longer available in Shared clips.');
        const row=saved()?offered:null,lookup=row?.autoKey||id;
        let ref=sources.get(lookup);
        if(!ref){
          const prepared=row?{file:await ClipShelf.load(row.video),frames:row.autoFrames}:
            await prepareVideo(mask,match,controller.signal,report);
          if(!valid())return;
          ref=sources.get(lookup)||{file:prepared.file,frames:prepared.frames,warning:prepared.warning,users:0};
        }
        if(!ref.file||!ref.frames)throw Error('The recording contains no playable frames.');
        sourceId=lookup;origin=row?Math.round(row.offset*FPS)+FIRST:FIRST;
        sources.set(sourceId,ref);ref.users++;
        const v=track=document.createElement('video');
        v.playsInline=true;v.preload=ref.file.streamURL?'metadata':'auto';v.volume=.0025;releaseAudio=window.GameSound?.bind?.(v);
        url=ref.file.streamURL||URL.createObjectURL(ref.file);
        await readVideo(v,ref.frames);
        if(!valid())return;
        v.onseeked=()=>{if(track===v&&real()&&ready&&!closed)paint()};
        v.onended=()=>{if(track===v&&playing&&real())seek(bounds().end)};
        v.onerror=()=>{if(track===v&&real()&&!closed){release();markReady(false);overlay('error','This recording stopped playing. Reopen the match or try a data view.')}};
        loading=false;controller=null;overlay('');markReady(true);seek(frame);
        if(ref.warning)toast(ref.warning);
      }catch(e){
        if(!valid())return;
        release();markReady(false);
        needsSetup=!!e.needsSetup;
        overlay(needsSetup?'setup':'error',e.message||'Unable to open the recording.');
      }
    }
    async function prepareSolid(){
      if(!solid()||closed||!game)return;
      cancel();markReady(false);palette(colors,null);
      const token=loadToken,match=game;
      const current=()=>!closed&&token===loadToken&&game===match&&solid();
      loading=true;
      overlay('loading','Reading the fighters from your local game image…');
      try{
        await window.Solid.prepare(match);
        if(!current())return;
        palette(colors,match);loading=false;overlay('');markReady(true);seek(frame);
      }catch(error){
        if(!current())return;
        if(!explicit){
          loading=false;view.value='dots';overlay('');updateControls();markReady(true);seek(frame);
          hint.textContent='Dots · check ISO in Capture setup';
          return;
        }
        loading=false;needsSetup=true;markReady(false);
        overlay('setup',error.message||'Check your game image in Capture setup.');
      }
    }
    function setView(){
      stop();explicit=true;
      if(loading||!track||real()&&sourceId!==(saved()?offered?.autoKey:id))release();else cancel();
      updateControls();
      if(!game)return;
      if(solid())prepareSolid();else if(real())prepare();else{markReady(true);seek(frame)}
    }
    function offer(row,initial=false){
      if(!settings.finder)return;
      const target=row?.autoKey;
      if(row&&row.replay?.key!=='replay-'+id)return;
      const changed=target!==offered?.autoKey;
      const wasSaved=saved();
      offered=row||null;
      // A prepared cut is the default only while the current suggestion has one.
      if(!offered)option.remove();
      else if(!option.parentNode){option.selected=false;view.prepend(option)}
      if(!game||!changed&&!initial)return;
      if(wasSaved&&!row){
        release();view.value=window.Solid.preferred(game);explicit=false;updateControls();
        if(!initial){if(solid())prepareSolid();else{markReady(true);seek(frame)}}
      }else if(row&&(saved()||!explicit&&!playing)){
        if(sourceId!==target)release();
        view.value='prepared';updateControls();
        if(!initial)prepare();
      }
    }
    function load(match,start,init){
      if(closed)return;
      if(!match){
        release();game=null;id=null;palette(colors,null);markReady(false);return;
      }
      if(id!==match.id)release();else stop();
      game=match;id=game.id;frame=start;offer(init?.prepared,true);
      if(!explicit&&!saved())view.value=window.Solid.preferred(game);
      if(init?.battleView==='models')view.value=window.Solid.preferred(game);
      if(init?.battleView&&Object.hasOwn(sourceName,init.battleView)){
        view.value=init.battleView;cameraMode=init.battleCamera==='follow'?'follow':'fixed';explicit=true;
      }
      if(game.demo&&(real()||solid())){view.value='dots';explicit=false}
      updateControls();
      if(solid())prepareSolid();
      else if(real()){if(!loading)prepare();else markReady(false)}
      else{markReady(true);seek(frame)}
    }
    view.onchange=setView;
    camera.onchange=()=>{cameraMode=camera.value;explicit=true;updateControls();paint()};
    dots.onclick=()=>{view.value='dots';setView()};
    retry.onclick=()=>solid()?prepareSolid():prepare();
    setup.onclick=()=>window.Desktop?.setup?.();
    window.addEventListener('studio-settings',event=>{
      if(needsSetup&&event.detail?.ready&&real()&&game&&!closed)prepare();
      if(needsSetup&&solid()&&game&&!closed)prepareSolid();
      else checkISO();
    },{signal:life.signal});
    function checkISO(){
      if(!closed&&game&&!explicit&&!real()&&!solid()&&window.Solid.preferred(game)==='silhouette'){
        stop();view.value='silhouette';updateControls();prepareSolid();
      }
    }
    window.addEventListener('studio-iso-ready',checkISO,{signal:life.signal});
    window.addEventListener('studio-solid-color',event=>{
      if(solid()&&ready&&!closed){syncPalette(colors,event.detail.port);paint()}
    },{signal:life.signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()},{signal:life.signal});
    updateControls();
    return {load,stop,toggle,seek,focus,offer,destroy(){
      closed=true;life.abort();release();disposeSound?.();active.delete(state);controls.remove();mask.remove();
    }};
  }

  // The editor uses inclusive Slippi frames. Keep the exact moment separate
  // from the extra footage on each side of the selection.
  function replayShortcut(g,frame,view){
    const combo=g.me.combos.find(c=>c.startFrame<=frame&&frame<=c.endFrame);
    const range={id:g.id,port:g.me.port,playhead:frame,name:'',
      startFrame:Math.max(FIRST,combo?combo.startFrame-2*FPS:frame-5*FPS),
      endFrame:Math.min(lastFrame(g),combo?combo.endFrame+2*FPS:frame+3*FPS-1)};
    return {id:g.id,frame,...view,range};
  }

  async function open(id,frame,api,{modal,closeModal,toast,ic,esc,standalone}){
    const g=api.games.find(x=>x.id===id)||api.editorGame?.(id);
    if(!g)return toast('This match is unavailable. Add its replay to the library to open it.');
    const last=lastFrame(g),initial=Array.from(active).find(v=>v.gameID()===id)?.focus();
    let f=limit(frame??g.me.combos[0]?.startFrame??0,FIRST,last),viewer,closed=false;
    const sequences=g.me.combos.map(c=>{
      const moves=(c.events||[]).filter((e,i,v)=>!i||!e.move.endsWith('Throw')||e.move!==v[i-1].move||e.frame-v[i-1].frame>10).map(e=>e.move);
      return '<button type="button" class="seq" data-jump="'+Number(c.startFrame)+'"><code>'+clock(sec(c.startFrame))+'</code><span>'+esc(moves.join(' → ')||'Opening')+'</span><span>'+Math.round(c.damage)+'%'+(c.killed?' KO':'')+'</span></button>';
    }).join('');
    modal(g.me.tag+' vs '+g.opp.tag,`<div class="mw-match">
      <p class="mw-title">${esc(g.stage)} · ${clock(g.duration)} · ${esc(g.name)}</p>
      ${g.demo?'<p class="subtle">Sample match · Data views only</p>':''}
      <div class="mw-player"><canvas id="scope" width="1120" height="630"></canvas></div>
      <input id="seek" aria-label="Frame" type="range" min="-123" max="${last}" value="${f}" step="1" disabled>
      <div class="row spread mw-transport"><div class="row" style="margin-top:0">
        <button class="btn" id="back" aria-label="Previous frame" disabled>−1</button>
        <button class="btn primary" id="run" disabled>Play</button>
        <button class="btn" id="step" aria-label="Next frame" disabled>+1</button></div><code id="frameLabel">Reading replay…</code></div>
      <div class="row"><button class="btn primary" id="trace" disabled>${ic('ghost',16)}Open in Ghost Inputs</button>
        <button class="btn" id="inspect" ${standalone?'hidden':''} disabled>${ic('anatomy',16)}Combo Anatomy</button></div>
      <h3>${g.me.combos.length} estimated openings</h3>
      <p class="subtle">Select a sequence to jump to the first hit. Times include the countdown.</p>
      <div id="openings">${sequences}</div></div>`,()=>{closed=true;viewer?.destroy()});
    const scope=document.getElementById('scope');
    if(!scope)return;
    const pop=scope.closest('dialog'),host=scope.closest('.mw-match'),$=s=>host.querySelector(s);
    const run=$('#run'),seek=$('#seek');
    try{await api.loadGame(id)}catch(e){
      if(!closed&&scope.isConnected){closeModal();toast('Reopen the .slp file to inspect these frames.')}
      return;
    }
    if(closed||!scope.isConnected)return;
    viewer=attach($('.mw-player'),{api,toast,hud:true,anatomy:true,
      getRange:()=>({start:FIRST,end:last}),
      restartFrame:frame!=null&&f===last?Math.max(FIRST,last-2*FPS):FIRST,
      onFrame(value){f=value;seek.value=f;$('#frameLabel').textContent='Frame '+f+' · '+sec(f).toFixed(3)+' s'},
      onReady(ok,label){
        if(!ok&&label==='Dolphin')$('#frameLabel').textContent='Dolphin';
        for(const el of host.querySelectorAll('#run,#seek,#step,#back,#trace,#inspect,[data-jump]'))el.disabled=!ok;
      },
      onPlaying(value){run.textContent=value?'Pause':'Play'}
    });
    run.onclick=()=>viewer.toggle();seek.oninput=()=>viewer.seek(+seek.value);
    $('#back').onclick=()=>viewer.seek(f-1);$('#step').onclick=()=>viewer.seek(f+1);
    $('#openings').onclick=e=>{const t=e.target.closest('[data-jump]');if(t){viewer.seek(+t.dataset.jump);if(pop)pop.scrollTop=0}};
    $('#inspect').onclick=()=>api.go('anatomy',{id,frame:f,...viewer.focus()});
    $('#trace').onclick=()=>api.go('ghost',replayShortcut(g,f,viewer.focus()));
    viewer.load(g,f,initial);
  }
  window.MatchWatch={attach,open,palette,syncPalette};
  window.MatchWatch.prepareVideo=prepareVideo;
})();
