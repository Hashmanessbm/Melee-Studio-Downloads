patch('<script id="desktop-bridge">', '<style>'+source('jobs.css')+'</style>'+script('jobs')+'<script id="desktop-bridge">')
patch('side();refresh();Desktop.connect(api);', 'side();refresh();StudioJobs.notice=toast;StudioJobs.connect();Desktop.connect(api);')
patch("||Desktop.working||api.importing","||Desktop.working||StudioJobs.has('export')||StudioJobs.has('report')||api.importing")
patch("  function giCancel(){","  function giCancel(reason){")
patch("gi.abort.abort();gi.abort=null;", "gi.abort.abort(reason);gi.abort=null;")
patch("if(k==='cancel'){giCancel();","if(k==='cancel'){giCancel('cancel');")
patch("cover.querySelector('button').onclick=()=>abort.abort();","cover.querySelector('button').onclick=()=>abort.abort('cancel');")
patch("g.abort=null;s.status=e.needsSetup?'setup':'error';s.message=e.message;", "g.abort=null;s.status=e.needsSetup?'setup':e.name==='AbortError'?'stopped':'error';s.message=e.message;")
# Isolate offline output from the shared, mutable foreground timeline.
patch('<script id="arcade-editor">\n(() => {', '<script id="arcade-editor">\n(() => {\n'+source('export_queue.js')+'\n function makeEditor(){')
patch("  window.Editor={mount,unmount,addFiles,importCaptured,openShared,pauseForShelf,catalogReady};",source('editor_jobs.js')+"""
  return {mount,unmount,addFiles,importCaptured,openShared,pauseForShelf,catalogReady,renderSnapshot};
 }
 window.Editor=makeEditor();""")
patch('function selectEditorPlayer(id,port){',source('export_view.js')+'\nfunction selectEditorPlayer(id,port){')
patch('const api={get group()', 'const api={exportView,get group()')
patch("    // One batch owns the modal.","    // One batch owns the progress entry.")
patch("  async function renderCuts(cuts){","""  async function renderCuts(cuts){
    if(!workerJob)return queueExport(cuts,true,false);""")
patch("    const dialog=$('.ed-dialog'),rec=record={offline:true,canceled:false};","    const rec=record={offline:true,canceled:false};")
patch("const check=()=>{if(rec!==record||rec.canceled||live!==token)", "const check=()=>{workerJob.check();if(rec!==record||rec.canceled||live!==token)")
splice("      dialog.querySelector('progress').value=(completed+",'    async function run(cut,i){',"""      workerJob.task.update(completed+' of '+cuts.length+' saved · '+(progresses.length>1?'Rendering two clips':'Rendering clip '+(completed+1)),(completed+progresses.reduce((a,b)=>a+b,0))/cuts.length);
    }
""")
splice("      dialog.querySelector('p').textContent='H.264 · 60 fps · Saving", "      while(completed<cuts.length){","")
patch("    if((record&&!batch) || active || job || !chosen())return;", """    if((record&&!batch) || active || job || !chosen())return;
    if(!workerJob){
      const items=requested||(wholeSequence()?project.items:[chosen()]);
      return queueExport(items.map(item=>({item,title:exportName||baseTitle(item)})),false,share);
    }""")
patch("    const dialog=$('.ed-dialog');\n    const only=", "    const only=")
patch("const check=()=>{if(rec.canceled || token!==live || rec!==record)", "const check=()=>{workerJob.check();if(rec.canceled || token!==live || rec!==record)")
splice("      if(!batch){\n      dialog.querySelector('h3').textContent='Preparing MP4';","      const audioNeeded=", "      check();\n")
splice("          if(only){\n            dialog.querySelector('progress')", "        }\n      });\n      let blob;", """          const count=workerJob.snapshot.separate?workerJob.snapshot.list.length:1;
          workerJob.task.update((exportName||fileBase())+' · '+n+' / '+total+' frames',.99*(workerJob.saved+n/total)/count);
""")
patch("dialog.querySelector('h3').textContent='Retrying with software video encoding';","workerJob.task.update('Retrying with software video encoding',0);")
for spaces in ['        ','        ']:
    old="record=null;dialog.close();syncNames();\n        if(token===live)scrub(project.position);"
    assert old in html
    html=html.replace(old,"record=null;",1)
patch("  async function saveBlob(blob,name){", """  async function saveBlob(blob,name){
    if(workerJob){
      workerJob.check();
      const saved=await workerJob.snapshot.store(blob,name);
      if(!saved)throw Error('Could not write to the export folder. Check browser downloads.');
      workerJob.filename=typeof saved==='string'?saved:name;workerJob.saved++;
      return true;
    }""")
patch("download.saved=true;receipt();return true","download.saved=true;receipt();return result.name||true")
patch("if(requested)throw e; if(!rec.canceled", "if(workerJob||requested)throw e; if(!rec.canceled")
patch("if(missing.length && !window.confirm(", "if(missing.length&&workerJob)workerJob.warning='No decodable game audio for '+missing.join(', ')+'.';\n    if(missing.length && !workerJob && !window.confirm(")
patch("    finally{g.exporting=false;if(g===gi){giUpdate();syncNames();giSeek(s.frame)}}","    finally{g.exporting=false;if(g===gi){giUpdate();syncNames();if(x===chosen()&&!gi.motion)giSeek(s.frame)}}")
patch(" window.Desktop={profiles:body", " window.Desktop={pausedMatch,retryMatch,profiles:body")
patch('  return {mount,unmount,addFiles,importCaptured,openShared,pauseForShelf,catalogReady,renderSnapshot};',source('capture_output.js')+"""
  return {mount,unmount,addFiles,importCaptured,openShared,pauseForShelf,catalogReady,renderSnapshot,captureOutput};""")
patch("    return busy('Opening media…',async()=>{", """    const startingTool=live;
    return busy('Opening media…',async()=>{""")
patch("        api.selectEditorPlayer(first.gameId);","        if(startingTool===live&&root)api.selectEditorPlayer(first.gameId);")
# The optional MediaRecorder path runs in an isolated editor too. It
# follows a real-time audio clock and still needs the app window visible.
patch("function queueExport(cuts,separate,share){","function queueExport(cuts,separate,share,realtime=false){")
patch("const snapshot={list,separate,share,mode,view,", "const snapshot={list,separate,share,realtime,mode,view,")
patch("    if(snap.separate)return await renderCuts(snap.list);","""    if(snap.realtime){
        project.height=snap.options.vertical?snap.width:snap.height;
        return await new Promise((resolve,reject)=>{
          state.finishLive=resolve;state.errorLive=reject;
          state.halt=()=>{stop(true);reject(Error('Canceled'))};
          play(true,snap.list[0].title).catch(reject);
        });
      }
      if(snap.separate)return await renderCuts(snap.list);""")
patch("      for(const copy of media.values())dispose(copy);","""      if(snap.realtime){
        state.finishLive=state.errorLive=state.halt=null;
        if(active||record)stop(true);
        if(audio)await audio.close().catch(()=>{});
      }
      for(const copy of media.values())dispose(copy);""")
patch("        entry.cancelled=true;", "        entry.cancelled=true;entry.halt?.();")
patch("  const showError = err => api.toast(err?.message || String(err));", "  const showError = err => workerJob?.errorLive?workerJob.errorLive(Error(err?.message||String(err))):api.toast(err?.message || String(err));")
patch("    button.textContent='Ⅱ';button.setAttribute('aria-label','Pause');","    if(button){button.textContent='Ⅱ';button.setAttribute('aria-label','Pause')}")
patch("      GameSound.follow(level=>speakers.gain.setValueAtTime(level,audio.currentTime));","      if(!workerJob)GameSound.follow(level=>speakers.gain.setValueAtTime(level,audio.currentTime));")
patch("      output.connect(speakers);speakers.connect(audio.destination);","      if(!workerJob){output.connect(speakers);speakers.connect(audio.destination)}")
patch("  function progress(t) {\n    $('.ed-track').value=t;","""  function progress(t) {
    if(workerJob){workerJob.task.update('Real time · Keep this window visible · '+clock(t)+' / '+clock(timeline.length),t/(timeline.length||1));return}
    $('.ed-track').value=t;""")
patch("      saveBlob(blob,filename+'.mp4');","""      try{
        const completed=await saveBlob(blob,filename+'.mp4');
        workerJob?.finishLive?.(Number(!!completed));
      }catch(e){showError(e)}""")
splice("    $('.ed-dialog h3').textContent='Exporting MP4';","    progress(0);\n  }\n  async function loadVideo(file){","")
splice("    const token=live;\n    // Live capture is also routed", "  async function openShared(row){", """    if(project.quality==='fixed')return fixedRender(null,title,true);
    return queueExport(items.map(item=>({item,title})),false,true,true);
  }
""")
# Once a job owns its snapshot the user can start editing the next cut.
splice('    g.exporting=true;giUpdate();syncNames();\n    try{\n      const cuts=ranges.map', '  function giMessage(kind,title,message,buttons=[]){',"""    const cuts=ranges.map(w=>({item:{...x,from:w.from/60,to:(w.to+1)/60},title:w.name}));
    try{
      const queued=all?renderCuts(cuts):fixedRender([cuts[0].item],cuts[0].title,true);
      giUpdate();syncNames();
      await queued;
    }catch(e){api.toast(e.message||'Export stopped.')}
  }
""")
