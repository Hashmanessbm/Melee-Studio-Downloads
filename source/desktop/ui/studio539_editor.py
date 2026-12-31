"""Integrate card-level player choices, draft recovery and batch preflight."""
from pathlib import Path


def apply(html):
    ui = Path(__file__).parent

    def insert(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Expected one editor integration point for {old!r}, found {html.count(old)}")
        html = html.replace(old,new)

    insert("readIPM,get speedRevision()", "readIPM,finderIndex,get speedRevision()")
    insert("prefs.enabled?DesktopClips.highlights(pool)", "prefs.enabled?DesktopClips.finderIndex(pool).items")
    insert("examples=suggestions(items,filter.mine);", """const picks=finderIndex(games).suggestions;
      if(!picks.has(filter.mine))picks.set(filter.mine,suggestions(items,filter.mine));
      examples=picks.get(filter.mine);""")
    # Only a small subset of library games has saved video. Avoid forming
    # a string key for every opening when its game has no ready clips.
    insert("const readyIndex=new Map();","const readyIndex=new Map(),readyGames=new Set();")
    insert("    readyIndex.clear();","    readyIndex.clear();readyGames.clear();")
    insert("        readyIndex.set(r.autoKey,r);","        {readyIndex.set(r.autoKey,r);readyGames.add(replay)}")
    insert("  function readyCombo(h,range){\n    if(!h)return;", "  function readyCombo(h,range){\n    if(!h||!readyGames.has(h.game.id))return;")
    insert(" const row=h=>ClipShelf.readyCombo(h);",""" const readyCounts=new WeakMap();
 function readyCount(items){
   const prior=readyCounts.get(items);
   if(prior?.version===readyVersion)return prior.n;
   let n=0;
   for(const h of items)if(row(h))n++;
   readyCounts.set(items,{version:readyVersion,n});
   return n;
 }
 const row=h=>ClipShelf.readyCombo(h);""")
    insert("available=items.reduce((n,h)=>n+Number(!!row(h)),0)", "available=readyCount(items)")
    insert("""    const names=new Set();
    for(const h of items)for(const m of h.moves)if(m)names.add(m);""", """    const sharedIndex=finderIndex(games);
    const names=sharedIndex.moves??new Set();
    if(!sharedIndex.moves){
      for(const h of items)for(const m of h.moves)if(m)names.add(m);
      sharedIndex.moves=names;
    }""")
    insert("visibleKeys=new Set(results.map(h=>h.key));", "visibleKeys=null;")
    insert("const hidden=selected.size&&!filter.only?Array.from(selected).filter(k=>!visibleKeys.has(k)).length:0;",
           """if(selected.size&&!filter.only&&!visibleKeys)visibleKeys=new Set(results);
      const hidden=selected.size&&!filter.only?Array.from(selected).filter(k=>!visibleKeys.has(byKey.get(k))).length:0;""")
    # Perspective belongs to the cut. Retain the app-wide preference as a
    # default for new cuts only, including when switching between editor tabs.
    insert("  const gameOf = item => item?.gameId ? api.editorGame(item.gameId) : null;", """  const cardViews=new WeakMap();
  function gameOf(item){
    if(!item?.gameId)return null;
    const game=api.editorGame(item.gameId);
    if(!game)return null;
    const port=item.replayPort??=game.me.port;
    if(port===game.me.port)return game;
    const prior=cardViews.get(item);
    if(prior?.game===game&&prior.port===port)return prior.view;
    const i=game.players.findIndex(p=>p.port===port);
    if(i<0)return game;
    const view={...game,me:game.players[i],opp:game.players[1-i],win:game.winner<0?null:game.winner===i};
    cardViews.set(item,{game,port,view});
    return view;
  }""")
    insert("    if(game)api.selectEditorPlayer(game.id);", "")
    insert("api.info(game.id,replayTime)", "api.info(game.id,replayTime,game)")
    insert("api.info(game.id,game.duration-1/60)", "api.info(game.id,game.duration-1/60,game)")
    insert("api.info(game.id,0)||api.info(game.id,Math.min(2,game.duration/2))", "api.info(game.id,0,game)||api.info(game.id,Math.min(2,game.duration/2),game)")
    insert("const info=api.info(g.id,t);","const info=api.info(g.id,t,g);")
    insert("if(x.gameId)api.selectEditorPlayer(x.gameId,doc.cuts[i].edit.port);", "if(x.gameId)x.replayPort=doc.cuts[i].edit.port;")
    insert("async function link(id,target=chosen(),frame=null)", "async function link(id,target=chosen(),frame=null,range=null)")
    insert("await link(focus.id,gi?null:target,focus.frame)", "await link(focus.id,gi?null:target,focus.frame,focus.range)")
    insert("""      let item=project.items.find(x=>!x.finderKey&&(!x.video||x.giGenerated)&&x.gameId===id);""",
           """      const port=range?.port??game.me.port;
      const start=range?range.startFrame+123:Math.max(0,Math.round((cue-5)*60));
      const end=range?range.endFrame+123:Math.round(Math.min(game.duration,cue+3)*60)-1;
      // A Full Match jump to another moment must preserve earlier edits.
      let item=project.items.find(x=>!x.finderKey&&(!x.video||x.giGenerated)&&x.gameId===id&&
        gameOf(x).me.port===port&&((cue==null&&!range)||
          (!x.video&&!x.typedName&&!x.savedClip&&!x.clipName&&x.speed===1&&x.mark===cue&&
           Math.round(x.from*60)===start&&Math.round(x.to*60)-1===end)));""")
    insert("item={id:uid(),name:game.name,duration:game.duration,from:0,to:game.duration,offset:0,gameId:id,speed:1,mark:null};",
           "item={id:uid(),name:game.name,duration:game.duration,from:0,to:game.duration,offset:0,gameId:id,replayPort:port,speed:1,mark:null};")
    insert("      target.gameId=id;", "      target.gameId=id;target.replayPort??=game.me.port;")
    insert("return editAt(item,source,()=>api.selectEditorPlayer(item.gameId,t.value));", """return editAt(item,source,()=>{
        item.replayPort=+t.value;
        item.savedClip=null;
        const state=giState(item);
        state.active=-1;state.windows=ClipShelf.matches(item,gameOf(item));state.sync9=null;
      });""")
    insert("api.selectEditorPlayer(game.id,game.me.port);","matching.replayPort=game.me.port;")
    insert("gameId:item.gameId,offset:item.offset,clipName:item.clipName", "gameId:item.gameId,replayPort:item.replayPort,offset:item.offset,clipName:item.clipName")
    insert("x.offset=0;x.gameId='';x.clipName='';", "x.offset=0;x.gameId='';delete x.replayPort;x.clipName='';")
    insert("if(entry.port!=null)api.selectEditorPlayer(entry.id,entry.port);", "item.replayPort=entry.port??api.editorGame(entry.id)?.me.port;")
    insert("x.gameId===id&&x.finderKey===key&&", "x.gameId===id&&x.finderKey===key&&gameOf(x)?.me.port===(range.port??game.me.port)&&")
    insert("item={id:uid(),gameId:id,finderKey:key,", "item={id:uid(),gameId:id,replayPort:range.port??game.me.port,finderKey:key,")
    insert("Object.assign(x,{name:row.name,gameId:id,from:", "Object.assign(x,{name:row.name,gameId:id,replayPort:row.port,from:")
    insert("y.savedClip?.id===row.id&&!y.typedName&&", "y.savedClip?.id===row.id&&!y.typedName&&(!id||gameOf(y)?.me.port===row.port)&&")
    insert("return {item:{...snapshot,battleView:battleKind(item),needsVideo:!!video},title};", "return {item:{...snapshot,replayPort:gameOf(item)?.me.port,battleView:battleKind(item),needsVideo:!!video},title};")
    insert("const game=view.editorGame(entry.id),source=entry.prepared;", "const game=view.editorGame(entry.id,entry.port),source=entry.prepared;")
    insert("name:entry.file.name,file:entry.file,gameId:entry.id,", "name:entry.file.name,file:entry.file,gameId:entry.id,replayPort:entry.port,")
    # Keep staged sources alive across the complete project/draft read. A
    # large project can exceed the ordinary preview cache before it mounts.
    insert("  function rebuild() {", """  const loadingCards=new Set(),recordedCards=new Set();
  function rebuild() {""")
    insert("for(const id of games.keys()){await api.loadGame(id);check()}", "for(const id of games.keys()){loadingCards.add(id);await api.loadGame(id);check()}")
    insert("      if(job===token) job=null;", "      loadingCards.clear();if(job===token) job=null;")
    insert("        await api.loadGame(entry.id);", "        recordedCards.add(entry.id);await api.loadGame(entry.id);")
    insert("}catch(e){clips.forEach(dispose);throw e}", "}catch(e){clips.forEach(dispose);throw e}finally{recordedCards.clear()}")
    insert("return {mount,unmount,addFiles,importCaptured,", "return {usesReplay:id=>!!root&&(loadingCards.has(id)||recordedCards.has(id)||project.items.some(x=>x.gameId===id)),mount,unmount,addFiles,importCaptured,")
    # Drafts are local metadata. Never copy media, launch a render or change
    # replay retention simply because someone edited a timeline.
    insert("fetch('/api/'+route,{method:'POST',headers:", "fetch('/api/'+route,{method:'POST',keepalive:route.startsWith('vault/drafts?')&&typeof body==='string'&&body.length<15000,headers:")
    insert("return {useLook,openClip,asset,rememberAsset:", "return {useLook,openClip,asset,reference:file=>assets.get(file),rememberAsset:")
    insert("project.track={name:f.name,buffer,start:0,", "project.track={name:f.name,file:f,buffer,start:0,")
    insert("  function mount(el,id,a) {", (ui/"studio539_drafts.js").read_text()+"\n  function mount(el,id,a) {")
    insert("    ui();\n    root.addEventListener('click',click);", "    ui();\n    mountDrafts();\n    root.addEventListener('click',click);")
    insert("  function unmount() {\n    const current=gi?.item", "  function unmount() {\n    closeDrafts();\n    const current=gi?.item")
    insert("  function refresh(repaint=true) {\n    rebuild();","  function refresh(repaint=true) {\n    scheduleDraft();\n    rebuild();")
    insert("    syncNames();\n    rebuild();giUpdate();", "    syncNames();scheduleDraft();\n    rebuild();giUpdate();")
    # The review belongs to batch actions only. Single and paired MP4
    # exports from a single cut keep their one-click behavior.
    insert("  function queueExport(cuts,separate,share,realtime=false){", (ui/"studio539_review.js").read_text()+"\n  function queueExport(cuts,separate,share,realtime=false){")
    insert("    return scheduleExport(name,cuts.length,separate,snapshot);","""    if(cuts.length>1)return reviewCuts(snapshot).then(ok=>ok?scheduleExport(name,cuts.length,separate,snapshot):0);
    return scheduleExport(name,cuts.length,separate,snapshot);""")
    insert("""r.endFrame+'<input type="text" placeholder="Clip name (optional)" """, """r.endFrame+'<small class="batch539-note" data-batch-info></small><input type="text" placeholder="Clip name (optional)" """)
    insert("       const manual=intoCombo();", """       const manual=intoCombo();
       const aspect=manual?'Project settings':f('dual9')?.checked&&f('action').value!=='edit'?'16:9 + 9:16':f('frameFormat').value;
       for(const [i,el] of Array.from(dlg.querySelectorAll('[data-batch-info]')).entries()){
         const r=ranges[i],g=api.editorGame(r.id),p=g?.players.find(x=>x.port===r.port);
         const reuse=r.prepared;
         const audio=reuse?(reuse.audio?'Game audio':reuse.generated?'No game audio':'Source audio'):'Capture game audio';
         el.textContent=['P'+r.port+' '+(p?.tag||p?.code||p?.character||''),aspect,audio,
           reuse?'Reuse prepared video':'Dolphin capture'].join(' · ');
       }""")
    insert("</head>", "<style>"+(ui/"studio539_editor.css").read_text()+"</style></head>")
    return html
