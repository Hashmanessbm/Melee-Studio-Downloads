// A serial queue in the window that owns the selected files. Never store
// file handles, names, paths or exception text in the on-disk history.
const intake={active:null,paused:false,waiting:[],history:[],lists:[],issues:[],sequence:0};
function drawBatches(){
 const shelf=document.querySelector('.worklist');
 if(!shelf)return;
 let panel=shelf.querySelector('.intake-controls');
 if(!panel){
   panel=document.createElement('div');panel.className='intake-controls';
   shelf.querySelector('header').after(panel);
 }
 const waiting=intake.waiting;
 panel.hidden=!(intake.active||waiting.length||intake.paused);
 panel.replaceChildren();
 StudioJobs.queue?.(waiting.length,intake.paused);
 if(panel.hidden)return;
 const line=document.createElement('div');line.className='intake-bar';
 const status=document.createElement('span');
 status.textContent=(intake.active?'This window · '+intake.active.label:'This window')+
   ' · '+waiting.length+' waiting'+(intake.paused?' · '+(intake.active?'Pausing after batch':'Paused'):'');
 const b=document.createElement('button');b.className='link';b.type='button';
 b.dataset.batchPause='';b.textContent=intake.paused?'Resume queue':'Pause after batch';
 b.onclick=()=>{intake.paused=!intake.paused;drawBatches();pumpBatches()};
 line.append(status,b);panel.append(line);
 if(intake.active?.waiting){
   const item=intake.active,stop=document.createElement('button');
   stop.textContent='Cancel waiting import';stop.className='link';stop.type='button';
   stop.onclick=()=>{item.skip=true;stop.disabled=true;stop.textContent='Canceled'};
   line.append(stop);
 }
 if(waiting.length){
   const list=document.createElement('div');list.className='intake-waiting';
   for(const item of waiting){
     const row=document.createElement('div'),cancel=document.createElement('button');
     row.className='intake-bar';row.textContent=item.label;
     cancel.type='button';cancel.className='link';cancel.textContent='Cancel batch';
     cancel.dataset.batchCancel=String(item.number);
     cancel.onclick=()=>dropBatch(item,'Batch canceled.');
     row.append(cancel);list.append(row);
   }
   panel.append(list);
 }
}
function dropBatch(item,message){
 const i=intake.waiting.indexOf(item);
 if(i<0)return;
 intake.waiting.splice(i,1);
 item.folder?.stop?.();
 if(item.report)Object.assign(item.report,{stopped:true,firstError:message});
 item.finish([]);
 if(!intake.waiting.length&&!intake.active)intake.paused=false;
 drawBatches();toast(message);
}
function discardBatches(){
 intake.paused=false;
 for(const item of [...intake.waiting])dropBatch(item,'Waiting import canceled because storage changed.');
 intake.history=[];intake.lists=[];intake.issues=[];
 resultTrail.clear();scene9.clear();libraryViews.clear();
 drawBatches();
}
async function pumpBatches(){
 if(intake.active||intake.paused)return;
 while(intake.waiting.length&&!intake.paused){
   const item=intake.active=intake.waiting.shift();
   item.waiting=true;
   drawBatches();
   try{
     const ids=await processBatch(item);
     item.finish(ids);
   }catch(e){
     const message=e.message||'Replay import failed.';
     if(item.report)item.report.firstError=message;
     toast(message);item.finish([]);
   }finally{
     intake.active=null;
     drawBatches();
   }
 }
}
function importFiles(files,report=null,folder=null){
 const list=Array.from(files).filter(f=>/\.slp$/i.test(f.name));
 // Do not let a selection outlive an in-progress opt-out or reset.
 if(loadingCatalog&&!(typeof manualRefresh!=='undefined'&&manualRefresh||typeof backgroundRefresh9!=='undefined'&&backgroundRefresh9)){
   const message='Replay storage is changing. Wait for Activity to finish before importing.';
   if(report)report.firstError=message;
   toast(message);return Promise.resolve([]);
 }
 const number=++intake.sequence;
 const label='Batch '+number+' · '+(folder?.retry?'Retry':folder?.auto?'Auto-sync':folder?'Folder':list.length.toLocaleString()+(list.length===1?' replay':' replays'));
 const origin=$('#module'),stamp=typeof catalogGeneration==='undefined'?null:catalogGeneration;
 return new Promise(finish=>{
   intake.waiting.push({number,label,origin,stamp,list,report,folder,finish});
   if(intake.active||intake.paused){drawBatches();toast(label+' queued. Open Activity for controls.')}
   pumpBatches();
 });
}

function sizeText(n){
 const mb=n/1048576;
 return mb>=1024?(mb/1024).toFixed(2)+' GB':mb<1?Math.ceil(mb*1024)+' KB':Math.ceil(mb).toLocaleString()+' MB';
}
function intakeEstimate(files,count,known){
 let bytes=0,extra=0,duplicates=0;
 for(let i=0;i<count;i++){
   const f=files[i],size=Number(f.size)||0;
   bytes+=size+16384;
   if(known.has(f.name+'\n'+size))duplicates++;
   else extra+=size+16384;
 }
 return {bytes,extra,duplicates};
}
function estimateAt(bar,files,count){
 if(!files||!Desktop.syncReport)return;
 const hint=document.createElement('small');hint.className='import-estimate';
 bar.querySelector('div').append(hint);
 const known=new Set();
 for(const e of real.values())if(e.remembered&&e.source)known.add(e.raw.name+'\n'+e.size);
 let free=-1;
 const change=()=>{
   const n=count(),{bytes,extra,duplicates}=intakeEstimate(files,n,known);
   hint.textContent=remember?
    'About '+sizeText(extra)+' additional · '+duplicates.toLocaleString()+' likely duplicates by name and size. Allow '+sizeText(bytes)+' if all are new, including estimated library data.'+
    (free>=0?' '+sizeText(free)+' free.':' Free space unavailable.')+
    (free>=0&&extra>free?' Space may run out. Choose fewer files or free up space.':''):
    'Session only · Remember replays is off. Games disappear on close. Large imports can use substantial memory.';
   hint.classList.toggle('space-low',!remember||free>=0&&extra>free);
 };
 change();
 bar.querySelector('select')?.addEventListener('change',change);
 Desktop.syncReport('?space=1').then(x=>{free=x.freeMB*1048576;if(bar.isConnected)change()}).catch(()=>{});
}
function confirmSelection(files,control){
 const bar=document.createElement('section');
 bar.id='sync-range';bar.setAttribute('aria-label','Review selected files');
 bar.innerHTML='<div><strong></strong></div><div class="sync-pick"><button type="button" class="btn" data-action="cancel">Cancel</button><button type="button" class="btn primary" data-action="read">Import</button></div>';
 bar.querySelector('strong').textContent=files.length.toLocaleString()+' selected replays';
 $('#status').after(bar);
 estimateAt(bar,files,()=>files.length);
 bar.scrollIntoView({block:'nearest'});
 return new Promise(resolve=>{
   const done=ok=>{control.cancelChoice=null;bar.remove();resolve(ok)};
   control.cancelChoice=()=>done(false);
   bar.querySelector('[data-action=cancel]').onclick=control.cancelChoice;
   bar.querySelector('[data-action=read]').onclick=()=>done(true);
   bar.onkeydown=e=>{if(e.key==='Escape')done(false)};
 });
}

// Retain only immutable base names for successful imports. Pages are
// materialized on demand, even for a six-figure batch.
function recordFile(run,meta,kind){
 if(!Desktop.syncReport)return;
 if(!run.names.has(kind))run.names.set(kind,[]);
 run.names.get(kind).push(meta.name);
}
function noteProblem(run,meta,error,save,id){
 const message=String(error?.message||'Could not read replay').slice(0,320);
 const kind=save?'failed':/not found|missing|disappear|no such file|unavailable|could not find|no longer available/i.test(message)?'missing':
   /unsupported|singles|standard uncompressed|too few frames|parse|invalid event|invalid replay|over 160 MB|too short|unsupported format|incomplete|truncated|header/i.test(message)?'unsupported':'failed';
 run[kind]++;
 recordFile(run,meta,kind==='missing'?'Missing':kind==='unsupported'?'Unsupported':'Failed');
 if(run.issues.length<100)run.issues.push({name:meta.name,message,kind,id,retry:!save&&!meta.studioCheck8?meta:null});
 // Retry uses original selections or a fresh scan limited to matching
 // file identities. Never retain the underlying bytes of a folder import.
 if(!save&&!meta.studioCheck8)run.retry.push(meta);
}
async function finishReport(run,folder,stats){
 if(!Desktop.syncReport||run.conflict||!stats.total||!run.generation)return;
 const row={source:folder?.retry?'Retry':folder?.auto?'Auto':folder?'Folder':'Files',
   total:stats.total,saved:stats.saved,duplicate:stats.duplicates,repaired:run.repaired,
   failed:run.failed,unsupported:run.unsupported,missing:run.missing,stopped:stats.stopped,when:Date.now()};
 if(run.names.size){
   intake.lists.unshift({row,names:run.names});
   intake.lists.length=Math.min(intake.lists.length,3);
 }
 if(run.issues.length){
   const pack={row,issues:run.issues,retry:run.retry,folder:!!folder,saveErrors:stats.saveErrors};
   // Keep the most recent issue details for each of the last few failed
   // batches. Successful auto-syncs should not hide a manual failure.
   intake.issues.unshift(pack);intake.issues.length=Math.min(intake.issues.length,4);
 }
 if(remember){
   try{intake.history=await Desktop.syncReport('?generation='+encodeURIComponent(run.generation),row)}
   catch{intake.history=[row,...intake.history].slice(0,12)}
 }else intake.history=[row,...intake.history].slice(0,12);
}
function describeReport(r){
 const count=n=>Number(n||0).toLocaleString();
 return [new Date(r.when).toLocaleString(),r.source,count(r.total)+' selected',count(r.saved)+' saved',
   count(r.duplicate)+' already loaded',count(r.repaired)+' repaired',count(r.missing)+' missing',
   count(r.unsupported)+' unsupported',count(r.failed)+' failed',r.stopped?'interrupted':''].filter(Boolean).join(' · ');
}
function fileBreakdown({row,names}){
 const block=document.createElement('details');
 block.innerHTML='<summary>Files · '+esc(new Date(row.when).toLocaleString())+' · '+row.total.toLocaleString()+' selected</summary>'+
   '<div class="file-report"><select aria-label="File status"></select><input type="search" placeholder="Find a file" aria-label="Find a file">'+
   '<button type="button" class="link" data-prev>Previous</button><button type="button" class="link" data-next>Next</button></div>'+
   '<small role="status"></small><ol></ol>';
 const select=block.querySelector('select'),input=block.querySelector('input'),list=block.querySelector('ol');
 for(const [key,files] of names)select.add(new Option(key+' ('+files.length.toLocaleString()+')',key));
 const prev=block.querySelector('[data-prev]'),next=block.querySelector('[data-next]');
 let offset=0,shown=[];
 function draw(){
   const end=Math.min(shown.length,offset+25);
   list.start=offset+1;
   list.innerHTML=shown.slice(offset,end).map(name=>'<li>'+esc(name)+'</li>').join('');
   block.querySelector('small').textContent=shown.length?(offset+1)+'–'+end+' of '+shown.length.toLocaleString():'No matching files';
   prev.disabled=!offset;next.disabled=end>=shown.length;
 }
 function filter(){
   offset=0;
   const text=input.value.trim().toLowerCase(),files=names.get(select.value);
   shown=text?files.filter(name=>name.toLowerCase().includes(text)):files;
   draw();
 }
 select.onchange=input.oninput=filter;
 prev.onclick=()=>{offset-=25;draw()};
 next.onclick=()=>{offset+=25;draw()};
 block.ontoggle=()=>{if(block.open)filter()};
 return block;
}
function mountImportSummary(box){
 if(Desktop.shared)return;
 const btn=document.createElement('button');btn.type='button';btn.className='link';btn.dataset.syncHistory='';
 btn.textContent='Sync history';box.querySelector('.sh-library').append(btn);
 btn.onclick=async()=>{
   if(remember)try{intake.history=await Desktop.syncReport()}catch{}
   const history=intake.history.map(describeReport);
   modal('Sync history','<section class="sync-report"><p class="dim">Latest 12 batches. File details and retry selections stay in the importing window.</p>'+
    (history.length?'<button class="btn" type="button" data-copy-summary>Copy summary without file names</button>':'<p>No completed imports yet.</p>')+
    '<div data-import-issues></div><div data-import-lists></div>'+history.map(t=>'<p>'+esc(t)+'</p>').join('')+'</section>');
   const copy=pop.querySelector('[data-copy-summary]');
   if(copy)copy.onclick=async()=>{
     const text=history.join('\n');
     try{await navigator.clipboard.writeText(text);copy.textContent='Copied'}catch{
       const field=document.createElement('textarea');field.value=text;copy.replaceWith(field);field.select()
     }
   };
   for(const pack of intake.lists)pop.querySelector('[data-import-lists]').append(fileBreakdown(pack));
   for(const pack of intake.issues){
     const {row,issues,retry,folder,saveErrors}=pack;
     const block=document.createElement('details');
     block.innerHTML='<summary>'+esc(new Date(row.when).toLocaleString())+' · '+(row.missing+row.unsupported+row.failed)+(row.missing+row.unsupported+row.failed===1?' issue':' issues')+'</summary>'+
       (saveErrors?'<button class="btn" type="button" data-save-retry>Retry unsaved games</button> ':'')+
       (retry.length?'<button class="btn" type="button" data-file-retry>Retry skipped files ('+retry.length+')</button> <button type="button" class="link" data-file-replace>Choose corrected files</button>':'')+
       issues.map((x,i)=>'<p><b>'+esc(x.name)+'</b> · '+esc(x.message)+
        (x.id||x.retry?' <button class="link" type="button" data-single-retry="'+i+'">Retry this file</button>':'')+'</p>').join('')+
       (issues.length===100?'<small>Showing the first 100 issues.</small>':'');
     block.querySelectorAll('[data-single-retry]').forEach(btn=>btn.onclick=()=>{
       const issue=issues[+btn.dataset.singleRetry];
       const f=issue.id?real.get(issue.id)?.file:issue.retry;
       if(!f){btn.textContent='Recheck the original folder';btn.disabled=true;return}
       closeModal();
       if(!issue.id&&folder)Desktop.scan(null,0,[f]);
       else importFiles([f]);
     });
     block.querySelector('[data-save-retry]')?.addEventListener('click',()=>{closeModal();refreshCatalog('retry')});
     block.querySelector('[data-file-retry]')?.addEventListener('click',()=>{
       closeModal();
       if(folder)Desktop.scan(null,0,retry);
       else importFiles(retry);
     });
     block.querySelector('[data-file-replace]')?.addEventListener('click',()=>{
       const input=document.createElement('input');
       input.type='file';input.multiple=true;input.accept='.slp';
       input.onchange=()=>{
         const failed=new Set(retry.map(f=>f.name.toLowerCase()));
         const files=Array.from(input.files).filter(f=>failed.has(f.name.toLowerCase()));
         if(!files.length){
           const msg=document.createElement('p');msg.textContent='Select a file with the same name as one of the skipped replays.';block.prepend(msg);return;
         }
         closeModal();importFiles(files);
       };
       input.click();
     });
     pop.querySelector('[data-import-issues]').append(block);
   }
 };
}
