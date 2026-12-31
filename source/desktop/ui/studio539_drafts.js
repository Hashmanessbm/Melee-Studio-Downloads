  // Drafts are tiny per-window timelines. The authenticated local app
  // stores them across browser origins, separate from finished clips.
  let draftTimer,draftButton,draftDialog,draftSaving=false,draftLife;
  const draftsByMode=new Map();
  function localDraft(){
    if(!draftsByMode.has(mode)){
      const id=Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,'0')).join('');
      draftsByMode.set(mode,{mode,id,previous:'',chain:Promise.resolve(),count:0});
    }
    return draftsByMode.get(mode);
  }
  const draftCall=(d,op,id='',data)=>Desktop.vault('drafts?'+new URLSearchParams({mode:d.mode,op,id}),data);
  function mediaReference(f){
    if(f===null)return null;
    if(!f)return;
    return ClipShelf.reference(f)||{name:f.name,size:f.size};
  }
  const draftFields=['name','gameId','replayPort','clipName','typedName','duration','offset','speed','mark','battleView',
    'battleCamera','giGenerated','dolphinSegment','finderKey','finderOffset','set9','comboClipGain','comboClipMute',
    'comboClipFadeIn','comboClipFadeOut'];
  function draftCut(x){
    const value={...cutFrames(x),frame:giStore.get(x)?.frame,video:mediaReference(x.file),audio:mediaReference(x.giAudio)};
    for(const key of draftFields)if(x[key]!==undefined)value[key]=x[key];
    if(x.comboFX)value.comboFX=comboFXClean(x.comboFX);
    return value;
  }
  function draftData(){
    if(!project.items.length||project.items.some(x=>gameOf(x)?.demo))return '';
    return JSON.stringify({version:1,mode,items:project.items.map(draftCut),
      selected:index(chosen()),options:opts(),height:project.height,quality:project.quality,
      sequenceName:project.sequenceName,only:project.only,game:project.game,music:project.music,
      song:mediaReference(project.track?.file),songStart:project.track?.start});
  }
  function showDraftCount(d){
    if(!draftButton||d.mode!==mode)return;
    draftButton.textContent='Drafts'+(d.count?' · '+d.count:'');
    draftButton.classList.toggle('has-drafts',d.count>0);
    draftButton.title=d.count?'Recover or discard previous local edits':'Local timeline recovery';
  }
  function storeDraft(){
    clearTimeout(draftTimer);
    if(!draftButton||draftSaving||!root||workerJob)return;
    const d=localDraft(),data=draftData();
    if(data===d.previous)return;
    if(!data&&project.items.length)return;  // Sample games are never saved.
    d.previous=data;
    d.chain=d.chain.then(async()=>{
      await draftCall(d,data?'put':'remove',d.id,data||undefined);
      if(!!data!==!!d.saved)d.count=Math.max(0,d.count+(data?1:-1));
      d.saved=!!data;
      showDraftCount(d);
    }).catch(e=>{
      if(data===d.previous)d.previous=null;
      api.toast('Draft could not be saved. '+e.message);
    });
  }
  function scheduleDraft(){
    if(!draftButton||draftSaving||workerJob)return;
    clearTimeout(draftTimer);
    draftTimer=setTimeout(storeDraft,320);
  }
  function mountDrafts(){
    const d=localDraft();
    draftLife=new AbortController();
    const signal=draftLife.signal;
    const button=draftButton=document.createElement('button');
    button.type='button';button.dataset.draft539='';button.onclick=browseDrafts;
    $('.ed-bar>div:first-child').append(button);showDraftCount(d);
    d.chain.then(()=>draftCall(d,'list')).then(rows=>{
      if(signal.aborted)return;
      d.count=rows.length;showDraftCount(d);
    }).catch(()=>{if(!signal.aborted)button.title='Could not read local drafts'});
    root.addEventListener('input',scheduleDraft,{signal});
    root.addEventListener('change',scheduleDraft,{signal});
    window.addEventListener('pagehide',storeDraft,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)storeDraft()},{signal});
  }
  function closeDrafts(){
    if(draftTimer&&draftButton)storeDraft();
    draftLife?.abort();draftDialog?.close();draftButton=null;
  }
  async function recoverDraft(doc,files,check){
    if(doc.version!==1||doc.mode!==mode||!doc.items.length)throw Error('This draft belongs to another editor.');
    const staged=[],loaded=new Map(),games=new Set();
    async function file(ref){
      if(!ref)return ref;
      if(ref.key){
        if(!loaded.has(ref.key))loaded.set(ref.key,ClipShelf.load(ref));
        try{return await loaded.get(ref.key)}catch{}
      }
      const original=files.find(f=>f.name===ref.name&&(!ref.size||f.size===ref.size));
      if(!original)throw Error('Choose the source file “'+ref.name+'”, then try Restore again.');
      return original;
    }
    try{
      for(const row of doc.items){
        check();
        if(row.gameId){
          const g=api.editorGame(row.gameId);
          if(!g||!g.players.some(p=>p.port===row.replayPort))
            throw Error('Add the original replay for “'+row.name+'” to your library, then try again.');
          if(!games.has(g.id)){loadingCards.add(g.id);await api.loadGame(g.id);games.add(g.id)}
        }
        const v=await file(row.video),a=await file(row.audio);
        const x=v?await loadVideo(v):{id:uid(),duration:api.editorGame(row.gameId)?.duration};
        staged.push(x);check();
        if(![x.duration,row.duration,row.from,row.to,row.offset,row.speed].every(Number.isFinite)||
           row.speed<=0||row.duration<=0||row.duration>x.duration+.05||row.from<0||row.from>row.to||
           row.to>=Math.round(row.duration*60))throw Error('This cut no longer fits its source. Reconnect the original file.');
        for(const key of draftFields)if(Object.hasOwn(row,key))x[key]=row[key];
        x.from=row.from/60;x.to=(row.to+1)/60;x.giAudio=a;
        if(!x.video&&x.battleView==='dolphin')x.battleView='dots';
        if(row.comboFX)x.comboFX=comboFXClean(row.comboFX);
        const state=giState(x);
        state.frame=clamp(row.frame??row.from,0,giTotal(x)-1);
        state.status=x.video?'ready':'new';
      }
      let track;
      if(doc.song){
        const f=await file(doc.song);
        if(mode==='montage')track=await comboDecodeSong(f);
        else{
          const buffer=await createAudio().decodeAudioData(await f.arrayBuffer());
          track={file:f,name:f.name,buffer,...await analyzeTrack(buffer)};
        }
        track.start=doc.songStart||0;
      }
      check();
      const options=defaults(mode);
      for(const [key,value] of Object.entries(doc.options||{})){
        if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key)||key==='constructor')continue;
        if(typeof value==='boolean'||Number.isFinite(value)||typeof value==='string'&&!/[<>"']/.test(value))options[key]=value;
      }
      if(mode==='montage'&&Array.isArray(doc.options?.markers))options.markers=doc.options.markers.filter(m=>Number.isFinite(m?.time)&&typeof m.label==='string');
      const old=project.items;
      project.opts[mode]=options;
      Object.assign(project,{items:staged,selected:staged[doc.selected]?.id||staged[0].id,track:track||null,
        only:!!doc.only,sequenceName:String(doc.sequenceName||''),height:doc.height===720?720:1080,
        quality:doc.quality==='live'&&ClipMP4.live?'live':ClipMP4.supportsFixed?'fixed':project.quality,
        music:doc.music??.55,game:doc.game??1,position:0,cursor:null});
      if(mode!=="montage")old.forEach(dispose);
      if(mode==='montage'){comboProjects.reset();comboRelease([{items:old},...comboPast.splice(0),...comboFuture.splice(0)])}
      $('[data-size]').value=String(project.height);
      rebuild();project.position=timeline.clips[index(chosen())].start;
    }catch(e){
      if(staged!==project.items)staged.forEach(dispose);
      throw e;
    }
  }
  async function browseDrafts(){
    if(!root||job||record||gi?.exporting||battleSession?.request)return api.toast('Finish the current action before opening drafts.');
    giStop();stop();storeDraft();
    const token=live,d=localDraft(),dialog=draftDialog=document.createElement('dialog');
    dialog.className='ds-dialog timeline539';dialog.setAttribute('aria-label','Local drafts');
    dialog.innerHTML='<div class="ds-head"><div class="ds-kicker">ON THIS PC</div><h2>Recover a draft</h2></div>'+
      '<div class="ds-main"><p>Edits save automatically for this editor. Sources stay where they are. If you opened your own media, choose the same files here before restoring.</p>'+
      '<input type="file" multiple accept="audio/*,video/*,.mkv,.mov,.wav,.mp4"><div data-draft-rows></div></div>'+
      '<div class="ds-actions"><span class="timeline539-note" role="status">Checking drafts…</span><button class="btn" data-return>Close</button></div>';
    const note=dialog.querySelector('[role=status]'),rows=dialog.querySelector('[data-draft-rows]');
    const check=()=>{if(!dialog.open||token!==live)throw Error('The editor changed. Reopen Drafts.')};
    dialog.onclose=()=>{if(draftDialog===dialog)draftDialog=null;dialog.remove()};
    dialog.querySelector('[data-return]').onclick=()=>dialog.close();
    document.body.append(dialog);dialog.showModal();
    try{
      await d.chain;check();
      const meta=await draftCall(d,'list');check();
      d.count=meta.length;showDraftCount(d);note.textContent=meta.length?'':'No saved drafts yet.';
      for(const entry of meta){
        const row=document.createElement('div');
        row.className='timeline539-row';
        row.innerHTML='<b>'+esc(new Date(entry.updated).toLocaleString())+(d.id===entry.id?' · This timeline':'')+'</b>'+
          '<span></span><button class="btn primary" data-restore-draft>Restore</button><button class="btn" data-discard-draft>Discard</button>';
        rows.append(row);
        const restore=row.querySelector('[data-restore-draft]'),discard=row.querySelector('[data-discard-draft]');
        discard.onclick=async()=>{
          if(!confirm('Discard this recovery copy? Your open timeline and original files will stay in place.'))return;
          try{
            await draftCall(d,'remove',entry.id);check();
            if(entry.id===d.id)d.saved=false;
            row.remove();d.count=Math.max(0,d.count-1);showDraftCount(d);note.textContent='Draft discarded.';
          }catch(e){note.textContent=e.message}
        };
        restore.disabled=true;
        try{
          const doc=await draftCall(d,'get',entry.id);check();
          const x=doc.items[doc.selected]||doc.items[0];
          row.querySelector('span').textContent=(x.clipName||x.name)+' · '+doc.items.length+(doc.items.length===1?' clip':' clips')+' · '+(doc.options.dual9?'16:9 + 9:16':doc.options.frameFormat);
          restore.disabled=false;
          restore.onclick=async()=>{
            if(job||record||draftSaving)return;
            if(project.items.length&&!confirm('Replace the open timeline with this draft? Your existing recovery copy will stay available.'))return;
            draftSaving=true;note.textContent='Reconnecting sources…';
            for(const b of rows.querySelectorAll('button'))b.disabled=true;
            await busy('Restoring draft…',async()=>{
              try{
                await recoverDraft(doc,Array.from(dialog.querySelector('input').files),check);
                // Save future changes separately from the original draft.
                draftsByMode.delete(mode);
                const fresh=localDraft();fresh.count=d.count;fresh.previous=draftData();
                dialog.close();api.toast('Draft restored.');
              }catch(e){note.textContent=e.message}
            });
            draftSaving=false;
            for(const b of rows.querySelectorAll('button'))b.disabled=false;
          };
        }catch(e){row.querySelector('span').textContent=e.message}
      }
    }catch(e){note.textContent=e.message}
  }
