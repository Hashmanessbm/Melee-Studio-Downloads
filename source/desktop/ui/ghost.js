  // Source frames stay independent of the selected clip. Only export narrows
  // the timeline to [from,to]. The source never gets physically cut or relinked.
  const giStore=new WeakMap();
  const giTotal=x=>Math.max(1,Math.round(x.duration*60));
  function giCaptureOffset(item,game){
    // Only Studio's stamped manual captures identify a source range. Its
    // endpoints are inclusive Slippi frames, not video frame numbers.
    const range=/^Capture_\d{8}_\d{6}_[0-9a-f]{6}_F(0|-?[1-9]\d{0,5})-F(0|-?[1-9]\d{0,5})\.mp4$/i.exec(item.file?.name);
    if(!range)return null;
    const start=Number(range[1])+123,end=Number(range[2])+123;
    if(start<0||end>=giTotal(game)||end-start+1!==giTotal(item))return null;
    return start/60;
  }
  function giPairVideo(item,prior){
    const game=gameOf(prior);
    item.replayPort=game.me.port;
    // Keep the original convention for footage of unknown origin. A
    // full recording or verified capture can contain extra context.
    const origin=giCaptureOffset(item,game);
    if(origin==null&&giTotal(item)!==giTotal(game)){
      item.offset=prior.from+prior.offset;return;
    }
    item.offset=origin??prior.offset;
    const shift=Math.round((prior.offset-item.offset)*60);
    const first=Math.round(prior.from*60)+shift,end=Math.round(prior.to*60)+shift;
    if(item.from===0&&item.to===item.duration&&first>=0&&end<=giTotal(item)){
      item.from=first/60;
      item.to=end/60;
      if(prior.mark!=null)item.mark=clamp(prior.mark+shift/60,0,item.duration);
    }
  }
  const giStyles=[['pastel','Pastel Pop'],['minimal','Minimal'],['original','Classic']];
  function giPreferences(){
    let s={};
    try{s=JSON.parse(localStorage.getItem('ghost-display-v2'))||{}}catch{}
    const presets={inputLayout:'pad',controllerStyle:'pastel',themeId:'bare',padSticks:true,hud:true,ghost:true,trail:32};
    if(['','classic','solo','split','pad'].includes(s.inputLayout))presets.inputLayout=s.inputLayout;
    if(giStyles.some(([key])=>key===s.controllerStyle))presets.controllerStyle=s.controllerStyle;
    if(s.themeId===''||Themes.list().some(t=>t.id===s.themeId))presets.themeId=s.themeId;
    for(const k of ['padSticks','hud','ghost'])if(typeof s[k]==='boolean')presets[k]=s[k];
    if(Number.isInteger(s.trail))presets.trail=clamp(s.trail,2,60);
    return presets;
  }
  function giRemember(){
    const {inputLayout,controllerStyle,themeId,padSticks,hud,ghost,trail}=opts();
    try{localStorage.setItem('ghost-display-v2',JSON.stringify({inputLayout,controllerStyle,themeId,padSticks,hud,ghost,trail}))}catch{}
  }
  function giState(item){
    if(!giStore.has(item))giStore.set(item,{frame:Math.round(item.from*60),loop:false,windows:[],active:-1,status:'new'});
    return giStore.get(item);
  }
  let gi=null;
  function giControllerPicker(){
    const o=opts(),layout=o.inputLayout||currentTheme?.inputLayout||'classic';
    return '<div class="gi-style-header"><h3>Controller</h3><label><span>Style</span><select data-opt="controllerStyle" aria-label="Controller style">'+selection(o.controllerStyle,giStyles)+'</select></label></div>'+
      '<div class="gi-looks">'+giStyles.map(([key,title])=>'<button type="button" data-gi-style="'+key+'" aria-pressed="'+(o.hud&&layout!=='classic'&&o.controllerStyle===key)+'" title="'+title+'"><canvas width="260" height="163" aria-hidden="true"></canvas><span>'+title+'</span></button>').join('')+'</div>'+
      optSelect('Layout','inputLayout',[['pad','Controller right'],['split','Controller center'],['solo','Controller only'],['classic','Buttons only'],['','Use theme layout']])+
      optSelect('Theme','themeId',[['','Theme Studio'],...window.Themes.list().map(t=>[t.id,t.name])])+
      optCheck('Show inputs','hud')+
      (layout==='classic'?'':'<label class="ed-check"><input type="checkbox" data-opt="padSticks" '+(o.padSticks!==false?'checked':'')+'><span>Moving controller sticks</span></label>')+
      (layout==='solo'?'':optCheck('Analog trails','ghost')+(o.ghost?optRange('Trail length · frames','trail',2,60,1):''));
  }
  function giSettings(){
    const item=chosen(),game=gameOf(item);
    const library=api.group?api.games:api.editorGames;
    let where='';
    if(game){
      where+='<div class="gi-match"><b>'+esc(game.me.character)+' vs '+esc(game.opp.character)+'</b><span>'+esc(game.stage)+'</span></div>'+
       '<label class="ed-line"><span>Player</span><select data-replay-player>'+selection(game.me.port,game.players.map(p=>[p.port,'P'+p.port+' · '+(p.tag||p.code)]))+'</select></label>';
      if(item.giGenerated)where+='<p class="gi-synced">Synced to replay · 60 fps</p>';
      else if(!item.video&&dataViews.includes(battleKind(item))&&!game.demo)where+='<button data-gi="prepare">'+(item.finderKey?'Load combo gameplay':'Load gameplay')+'</button>';
      if(item.finderKey)where+='<p class="gi-synced">'+(item.video?'Combo loaded. Drag the handles to adjust the clip.':'Dolphin records your selection plus up to 2 seconds on each side.')+' For the whole game, choose View → Dolphin · full match.</p>';
    }
    if(library.length){
      where+='<label class="ed-field">Open a match from your library<select data-gi-library>'+selection(game?.id||'',[['','Choose a match…'],...api.matchChoices(library,game,'open')])+'</select></label>';
    }
    if(!game&&!library.length)where+='<p>Drop a Slippi singles replay in the player. Your match and inputs will load together.</p>';
    if(item?.video){
      const advanced=(item.giGenerated||item.finderKey?'':'<label class="ed-field">Link a replay<select data-replay>'+selection(game?.id||'',[['','Choose a replay…'],...api.matchChoices(library,game,'link')])+'</select></label>')+
        (game?editFields('offset','Replay time at video start · seconds',item.offset,-item.duration,game.duration,.001)+'<div class="ed-row">'+act('earlier','−1 frame')+act('later','+1 frame')+'</div>'+alignControl(game):'');
      where+='<details class="ed-extras gi-slim"><summary>'+(game?'Fine-tune sync':'Link an existing replay')+'</summary><div>'+advanced+'</div></details>';
    }
    const effects=(item?'<label class="ed-line">Speed<select data-speed>'+selection(item.speed,[.25,.5,.75,1,1.25,1.5,2].map(n=>[n,n+'×']))+'</select></label>':'')+
      optCheck('Move breakdown','anatomy')+optCheck('Portrait video','vertical')+optCheck('Impact zoom and slow motion','cinema')+optCheck('Beat pulse','rhythm')+
      optSelect('Broadcast','broadcast',[['off','Off'],'1999','2005','2012'])+act('relay','Night Relay + hit breakdown');
    const isCut=mode==='clipper';
    const focus=isCut?(item?'<section class="ed-block sh-selection"><h3>Selection</h3><div data-cut-summary><span>First frame<b></b></span><span>Last frame<b></b></span><span>Frames<b></b></span></div><p>Both endpoints are included at 60 fps.</p></section>':'<section class="ed-block sh-keys"><h3>Trim shortcuts</h3><div><span><kbd>I</kbd> Set start</span><span><kbd>O</kbd> Set end</span><span><kbd>←</kbd> <kbd>→</kbd> Step a frame</span><span><kbd>Space</kbd> Play / pause</span></div></section>'):'';
    const looks='<section class="ed-block gi-style">'+giControllerPicker()+'</section>';
    return focus+(isCut?clipperTools():'')+(isCut?'':looks)+block('Match',where)+
      (isCut?'<details class="ed-extras"><summary>Controller display</summary><div>'+looks+'</div></details>':'')+
      '<details class="ed-extras"><summary>Effects &amp; speed</summary><div>'+effects+'</div></details>'+
      '<details class="ed-extras gi-song"><summary>Audio &amp; music</summary><div>'+mixSettings()+songSettings()+'</div></details>'+
      (item?'<div class="gi-bottom">'+act('remove','Remove from editor')+'<button data-ds-setup>Setup</button></div>':'');
  }
  function giPaintLooks(){
    for(const b of root.querySelectorAll('[data-gi-style]')){
      const cv=b.querySelector('canvas');
      Controller.draw(cv.getContext('2d'),{x:0,y:1,w:cv.width,h:cv.height-2},{input:{x:0,y:0,cx:0,cy:0,l:0,r:0,buttons:0}},{controllerStyle:b.dataset.giStyle,padSticks:true,theme:currentTheme});
    }
  }
  function giReady(){return !!gi?.item&&!waitingForSolid(gi.item)&&(!!gi.item.video||!!gi.state.visual)}
  function giUpdate(){
    if(!gi)return;
    const x=gi.item;
    const ready=giReady();
    root.classList.toggle('gi-ready',ready);
    root.classList.toggle('gi-loaded',!!x);
    $('[data-ed="export"]').disabled=!ready||!!job||!!record||gi.exporting;
    $('.gi-host').hidden=!x;
    if(!x)return;
    const s=gi.state;
    cutSummary();
    gi.panel.update({total:giTotal(x),from:Math.round(x.from*60),to:Math.round(x.to*60)-1,
      frame:s.frame,loop:s.loop,playing:!!gi.motion,ready:ready&&!record&&!gi.exporting&&!job,
      marks:gi.marks,label:waitingForSolid(x)?'Silhouettes':s.visual?(battleKind(x)==='silhouette'?'Silhouettes':'Dots'):x.finderKey?'Combo':x.giGenerated?'Match':'Video',windows:s.windows,active:s.active});
  }
  function giStop(){
    if(!gi)return;
    if(gi.motion){
      cancelAnimationFrame(gi.motion.raf);
      if(gi.motion.vfc!=null)gi.item.video?.cancelVideoFrameCallback?.(gi.motion.vfc);
      gi.motion=null;musicStop();
      gi.item?.video?.pause();
      giUpdate();
    }
    gi.seq++;
  }
  function giGoFrame(frame){
    const x=gi.item,s=gi.state,clip=timeline.clips[index(x)];
    if(!clip)return;
    s.frame=clamp(Math.round(frame),0,giTotal(x)-1);
    const source=s.frame/60;
    project.position=fromSource(clip,source);
    draw(project.position,{seg:{clip},source,ghostFrame:true});
    giUpdate();
  }
  function giSeek(frame){
    if(!giReady()||record||gi.exporting)return;
    giStop();
    const here=gi, seq=gi.seq, x=gi.item;
    frame=gi.state.frame=clamp(Math.round(frame),0,giTotal(x)-1);
    giUpdate();
    cancelAnimationFrame(pending);
    pending=requestAnimationFrame(async()=>{
      if(gi!==here||gi.seq!==seq||record)return;
      try{
        if(x.video)await seekVideo(x.video,frame/60+.0004);
        if(gi===here&&gi.seq===seq&&!record)giGoFrame(frame);
      }catch(e){if(gi===here&&gi.seq===seq)showError(e)}
    });
  }
  async function giPlay(clipOnly=false,force=false){
    if(!giReady()||job||record||gi.exporting)return;
    if(gi.motion){giStop();if(!force&&!clipOnly)return}
    giStop();
    cancelAnimationFrame(pending);
    const g=gi,x=g.item,v=x.video,s=g.state;
    const last=giTotal(x)-1,trimEnd=Math.min(last,Math.round(x.to*60)-1);
    // A win or match-ending KO can open on the very last frame. Play
    // should show its lead-in instead of jumping back to the countdown.
    const a=clipOnly||(s.momentAtEnd&&s.frame>=last&&trimEnd===last)?Math.round(x.from*60):0;
    const start=clipOnly||s.frame>=last?a:s.frame;
    // Playing from before Out stops on that inclusive frame. Playing from
    // Out itself explicitly continues through the rest of the source.
    const stopAtTrim=!clipOnly&&start<trimEnd&&trimEnd<last;
    const b=clipOnly||stopAtTrim?trimEnd:last;
    const m=g.motion={raf:0};
    const current=()=>gi===g&&g.motion===m&&!record;
    const finish=()=>{
      if(!current())return;
      giStop();
      if(s.loop&&!stopAtTrim){s.frame=a;giPlay(clipOnly,true)}
      else if(v||s.frame!==b)giSeek(b);
    };
    giUpdate();
    try{
      await createAudio().resume();
      if(!current())return;
      if(v){
        if(!x.audioNode){x.audioNode=audio.createMediaElementSource(v);x.audioNode.connect(bus)}
        await seekVideo(v,start/60+.0004);
        if(!current())return;
        v.playbackRate=x.speed;
        await v.play();
        if(!current()){if(!gi?.motion||gi.item!==x)v.pause();return}
      }
      const t0=performance.now();
      musicPlay(Math.max(0,start-Math.round(x.from*60))/(60*x.speed));
      giGoFrame(start);
      function paint(n){
        if(!current())return;
        if(n>b){finish();return}
        if(n!==s.frame)giGoFrame(n);
      }
      if(v?.requestVideoFrameCallback){
        const onframe=(_,meta)=>{
          if(!current())return;
          paint(Math.round(meta.mediaTime*60));
          if(current())m.vfc=v.requestVideoFrameCallback(onframe);
        };
        m.vfc=v.requestVideoFrameCallback(onframe);
      }
      const loop=now=>{
        if(!current())return;
        // The rAF timestamp stays aligned with the actual display refresh.
        // Ignore callback scheduling jitter from expensive poses or UI work.
        const frame=v?Math.floor(v.currentTime*60+.02):
          Math.max(s.frame,start+Math.floor((now-t0)*.06*x.speed+.005));
        if(v?.ended||frame>b)return finish();
        if(!v?.requestVideoFrameCallback)paint(frame);
        if(current())m.raf=requestAnimationFrame(loop);
      };
      m.raf=requestAnimationFrame(loop);
    }catch(e){if(current()){giStop();showError(e)}}
  }
  function giSetRange(from,to){
    if(!giReady()||record||gi.exporting)return;
    const x=gi.item, n=giTotal(x);
    from=clamp(Math.round(from),0,n-1);to=clamp(Math.round(to),from,n-1);
    if(gi.state.active<0&&x.savedClip&&!x.typedName&&(from!==x.savedClip.from||to!==x.savedClip.to)){
      x.clipName='';x.savedClip=null;
    }
    const endChanged=to!==Math.round(x.to*60)-1;
    x.from=from/60;x.to=(to+1)/60;
    if(endChanged&&gi.motion)giSeek(to);
    syncNames();
    rebuild();giUpdate();
  }
  async function giExport(all=false){
    if(!giReady()||job||record||gi.exporting)return;
    if(!ClipMP4.supportsFixed){
      api.toast('Frame-accurate clip export needs a current version of Edge or Chrome.');return;
    }
    const g=gi,x=g.item,s=g.state;
    const ranges=all?s.windows.map((w,i)=>i===s.active&&x.typedName?{...w,name:baseTitle(x,w)}:w):[{...cutFrames(x),name:baseTitle(x)}];
    if(!ranges.length)return;
    giStop();stop();
    g.exporting=true;giUpdate();syncNames();
    try{
      let count=0;
      for(const w of ranges){
        if(g!==gi||x!==chosen())break;
        const clip={...x,from:w.from/60,to:(w.to+1)/60};
        if(!await fixedRender([clip],w.name,!all))break;
        count++;
      }
      if(count>1)api.toast('Saved '+count+' MP4 files. Choose Open exports to view them.');
    }catch(e){if(g===gi)api.toast(e.message||'Export stopped.')}
    finally{g.exporting=false;if(g===gi){giUpdate();syncNames();giSeek(s.frame)}}
  }
  function giMessage(kind,title,message,buttons=[]){
    const box=$('.gi-message');
    if(!kind){box.hidden=true;box.replaceChildren();return}
    box.hidden=false;
    if(box.dataset.kind!==kind||!box.children.length){
      box.dataset.kind=kind;
      box.innerHTML='<span class="gi-kicker">'+cutTitles[mode].toUpperCase()+'</span><strong></strong><p></p>'+
       (kind==='busy'?'<progress max="1"></progress>':'')+
       '<div class="ed-row">'+buttons.map(([action,label],i)=>'<button type="button" '+(i===0&&kind!=='busy'?'class="btn primary" ':'')+'data-gi="'+action+'">'+esc(label)+'</button>').join('')+'</div>';
    }
    box.querySelector('strong').textContent=title;
    box.querySelector('p').textContent=message;
  }
  function giCancel(){
    if(!gi?.abort)return;
    gi.abort.abort();gi.abort=null;
    if(gi.state?.status==='busy')gi.state.status='new';
  }
  async function giLoad(){
    if(!gi||!gi.item||gi.abort||giReady()||job||record)return;
    const g=gi,x=g.item,s=g.state,game=gameOf(x);
    if(!game||game.demo||!api.getReplayFile(game.id))return;
    const cut=giFinderCut(x,game);
    const paused=Desktop.pausedMatch(game.id,cut);
    if(paused){s.message=paused;s.status=paused==='Preparation stopped.'?'stopped':'error';giSync();return}
    const abort=g.abort=new AbortController();
    const current=()=>g===gi&&x===chosen()&&g.abort===abort&&!abort.signal.aborted;
    s.status='busy';
    const report=(message,pct)=>{
      if(!current())return;
      giMessage('busy',cut?'Preparing combo':'Preparing match',message+(cut?' Includes up to 2 seconds on each side.':' The full match will appear here when it’s ready.'),[['cancel','Cancel']]);
      const bar=$('.gi-message progress');
      if(Number.isFinite(pct)&&pct>0)bar.value=pct;else bar.removeAttribute('value');
    };
    report('Checking Slippi Playback…');
    try{
      const ready=await window.MatchWatch.prepareVideo($('.gi-message'),game,abort.signal,report,cut);
      if(!current())return;
      const video=await loadVideo(ready.file);
      if(!current()){dispose(video);return}
      const n=ready.frames;
      const old=giTotal(x);
      x.video=video.video;x.url=video.url;x.file=video.file;x.giAudio=ready.sound;
      x.battleView='dolphin';
      if(cut)giInstallCut(x,s,cut,n);
      else{
        x.giGenerated=true;x.duration=n/60;
        x.from=clamp(x.from,0,(n-1)/60);
        x.to=clamp(Math.round(x.to*60)===old?n/60:x.to,x.from+1/60,x.duration);
        s.frame=clamp(s.frame,0,n-1);
        s.windows=s.windows.filter(w=>w.from<n).map(w=>({...w,to:Math.min(w.to,n-1)}));
      }
      s.status='ready';g.abort=null;
      s.warning=ready.warning||'';
      if(s.warning)api.toast(s.warning);
      if(cut)rebuild();
      refresh();
    }catch(e){
      if(!current())return;
      g.abort=null;s.status=e.needsSetup?'setup':'error';s.message=e.message;
      giSync();
    }
  }
  function giSync(){
    if(!gi)return;
    const x=chosen();
    if(gi.item!==x){
      giStop();giCancel();
      gi.item=x;gi.state=x?giState(x):null;
    }
    const s=gi.state,game=gameOf(x);
    if(x){s.visual=dataViews.includes(battleKind(x));syncCuts()}
    gi.marks=game?game.me.combos.flatMap(c=>(c.events||[]).map(h=>h.frame+123-Math.round(x.offset*60))):[];
    giUpdate();
    if(!x||waitingForSolid(x)){giMessage();return}
    if(giReady()){
      giMessage();
      $('.gi-flag').hidden=!(s.warning||s.visual);
      const notes={
        silhouette:'Silhouettes use your game image. Choose a color for each port above the player.',
        dots:'Dots show recorded positions. For silhouettes, select your Melee ISO in Capture setup.'
      };
      $('.gi-flag').textContent=s.visual?(!api.getReplayFile(x.gameId)?'Sample match · Open a .slp replay to use Dolphin or Silhouettes.':notes[battleKind(x)]):s.warning||'';
      return;
    }
    $('.gi-flag').hidden=true;
    if(s.status==='new'){
      const g=gi;
      queueMicrotask(()=>{if(g===gi&&x===chosen()&&s.status==='new')giLoad()});
    }else if(s.status==='setup')giMessage('setup','Connect Slippi Playback',s.message,[['setup','Set up playback'],['visual','Show dots']]);
    else if(s.status==='error'||s.status==='stopped')giMessage(s.status,s.status==='error'?'Couldn’t load gameplay':'Preparation stopped',s.message||'Your replay is still here.',[['prepare','Try again'],['setup','Setup'],['visual','Show dots']]);
  }
  function giOpen(id){
    if(!id||!api.editorGame(id)||job||record)return;
    return busy('Opening replay…',async()=>{
      const target=await link(id,null);
      if(target){project.selected=target.id;api.selectEditorPlayer(target.gameId);rebuild();project.position=timeline.clips[index(target)].start;}
    });
  }
  function giInit(){
    const group=gi={seq:0,item:null,state:null,panel:null,abort:null,exporting:false,life:new AbortController()};
    const optsEvent={signal:group.life.signal};
    root.classList.add('gi');
    if(mode==='ghost')group.catalogChanged=GhostCombos.attach(root,api,group.life.signal,{
      pause:giStop,current:()=>gi?.item,blocked:()=>!!(job||record||gi?.exporting)
    });
    $('.ed-screen').insertAdjacentHTML('beforeend','<div class="gi-message" hidden role="status"></div>');
    $('.ed-screen').insertAdjacentHTML('afterend','<div class="gi-host" hidden></div><div class="gi-flag" hidden></div>');
    $('.ed-bar>div:first-child').innerHTML=act('replay','＋ Open replay')+act('video','Add video')+act('song','Music');
    $('.ed-empty').innerHTML='<div class="gi-icon"><svg width="54" height="48" viewBox="0 0 54 48" fill="none" aria-hidden="true"><rect x="2" y="5" width="50" height="38" rx="10" stroke="currentColor" stroke-width="2"/><path d="M22 15l14 9-14 9z" fill="currentColor"/></svg></div><strong>Drop a Slippi replay</strong><span>Watch the match here, choose a combo and export it with your controller display.</span><div class="ed-row">'+act('replay','Open .slp files','class="btn primary"')+'<button type="button" data-ds-setup>Playback setup</button></div><span class="gi-fine">Multiple replays welcome · Files stay on your PC</span>';
    if(mode==='clipper'){
      root.classList.add('is-clipper');
      $('.ed-empty').innerHTML=`<div class="sh-hero">${ic('clipper',36)}</div><strong>Drop a replay or video</strong><span>Mark the first and last frames. Save a cut for later or export it straight to MP4.</span><div class="ed-row">${act('replay','Open replay','class="btn primary"')}${act('video','Open video')}</div><span class="gi-fine">Slippi singles · MP4 · MOV · WebM</span>`;
    }
    $('.ed-list h3').firstChild.textContent='Open matches ';
    $('.ed-foot').textContent='Add clip saves your selection in Shared clips. Export MP4 also saves a video to your export folder.';
    $('.ed-controls').hidden=true;
    $('.ed-scope').hidden=true;
    group.panel=GhostTrim.mount($('.gi-host'),{
      seek:giSeek,play:()=>giPlay(),preview:()=>giPlay(true),range:giSetRange,step:n=>giSeek(group.state.frame+n),
      loop:x=>{group.state.loop=x;giUpdate()},add:saveCut,
      select:chooseCut,remove:deleteCut,
      exportAll:()=>giExport(true)
    });
    $('.ed-preview').addEventListener('click',()=>giPlay(),optsEvent);
    root.addEventListener('change',e=>{if(e.target.matches('[data-gi-library]'))giOpen(e.target.value)},optsEvent);
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b||record)return;
      const k=b.dataset.gi;
      if(b.dataset.giStyle){
        opts().hud=true;opts().controllerStyle=b.dataset.giStyle;
        if((opts().inputLayout||currentTheme?.inputLayout||'classic')==='classic')opts().inputLayout='pad';
        refresh();return;
      }
      if(k==='setup')Desktop.setup();
      if(k==='cancel'){giCancel();group.state.status='stopped';group.state.message='';giSync()}
      if(k==='prepare')battleChoose('dolphin');
      if(k==='visual')battleChoose('dots');
    },optsEvent);
    window.addEventListener('studio-settings',e=>{
      if(e.detail?.ready&&group.state&&['setup','error'].includes(group.state.status)&&!group.state.visual){group.state.status='new';giSync()}
    },optsEvent);
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented||!giReady()||job||record||group.exporting||e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input,textarea,select,[contenteditable],dialog')||document.querySelector('dialog[open]'))return;
      const key=e.key.toLowerCase();
      if(e.target.closest('.gt-panel')&&['arrowleft','arrowright','i','o'].includes(key))return;
      if(key===' '&&!e.target.closest('button'))giPlay();
      else if(key==='arrowleft'||key==='arrowright')giSeek(group.state.frame+(key==='arrowleft'?-1:1)*(e.shiftKey?60:1));
      else if(key==='i'||key==='o')$('[data-gt="'+(key==='i'?'start':'end')+'"]').click();
      else return;
      e.preventDefault();
    },optsEvent);
  }
  function giDestroy(){if(gi){giStop();giCancel();gi.life.abort();gi.panel.destroy();gi=null}}
