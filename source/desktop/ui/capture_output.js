  // A finder capture can finish while a different project is visible.
  // Stage the saved cuts directly, without navigating away or mutating it.
  async function captureOutput(batch,settings,view,exportVideo){
    const list=[];
    for(const entry of batch){
      const game=view.editorGame(entry.id),source=entry.prepared;
      const duration=(source?.autoFrames||entry.endFrame-entry.startFrame+1)/60;
      const item={id:uid(),name:entry.file.name,file:entry.file,gameId:entry.id,
        offset:source?source.offset:(entry.startFrame+123)/60,duration,needsVideo:true,
        from:source?source.from/60:0,to:source?(source.to+1)/60:duration,
        speed:1,mark:null,battleView:'dolphin',dolphinSegment:true,clipName:entry.clipName||''};
      const range=cutFrames(item);
      const title=ClipShelf.clean(entry.clipName)||ClipShelf.suggested(game,item.name,range.from,range.to);
      await ClipShelf.save({item,game,...range,view:'dolphin',name:title,app:cutTitles[settings.mode]||'Combo finder'});
      list.push({item,title});
    }
    if(!exportVideo)return;
    const {height,layout,controllerStyle,theme,sticks,trails,breakdown}=settings;
    const separate=settings.action==='each';
    const options={...defaults('ghost'),hud:layout!=='none',inputLayout:layout==='none'?'classic':layout,
      controllerStyle:controllerStyle||'pastel',themeId:theme,padSticks:sticks,
      ghost:layout!=='none'&&trails,anatomy:breakdown,vertical:settings.mode==='vertical'};
    if(!separate&&list.length>1)list[0].title=settings.sequenceName||'Highlights - '+list.length+' clips';
    const h=+height,w=Math.round(h*16/9);
    const snap={list,separate,view,mode:settings.mode,share:false,theme:Themes.get(theme)||Themes.active(),
      options,width:options.vertical?h:w,height:options.vertical?w:h,track:null,music:0,game:1,store:saveBlob};
    scheduleExport(list[0].title,list.length,separate,snap);
  }
