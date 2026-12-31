const scene9=new Map();
const sceneKey9=m=>JSON.stringify([m,player,demo]);
const sceneList9=['library','clips','speed','dna','rivals','punish','achievements','wrapped'];
function snapshot9(track=false){
 const el=$('#module');if(!el||!sceneList9.includes(mode))return;
 const selectors=['[data-period]','[data-wrap-fighter]','[data-tier]','[data-report-name]'];
 scene9.set(el.dataset.scene9||sceneKey9(mode),{
   y:window.scrollY,inner:el.parentElement.scrollTop,main:document.querySelector('main')?.scrollTop,
   focus:el.captureAnalysis?.(),
   fields:selectors.map(q=>[q,el.querySelector(q)?.value]),
   chapter:el.querySelector('[data-wrap-page][aria-pressed=true]')?.dataset.wrapPage,
   tab:el.querySelector('[data-board][aria-pressed=true]')?.dataset.board,
   filter:el.querySelector('.aw-shell [data-filter][aria-pressed=true]')?.dataset.filter,
   match:el.querySelector('[data-match][data-resumed]')?.dataset.match,
   listY:el.querySelector('.dc-results,.sp-results,.matchlist')?.scrollTop,
   extra:el.capture9?.()
 });
 if(track)rememberSpot(el,scene9.get(el.dataset.scene9||sceneKey9(mode)));
 if(scene9.size>100)scene9.delete(scene9.keys().next().value);
}
function resume9(s,root){
 if(!s)return;
 const choose=(key,val)=>{if(val)for(const b of root.querySelectorAll('[data-'+key+']'))if(b.getAttribute('data-'+key)===val&&b.getAttribute('aria-pressed')!=='true'){b.click();break}};
 choose('board',s.tab);
 for(const [q,v] of s.fields){
   const e=root.querySelector(q);
   if(v==null||!e||e.value===v||e.options&&![...e.options].some(o=>o.value===v))continue;
   e.value=v;e.dispatchEvent(new Event(e.options?'change':'input',{bubbles:true}));
 }
 choose('wrap-page',s.chapter);
 if(s.filter&&s.filter!=='all')root.querySelector('.aw-shell [data-filter="'+s.filter+'"]')?.click();
 root.restore9?.(s.extra);
 if(s.match)markMatch(root,s.match);
 requestAnimationFrame(()=>{if(!root.isConnected)return;
   const list=root.querySelector('.dc-results,.sp-results,.matchlist');
   if(list&&s.listY!=null)list.scrollTop=s.listY;
   window.scrollTo(0,s.y);root.parentElement.scrollTop=s.inner;
   const pane=document.querySelector('main');if(pane)pane.scrollTop=s.main||0;
 });
}
let observed9='',checking9=null,backgroundRefresh9=null,refreshPrefs9=false,checkProfiles9=false;
let retryAt9=0,failures9=0,watchError9='';
let remoteSync9;
function remoteProgress9(sync,pendingID){
 if(remoteSync9&&remoteSync9.id!==sync?.id){
   remoteSync9.task.done();
   remoteSync9=null;
   replayNotice();
 }
 if(pendingID!==undefined&&pendingSync?.id&&pendingSync.id!==pendingID){
   pendingSync=null;replayNotice();
 }
 if(!sync)return false;
 const now=performance.now();
 if(!remoteSync9){
   const task=StudioJobs.start({kind:'catalog',title:sync.app?'Syncing in '+sync.app+' · other window':'Syncing in another window',transient:true,readOnly:true,initial:sync.done/sync.count});
   remoteSync9={id:sync.id,task,last:now,done:sync.done};
   replayNotice();
 }
 const session=remoteSync9;
 session.task.update('Checked '+sync.done.toLocaleString()+' / '+sync.count.toLocaleString()+' files',sync.done/sync.count);
 // Save work in the second window. Rebuild views periodically, or on the
 // next poll after completion. A manual refresh always works immediately.
 if(now-session.last>=45000||sync.done-session.done>=8000){
   session.last=now;session.done=sync.done;return false;
 }
 return true;
}
function canWatchLibrary9(){
 return !restoring&&!processing&&!loadingCatalog&&!demo&&!document.hidden&&!StudioJobs.has('sync')&&!document.querySelector('dialog[open]');
}
function watchLibrary9(focused=false){
 if(focused)checkProfiles9=true;
 if(checking9||!canWatchLibrary9()||performance.now()<retryAt9)return checking9;
 // Focus and the timer share one read. An import that arrives while we
 // apply another window's changes can wait for that same read to finish.
 checking9=pollLibrary9().finally(()=>{checking9=null});
 return checking9;
}
async function pollLibrary9(){
 try{
  const before=observed9;
  let {catalog,changed,syncing,pendingID}=await StudioPrefs.poll();
  if(Desktop.shared){
    const state=await Desktop.replays('status?generation=1');
    catalog=state.version;syncing=null;pendingID='';
    if(state.generation!==catalogGeneration||state.remember!==remember)catalog=null;
  }
  if(changed)refreshPrefs9=true;
  // A folder scan owns the sync job even while its range picker is open.
  // A completed local write can also make this status response stale.
  if(!canWatchLibrary9()||before!==observed9)return;
  const defer=remoteProgress9(syncing,pendingID);
  if((observed9!==catalog&&!defer)||!catalogGeneration){
    let meter;
    loadingCatalog=true;
    backgroundRefresh9=checking9;
    try{
     meter=catalogProgress('Updating replay library');
     const updated=await restoreCatalog(Desktop.tuning?.legacy?'':observed9,meter);
     meter.update('Updating players and filters…',null);
     checkProfiles9=false;
     await readProfiles();
     if(updated!==null||refreshPrefs9){refresh();showSyncedReplays()}
    }finally{backgroundRefresh9=null;loadingCatalog=false;meter?.end();replayNotice()}
  }else{
   if(checkProfiles9){
    checkProfiles9=false;
    await readProfiles();
    if(!canWatchLibrary9())return;
   }
   if(refreshPrefs9&&document.activeElement?.matches('input,textarea,select'))return;
   if(refreshPrefs9&&['achievements','dna'].includes(mode)){
    snapshot9();const old=scene9.get(sceneKey9(mode));
    if(old?.focus)api.focus={syncAnalysis:old.focus};
    render();resume9(old,$('#module'));
   }
  }
  refreshPrefs9=false;
  failures9=retryAt9=0;
  if(watchError9&&catalogError===watchError9){catalogError='';replayNotice()}
  watchError9='';
 }catch(e){
  if(remoteSync9)remoteProgress9(null);
  // Leave manual Refresh available while an offline bridge or failed
  // continuation backs off. Never erase a separate recovery warning.
  retryAt9=performance.now()+Math.min(30000,3000*2**Math.min(failures9++,4));
  if(!catalogError||catalogError===watchError9){catalogError=watchError9=e.message;replayNotice()}
 }
}
