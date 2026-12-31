// Only one account-wide leader scans the desktop folder at a time. The
// checkbox is independent of replay retention and never toggles it on.
let changingWatch101=false,checkingWatch101=false;
function watchIdle101(){
 return !(typeof intake!=='undefined'&&(intake.active||intake.paused||intake.waiting.length))&&!changingWatch101&&!processing&&!loadingCatalog&&!demo&&!restoring&&
   !StudioJobs.has('sync')&&!document.querySelector('dialog[open]');
}
function drawWatch101(state){
 const control=$('[data-auto-sync101]');
 if(!control)return;
 const legacy=Desktop.tuning?.legacy||Desktop.tuning?.profile==='classic';
 control.checked=!!state.enabled;
 control.disabled=changingWatch101||(!state.enabled&&(legacy||!state.ready||!state.remember));
 const scan=$('[data-library-scan101]');
 scan.toggleAttribute('data-ds-scan',state.ready);
 scan.toggleAttribute('data-ds-setup',!state.ready);
 scan.textContent=state.ready?'Scan Slippi folder':'Set up Slippi folder';
 const label=$('[data-auto-note101]');
 label.textContent=state.otherFolder?'Folder changed. Turn off and on again to watch the new location.':
  !state.ready?'Choose your Slippi replay folder in Capture setup.':
  !state.remember?'Turn on Remember replays to save new games.':
  legacy?'Paused in Classic and v10 compatibility modes.':
  'Automatically adds finished games while Studio is open. Scan your saved folder to import older games.';
}
async function refreshWatch101(on){
 if(changingWatch101)return;
 changingWatch101=true;
 const input=$('[data-auto-sync101]');
 if(input)input.disabled=true;
 try{
  await Desktop.refreshPerformance();
  const state=await Desktop.watchReplay101(on);
  changingWatch101=false;
  drawWatch101(state);
  if(on!=null)toast(on?'Auto-sync is on. New games will appear in Replay library.':'Auto-sync is off.');
 }catch(err){
  changingWatch101=false;
  if(input){input.disabled=false;if(on!=null)input.checked=!on}
  if(on!=null)toast(err.message);
  else if(input&&input.isConnected)$('[data-auto-note101]').textContent=err.message;
 }
}
function mountReplayWatch101(box){
 if(Desktop.shared)return;
 box.insertAdjacentHTML('beforeend',`<div class="row spread sh-library">
   <div><label class="ds-opt"><input type="checkbox" data-auto-sync101 disabled>Auto-sync new games</label>
   <small data-auto-note101>Checking folder…</small></div>
   <button type="button" class="btn" data-library-scan101 data-ds-scan>Scan Slippi folder</button>
 </div>`);
 box.querySelector('[data-auto-sync101]').onchange=e=>refreshWatch101(e.target.checked);
 refreshWatch101();
}
function startReplayWatch101(){
 if(Desktop.shared)return;
 async function poll(){
  if(!watchIdle101()||checkingWatch101)return;
  checkingWatch101=true;
  try{
   await Desktop.pollReplay101(watchIdle101);
   if(!changingWatch101&&$('[data-auto-sync101]')){
    await Desktop.refreshPerformance();
    drawWatch101(await Desktop.watchReplay101());
   }
  }catch(err){
   const note=$('[data-auto-note101]');
   if(note)note.textContent='Auto-sync paused. '+err.message;
  }finally{checkingWatch101=false}
 }
 setInterval(poll,12000);
 startup.then(poll);
 for(const ev of ['performance101','studio-settings'])window.addEventListener(ev,()=>refreshWatch101());
}

// Bound both concurrent parsers and retained payloads. Each lane owns its
// reader, and results are committed in input order regardless of parse time.
function syncPipeline101(list,folder,workers,stopping,probe){
 const cap=32*1024*1024;
 let head=0,until=0,ids={},prefetch,lookahead;
 // Sizing can rule out repeats but can never prove a match. Only skip
 // parsing on an actual digest match against a usable saved replay.
 const sizes=new Set();
 if(probe)for(const e of real.values())if(e.remembered)sizes.add(e.size);
 async function windowAt(i){
   let stop=i,bytes=0;
   const candidates=[];
   while(stop<list.length&&stop-i<64){
     const meta=list[stop],n=meta.size||cap;
     if(stop>i&&bytes+n>4*cap)break;
     if(probe&&sizes.has(meta.size))candidates.push(meta);
     bytes+=n;stop++;
   }
   return {stop,ids:candidates.length?await folder.probe(candidates):{}};
 }
 function batchAt(i){
   let stop=i,size=0;
   while(stop<list.length&&stop-i<workers.length&&stop<until){
     const n=list[stop].size||cap;
     if(stop>i&&size+n>cap)break;
     size+=n;stop++;
   }
   return {batch:list.slice(i,stop),size,stop};
 }
 function run(group){
   return Promise.allSettled(group.batch.map(async(meta,k)=>{
     if(stopping())throw Error('Canceled');
     if(meta.size>160*1024*1024)throw Error('Over 160 MB per file');
     const old=real.get(ids[meta.key]);
     if(probe&&old?.remembered&&!old.suspect&&old.source?.key==='replay-'+old.raw.id&&old.size===meta.size&&old.raw.signatureVersion===1){
       return {file:{name:meta.name},raw:old.raw};
     }
     const file=folder?await folder.read(meta):meta;
     if(stopping())throw Error('Canceled');
     let parsed;
     try{parsed=await readFile(workers[k],file)}
     catch(error){
       // Unreadable sources can be retried. A completed game rejected by the
       // parser is skipped until its file changes, e.g. unsupported doubles.
       if(folder?.auto&&!stopping())folder.accept(meta);
       throw error;
     }
     const raw=parsed.reuse101?real.get(parsed.id)?.raw:parsed;
     if(!raw)throw Error('Replay changed during sync. Try importing it again.');
     // If the scanner could not verify a previously saved copy, repair it
     // from the file we just parsed, even when its summary is in memory.
     return {file,raw,recheck:probe&&(ids[meta.key]!==raw.id||!!old?.suspect)};
   }));
 }
 return async()=>{
   if(head>=until){
     const window=await (lookahead||windowAt(head));
     if(window.error)throw window.error;
     until=window.stop;ids=window.ids;
     lookahead=null;
     // Check one more small group while the current one parses. Capture
     // failures now even if the user stops before consuming that group.
     if(probe&&!stopping()&&workers.length>1&&until<list.length)
       lookahead=windowAt(until).catch(error=>({error}));
   }
   const group=batchAt(head);
   const results=await (prefetch||run(group));
   head=group.stop;prefetch=null;
   if(!stopping()&&head<until&&workers[0]){
     const next=batchAt(head);
     if(group.size+next.size<=cap)prefetch=run(next);
   }
   return {batch:group.batch,reads:results.map(r=>r.status==='rejected'?r:{status:'fulfilled',value:r.value.file,raw:r.value.raw,recheck:r.value.recheck})};
 };
}
