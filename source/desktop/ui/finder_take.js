  // Replay frames start at -123. The editor uses local seconds, with an
  // exclusive out point. Do frame arithmetic before converting to seconds.
  function giReplayRange(x,game){
    const startFrame=Math.max(-123,Math.round((x.from+x.offset)*60)-123);
    const endFrame=Math.min(Math.round(game.duration*60),Math.round((x.to+x.offset)*60))-124;
    return {id:game.id,startFrame,endFrame,port:game.me.port,name:x.clipName||''};
  }
  function giFinderCut(x,game){
    if(!x.finderKey||x.video)return null;
    const range=giReplayRange(x,game);
    return {...range,first:Math.max(-123,range.startFrame-120),
      last:Math.min(Math.round(game.duration*60)-124,range.endFrame+120)};
  }
  function giApplySelection(x,range){
    const offset=x.finderKey?Math.round(x.offset*60):0;
    const n=giTotal(x);
    x.from=clamp(range.startFrame+123-offset,0,n-1)/60;
    x.to=clamp(range.endFrame+124-offset,Math.round(x.from*60)+1,n)/60;
  }
  async function giFinderItem(focus){
    const {id,range}=focus;
    const game=api.editorGame(id);
    if(!game)return;
    await api.loadGame(id);
    const key=[range.port??game.me.port,range.startFrame,range.endFrame].join(':');
    // A second visit must not overwrite a name or trim edited in Ghost.
    let item=!range.resync&&project.items.find(x=>x.gameId===id&&x.finderKey===key&&
      (x.clipName||'')===(range.name||'')&&
      Math.round((x.from+x.offset)*60)===range.startFrame+123&&
      Math.round((x.to+x.offset)*60)===range.endFrame+124&&
      (!x.video||(x.offset===x.finderOffset&&range.startFrame+123>=Math.round(x.offset*60)&&
        range.endFrame+123<Math.round(x.offset*60)+giTotal(x))));
    if(!item){
      item={id:uid(),gameId:id,finderKey:key,name:game.name+' · F'+range.startFrame+'–'+range.endFrame,
        duration:game.duration,offset:0,from:0,to:game.duration,speed:1};
      if(range.resync&&Number.isFinite(range.speed)&&range.speed>0)item.speed=range.speed;
      project.items.push(item);
    }
    project.selected=item.id;
    item.mark=(range.startFrame+123)/60-item.offset;
    item.battleView=focus.battleView||(item.video?'dolphin':undefined);
    if(!item.video)giState(item).status='new';
    return item;
  }
  function giInstallCut(x,s,cut,n){
    const shift=cut.first+123;
    x.offset=x.finderOffset=shift/60;
    x.duration=n/60;
    x.dolphinSegment=true;
    giApplySelection(x,cut);
    if(x.mark!=null)x.mark=clamp(x.mark-x.offset,0,(n-1)/60);
    s.frame=clamp(s.frame-shift,0,n-1);
    // Shared clips are indexed by media and offset. syncCuts repopulates
    // these from the new source on refresh.
    s.active=-1;s.windows=[];s.sync9=null;
    x.savedClip=null;
  }
