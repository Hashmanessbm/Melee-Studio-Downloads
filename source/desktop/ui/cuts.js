  // Clip names are drafts on the source item. The sequence has a separate
  // filename, so a montage title never overwrites the names of its cuts.
  const cutTitles={clipper:'Melee Clipper',ghost:'Ghost Inputs',anatomy:'Combo Anatomy',cinema:'Combo Cinema',rhythm:'Rhythm Arcade',vertical:'Vertical Arcade',montage:'Montage Factory',broadcast:'Retro Broadcast'};
  const cutFrames=x=>({from:Math.max(0,Math.round(x.from*60)),to:Math.max(Math.round(x.from*60),Math.round(x.to*60)-1)});
  const wholeSequence=()=>!gi&&project.items.length>1&&(!project.only||project.quality!=='fixed');
  const baseTitle=(x,w=cutFrames(x))=>ClipShelf.clean(x.clipName)||ClipShelf.suggested(gameOf(x),x.name,w.from,w.to);
  const shelfWarning=e=>{
    if(!root)return;
    const warning=$('.sh-warning');
    if(warning){warning.hidden=false;warning.textContent='Could not save to Shared clips. '+(e.message||e)}
  };
  function syncNames(){
    const x=chosen(),field=$('[data-clip-name]');
    if(!field)return;
    const combined=wholeSequence(),value=combined?project.sequenceName:x?.clipName;
    field.disabled=!x||!!job||!!record||!!gi?.exporting;
    const label=combined?'Sequence name':'Clip name';
    field.setAttribute('aria-label',label);field.placeholder=label+' (optional)';
    field.title=combined?'One name for the finished MP4. Individual cuts keep their names.':'Leave blank for an automatic name';
    if(field.value!==(value||''))field.value=value||'';
    const local=$('[data-cut-name]');
    if(local){local.closest('label').hidden=!combined;local.value=x?.clipName||''}
    const extra=$('[data-ed=save-cut]');
    if(extra)extra.disabled=!x||!!job||!!record;
    const addNew=$('[data-gt=new]');
    if(addNew)addNew.hidden=!(gi?.state?.active>=0);
  }
  function setupNames(){
    const field=$('[data-clip-name]');
    field.oninput=()=>{
      if(wholeSequence())project.sequenceName=field.value;
      else if(chosen()){chosen().clipName=field.value;chosen().typedName=true}
    };
    field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('[data-ed=export]').click()}};
    root.addEventListener('input',e=>{
      if(e.target.hasAttribute('data-cut-name')&&chosen()){chosen().clipName=e.target.value;chosen().typedName=true}
    });
    window.addEventListener('clips-changed',shelfChange,{signal:battleSession.life.signal});
  }
  function shelfChange(){
    if(!root)return;
    ClipShelf.recent($('[data-sh-latest]'));
    for(const x of project.items){
      if(!x.savedClip)continue;
      const before=x.savedClip,after=ClipShelf.rows.find(e=>e.id===before.id);
      if(!after){x.savedClip=null;continue}
      if(before.revision===after.revision)continue;
      // A rename can follow the item. Never change an open trim or typed name
      // when another editor has revised the source in the meantime.
      if(!x.typedName&&x.clipName===before.name&&before.from===after.from&&before.to===after.to){
        x.clipName=after.name;x.savedClip=after;
        if(x.fromShelf)x.name=after.name;
      }
    }
    syncCuts();syncNames();
  }
  function syncCuts(){
    if(!gi?.item)return;
    const x=gi.item,s=gi.state,activeId=s.windows[s.active]?.id;
    const selected=activeId&&s.windows[s.active];
    const next=ClipShelf.matches(x,gameOf(x));
    s.windows=next;
    s.active=activeId?next.findIndex(r=>r.id===activeId):-1;
    if(s.active>=0&&selected.revision!==next[s.active].revision){
      // Preserve a pending edit for revision checking on Update.
      if(x.typedName||selected.from!==cutFrames(x).from||selected.to!==cutFrames(x).to){
        s.windows[s.active]=selected;
      }else if(selected.from!==next[s.active].from||selected.to!==next[s.active].to)s.active=-1;
    }
    giUpdate();
  }
  function chooseCut(i){
    if(!gi?.item)return;
    const s=gi.state,x=gi.item,w=s.windows[i];
    if(!w){s.active=-1;x.clipName='';x.savedClip=null;x.typedName=false;giUpdate();syncNames();return}
    giSetRange(w.from,w.to);s.active=i;
    x.clipName=w.name;x.savedClip=w;x.typedName=false;
    syncNames();giSeek(w.from);
  }
  async function deleteCut(i){
    const w=gi?.state?.windows[i];
    if(!w)return;
    try{if(await ClipShelf.remove(w))api.toast('Removed from Shared clips.')}
    catch(err){showError(err);ClipShelf.refresh()}
  }
  async function rememberCut(x,range=cutFrames(x),previous=null,title=baseTitle(x,range),app=cutTitles[mode]){
    const game=gameOf(x);
    const row=await ClipShelf.save({item:x,game,from:range.from,to:range.to,view:battleKind(x),name:title,app,previous});
    if(root&&chosen()===x&&$('.sh-warning'))$('.sh-warning').hidden=true;
    return row;
  }
  function rememberTitle(x,row){
    x.savedClip=row;x.typedName=false;x.clipName=row.name;
    if(x.fromShelf)x.name=row.name;
  }
  async function saveCut(){
    const x=chosen();
    if(!x||record||job||gi&&(!giReady()||gi.exporting))return;
    const g=gi,s=g?.state,prior=s?.windows[s.active],range=cutFrames(x);
    const title=baseTitle(x,range);
    await busy('Saving to Shared clips…',async()=>{
      if(g)giUpdate();
      try{
        const row=await rememberCut(x,range,prior,title);
        if(s)s.active=-1;
        rememberTitle(x,row);
        if(g===gi&&x===chosen()){syncCuts();syncNames()}
        api.toast((prior?'Updated “':'Saved “')+row.name+'” in Shared clips.');
      }catch(e){shelfWarning(e);await ClipShelf.refresh();throw e}
    });
  }
  // A single click always begins the export. A database/disk error is
  // reported separately so the requested MP4 can still be produced.
  async function saveForExport(x,w,title){
    if(!x.file&&!api.getReplayFile(x.gameId))return;
    try{
      const old=x.savedClip;
      const row=await rememberCut(x,w,null,title);
      if(chosen()===x&&!wholeSequence()){
        rememberTitle(x,row);
        if(gi?.state&&old?.id!==row.id)gi.state.active=-1;
      }
    }catch(e){shelfWarning(e)}
  }
  async function exportTimeline(){
    if(!chosen()||record||job)return;
    stop();
    const items=wholeSequence()?project.items.slice():[chosen()];
    const title=wholeSequence()?(ClipShelf.clean(project.sequenceName)||fileBase()+' - '+items.length+' clips'):baseTitle(items[0]);
    const token=live;
    // Live capture is also routed through the same filename path.
    if(project.quality==='fixed')return fixedRender(null,title,true);
    await busy('Saving cuts…',async()=>{
      for(const x of items)await saveForExport(x,cutFrames(x),baseTitle(x));
    });
    if(root&&token===live)return play(true,title);
  }
  async function openShared(row){
    const token=live;
    let opened=false;
    while(job)await job;
    if(!root||token!==live||record||gi?.exporting)throw Error('Finish the current action before opening a clip.');
    giCancel();
    await busy('Opening “'+row.name+'”…',async()=>{
      const check=()=>{if(!root||token!==live)throw Error('The editor changed. Reopen the saved clip.')};
      let id='';
      if(row.replay){
        const file=await ClipShelf.load(row.replay);check();
        const report={links:[]};
        [id]=await api.importFiles([file],report);
        if(!id)throw Error(report.firstError||'The saved replay could not be opened.');
        check();api.selectEditorPlayer(id,row.port);await api.loadGame(id);
      }
      const game=id&&api.editorGame(id);
      if(row.autoKey&&(row.replay?.key!=='replay-'+id||game?.me?.port!==row.port))
        throw Error('This clip’s replay or player is unavailable.');
      const [file,sound]=await Promise.all([ClipShelf.load(row.video),ClipShelf.load(row.audio)]);
      check();
      const x=file?await loadVideo(file):{id:uid(),duration:game.duration,mark:null};
      try{
        check();
        if(row.autoKey&&row.autoFrames>0&&x.video)x.duration=Math.min(x.duration,row.autoFrames/60);
        if(row.from<0||row.from>row.to||row.to>=Math.round(x.duration*60))throw Error('The saved trim lies outside its source. Check the original file.');
        Object.assign(x,{name:row.name,gameId:id,from:row.from/60,to:(row.to+1)/60,
          speed:row.speed,offset:row.offset,battleView:row.view,battleCamera:row.camera,
          giGenerated:!!row.generated,dolphinSegment:!!row.segment,giAudio:sound||(row.generated?null:undefined),fromShelf:true});
        rememberTitle(x,row);
        const s=giState(x);
        s.windows=ClipShelf.matches(x,game);s.active=s.windows.findIndex(r=>r.id===row.id);
        s.frame=row.from;s.status=x.video?'ready':'new';
        // Keep earlier cuts on the timeline, including other cuts of this match.
        // Reopening the same saved selection just activates its existing item.
        const old=project.items.find(y=>y.fromShelf&&y.savedClip?.id===row.id&&!y.typedName&&
          cutFrames(y).from===row.from&&cutFrames(y).to===row.to&&y.speed===row.speed&&y.offset===row.offset);
        if(old){project.items.splice(index(old),1,x);dispose(old)}else project.items.push(x);
        project.selected=x.id;project.only=project.items.length>1&&mode!=='montage';
        rebuild();project.position=timeline.clips[index(x)].start;
        opened=true;
        api.toast('Opened “'+row.name+'” · '+(row.to-row.from+1)+' frames');
      }catch(e){if(index(x)<0)dispose(x);throw e}
    });
    return opened;
  }
  function clipperTools(){
    return '<section class="ed-block sh-quick"><div class="sh-line"><h3>Shared clips</h3><button type="button" data-shelf>View all '+ic('arrow',13)+'</button></div><div data-sh-latest></div></section>';
  }
  function cutSummary(){
    const x=gi?.item;
    if(!x)return;
    const target=$('[data-cut-summary]');
    if(!target)return;
    const {from,to}=cutFrames(x);
    const values=[from,to,to-from+1];
    target.querySelectorAll('b').forEach((b,i)=>{if(b.textContent!==String(values[i]))b.textContent=values[i]});
  }
  function catalogReady(){if(root&&!record&&!job&&!active&&!gi?.motion)settings()}
  function pauseForShelf(){if(!record)stop()}
