(() => {
 'use strict';
 const supplied=new URLSearchParams(location.hash.slice(1)).get('session');
 let secret=supplied;
 try{if(supplied)sessionStorage.setItem('MeleeStudioSession',supplied);else secret=sessionStorage.getItem('MeleeStudioSession')}catch{}
 if(supplied)history.replaceState(null,'',window.studioSoak?location.pathname+'#library':location.pathname+'#ghost');
 // Only the local developer build advertises an installed replay source.
 // Use a per-window switch so a new launch always opens the shared catalog.
 const hasShared=window.studioSharedSource===true;
 let fromShared=hasShared;
 if(hasShared){
   try{
     if(supplied)sessionStorage.removeItem('studio-private-window');
     fromShared=sessionStorage.getItem('studio-private-window')!=='1';
   }catch{}
 }
 function switchReplaySource(){
   if(!hasShared)return;
   if(running||window.StudioJobs?.has('sync')||window.StudioJobs?.has('render')){
     api.toast('Wait for the active job to finish before switching libraries.');return;
   }
   try{
     if(sessionStorage.getItem('MeleeStudioSession')!==secret)throw Error();
     sessionStorage.setItem('studio-private-window',fromShared?'1':'0');
   }catch{api.toast('Could not switch libraries. Reopen Studio.');return}
   location.reload();
 }
 function replayRequest(op,body){
   if(!fromShared)return request('replays/'+op,body);
   if(op.startsWith('list?page=1')&&!op.includes('recover='))return request('shared/'+op);
   if(op==='status'||op==='status?generation=1')return request('shared/status');
   return Promise.reject(Error('The installed replay library is read-only in this build.'));
 }
 function sharedReplay(source){
   if(!fromShared||source?.shared!==true)throw Error('Open the shared replay library to load this match.');
   return request('shared/asset?key='+encodeURIComponent(source.key),null,true);
 }
 function sendHealth(sample){
   if(window.studioSoak===true)return request('night',JSON.stringify(sample));
 }
 let api,config,running=false;
 const wait=ms=>new Promise(done=>setTimeout(done,ms));
 const esc=s=>api.esc(s);
 async function request(route,body,raw=false){
   let res;
   try{res=await fetch('/api/'+route,{method:'POST',headers:{'X-Studio-Session':secret||''},body})}
   catch{throw Error('The local app stopped responding. Reopen Melee Studio.exe.')}
   if(!res.ok)throw Object.assign(Error((await res.text()).slice(0,900)||'The local app could not complete this action.'),{status:res.status,needsSetup:res.headers?.get?.('X-Studio-Setup')==='1'});
   return raw?res.blob():res.json();
 }
 const dlg=document.createElement('dialog');dlg.className='ds-dialog';document.body.append(dlg);
 const find=x=>dlg.querySelector(x);
 const btn=(id,label,main=false)=>'<button type="button" class="btn'+(main?' primary':'')+'" data-action="'+id+'">'+label+'</button>';
 const action=(name,fn)=>{find('[data-action="'+name+'"]').onclick=fn};
 function page(title,content,foot,subtitle='MELEE STUDIO &nbsp; / &nbsp; DESKTOP'){
   dlg.innerHTML='<div class="ds-head"><div class="ds-kicker">'+subtitle+'</div><h2>'+esc(title)+'</h2></div><div class="ds-main">'+content+'</div><div class="ds-actions">'+foot+'</div>';
   dlg.oncancel=null;
   if(!dlg.open)dlg.showModal();
   dlg.scrollTop=0;
 }
 function error(e){
   if(e.message==='Canceled'){dlg.close();api.toast('Canceled. Completed files are still in the export folder.');return}
   page('Could not finish','<p class="ds-error">'+esc(e.message||e)+'</p><p>Any completed recordings are kept in the Sources folder.</p>',btn('setup','Capture setup')+btn('ok','Close',true));
   action('setup',setup);action('ok',()=>dlg.close());
 }
 function updateStatus(st){
   const first=!config;
   const changed=!first&&config.paths?.replay!==st.paths?.replay;
   config=st;
   if(changed)window.dispatchEvent(new Event('replay-folder-changed'));
   if(first&&st.paths?.iso&&!st.issues?.iso)queueMicrotask(()=>window.dispatchEvent(new Event('studio-iso-ready')));
   const lamp=document.querySelector('#desk-light');
   lamp.classList.toggle('ok',st.ready);
   lamp.parentElement.title=st.ready?'Game, playback and export paths are ready':'Check desktop paths';
   return st;
 }
 async function openOutput(){try{await request('open')}catch(e){api.toast(e.message)}}
 async function setup(){
   try{
     const names={dolphin:'Slippi Playback Dolphin',iso:'Melee • NTSC 1.02',ffmpeg:'FFmpeg',replay:'Slippi replay folder',output:'Export folder'};
     const render=st=>{
       updateStatus(st);
       const sample=st.ready&&api.games.find(g=>api.getReplayFile(g.id)&&Math.round(g.duration*60)>=120);
       const fields=Object.entries(names).map(([key,label])=>{
         const issue=st.issues[key],path=st.paths[key];
         return '<div class="ds-path"><div><strong><i class="'+(issue?'':'ok')+'"></i>'+label+'</strong>'+(path?'<div class="ds-value">'+esc(path)+'</div>':'')+(issue?'<div class="ds-warn">'+esc(issue)+'</div>':'')+'</div>'+btn(key,path?'Change':'Browse')+'</div>';
       }).join('');
       const modes='<div class="ds-path"><div><strong>Balanced records at 1080p60 by default.</strong><div class="ds-value">For the previous settings, choose Balanced and check “Keep v10 behavior”.</div></div>'+btn('performance','Performance')+'</div>';
       page('Capture setup','<p>Unrendered replays use <b>Silhouettes</b> with your original US 1.02 ISO or GCM. Otherwise they open with dots. Choose it in the Melee row below. For full gameplay, select Slippi Playback Dolphin too. Your files stay on this PC.</p>'+modes+fields+'<p>Dolphin path checks '+(st.ready?'passed. Load a replay and test two seconds of gameplay to check video and audio.':'are incomplete. Replay analysis and footage editing still work.')+'</p>',btn('rescan','Detect again')+btn('folder','Open exports')+(sample?btn('trial','Test capture'): '')+btn('ok','Done',true));
       action('performance',()=>{dlg.close();performancePanel()});
       action('ok',()=>dlg.close());action('folder',openOutput);
       if(sample)action('trial',()=>{
         const first=Math.max(-123,Math.min(Math.round(sample.duration*60)-243,Math.max(0,(sample.me.combos?.[0]?.startFrame||45)-45)));
         dlg.close();run([{id:sample.id,startFrame:first,endFrame:first+119}],false,'trial');
       });
       async function browse(key){
         for(const b of dlg.querySelectorAll('button'))b.disabled=true;
         dlg.oncancel=e=>e.preventDefault();
         try{render(await request(key==='rescan'?'rescan':'pick?kind='+key))}catch(e){error(e)}
       }
       action('rescan',()=>{if(confirm('Replace saved paths with automatic detection results?'))browse('rescan')});
       for(const key of Object.keys(names))action(key,()=>browse(key));
     };
     render(await request('config'));
     dlg.addEventListener('close',()=>window.dispatchEvent(new CustomEvent('studio-settings',{detail:config})),{once:true});
   }catch(e){error(e)}
 }
 async function scan(auto=null,resumeCount=0,retry=null){
   if(fromShared){api.toast('Use Replay library to switch to the private library before importing.');return []}
   // Opaque scan keys and paths stay inside this session's local bridge.
   const accepted=[];
   const ctl=new AbortController();
   let changed=false;
   const onChange=()=>{changed=true;ctl.abort()};
   try{
     return await api.importFiles([],null,{
       auto:!!auto,resumeCount,retry,
       get changed(){return changed},
       accept:meta=>accepted.push(meta.key),
       stop(){ctl.abort()},
       async list(stopped){
         if(auto){
           window.addEventListener('replay-folder-changed',onChange);
           return auto;
         }
         const origin=document.querySelector('#module');
         const st=updateStatus(await request('config'));
         if(stopped())return;
         if(st.issues.replay){
           if(origin===document.querySelector('#module')&&!dlg.open)setup();
           throw Error('Choose your Slippi replay folder in Capture setup.');
         }
         window.addEventListener('replay-folder-changed',onChange);
         return {path:st.paths.replay,files:await request('scan',undefined,false,ctl.signal)};
       },
       performance:refreshPerformance,
       probe:batch=>request('sync/probe',JSON.stringify(batch.map(f=>f.key)),false,ctl.signal),
       adopt:(meta,id)=>request('sync/adopt?key='+meta.key+'&id='+id),
       async read(meta){
         const blob=await request('slp?key='+meta.key,null,true,ctl.signal);
         return new File([blob],meta.name,{lastModified:meta.modified,type:'application/octet-stream'});
       },
       open(){
         if(auto||!document.querySelector('[data-go=clips]')){api.go('library');return}
         api.go('clips');api.toast('Highlights use the selected player’s synced replays.');
       }
     });
   }finally{
     window.removeEventListener('replay-folder-changed',onChange);
     if(auto)await request('sync/ack?batch='+auto.batch,JSON.stringify(accepted));
   }
 }
 function watchReplay101(on){
   return request('sync/watch'+(on==null?'':'?on='+(on?'1':'0')));
 }
 async function pollReplay101(idle){
   const state=await request('sync/poll');
   if(state.batch){
     if(idle())await scan(state);
     else await request('sync/ack?batch='+state.batch,'[]');
   }
   return state;
 }
 function options(ranges,mode,placeholder){
   const seconds=ranges.reduce((n,r)=>n+r.endFrame-r.startFrame+1,0)/60;
   const field=(name,title,list,value)=>'<label class="ds-field">'+title+'<select name="'+name+'">'+list.map(([key,label])=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
   const toggle=(name,title,yes)=>'<label class="ds-opt"><input type="checkbox" name="'+name+'" '+(yes?'checked':'')+'>'+title+'</label>';
   const editors=[['clipper','Melee Clipper'],['ghost','Ghost Inputs'],['anatomy','Combo Anatomy'],['cinema','Combo Cinema'],['vertical','Vertical Arcade'],['montage','Montage Factory'],['rhythm','Rhythm Arcade'],['broadcast','Retro Broadcast']];
   const style=[['pad','Controller right'],['classic','Classic buttons'],['split','Controller center'],['solo','Controller only'],['none','Gameplay only']];
   const themes=Themes.list().map(t=>[t.id,t.name]);
   let pref={};
   try{pref=JSON.parse(localStorage.getItem('desk-preferences')||'{}')}catch{}
   return new Promise(resolve=>{
     const label=ranges.length+' clip'+(ranges.length===1?'':'s')+' · '+seconds.toFixed(2)+' sec';
     const prepared=ranges.every(r=>r.prepared);
     page(prepared?'Use ready clips':'Record gameplay','<p class="ds-summary">'+label+' &nbsp; / &nbsp; 60 fps &nbsp; / &nbsp; MP4</p><div class="ds-grid">'+
       field('action','After recording',[['edit','Open in editor'],['each','Export each clip as MP4'],...(ranges.length>1?[['combine','Export one combined MP4']]:[])],'edit')+
       field('height','Resolution',[['1080','1080p'],['720','720p']],pref.height||'1080')+
       field('mode','Editor',editors,mode||'ghost')+
       field('layout','Input display',style,pref.layout||'pad')+
       field('theme','Theme',themes,pref.theme||'bare')+field('controllerStyle','Controller style',[['pastel','Pastel Pop'],['minimal','Minimal'],['original','Classic']],pref.controllerStyle||'pastel')+
       '<div class="ds-checks">'+toggle('sticks','Moving controller sticks',pref.sticks!==false)+toggle('trails','Analog trails',pref.trails!==false)+toggle('breakdown','Move breakdown',mode==='anatomy'||pref.breakdown)+'</div></div>'+
       '<div class="sh-rec-names">'+ranges.map((r,i)=>'<label class="ds-field">Clip '+(i+1)+' · F'+r.startFrame+'–'+r.endFrame+'<input type="text" placeholder="Clip name (optional)" maxlength="96" data-ds-title value="'+esc(r.name||'')+'"></label>').join('')+
       '<label class="ds-field" data-ds-combined hidden>Combined MP4<input type="text" placeholder="Sequence name (optional)" maxlength="96"></label></div>'+
       '<p id="ds-hint"></p>'+(prepared?'<p>The saved gameplay and extra trim footage are ready in Shared clips.</p>':'<p>New recordings are saved in <b>Sources</b> within your export folder. Keep this window open while Dolphin runs.</p>'),btn('back','Cancel')+btn('go',prepared?'Continue':'Start recording',true));
     const f=name=>find('[name="'+name+'"]');
     function revise(){
       const direct=f('action').value!=='edit',layout=f('layout').value,plain=layout==='none';
       f('mode').closest('label').hidden=direct;
       find('[data-ds-combined]').hidden=f('action').value!=='combine';
       f('theme').disabled=plain;
       f('sticks').disabled=f('controllerStyle').disabled=plain||layout==='classic';
       f('trails').disabled=plain||layout==='solo';
       f('breakdown').disabled=plain;
       find('#ds-hint').textContent=direct?'Automatic export uses the selected display at 1× speed in landscape. For portrait or other effects, open in the editor.':'The editor adds these recordings to your timeline. You can adjust the trim and change effects before exporting.';
     }
     for(const field of dlg.querySelectorAll('select'))field.onchange=()=>{if(field===f('mode'))f('breakdown').checked=field.value==='anatomy';revise()};
     revise();
     function done(data){dlg.close();resolve(data)}
     action('back',()=>done(null));dlg.oncancel=()=>done(null);
     action('go',()=>{
       const prefs={};
       for(const input of dlg.querySelectorAll('select,input[name]'))prefs[input.name]=input.type==='checkbox'?input.checked:input.value;
       try{localStorage.setItem('desk-preferences',JSON.stringify(prefs))}catch{}
       if(prefs.layout==='none')prefs.breakdown=false;
       if(prefs.action!=='edit')prefs.mode='ghost';
       ranges.forEach((r,i)=>{r.clipName=ClipShelf.clean(dlg.querySelectorAll('[data-ds-title]')[i].value)});
       done({...prefs,placeholder,sequenceName:ClipShelf.clean(find('[data-ds-combined] input').value)});
     });
   });
 }
 // A shared asset already exists on this PC. The server checks its current
 // catalog entry and hashes the job's one private playback input.
 async function playbackInput(id){
   const source=api.getReplayFile?.(id);
   if(fromShared&&source?.shared===true){
     if(!/^replay-[a-f0-9]{64}$/.test(source.key))throw Error('Refresh the shared library and reopen the replay.');
     return {suffix:'&sharedKey='+encodeURIComponent(source.key),name:source.name||'Shared replay'};
   }
   const file=await api.replayFile(id);
   if(!file)throw Error('Choose a real .slp replay to load gameplay.');
   return {suffix:'',file,name:file.name};
 }
 function previewPictures(id){
   const seen=new WeakMap();
   return {async frame(signal){
     if(!signal||signal.aborted)return null;
     const headers={'X-Studio-Session':secret||''};
     const tag=seen.get(signal);
     if(tag)headers['X-Studio-Frame']=tag;
     const res=await fetch('/api/preview-frame?id='+encodeURIComponent(id),{method:'POST',headers,signal,cache:'no-store'});
     if(res.status!==200||res.headers.get('Content-Type')!=='image/jpeg')return null;
     const image=await res.blob();
     if(signal.aborted||image.size===0||image.size>256*1024)return null;
     const next=res.headers.get('X-Studio-Frame');
     if(next)seen.set(signal,next);
     return image;
   }};
 }
 const nextPoll=attempt=>[45,90,160,250,350][attempt]||500;
 async function run(input,play,mode,placeholder){
   if(running)return api.toast('Dolphin is busy. Check Activity for progress.');
   running=true;
   const results=[],warnings=[];
   let cancel=false,id='',settings,activity,view;
   try{
     const tasks=input.map(r=>{
       const file=api.getReplayFile(r.id);
       if(!file)throw Error('Add a real .slp file to use Dolphin.');
       return {...r,file,port:r.port??api.games.find(g=>g.id===r.id)?.me.port};
     });
     if(!tasks.length)return;
     const st=updateStatus(await request('config'));
     const reuse=!play&&mode!=='trial'&&tasks.every(t=>t.prepared);
     if(!reuse&&(st.issues.dolphin||st.issues.iso||(!play&&!st.ready)))return await setup();
     settings=play||mode==='trial'?{height:'1080'}:await options(tasks,mode,placeholder);
     if(!settings)return;
     const origin=document.querySelector('#module');
     const trial=mode==='trial';
     if(!trial){
       view=api.exportView(tasks.map(t=>t.id),new Map(tasks.map(t=>[t.id,t.port])));
       if(dlg.open)dlg.close();
     }
     if(trial)page(play?'Playing in Dolphin':reuse?'Opening ready clips':'Recording gameplay','<p class="ds-summary"></p><progress></progress><p id="ds-note">Preparing playback…</p>',btn('stop','Cancel'));
     const stop=()=>{
       cancel=true;
       if(id)request('cancel?id='+id).catch(()=>{});
       if(activity)activity.update('Stopping playback…',null);
       else{find('#ds-note').textContent='Stopping playback…';find('button').disabled=true}
     };
     if(trial){action('stop',stop);dlg.oncancel=e=>{e.preventDefault();stop()}}
     else activity=StudioJobs.start({kind:'capture',title:play?'Playing match':'Recording gameplay',detail:'Preparing playback…',cancel:stop,
       open:settings.action==='edit'?()=>ClipShelf.browse():openOutput,openLabel:settings.action==='edit'?'Shared clips':'Open exports'});
     const step=text=>activity?activity.update(text,results.length/tasks.length):find('.ds-summary').textContent=text;
     for(const task of tasks){
       if(cancel)break;
       const {startFrame,endFrame}=task;
       if(task.prepared&&!play&&mode!=='trial'){
         const saved=task.prepared;
         step('Opening '+saved.name);
         const file=await ClipShelf.load(saved.video);
         if(cancel)break;
         results.push({...task,file,clipName:task.clipName||saved.name});
         continue;
       }
       const inputFile=await playbackInput(task.id);
       if(cancel)break;
       step((results.length+1)+' of '+tasks.length+'  ·  Frames '+startFrame+' – '+endFrame+'  ·  '+inputFile.name);
       const duration=!play&&!trial&&(api.editorGame(task.id)||api.games.find(g=>g.id===task.id))?.duration;
       const last=duration?Math.round(duration*60)-124:NaN;
       const matchEnd=Number.isSafeInteger(last)&&last>=endFrame?'&last='+last:'';
       const started=await request('start?mode='+(play?'play':'capture')+'&start='+startFrame+'&end='+endFrame+'&height='+settings.height+matchEnd+inputFile.suffix,inputFile.file);
       id=started.job;
       if(cancel)await request('cancel?id='+id);
       let j,attempt=0;
       do{
         const events=started.poll==='events';
         if(!events)await wait(nextPoll(attempt++));
         j=await request('job?id='+id+(events&&j?'&wait=1':''));
         if(!cancel){
           if(activity)activity.update((results.length+1)+' / '+tasks.length+' · '+j.message,(results.length+(j.progress||0))/tasks.length);
           else find('#ds-note').textContent=j.message;
         }
       }while(j.state==='running');
       if(j.state==='canceled'||cancel)throw Error('Canceled');
       if(j.state!=='done')throw Error(j.message);
       if(!play){
         if(!j.frames||j.frames>endFrame-startFrame+1||j.frames<endFrame-startFrame-2)throw Error('Playback returned a different number of frames. Verify the recorded source.');
         await refreshPerformance();
         const file=await jobVideo(id,j);
         if(j.warning)warnings.push(j.name+' — '+j.warning);
         results.push({...task,endFrame:startFrame+j.frames-1,file});
       }
       id='';
     }
     if(play&&!cancel)activity?.done('Playback finished.');
     if(cancel)throw Error('Canceled');
     if(!play){
       if(mode==='trial'){
         const sample=results[0],url=sample.file.streamURL||URL.createObjectURL(sample.file);
         page('Test recording','<video controls playsinline preload="auto" style="display:block;width:100%;max-height:42vh;background:#050609;border-radius:10px"></video><p>'+esc(sample.endFrame-sample.startFrame+1)+' frames · 60 fps · 1080p<br>Play the clip to check gameplay and sound. Studio saved this MP4 in Sources.</p>'+warnings.map(s=>'<p class="ds-warn">'+esc(s)+'</p>').join(''),btn('folder','Open exports')+btn('ok','Done',true));
         const player=find('video');const release=GameSound.bind(player);const off=GameSound.mount(find('.ds-main'));player.src=url;
         action('folder',openOutput); action('ok',()=>dlg.close());
         dlg.addEventListener('close',()=>{player.pause();release();off();player.removeAttribute('src');player.load();URL.revokeObjectURL(url)},{once:true});
         return;
       }
       const editing=settings.action==='edit';
       if(editing&&origin===document.querySelector('#module')&&!document.querySelector('dialog[open]')){
         for(const t of results)api.selectEditorPlayer(t.id,t.port);
         api.go(settings.mode);
         try{await Editor.importCaptured(results,settings)}
         catch(e){
           await Editor.captureOutput(results,settings,view,false);
           warnings.push('Saved to Shared clips. '+e.message);
         }
       }else{
         await Editor.captureOutput(results,settings,view,!editing);
       }
       activity.done(warnings.join(' ')||(editing?'Gameplay ready in Shared clips.':'Gameplay ready. MP4 export queued.'));
     }
   }catch(e){
     if(!activity){error(e);return}
     if(results.length&&cancel&&settings){
       try{await Editor.captureOutput(results,settings,view,false)}catch{}
     }
     if(cancel||e.message==='Canceled')activity.cancelled();
     else activity.fail(e.message||'Could not record gameplay.');
   }finally{running=false}
 }
 async function save(blob,name){
   try{const file=await request('save?name='+encodeURIComponent(name),blob);api.toast('Saved '+file.name+' · Open exports');return file}
   catch(e){api.toast('Using browser download. '+e.message);return false}
 }
 function connect(a){
   api=a;refreshPerformance();window.FinderQueue?.connect(a);
   window.addEventListener('focus',refreshPerformance);
   document.addEventListener('click',e=>{
     const t=e.target.closest('button');if(!t)return;
     if(t.hasAttribute('data-ds-output'))openOutput();
     if(t.hasAttribute('data-ds-setup'))setup();
     if(t.hasAttribute('data-ds-perf'))performancePanel();
     if(t.hasAttribute('data-ds-scan'))scan();
   });
   request('config').then(updateStatus).catch(e=>api.toast(e.message));
   // An open local connection lives with this page, even if Edge puts
   // timers to sleep. Keep the short ping as a fallback when reconnecting.
   let lease=null;
   async function holdWindow(){
     if(lease||!secret)return;
     const current=lease=new AbortController();
     try{
       await fetch('/api/window',{method:'POST',headers:{'X-Studio-Session':secret},signal:current.signal})
         .then(r=>r.arrayBuffer());
     }catch{}finally{if(lease===current)lease=null}
   }
   addEventListener('pagehide',()=>{lease?.abort();lease=null});
   addEventListener('pageshow',holdWindow);
   addEventListener('focus',holdWindow);
   setInterval(()=>{if(!lease){holdWindow();request('ping').catch(()=>{})}},25000);
   holdWindow();
 }
 // A scan key keeps the copy on disk. For file picks, prefix the original
 // File with its UTF-8 metadata so the browser can stream both in one POST.
 async function commitReplay(raw,file,scanKey,generation){
   if(globalThis.Desktop?.shared)throw Error('Shared replays are read-only.');
   const source={key:'replay-'+raw.id,name:file.name,type:file.type||'',modified:file.lastModified||0};
   let route='sync/commit?',body=JSON.stringify({raw,source});
   if(scanKey)route+='key='+encodeURIComponent(scanKey);
   else{
     const header=new Blob([body]);
     route+='len='+header.size;
     body=new Blob([header,file]);
   }
   route+='&generation='+encodeURIComponent(generation);
   const result=await request(route,body);
   if(result.key!==source.key)throw Error('The saved replay did not match the selected file.');
   return {...result,source};
 }
 function pending(action='',id='',count,folder=false){
   if(fromShared)return Promise.resolve(null);
   const app=document.title.split(' · ').at(-1);
   return request('sync/pending?action='+action+'&id='+encodeURIComponent(id)+'&folder='+(folder?'1':'0')+'&app='+encodeURIComponent(app),count?String(count):undefined);
 }
 window.Desktop={profiles:body=>request('profiles',body),scan,pending,commitReplay,verifyReplays:(rows,signal)=>request('sync/verify',JSON.stringify(rows),false,signal),libraryCheck:()=>request('sync/check'),get working(){return running},finder:(route,body)=>request('auto/'+route,body),recordExport,get tuning(){return tuning},refreshPerformance,streamFile,connect,setup,save,captureReady:()=>!!config?.ready,syncReport:(op='',row)=>request('sync/summary'+op,row&&JSON.stringify(row)),replays:replayRequest,hasShared,shared:fromShared,sharedReplay,switchReplaySource,sendHealth,vault:(operation,payload,blob)=>request('vault/'+operation,payload,blob),prepareGame,openMatch,play:range=>run([range],true),capture:(list,mode,placeholder)=>run(list,false,mode,placeholder)};
})();
