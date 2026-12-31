 // Profile is shared across apps. Never turn a settings failure into a failed export.
 const fallbackTuning={profile:'classic',parallelLimit:1,height:1080,legacy:true,syncWorkers:1};
 let tuning=fallbackTuning,lastMatch=null,lastSaved=null,lastExport=null;
 const profiles={
   balanced:['Balanced · recommended','Automatic encoder selection and one export at a time. A good starting point for 8 GB PCs.'],
   quick:['Fast Dolphin · 528p60','Renders matches and Finder clips at 528p with 60 frames per second and audio. Fine details are softer in previews and exports. For sharper footage, switch to Balanced and reopen the match.'],
   potato:['Potato PC','Full matches at 720p60. Uses one replay worker, up to two CPU encoding threads and one export at a time.'],
   eco:['Eco','Keeps 1080p60 with fewer CPU workers and one export at a time.'],
   performance:['Performance','More CPU workers. Can export two short clips together when memory allows.'],
   maximum:['Maximum','Uses the largest CPU budget. Can export two short clips together when memory allows.'],
   custom:['Custom','Set limits separately. Studio can reduce simultaneous work on smaller PCs or when memory runs low.'],
   classic:['Classic (v4)','Original CPU encoding, whole-file loading and one export at a time. Skips encoder tests and newer processing features.']
 };
 const chips={libx264:'CPU · x264',h264_nvenc:'NVIDIA · NVENC',h264_qsv:'Intel · Quick Sync',h264_amf:'AMD · AMF'};
 async function refreshPerformance(){
   try{tuning=await request('performance')}catch{tuning=fallbackTuning}
   return tuning;
 }
 function canChooseGL(p){
   return !p.legacy&&((p.profile==='balanced'&&p.height===1080)||(p.profile==='quick'&&p.height===528));
 }
 function performanceOptions101(p){
   if(p.profile==='potato'||p.profile==='quick'||p.profile==='classic')return '';
   if(p.profile!=='custom')return `
     <label class="ds-opt"><input type="checkbox" data-perf-option="legacy" ${p.legacy?'checked':''}> Keep v10 behavior</label>
     ${p.legacy?'<p>Uses v10 replay imports, rendering and job scheduling. Automatic folder sync is paused. Switch this off for the new optimizations.</p>':''}`;
   const c=p.custom;
   // The recommended CPU thread count depends on the machine, not saved overrides.
   const select=(key,label,items)=>{
     const first=p.customDefaults[key];
     items.sort(([a],[b])=>Number(b===first)-Number(a===first));
     return `<label class="ds-field">${label}<select data-perf-option="${key}">${items.map(([n,title])=>'<option value="'+n+'" '+(n===c[key]?'selected':'')+'>'+title+'</option>').join('')}</select></label>`;
   };
   const threads=Array.from({length:Math.min(32,p.cores)},(_,i)=>[i+1,i+1]);
   return `<div class="ds-grid" style="margin-top:14px;margin-bottom:12px">
     ${select('height','Dolphin match & Finder',[[1080,'1080p · 60 fps'],[720,'720p · 60 fps']])}
     ${select('threads','CPU encoder threads',threads)}
     ${select('syncWorkers','Replay workers',[[1,'1'],[2,'Up to 2'],[4,'Up to 4']])}
     ${select('exports','Short clip exports',[[1,'One at a time'],[2,'Up to 2 at once']])}
    </div>
    <label class="ds-opt"><input type="checkbox" data-perf-option="superfast" ${c.superfast?'checked':''}> Faster CPU encoding · larger files</label>
    ${c.exports>p.parallelLimit||c.syncWorkers>p.syncWorkers?'<p>Some limits are reduced for this PC. Two simultaneous exports need 8 logical CPUs, 12 GB RAM and 3 GB free. Four replay workers need 8 logical CPUs and more than 4 GB free.</p>':''}`;
 }
 function timing(ms){
   const seconds=(ms/1000).toFixed(1);
   return ms<60000?seconds+'s':Math.floor(ms/60000)+'m '+Math.floor(ms/1000)%60+'s';
 }
 function recordExport(start,count){
   lastExport=(count===1?'One MP4 saved':count+' MP4s saved')+' in '+timing(performance.now()-start);
 }
 function recordMatch(j,start){
   const took=timing(performance.now()-start);
   const capture=j.overlapped?'setup, Dolphin and video encoding':'setup and Dolphin';
   const encoding=j.overlapped?'audio and final checks':tuning.profile==='classic'?'video encoding':'video encoding and any tests';
   const info=j.cached?'Opened saved match in '+took:
     'Full match prepared in '+took+' · '+timing(j.captureMS||0)+' for '+capture+' · '+timing(j.encodeMS||0)+' for '+encoding+' · '+timing(j.saveMS||0)+' to verify, save and clean up';
   lastMatch=info;
   if(!j.cached)lastSaved=info;
 }
 async function performancePanel(){
   if(dlg.open)return;
   try{tuning=await request('performance')}catch(e){api.toast(e.message);return}
   if(dlg.open)return;
   function show(p,message=''){
     const classic=p.profile==='classic';
     const results=(p.results||[]).map(r=>`<div class="ds-encoder"><span>${esc(chips[r.encoder]||r.encoder)}</span><b>${r.ok?Number(r.fps).toFixed(1)+' fps':'Unavailable'}</b></div>`).join('');
     const details=classic?'CPU · x264':p.tested?(chips[p.encoder]||p.encoder):'Automatic';
     page('Performance',`<p>Library replays use the full match. Combo Finder shortcuts in Ghost Inputs record the combo by default. Changes apply across Studio on this Windows account. Reopen a match to use new settings.</p>
       <label class="ds-field">Mode<select data-perf-profile>${Object.entries(profiles).map(([k,v])=>`<option value="${k}" ${k===p.profile?'selected':''}>${v[0]}</option>`).join('')}</select></label>
       <p class="ds-perf-detail">${profiles[p.profile][1]}</p>
       ${performanceOptions101(p)}
       ${canChooseGL(p)?`<label class="ds-opt"><input type="checkbox" data-match-gl ${matchOpenGL?'checked':''}> Use OpenGL for full matches in this window</label>
       <p>Can shorten long renders. The first picture may take longer. Switching renderers can require a fresh capture. Turn this off if playback looks wrong.</p>`:''}
       <div class="ds-perf-box"><strong>${esc(details)}</strong>
       <div class="ds-value">${p.cores} logical CPUs · ${p.threads} CPU encoder threads${p.freeMB?' · '+(p.freeMB/1024).toFixed(1)+' GB free':''}</div>
       <div class="ds-value">${p.parallelLimit===2?'Up to 2 short exports together':'One export at a time'} · ${p.height}p / 60 fps match</div>
       <div class="ds-value">${p.legacy?'Original replay processing':p.syncWorkers+' replay worker'+(p.syncWorkers===1?'':'s')}${p.superfast?' · Faster CPU preset':''}</div></div>
       ${classic?'':p.tested?`<div data-perf-results>${results}</div><p>${p.height}p encoder test · Higher is faster. Match preparation and clip export also depend on Dolphin and the effects you use.</p>`:
       '<p>Test now or let the first new render choose the fastest working encoder. The first test adds a short wait.</p>'}
       ${[...new Set([lastExport,lastMatch,lastSaved].filter(Boolean))].map(line=>'<p class="ds-perf-log">'+esc(line)+'</p>').join('')}
       <p class="ds-warn" role="status" data-perf-message>${esc(message)}</p>`,
       (classic?'':btn('test','Test encoders'))+btn('ok','Done',true));
     const field=find('[data-perf-profile]');
     const gl=find('[data-match-gl]');
     if(gl)gl.onchange=()=>{
       matchOpenGL=gl.checked;
       invalidateMatches();
       find('[data-perf-message]').textContent='Applies when you reopen a full match. Your Dolphin settings are unchanged.';
     };
     const run=async(route,testing,option='')=>{
       const y=dlg.scrollTop;
       for(const el of dlg.querySelectorAll('button,select,input'))el.disabled=true;
       dlg.oncancel=e=>e.preventDefault();
       find('[data-perf-message]').textContent=testing?'Testing '+p.height+'p video on this PC…':'Saving…';
       try{
         tuning=await request('performance/'+route);
         if(!testing)window.dispatchEvent(new Event('performance101'));
         show(tuning,testing?'Test complete. Results saved for this mode.':'Saved.');
         if(option)dlg.scrollTop=y;
         (option&&find('[data-perf-option="'+option+'"]')||find('[data-perf-profile]')).focus({preventScroll:true});
       }catch(e){show(await refreshPerformance(),e.message)}
     };
     field.onchange=()=>run('set?profile='+encodeURIComponent(field.value),false);
     for(const el of dlg.querySelectorAll('[data-perf-option]')){
       el.onchange=()=>{
         const key=el.dataset.perfOption;
         const value=el.type==='checkbox'?Number(el.checked):el.value;
         run('set?'+new URLSearchParams({profile:p.profile,[key]:value}),false,key);
       };
     }
     if(!classic)action('test',()=>run('benchmark',true));
     action('ok',()=>dlg.close());
   }
   show(tuning);
 }
 // Opaque tickets address a single immutable video. MP4 sample reads use
 // bounded byte ranges, even when the underlying game is several GB long.
 async function streamFile(query){
   const info=await request('stream-ticket?'+new URLSearchParams(query));
   async function read(start,end){
     if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>info.size||end<=start)throw Error('Invalid recording range.');
     const response=await fetch(info.url,{headers:{Range:'bytes='+start+'-'+(end-1)}});
     if(response.status!==206)throw Error('Recording unavailable. Reopen the match.');
     const data=await response.arrayBuffer();
     if(data.byteLength!==end-start)throw Error('Incomplete video range.');
     return data;
   }
   return {name:info.name,size:info.size,type:info.type,lastModified:info.modified,
     streamURL:info.url,ticket:info.ticket,read,arrayBuffer:()=>read(0,info.size),
     adopt:()=>request('stream-adopt?ticket='+info.ticket)};
 }
 function lazyAudio(file){
   let audio;
   const materialize=()=>audio||=(request('stream-audio?ticket='+file.ticket,null,true)
     .catch(e=>{audio=null;throw e}));
   return {name:'Game audio.m4a',type:'audio/mp4',materialize,
     arrayBuffer:async()=>(await materialize()).arrayBuffer()};
 }
 async function jobVideo(id,j){
   if(tuning.profile!=='classic'){
     try{return await streamFile({id})}catch{/* Fall back to the original whole-file path. */}
   }
   const blob=await request('source?id='+id,null,true);
   return new File([blob],j.name||'Match.mp4',{type:'video/mp4'});
 }
