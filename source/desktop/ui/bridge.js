  function desktopRange(item,key){
    const game=gameOf(item);
    if(!game)return;
    const startFrame=Math.max(-123,Math.round((item.from+item.offset)*60)-123);
    const endFrame=Math.min(Math.round(game.duration*60),Math.round((item.to+item.offset)*60))-124;
    if(endFrame<startFrame)return api.toast('The trim is outside the linked replay.');
    const range={id:game.id,startFrame,endFrame,port:game.me.port,name:item.clipName};
    if(key==='ds-play')return Desktop.play(range);
    return Desktop.capture([range],mode,item.video?'':item.id);
  }
  async function importCaptured(batch,settings){
    const token=live;
    while(job)await job;
    if(!root||record||live!==token)throw Error('Reopen the editor to add the recorded sources.');
    stop();
    const clips=[];
    try{
      for(const entry of batch){
        await api.loadGame(entry.id);
        const item=await loadVideo(entry.file);
        clips.push(item);
        item.gameId=entry.id;item.dolphinSegment=true;item.battleView='dolphin';
        item.offset=(entry.startFrame+123)/60;item.clipName=entry.clipName||'';
        item.duration=item.to=(entry.endFrame-entry.startFrame+1)/60;
        if(entry.prepared){
          const saved=entry.prepared;
          item.offset=saved.offset;item.duration=saved.autoFrames/60;
          item.from=saved.from/60;item.to=(saved.to+1)/60;item.fromShelf=true;
          const state=giState(item);state.frame=saved.from;state.status='ready';
        }
        if(entry.port!=null)api.selectEditorPlayer(entry.id,entry.port);
        if(token!==live)throw Error('The editor changed. Your recordings are in Sources.');
      }
    }catch(e){clips.forEach(dispose);throw e}
    const original=byId(settings.placeholder);
    if(original&&!original.video&&clips.length===1&&original.gameId===clips[0].gameId){
      const item=clips[0];
      if(original.mark!=null)item.mark=clamp(original.mark-item.offset,0,item.duration);
      project.items.splice(index(original),1,item);
    }else project.items.push(...clips);
    project.selected=clips[0].id;
    project.height=+settings.height;
    project.quality=ClipMP4.supportsFixed?'fixed':project.quality;
    const o=opts();
    o.controllerStyle=settings.controllerStyle||'pastel';o.inputLayout=settings.layout==='none'?'classic':settings.layout;
    o.hud=settings.layout!=='none';o.padSticks=settings.sticks;
    o.ghost=o.hud&&settings.trails;o.themeId=settings.theme;
    o.anatomy=settings.breakdown;
    if(settings.action!=='edit'){
      Object.assign(o,{cinema:false,sfx:false,snap:'off',transition:'cut',broadcast:'off',rhythm:false,vertical:settings.mode==='vertical'});
    }
    project.only=project.items.length!==1&&clips.length===1;
    rebuild();project.position=timeline.clips[index(clips[0])].start;
    refresh();
    for(const item of clips){
      try{const row=await rememberCut(item);rememberTitle(item,row)}
      catch(e){shelfWarning(e)}
    }
    refresh();
    if(settings.action==='edit')return;
    if(!ClipMP4.supportsFixed)throw Error('Clips are ready. This browser does not support frame-by-frame encoding. Use Export MP4 in the editor.');
    for(const group of settings.action==='each'?clips.map(c=>[c]):[clips]){
      const title=group.length===1?baseTitle(group[0]):settings.sequenceName||'Highlights - '+group.length+' clips';
      if(!await fixedRender(group,title))throw Error('The export folder was unavailable. Check browser downloads for a backup, then export the remaining clips in the editor.');
    }
  }
