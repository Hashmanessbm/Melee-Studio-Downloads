// This strip outlives whichever tool launched the scanner. It is deliberately
// outside both the tool's DOM and the modal used for capture setup.
function chooseReplayRange(count,path,control,resumeCount,files){
 const bar=document.createElement('section');
 bar.id='sync-range';
 bar.setAttribute('aria-label','Import replays');
 bar.innerHTML='<div><strong>Import replays</strong><small>Newest first. Duplicates are skipped.</small></div>'+
   '<div class="sync-pick"><label for="ds-count">Range</label><select id="ds-count"></select>'+
   '<button type="button" class="btn" data-action="cancel">Cancel</button>'+
   '<button type="button" class="btn primary" data-action="read">Import</button></div>';
 bar.querySelector('strong').title=path;
 const select=bar.querySelector('select');
 for(const n of [25,100,500])if(n<count)select.add(new Option('Newest '+n,n));
 select.add(new Option('All '+count.toLocaleString()+(count===1?' replay':' replays'),count));
 if(resumeCount){
   const n=Math.min(resumeCount,count);
   if(![...select.options].some(o=>+o.value===n))select.add(new Option('Newest '+n,n));
   select.value=String(n);
   bar.querySelector('strong').textContent='Resume folder sync';
   bar.querySelector('small').textContent=path+' · Already saved games are skipped.';
 }
 $('#status').after(bar);
 estimateAt(bar,files,()=>+select.value);
 return new Promise(resolve=>{
   function finish(n){
     control.cancelChoice=null;
     bar.remove();
     resolve(n);
   }
   control.cancelChoice=()=>finish(0);
   bar.querySelector('[data-action=cancel]').onclick=control.cancelChoice;
   bar.querySelector('[data-action=read]').onclick=()=>finish(+select.value);
   bar.onkeydown=e=>{if(e.key==='Escape')finish(0)};
 });
}

// Preserve the input that was being used when a non-editor tool refreshes.
// Editor.catalogReady() updates the match chooser without resetting a trim.
function showSyncedReplays(){
 if(isEditor(mode)){Editor.catalogReady();return}
 if(mode==='themes')return;
 const fields=['#libSearch','#outcome','[data-period]','[data-tier]','[data-report-name]','[data-query]','[data-filter=search]'];
 const saved=fields.map(key=>[key,$(key)?.value]);
 const focus=fields.find(key=>$(key)===document.activeElement);
 const at=focus?document.activeElement.selectionStart:null;
 const filter=$('.aw-shell [data-filter][aria-pressed=true]')?.dataset.filter;
 const syncAnalysis=$('#module')?.captureAnalysis?.();
 if(syncAnalysis)api.focus={syncAnalysis};
 render();
 for(const [key,value] of saved){
   const field=$(key);
   if(!field||value==null||value===field.value)continue;
   if(field.options&&![...field.options].some(o=>o.value===value))continue;
   field.value=value;
   field.dispatchEvent(new Event(field.options?'change':'input',{bubbles:true}));
 }
 if(filter&&filter!=='all')$('.aw-shell [data-filter="'+filter+'"]')?.click();
 if(focus&&$(focus)){
   $(focus).focus({preventScroll:true});
   if(at!=null)$(focus).setSelectionRange(at,at);
 }
}

function openReplayLibrary(){go('library')}
async function processBatch(selection){
 let {origin,stamp,list,report,folder}=selection;
 const run={names:new Map(),missing:0,unsupported:0,failed:0,repaired:0,issues:[],retry:[]};
 const reject=message=>{
   if(report)report.firstError=message;
   toast(message);return [];
 };
 await startup;
 if(Desktop.shared)return reject('Switch to the private library in Replay library to add files.');
 // Keep the user's selection across reads or repairs. A clear or opt-out
 // is a deliberate storage change and must never queue a new import.
 const storageBusy='Replay storage is changing. Wait for Activity to finish before importing.';
 const updating=loadingCatalog&&(manualRefresh||backgroundRefresh9);
 if(updating)await updating;
 // A repair may have joined the previous refresh after we began waiting.
 if(loadingCatalog&&manualRefresh&&manualRefresh!==updating)await manualRefresh;
 selection.waiting=false;drawBatches();
 if(selection.skip){if(report)report.stopped=true;return []}
 if(stamp&&stamp!==catalogGeneration)return reject('The library was reset. Select those files again to sync.');
 if(loadingCatalog)return reject(storageBusy);
 if(processing||StudioJobs.has('sync'))return reject('A replay sync is already running. Check Activity to see progress or cancel it.');
 if(!folder&&!list.length)return reject('Choose one or more uncompressed .slp files.');
 const control={cancelChoice:null},workers=[];
 let stopped=false,started=false,w,failures=0,saveFail=false,added=0,problem='';
 let marker,saveErrors=0,retainedBytes=0,conflict=false;
 let sharedAt=0,duplicates=0;
 const written=new Set(),pending=[];
 const verifyCtl=Desktop.verifyReplays?new AbortController():null;
 function checkFolder(){
   if(folder?.changed)throw Error('The Slippi folder changed. Scan your new folder to continue.');
 }
 function failedSave(entry,meta,file,e){
   if(e.status===409){
     // A concurrent clear/opt-out is final. Never resume that sync.
     conflict=true;problem=e.message.trim();delete entry.saveError;
     return;
   }
   noteProblem(run,meta,e,true,entry.raw.id);
   saveFail=true;entry.saveError=catalogMessage=e.message;
   if(saveErrors++<20)alertLog.push(meta.name+' — Save failed. '+e.message);
   if(folder&&!entry.remembered)retainedBytes+=file.size||0;
   if(retainedBytes>=128*1024*1024&&!conflict)
     problem='Sync paused to limit memory after repeated save failures. Check free disk space and scan again.';
 }
 function saved(entry,meta,release){
   if(entry.remembered&&!entry.saveError)delete entry.suspect;
   if(release&&(real.size>5000||list.length>5000)&&!Desktop.tuning?.legacy)window.compactReplay(entry.raw);
   if(entry.remembered&&entry.source&&!entry.saveError)entry.file=null;
   if(folder?.auto&&entry.remembered)folder.accept(meta);
 }
 // Wait for at most two writes. Always settle submitted commits on cancel
 // and acknowledge only the games the local bridge actually saved.
 async function flush(){
   const jobs=pending.splice(0),results=await Promise.all(jobs.map(j=>j.request));
   const revisions=new Map();
   for(const [k,result] of results.entries()){
     const {entry,file,meta,release,repair}=jobs[k];
     if(result.error){
       failedSave(entry,meta,file,result.error);
       if(result.error.status===409&&release)real.delete(entry.raw.id);
       continue;
     }
     const {source,before,after}=result;
     recordFile(run,meta,repair?'Repaired':'Saved');
     if(repair)run.repaired++;
     revisions.set(before,after);
     entry.remembered=true;entry.source=source;entry.size=file.size;delete entry.saveError;
     written.add(entry.raw.id);
     ClipShelf.rememberAsset(file,source);
     saved(entry,meta,release);
   }
   // The two commits can finish in either order. An unrelated writer
   // leaves a gap here and the normal library refresh picks it up.
   for(let i=0;i<jobs.length&&revisions.has(observed9);i++)observed9=revisions.get(observed9);
 }

 const ids=[];
 const task=StudioJobs.start({
   kind:'sync',title:folder?.auto?'Syncing new games':'Syncing replays',detail:folder?'Scanning your Slippi folder…':'Reading replays…',
   open:folder?.open||openReplayLibrary,openLabel:folder&&!folder.auto&&document.querySelector('[data-go=clips]')?'Open finder':'Open library',
   cancel(){
     stopped=true;folder?.stop();verifyCtl?.abort();
     if(folder?.auto)refreshWatch101(false);
     control.cancelChoice?.();
     task.update('Stopping replay sync…',null);
   }
 });
 try{
   let lanes=1;
   if(!folder&&list.length>=500&&Desktop.syncReport&&!list[0].studioCheck8){
     task.update('Review storage and confirm Import above.',null);
     if(!await confirmSelection(list,control)){task.cancelled();return []}
   }
   if(folder){
     const found=await folder.list(()=>stopped);
     if(stopped){task.cancelled();return []}
     if(!found.files.length){task.done('No .slp files found in that folder.');return []}
     task.update(found.files.length.toLocaleString()+(found.files.length===1?' replay':' replays')+' found · '+found.path,null);
     if(folder.retry){
       const pending=new Map(folder.retry.map(f=>[f.name+'\n'+f.size+'\n'+f.modified,f]));
       found.files=found.files.filter(f=>pending.delete(f.name+'\n'+f.size+'\n'+f.modified));
       if(!found.files.length)throw Error('The selected files have moved or changed. Scan the original folder again.');
       for(const f of pending.values())noteProblem(run,f,Error('File missing or modified. Scan the original folder again.'),false);
     }
     const count=folder.auto||folder.retry?found.files.length:await chooseReplayRange(found.files.length,found.path,control,folder.resumeCount,found.files);
     if(!count){task.cancelled();return []}
     list=found.files.slice(0,count);
     const perf=await folder.performance();
     lanes=perf.profile==='classic'||perf.profile==='eco'||perf.freeMB<1024?1:
       perf.cores>=8&&perf.freeMB>4096&&perf.profile!=='balanced'?4:2;
   }
   if(stopped){task.cancelled();return []}
   if(loadingCatalog)throw Error(storageBusy);
   processing=started=true;alertLog=[];
   const totalFiles=list.length.toLocaleString();
   task.update('Preparing '+totalFiles+' replay'+(list.length===1?'':'s')+'…',0);
   const generation=await statusPreference(true);
   run.generation=generation;
   if(stamp&&generation&&stamp!==generation&&Desktop.syncReport){
     conflict=true;throw Error('The library was reset. Select your files again.');
   }
   if(generation&&generation!==catalogGeneration){
     await restoreCatalog('',task);
     if(generation!==catalogGeneration)throw Error('The replay library changed. Start a new sync.');
   }
   const perf=folder?Desktop.tuning:await Desktop.refreshPerformance();
   const legacy=perf.legacy||perf.profile==='classic';
   if(folder?.auto&&(!remember||legacy)){task.cancelled();return []}
   const fast=!legacy&&!list.some(f=>f.studioCheck8);
   if(remember&&!generation)throw Error('Could not check the replay library. Reopen Melee Studio and start a new sync.');
   if(remember&&!folder?.auto&&list.length>1&&!list[0].studioCheck8){
     try{syncWarning='';marker=await Desktop.pending('begin','',list.length,!!folder);if(list.length<1000)sharedAt=Date.now()}
     catch(e){syncWarning='Could not record sync progress. '+e.message}
   }
   if(fast)lanes=Math.min(list.length,[1,2,4].includes(perf.syncWorkers)?perf.syncWorkers:1);
   const repeated=new Set();let shared=0;
   function hint(value){
     // Digest hints are optional. Keep the normal fallback if a worker exits.
     for(const reader of workers)if(!reader.unavailable){
       try{reader.postMessage(value)}catch{reader.unavailable=true}
     }
   }
   w=worker();workers.push(w);
   if(fast&&w){
     while(workers.length<lanes){
       const other=worker();if(!other)break;workers.push(other);
     }
     if(!folder){
       // A small selection shouldn't copy the entire library into each worker.
       const sizes=new Set(),known=[];
       for(const f of list){if(sizes.has(f.size))repeated.add(f.size);sizes.add(f.size)}
       for(const [id,e] of real)if(e.remembered&&(!e.size||sizes.has(e.size))&&e.raw.signatureVersion===1)known.push(id);
       if(known.length)hint(known);
     }
   }
   const next=fast?syncPipeline101(list,folder,workers,()=>stopped,!!(folder&&real.size&&remember)):null;
   // Fast duplicate hits may run entirely in microtasks. Leave time for
   // input and cancellation, but don't pay a Windows timer tick per 20 hits.
   const clock=()=>globalThis.performance?.now()??Date.now();
   let yieldAt=clock()+12,checkAt=20,lastSaved=written.size;
   for(let i=0;i<list.length&&!stopped&&!problem;){
     if(i>=checkAt){
       checkAt=i+20;
       if(written.size!==lastSaved){
         // A completed disk save already gave the browser a turn.
         lastSaved=written.size;
         yieldAt=clock()+12;
       }else if(clock()>=yieldAt){
         if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
         else await new Promise(resolve=>setTimeout(resolve,0));
         if(stopped)break;
         yieldAt=clock()+12;
       }
     }
     checkFolder();
     let batch,reads;
     if(folder||next)task.update('Loading '+(i+1).toLocaleString()+' / '+totalFiles+' · '+list[i].name,i/list.length);
     if(next)({batch,reads}=await next());
     else{
       // Keep v10's original serialized reader and bounded folder reads.
       let end=i+1,total=list[i].size;
       while(end<list.length&&end-i<lanes&&total+list[end].size<=32*1024*1024)total+=list[end++].size;
       batch=list.slice(i,end);
       reads=folder?await Promise.allSettled(batch.map(f=>folder.read(f))):null;
     }
     checkFolder();
     // Picker workers already hashed the original. Recheck only confirmed
     // duplicates, in one bounded request per group, before skipping them.
     const copies=new Map();
     if(!folder&&next&&remember&&verifyCtl){
       for(const result of reads){
         const id=result.raw?.id;
         if(id&&real.get(id)?.remembered&&!written.has(id))copies.set(id,{id,size:result.value.size});
       }
     }
     const damaged=copies.size?new Set(await Desktop.verifyReplays([...copies.values()],verifyCtl.signal)):null;
     for(let k=0;k<batch.length&&!stopped&&!problem;k++,i++){
       checkFolder();
       const meta=batch[k];
       task.update('Reading '+(i+1).toLocaleString()+' / '+totalFiles+' · '+meta.name,i/list.length);
       try{
         if(meta.size>160*1024*1024)throw Error('Over 160 MB per file');
         if(reads?.[k].status==='rejected')throw reads[k].reason;
         const file=reads?reads[k].value:meta;
         const raw=reads?.[k]?.raw||await readFile(w,file);
         if(folder?.auto&&!raw.ended){recordFile(run,meta,'Unfinished');folder.accept(meta);continue}
         if(pending.some(j=>j.entry.raw.id===raw.id))await flush();
         if(stopped||problem)break;
         ids.push(raw.id);
         if(report)report.links.push({id:raw.id,name:file.name});
         const existing=real.get(raw.id);
         // An earlier occurrence of the exact digest already committed
         // successfully in this batch. Never count or save it twice.
         if(existing&&written.has(raw.id)){
           duplicates++;recordFile(run,meta,'Duplicate');
           if(folder?.auto)folder.accept(meta);
           continue;
         }
         const entry=existing||{raw,file};
         if(!existing){real.set(raw.id,entry);added++}
         // Other workers may reuse this summary only after it is available.
         if(!existing&&repeated.has(file.size)&&shared++<4096)hint(raw.id);
         let repair=(reads?.[k]?.recheck||damaged?.has(raw.id))&&entry.remembered&&!written.has(raw.id);
         if(!next&&remember&&entry.remembered&&!written.has(raw.id)&&!meta.studioCheck8&&verifyCtl){
           repair=(await Desktop.verifyReplays([{id:raw.id,size:file.size}],verifyCtl.signal)).includes(raw.id);
           if(stopped)break;
         }
         if(repair){entry.remembered=false;entry.source=null;entry.file=file}
         if(!entry.remembered||!folder&&!meta.studioCheck8&&(!next||list.length===1))entry.file ||=file;
         if(remember&&!entry.remembered){
           if(next){
             const request=Desktop.commitReplay(entry.raw,file,folder?meta.key:null,generation).catch(error=>({error}));
             pending.push({entry,meta,file,request,release:!existing||repair,repair});
             if(pending.length>=Math.min(2,workers.length))await flush();
             continue;
           }
           try{
             await storeEntry(entry,generation);
             written.add(raw.id);
             recordFile(run,meta,repair?'Repaired':'Saved');
             if(repair)run.repaired++;
           }
           catch(e){
             failedSave(entry,meta,file,e);
             if(e.status===409&&(!existing||repair))real.delete(raw.id);
           }
         }else if(existing){duplicates++;recordFile(run,meta,'Duplicate')}
         else recordFile(run,meta,'Session only');
         saved(entry,meta,!existing||repair);
       }catch(e){noteProblem(run,meta,e,false);if(failures++<60)alertLog.push(meta.name+' — '+e.message)}
     }
     if(pending.length)await flush();
     // Share the processed count at most once every few seconds. A lost
     // status report must never interrupt a durable local save.
     if(marker?.id&&!stopped&&!problem&&i>0&&Date.now()-sharedAt>=3500){
       sharedAt=Date.now();
       try{await Desktop.pending('progress',marker.id,i)}catch{}
     }
   }
 }catch(e){
   if(!stopped)problem=folder?.changed?'The Slippi folder changed. Scan the new folder to continue.':
    e.message||'Could not finish syncing replays.';
 }
 finally{
   if(pending.length)await flush();
   if(problem)folder?.stop?.();
   for(const reader of workers)reader?.terminate();
   if(conflict){
     pendingSync=retryMarker=null;
     try{await restoreCatalog('',task)}catch(e){catalogError=e.message}
     // A clear can also land just before this sync created its marker.
     if(marker?.id)try{await finishSyncMarker(marker)}catch(e){syncWarning=e.message}
   }
   else if(marker?.id){
     if(!stopped)task.update('Finishing replay saves…',null);
     if(saveFail||problem){
       pendingSync=marker;retryMarker=saveFail&&!problem&&!stopped?marker:null;
     }
     else try{await finishSyncMarker(marker)}catch(e){syncWarning='Could not update sync status. '+e.message}
   }
   if(started){processing=false;replayNotice()}
 }
 run.conflict=conflict;
 // A repaired copy is a successful write, never a new game or a skipped duplicate.
 if(started)await finishReport(run,folder,{total:folder?.retry?.length||list.length,saved:written.size-run.repaired,
   duplicates,saveErrors,stopped:stopped||!!problem});
 if(run.repaired&&typeof copyReport==='string')copyReport='';
 if(report)Object.assign(report,{added,duplicates,repaired:run.repaired,failures,firstError:problem||alertLog[0],stopped,saveFail});
 if(started){
  try{
   if(!stopped)task.update('Updating players and filters…',null);
   if(ids.length&&demo){pool=real;demo=false;cache.clear();player=savedPlayer}
   refresh();
   // Keep the active tool. The original home page can still take a direct
   // import into the finder. A new page never inherits that navigation.
   const fromHome=mode==='home'&&origin===$('#module')&&!folder&&!report&&!stopped&&ids.length&&api.games.length;
   if(!fromHome||document.querySelector('dialog[open]'))showSyncedReplays();
  }catch(e){problem='Could not refresh the current view. Reopen it to see synced replays. '+e.message}
 }
 const summary=[added||!run.repaired?added+' added':'',run.repaired?run.repaired+' repaired':'',duplicates?duplicates+' already loaded':'',failures?failures+' skipped · see Replay library':'',
   saveFail?saveErrors+' failed to save · Open Replay library to retry':!remember?'Session only · Remember replays is off':''].filter(Boolean).join(' · ');
 if(stopped){
   task.cancelled();
   if(added)toast('Replay sync stopped · '+summary);
 }
 else if(problem||(!ids.length&&failures)||saveFail)task.fail(problem||summary);
 else task.done(summary);
 return [...new Set(ids)].filter(id=>report?editorLookup.has(id):lookup.has(id));
}
