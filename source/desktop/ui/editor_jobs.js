  // Each export owns a frozen timeline. Keep file references, not live
  // video elements, and allocate players and canvases only at queue head.
  let workerJob=null;
  function queueExport(cuts,separate,share){
    const list=cuts.map(({item,title})=>{
      const {video,audioNode,otherTake,url,...snapshot}=item;
      if(video&&mode==='ghost')snapshot.exportDimensions=sourceDimensions(video);
      return {item:{...snapshot,battleView:battleKind(item),needsVideo:!!video},title};
    });
    const name=list[0].title||fileBase();
    const view=api.exportView(list.map(c=>c.item.gameId).filter(Boolean));
    const snapshot={list,separate,share,mode,view,theme:currentTheme?{...currentTheme}:currentTheme,
      options:{...opts()},width:ctx.canvas.width,height:ctx.canvas.height,
      track:project.track?{...project.track}:null,music:project.music,game:project.game,
      store:saveBlob};
    return scheduleExport(name,cuts.length,separate,snapshot);
  }
  async function renderSnapshot(state){
    workerJob=state;
    const snap=state.snapshot;
    mode=snap.mode;api=snap.view;
    const items=snap.list.map(c=>c.item),media=new Map();
    Object.assign(project,{items,track:snap.track,music:snap.music,game:snap.game,selected:items[0].id});
    project.opts[mode]=snap.options;
    const canvas=document.createElement('canvas');
    canvas.width=snap.width;canvas.height=snap.height;
    ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Could not allocate the export canvas.');
    const releaseRigs=items.some(item=>item.battleView==='silhouette')?window.Solid.retain():null;
    try{
      // Separate cuts from different files need only the players currently
      // rendering. Keep the shared player for repeated trims of one source.
      const firstFile=items.find(item=>item.needsVideo)?.file;
      const perCut=snap.separate&&!snap.realtime&&!snap.share&&
        items.some(item=>item.needsVideo&&item.file!==firstFile);
      for(const item of items){
        state.check();
        if(item.needsVideo&&!perCut){
          if(!media.has(item.file))media.set(item.file,await loadVideo(item.file));
          item.video=media.get(item.file).video;
        }
      }
      state.check();
      // Batched saved clips may refer to other games than the current preview.
      for(const item of items){
        if(item.battleView!=='silhouette')continue;
        const game=gameOf(item);
        if(game&&!window.Solid.ready(game)){
          try{await window.Solid.prepare(game)}
          catch{item.battleView='dots';state.warning='Some ISO silhouettes were unavailable. Those clips use dots.'}
        }
        state.check();
      }
      await api.ready();
      rebuild();currentTheme=snap.theme;state.check();
      if(snap.share){
        for(const {item,title} of snap.list){
          state.check();
          if(!item.file&&!api.getReplayFile(item.gameId))continue;
          try{await rememberCut(item,cutFrames(item),null,items.length===1?title:baseTitle(item))}
          catch(e){state.warning='Could not save a cut to Shared clips. '+e.message}
        }
      }
      state.check();
      if(snap.separate)return await renderCuts(snap.list);
      return Number(!!await fixedRender(items,snap.list[0].title,false));
    }finally{
      releaseRigs?.();
      for(const copy of media.values())dispose(copy);
      canvas.width=canvas.height=1;
    }
  }
