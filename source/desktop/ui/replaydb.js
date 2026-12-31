// The app keeps summaries in memory. Fetch the .slp itself only when the
// player needs its frames. Clips and matches use the same immutable asset.
let startup,loadingCatalog=false,catalogMessage='',catalogGeneration;
const reads=new WeakMap();
// Export jobs pin their own snapshots. Other tools may have multiple active
// cards, so keep a byte-limited LRU of previews outside mounted cards.
function retainPreview(id,src){
 cache.delete(id);cache.set(id,src);
 const limit=Desktop.tuning?.profile==='eco'?24*1048576:48*1048576;
 let total=0;
 const bytes=k=>pool.get(k)?.size||pool.get(k)?.file?.size||2097152;
 for(const k of cache.keys())total+=bytes(k);
 for(const k of cache.keys()){
   if(total<=limit&&cache.size<=12)break;
   if(k===id||window.Editor?.usesReplay?.(k))continue;
   total-=bytes(k);cache.delete(k);
 }
}
function replayFile(id){
 const e=pool.get(id);
 if(!e)return;
 if(e.file)return e.file;
 if(!e.source)return;
 if(!reads.has(e)){
   const current=ClipShelf.load(e.source).then(file=>{
     reads.delete(e);
     // Transfer ownership to the current reader. An idle summary must not hold a Blob.
     return file;
   }).catch(err=>{reads.delete(e);throw err});
   reads.set(e,current);
 }
 return reads.get(e);
}
async function storeEntry(entry,generation=catalogGeneration){
 if(Desktop.shared)throw Error('Shared replays are read-only.');
 const {raw,file}=entry;
 if(!generation)throw Error('Refresh the replay library before saving.');
 // Keep Classic serialized, but commit the source and summary together.
 // A save started before Clear must never recreate an orphaned copy.
 let source=entry.source,result;
 if(file){
   result=await Desktop.commitReplay(raw,file,null,generation);
   source=result.source;
   ClipShelf.rememberAsset(file,source);
 }else{
   if(!source)throw Error('Choose the original .slp file again.');
   result=await Desktop.replays('put?revision=1&generation='+encodeURIComponent(generation),JSON.stringify({raw,source}));
 }
 if(result.before===observed9)observed9=result.after;
 entry.source=source;entry.size=file?.size||entry.size;entry.remembered=true;delete entry.saveError;
}
function setPlayerPreference(){
 try{localStorage.setItem('studio-player',player)}catch{}
}
async function statusPreference(required=false){
 try{
   const state=await Desktop.replays('status?generation=1');
   remember=!!state.remember;db=true;
   if($('#persist'))$('#persist').checked=remember;
   return state.generation;
 }catch(e){catalogMessage=e.message;if(required)throw e}
}
// Use the same Activity bar in every tool. Quick reads finish without
// flashing the shelf, displacing recent jobs or generating notifications.
function catalogProgress(title,detail='Checking saved replays…',readOnly=true){
 let task,value;
 const open=()=>{
   task=StudioJobs.start({kind:'catalog',title,detail,transient:true,readOnly});
   task.update(detail,value);
 };
 const timer=readOnly?setTimeout(open,200):null;
 if(!readOnly)open();
 return {
   update(message,fraction){detail=message;value=fraction;task?.update(detail,value)},
   end(){clearTimeout(timer);task?.done()}
 };
}
async function migrateBrowser(task){
 // Leave v3 untouched. Migrate only an explicitly remembered collection,
 // once per profile, without re-importing it after Clear library.
 try{
  if(!remember||localStorage.getItem('studio-desktop-catalog-v4')||!indexedDB.databases)return;
  const dbs=await indexedDB.databases();
  if(dbs.some(d=>d.name==='MeleeStudio1')){
   const old=await req(indexedDB.open('MeleeStudio1',1));
   try{
    if(await req(old.transaction('settings').objectStore('settings').get('remember'))){
     const entries=await req(old.transaction('replays').objectStore('replays').getAll());
     for(const [i,e] of entries.entries()){
      if(!e.raw?.id||!e.file||real.has(e.raw.id))continue;
      task.update('Copying older replays · '+(i+1)+' / '+entries.length,i/entries.length);
      real.set(e.raw.id,e);await storeEntry(e);
     }
     savedPlayer ||=await req(old.transaction('settings').objectStore('settings').get('player'))||'';
    }
   }finally{old.close()}
  }
  localStorage.setItem('studio-desktop-catalog-v4','1');
 }catch(e){catalogMessage='Could not finish copying saved v3 replays. '+e.message}
}
async function restoreCatalog(since='',task=null,repair=false){
 // One snapshot can span hundreds of requests. Retry transient failures at
 // the same cursor, with a budget for the entire restore. A lost cursor
 // requires a fresh snapshot, never appending pages to the old prefix.
 const changed=Error('The library changed while loading. Refresh the library.');
 let remaining=4;
 async function read(route){
   for(let attempt=0;;attempt++){
     try{return await Desktop.replays(route)}
     catch(err){
       if(err.status===400&&route.startsWith('list?page=1&next=')&&
          err.message?.startsWith('Refresh the replay library.'))throw changed;
       if(err.name==='AbortError'||!remaining||attempt>=2||
          (err.status!=null&&![408,429,500,502,503,504].includes(err.status)))throw err;
       remaining--;
       task?.update('Retrying this page of saved replays…',null);
       await new Promise(resolve=>setTimeout(resolve,attempt?600:150));
     }
   }
 }
 try{return await restoreSnapshot(since,task,repair,read,changed)}
 catch(err){
   if(err!==changed)throw err;
   return restoreSnapshot('',task,repair,read,changed);
 }
}
async function restoreSnapshot(since,task,repair,read,changed){
 const incoming=new Map(),candidates=[];
 let route='list?page=1'+(repair?'&recover=1':since?'&since='+encodeURIComponent(since):'');
 let skipped=0,processed=0,state,next;
 task?.update(repair?'Finding saved copies…':since?'Checking for changes…':'Reading saved replays…',null);
 // A failed continuation must never replace a working catalog with a prefix.
 // Retain the already parsed objects on a full refresh of a large collection.
 do{
   const page=await (next||read(route));
   next=null;
   // A valid empty snapshot carries the same identity and retention fields
   // as a full one. Never interpret a truncated reply as Clear or opt-out.
   if(!page||!Array.isArray(page.entries)||typeof page.version!=='string'||
      typeof page.generation!=='string'||!page.generation||typeof page.remember!=='boolean'||
      (!page.remember&&page.total!==0)||(page.next!=null&&typeof page.next!=='string')||
      (page.delta!=null&&typeof page.delta!=='boolean')||(page.delta&&!since))
     throw Error('Incomplete replay list. Refresh the library to try again.');
   state ||={version:page.version,remember:page.remember,generation:page.generation,total:page.total,delta:page.delta};
   if(page.version!==state.version||page.remember!==state.remember||
     page.generation!==state.generation||page.total!==state.total||page.delta!==state.delta)
     throw Error('The library changed while loading. Refresh the library.');
   const omitted=page.skipped??0;
   const batch=page.entries.length+omitted;
   if(!Number.isSafeInteger(page.total)||!Number.isSafeInteger(omitted)||omitted<0||
      (page.next?(!batch||processed+batch>=page.total):processed+batch!==page.total))
     throw Error('Incomplete replay list. Refresh the library to try again.');
   skipped+=omitted;
   const compact=!Desktop.tuning?.legacy&&(page.total>5000||real.size>5000||incoming.size+real.size>5000);
   route=page.next?'list?page=1&next='+encodeURIComponent(page.next):'';
   // The cursor is serial. Request only one page ahead while we compact
   // the current rows, keeping the complete snapshot private until verified.
   if(compact&&route&&Desktop.tuning?.profile!=='eco'){
     next=read(route);
     next.catch(()=>{}); // The next await handles rejection, unless this page failed.
   }
   if(repair)for(const source of page.repair||[])candidates.push(source);
   for(const row of page.entries){
     const r=row.raw;
     if(!r?.id||typeof r.date!=='string'||typeof r.name!=='string'||!Array.isArray(r.players)||r.players.length!==2||
        r.players.some(p=>!p||typeof p.tag!=='string')||row.source?.key!=='replay-'+r.id){
       skipped++;
       if(repair&&row.source?.key)candidates.push(row.source);
       continue;
     }
     if(incoming.has(r.id))throw Error('Duplicate replay in the saved list. Refresh the library to try again.');
     const prior=real.get(r.id);
     if(prior&&currentAwardData(prior.raw))row.raw=prior.raw;
     if(compact&&row.raw!==prior?.raw)window.compactReplay(row.raw);
     if(Desktop.shared)row.source.shared=true;
     incoming.set(r.id,row);
   }
   processed+=batch;
   if(Desktop.shared&&!page.delta){sharedProgress=processed;sharedTotal=page.total}
   if(page.total)task?.update(processed.toLocaleString()+' / '+page.total.toLocaleString()+
     (page.delta?' changes':' saved entries'),processed/page.total);
 }while(route);
 // A clear in another window invalidates saved entries and outstanding
 // retries, including file handles that a previous import kept open.
 const cleared=catalogGeneration&&state.generation!==catalogGeneration;
 if(cleared&&state.delta)throw changed;
 // A verified empty change set needs no new player totals or DOM rebuild.
 if(!cleared&&state.delta&&state.version===since&&state.remember===remember&&!processed){
   catalogError='';db=true;return null;
 }
 if(cleared){
   if(typeof discardBatches==='function')discardBatches();
   resetRecovery();
   for(const [id,e] of real)if(e.remembered||e.saveError){
     if(e.file)ClipShelf.forget(e.file);
     real.delete(id);cache.delete(id);
   }
 }
 catalogGeneration=state.generation;
 db=true;remember=!!state.remember;
 for(const e of incoming.values()){
   const old=real.get(e.raw.id);
   if(old){old.size=e.size;old.source=e.source;old.remembered=true}
   else{e.remembered=true;real.set(e.raw.id,e)}
 }
 observed9=state.version||'';
 catalogError='';
 if(!state.delta){
   catalogSkipped=skipped;
   for(const [id,e] of real){
     if(!e.remembered||incoming.has(id))continue;
     if(e.file){ClipShelf.forget(e.file);e.source=null;e.remembered=false}
     else{real.delete(id);cache.delete(id)}
   }
 }else catalogSkipped+=skipped;
 let fixed=0;
 if(repair&&remember&&candidates.length){
   fixed=await rebuildEntries(candidates,task);catalogSkipped-=fixed;
 }
 if(Desktop.shared){sharedProgress=real.size;sharedTotal=real.size+catalogSkipped}
 if(!remember)pendingSync=null;
 return fixed;
}
// Shared mode is a read-only view over an independent catalog. The private
// vault and Preferences are never passed its revision or generation.
function describeSource(root){
 if(!Desktop.hasShared||demo)return;
 const box=root.querySelector('.libbox');
 if(!box)return;
 const shared=Desktop.shared;
 const line=document.createElement('div');
 line.className='row spread sh-library';
 const label=document.createElement('span');
 label.textContent=shared?'Shared replays · Read-only from your installed library':'Private development library';
 const change=document.createElement('button');
 change.className='btn';change.type='button';
 change.textContent=shared?'Switch to private library':'Open shared replays';
 change.onclick=Desktop.switchReplaySource;
 line.append(label,change);
 box.prepend(line);
 if(!shared)return;
 for(const b of box.querySelectorAll('[data-add],[data-folder],[data-clear]'))b.hidden=true;
 const persist=box.querySelector('#persist');
 if(persist)persist.closest('.row').hidden=true;
 if(restoring)return;
 const storage=box.querySelector('[data-storage9]');
 if(storage)storage.hidden=true;
 const actions=box.querySelector('[data-replay-refresh]');
 if(actions){
   const text=actions.parentElement.querySelector('span');
   if(text)text.textContent='Watch or export a match here. Use the private library to add files or save replay clips.';
 }
 const message=root.querySelector('.lib-empty');
 if(!pool.size&&!catalogError&&message){
   message.replaceChildren();
   const title=document.createElement('h2'),hint=document.createElement('p');
   title.textContent='No shared matches are available';
   hint.className='dim';
   hint.textContent='Open the installed app to check replay retention, or switch to the private library.';
   message.append(title,hint);
 }
 if(!pool.size){
   const desc=box.querySelector('h2 + p');
   if(desc)desc.textContent=catalogError?'Could not read the saved list. Use Refresh library to try again.':'Shared replays on this Windows account';
 }
}
let sharedTotal=0,sharedProgress=0;
function startDevelopmentSample(){
 if(globalThis.studioSoak!==true||!Desktop.shared)return;
 let errors=0,active=false;
 const count=()=>{errors++};
 window.addEventListener('error',count);
 window.addEventListener('unhandledrejection',count);
 async function sample(){
   if(active)return;
   active=true;
   try{await Desktop.sendHealth({ready:!restoring&&!!catalogGeneration&&!catalogError,
     failed:!!catalogError,hidden:document.hidden,total:sharedTotal,
     loaded:restoring?sharedProgress:real.size,errorCount:errors,
     jsHeapBytes:performance.memory?.usedJSHeapSize||0})}
   catch{}finally{active=false}
 }
 sample();
 setInterval(sample,20000);
}
let manualRefresh=null,manualAction=null;
let openingDetail='',openingBadge='…';
function paintOpeningBadge(){
 if(!restoring||demo)return;
 const badge=$('#navCount');
 if(!badge)return;
 badge.textContent=openingBadge;
 badge.title=openingDetail?'Opening replay library · '+openingDetail:'Opening replay library';
}
async function setup(){
 if(Desktop.shared)startDevelopmentSample();
 const activity=catalogProgress('Opening replay library');
 const meter={update(message,fraction,organizing=false){
   activity.update(message,fraction);
   openingDetail=message;
   // The badge shows work completed, never a partial library count.
   // Reset on retries and keep the last percentage during final indexing.
   if(!organizing){
     openingBadge=!Number.isFinite(fraction)?'…':fraction>0&&fraction<.01?'<1%':
       Math.min(99,Math.floor(fraction*100))+'%';
   }
   paintOpeningBadge();
   const label=$('[data-library-opening]');
   if(label)label.textContent=message;
 }};
 try{
   try{savedPlayer=localStorage.getItem('studio-player')||''}catch{}
   await Promise.all([readProfiles(true),StudioPrefs.poll().catch(()=>{}),
     Desktop.pending().then(m=>pendingSync=m).catch(()=>{}),restoreCatalog('',meter)]);
   meter.update('Organizing matches by player…',null,true);
   if(real.size>5000)await new Promise(resolve=>setTimeout(resolve,20));
   if(!Desktop.shared)await migrateBrowser(meter);
 }catch(err){
   catalogError='Could not open saved replays. Use Refresh library to retry. '+err.message;
   await statusPreference();
 }finally{
  restoring=false;activity.end();openingDetail='';openingBadge='…';
  if(pendingSync?.reported&&Date.now()-pendingSync.reported<20000)remoteProgress9(pendingSync,pendingSync.id);
  replayNotice()
 }
 if(!demo&&!processing){
   refresh();
   if(mode==='library'||real.size&&!isEditor(mode))render();
   else if(real.size&&isEditor(mode))Editor.catalogReady();
 }
 window.addEventListener('focus',()=>watchLibrary9(true));
 setInterval(watchLibrary9,4500);
}
function refreshCatalog(action){
 action=action==='repair'||action==='retry'?action:'refresh';
 if(manualRefresh){
   if(action===manualAction||action==='refresh')return manualRefresh;
   toast('Queued '+(action==='repair'?'Recover replays':'Retry saving')+' after the current library check.');
   const previous=manualRefresh;
   manualAction=action;
   const next=previous.then(()=>runManualRefresh(action)).finally(()=>{if(manualRefresh===next)manualRefresh=manualAction=null});
   return manualRefresh=next;
 }
 manualAction=action;
 const job=runManualRefresh(action).finally(()=>{if(manualRefresh===job)manualRefresh=manualAction=null});
 manualRefresh=job;
 return manualRefresh;
}
async function runManualRefresh(action){
 if(Desktop.shared&&action!=='refresh')return toast('Shared replays are read-only.');
 if(restoring)await startup;
 if(backgroundRefresh9)await backgroundRefresh9;
 if(loadingCatalog||processing||StudioJobs.has('sync')){toast('Check Activity for the current replay task.');return}
 if(demo)return;
 const repair=action==='repair',retry=action==='retry';
 loadingCatalog=true;
 const task=StudioJobs.start({kind:'sync',title:repair?'Recovering replays':retry?'Retrying saves':'Refreshing library',detail:'Checking saved replays…',open:openReplayLibrary,openLabel:'Open library'});
 try{
   await startup;
   const full=repair||retry||catalogError||catalogSkipped||!db||!catalogGeneration||Desktop.tuning?.legacy;
   const n=await restoreCatalog(full?'':observed9,task,repair);
   task.update('Updating players and filters…',null);
   await readProfiles();
   if((repair||retry)&&!remember)throw Error('Turn on Remember replays first.');
   if(retry){
     const failed=await retryEntries([...real.values()].filter(e=>e.saveError),task);
     if(failed)throw Error('Could not save '+failed+' replay(s). Check free space and retry.');
     await finishSyncMarker(retryMarker);
   }
   catalogMessage='';
   if(n!==null){refresh();showSyncedReplays()}
   const result=repair?(n?'Recovered '+n+' replay'+(n===1?'':'s')+'.':'No additional local copies could be recovered.')+
     (catalogSkipped||!real.size?' Scan your original Slippi folder for missing games.':''):
     retry?'Saved the pending replays.':n===null?'Replay library is up to date.':'Replay library refreshed.';
   task.done(result);
 }catch(e){catalogError=e.message;task.fail(e.message)}
 finally{loadingCatalog=false;replayNotice()}
}
function clearLocalCopies(keepOpen){
 for(const [id,e] of real){
   if(e.file)ClipShelf.forget(e.file);
   if(keepOpen&&e.file){e.remembered=false;e.source=null}
   else{real.delete(id);cache.delete(id)}
 }
}
async function toggleStore(on){
 if(Desktop.shared)throw Error('Shared replays are read-only.');
 if(restoring||loadingCatalog||processing||StudioJobs.has('sync'))throw Error('Wait for the current replay task to finish.');
 loadingCatalog=true;
 const meter=catalogProgress(on?'Saving replay library':'Updating replay storage','Changing replay settings…',false);
 try{
  if(!on){
   if(!confirm('Stop remembering replays across all desktop apps on this account? This clears the saved replay library. Original files and Shared clips stay intact.')){
     if($('#persist'))$('#persist').checked=remember;
     return;
   }
   discardBatches();await Desktop.replays('remember?on=false');remember=false;
   clearLocalCopies(true);resetRecovery();refresh();
   toast('Replay retention is off. Your original files and saved clips are intact.');
  }else{
   const enabled=await Desktop.replays('remember?on=true&generation=1');
   catalogGeneration=enabled.generation;remember=true;
   const failed=await retryEntries([...real.values()].filter(e=>!e.remembered||e.saveError),meter);
   if(failed)throw Error('Could not save '+failed+' replay(s). Use Retry saving.');
   setPlayerPreference();toast('Replay library saved for all desktop apps.');
  }
  catalogMessage='';
 }catch(e){catalogMessage=e.message;throw e}
 finally{loadingCatalog=false;meter.end();if(mode==='library')render();replayNotice()}
}
async function clearCatalog(){
 if(Desktop.shared)return toast('Shared replays are read-only.');
 if(restoring||loadingCatalog||processing||StudioJobs.has('sync'))return toast('Wait for the current replay task to finish.');
 loadingCatalog=true;
 const meter=catalogProgress('Clearing replay library','Removing saved library entries…',false);
 try{
  discardBatches();await Desktop.replays('clear');clearLocalCopies(false);resetRecovery();
  cache.clear();player='';alertLog=[];catalogMessage='';refresh();closeModal();go('library');
 }catch(e){closeModal();toast('Unable to clear the replay library. '+e.message)}
 finally{loadingCatalog=false;meter.end();replayNotice()}
}
