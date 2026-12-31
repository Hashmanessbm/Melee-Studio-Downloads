// Each successful upload is its own checkpoint. A notice only offers
// another scan. Never opt someone in or rescan a folder without a click.
let pendingSync=null, retryMarker=null, catalogSkipped=0, syncWarning='', catalogError='';
let verifyingCopies=false,copyReport='';
function resetRecovery(){
 copyReport='';
 pendingSync=null;retryMarker=null;catalogSkipped=0;catalogError='';syncWarning='';catalogMessage='';
}
function replayNotice(progress=''){
 let bar=$('#replay-notice');
 if(!bar){
  bar=document.createElement('div');bar.id='replay-notice';
  bar.innerHTML='<span role="status"></span><button type="button" class="link" data-go="library">Replay library</button>';
  $('#status').after(bar);
 }
 const count=pendingSync?.count;
 const pending=remember&&count&&!processing&&remoteSync9?.id!==pendingSync?.id?
   'A previous sync of '+count.toLocaleString()+' files may be incomplete. Open Replay library to check saved matches.':'';
 const warning=catalogError||syncWarning||catalogMessage||(catalogSkipped?
    catalogSkipped.toLocaleString()+' saved '+(catalogSkipped===1?'record needs':'records need')+(Desktop.shared?' attention. Check the installed library.':' attention. Try Recover replays.'):pending);
 bar.hidden=demo||!(progress||warning);
 bar.querySelector('span').textContent=progress||warning;
 bar.querySelector('button').hidden=!!progress||mode==='library';
 const box=$('[data-recovery-actions]');
 if(box){
   const retry=box.querySelector('[data-retry-saves]');
   retry.hidden=true;
   if(remember)for(const e of real.values())if(e.saveError){retry.hidden=false;break}
   box.querySelector('[data-repair-replays]').disabled=!!(processing||restoring||loadingCatalog||!remember||!db);
   const verify=box.querySelector('[data-verify-copies]');
   if(verify)verify.disabled=!!(processing||restoring||loadingCatalog||!remember||!db||verifyingCopies||!real.size);
   box.querySelector('[data-pending-sync]').hidden=!pending||!!retryMarker||!!catalogError||restoring||loadingCatalog;
   box.querySelector('[data-rescan-sync]').textContent=pendingSync?.folder?'Resume folder sync':'Choose files again';
 }
}
async function verifyCopies(){
 if(verifyingCopies||!remember||processing||restoring||loadingCatalog||!db)return;
 const entries=[];
 for(const [id,e] of real)if(e.remembered)entries.push(id);
 if(!entries.length)return toast('No saved replay copies to verify.');
 const generation=catalogGeneration,ctl=new AbortController();
 const task=StudioJobs.start({kind:'verify',title:'Verifying saved replays',detail:'Checking saved files…',readOnly:true,
   open:openReplayLibrary,openLabel:'Open library',cancel:()=>ctl.abort()});
 const display=text=>{
   copyReport=text;
   const line=$('[data-verify-result]');
   if(line){line.hidden=false;line.textContent=text}
 };
 verifyingCopies=true;replayNotice();display('Checking file contents in the background. See Activity to stop.');
 let bad=0,checked=0,first='';
 try{
   for(let i=0;i<entries.length;){
     if(ctl.signal.aborted)break;
     if(catalogGeneration!==generation||!remember)throw Error('The library changed. Start a new verification.');
     const batch=[];
     let bytes=0;
     while(i<entries.length&&batch.length<64&&bytes<32*1024*1024){
       const id=entries[i++],entry=real.get(id);
       if(!entry?.remembered)continue;
       batch.push({id,size:entry.size||0});bytes+=entry.size||0;
     }
     if(!batch.length)continue;
     task.update(checked.toLocaleString()+' / '+entries.length.toLocaleString()+' checked · '+bad+' need attention',checked/entries.length);
     const issues=new Set(await Desktop.verifyReplays(batch,ctl.signal));
     if(ctl.signal.aborted)break;
     if(catalogGeneration!==generation||!remember)throw Error('The library changed. Start a new verification.');
     for(const {id} of batch){
       const entry=real.get(id);
       if(!entry?.remembered)continue;
       checked++;
       if(issues.has(id)){
         entry.suspect=true;bad++;
         if(!first)first=entry.raw.name;
       }else delete entry.suspect;
     }
   }
   if(ctl.signal.aborted){task.cancelled();display('Verification stopped. '+checked.toLocaleString()+' checked.');return}
   const details=checked.toLocaleString()+' saved replays checked. '+(bad?bad.toLocaleString()+' missing or damaged. Scan the original Slippi folder or select the originals to repair them.':'All checked files are intact.');
   display(details+(first?' First affected file · '+first:'')+(catalogSkipped?' Some entries were skipped during startup. Use Check library for a separate count.':''));
   task.done(details);
 }catch(e){
   if(ctl.signal.aborted){task.cancelled();display('Verification stopped. '+checked.toLocaleString()+' checked.')}
   else{task.fail(e.message);display('Verification interrupted. '+e.message)}
 }finally{verifyingCopies=false;replayNotice()}
}
function mountRecovery(box){
 if(Desktop.shared)return;
 box.insertAdjacentHTML('beforeend',`<div data-recovery-actions>
  <div class="row spread sh-library">
   <div><strong>Missing replays?</strong><small>Rebuild missing or damaged entries from copies saved on this PC. If a game is still missing, scan its original folder.</small></div>
   <div class="row"><button type="button" class="btn" data-retry-saves hidden>Retry saving</button>
    <button type="button" class="link" data-library-check>Check library</button>
    <button type="button" class="link" data-verify-copies title="Read and verify the contents of every loaded saved replay. This can take a while on large libraries.">Verify copies</button>
    <button type="button" class="btn" data-repair-replays>Recover replays</button></div>
  </div>
  <div data-library-result role="status" hidden></div>
  <div data-verify-result role="status" hidden></div>
  <div data-pending-sync hidden><p>An earlier sync may still be running in another window. Check the library before resuming. Saved matches stay on this PC. If everything is here, dismiss this notice.</p>
   <div class="row"><button class="btn" type="button" data-rescan-sync></button><button type="button" class="link" data-dismiss-sync>Dismiss</button></div>
  </div>
 </div>`);
 box.querySelector('[data-verify-copies]').onclick=verifyCopies;
 if(copyReport){
   const line=box.querySelector('[data-verify-result]');
   line.hidden=false;line.textContent=copyReport;
 }
 box.querySelector('[data-library-check]').onclick=async e=>{
   const btn=e.currentTarget,result=box.querySelector('[data-library-result]');
   btn.disabled=true;result.hidden=false;result.textContent='Checking saved files…';
   const meter=catalogProgress('Checking replay library','Comparing saved files with library entries…');
   try{
     const c=await Desktop.libraryCheck();
     const part=[c.copies.toLocaleString()+' local replay copies (including clip sources)',
       c.entries.toLocaleString()+' library entries',c.missing.toLocaleString()+' entries missing files',
       'Remember replays '+(c.remember?'on':'off'),'Auto-render '+(c.auto?'on':'off')];
     if(c.freeMB>=0)part.push(c.freeMB<1024?c.freeMB+' MB free':(c.freeMB/1024).toFixed(1)+' GB free');
     const advice=!c.remember?'Enable Remember replays before importing again.':
       !c.copies||c.missing?'Scan your original Slippi folder to add missing games.':
       catalogSkipped||c.entries<c.copies?'Try Recover replays. Copies used only by clips or projects stay separate.':'';
     result.textContent=part.join(' · ')+(advice?' — '+advice:'');
   }catch(err){result.textContent='Could not check saved files. '+err.message}
   finally{meter.end();btn.disabled=false}
 };
 box.querySelector('[data-repair-replays]').onclick=()=>refreshCatalog('repair');
 box.querySelector('[data-retry-saves]').onclick=()=>refreshCatalog('retry');
 box.querySelector('[data-rescan-sync]').onclick=()=>pendingSync?.folder?Desktop.scan(null,pendingSync.count):$('#slp').click();
 box.querySelector('[data-dismiss-sync]').onclick=()=>finishSyncMarker(pendingSync).catch(e=>toast(e.message));
 replayNotice();
}
async function finishSyncMarker(marker){
 if(!marker?.id)return;
 pendingSync=await Desktop.pending('end',marker.id);
 if(retryMarker?.id===marker.id)retryMarker=null;
 replayNotice();
}
async function retryEntries(entries,task){
 const generation=catalogGeneration;
 let failed=0,done=0;
 for(const e of entries){
   task?.update('Saving replay '+(done+1)+' / '+entries.length,done/entries.length);
   try{
     await storeEntry(e,generation);
     if(e.source)e.file=null;
   }catch(err){
     if(err.status===409)throw err;
     e.saveError=err.message;failed++;
   }
   done++;
 }
 return failed;
}
async function rebuildEntries(sources,task){
 let fixed=0,checked=0;
 const generation=catalogGeneration;
 const reader=worker();
 try{
  for(const source of sources){
   task.update('Checking saved copies · '+(checked+1)+' / '+sources.length,checked/sources.length);
   checked++;
   try{
    const file=await ClipShelf.load(source);
    const raw=await readFile(reader,file);
    if('replay-'+raw.id!==source.key)continue;
    // Never substitute a different file or write a mismatched index.
    const e={raw,source,size:file.size};
    await storeEntry(e,generation);
    if(real.size>5000&&!Desktop.tuning?.legacy)window.compactReplay(raw);
    real.set(raw.id,e);cache.delete(raw.id);fixed++;
   }catch(err){
    if(err.status===409)throw err;
    // Continue past unreadable copies and report the remaining count.
   }
  }
 }finally{reader?.terminate()}
 return fixed;
}
