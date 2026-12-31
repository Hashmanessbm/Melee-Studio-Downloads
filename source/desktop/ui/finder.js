// The queue lives for the app session, independently of the open tool.
// Only immutable, default finder ranges are ranked. Editing stays local
// to the clip. Completed (even removed) picks keep their places in the cap.
window.FinderQueue=(()=>{
 'use strict';
 const key=h=>[h.game.id,h.game.me.port,h.start,h.end].join(':');
 const call=(route,body)=>Desktop.finder(route,body);
 const listeners=new Set(),failed=new Map(),seen=new Set();
 let api,prefs={enabled:false,limit:5,minimum:60},known=false,writing=false,rev=0;
 let ranked=[],pool=null,readyVersion=0,current=null,error='',message='',waiting=false;
 let paused9=false,recheck9=0;
 window.addEventListener('storage-limit9',()=>{recheck9=0;later(80)});
 let due=0,history=false,timer,busy=false,dirty=false,refreshAt=0;
 const playing=()=>!!document.querySelector('.ed-dialog[open], [data-action=test]:disabled, #busy:not([hidden])')||Desktop.working||api.importing;
 function emit(){
   const badge=document.querySelector('[data-fq-nav]');
   if(badge){
     badge.hidden=!prefs.enabled||!current;
     badge.textContent=badge.hidden?'':Math.round(current.progress*100)+'%';
     badge.title=badge.hidden?'':'Background clip · '+current.message;
   }
   for(const l of listeners)l();
 }
 const person=p=>[p.tag||p.code,p.character].filter(Boolean).join(' · ');
 function title(h){
   const finish=h.zero?'Zero to death':h.c.killed?'KO':h.hits+' hits';
   const t=Math.floor((h.c.startFrame+123)/60);
   return (finish+' · '+Math.round(h.damage)+'% vs '+(h.game.opp.tag||h.game.opp.character)+' · '+h.game.stage+' · '+Math.floor(t/60)+'m'+String(t%60).padStart(2,'0')+'s').slice(0,96);
 }
 function pick(items,limit,minimum){
   const args=items.filter(h=>!h.game.demo&&h.score>=minimum&&h.end-h.start+1<=1800&&
     (h.start>=-62||h.last-h.end>=64)&&/^[0-9a-f]{64}$/.test(h.game.id));
   args.sort((a,b)=>b.score-a.score||a.rank-b.rank);
   const out=[];
   for(const h of args){
     // Leave room for both sets of handles and avoid storing duplicate footage.
     if(out.some(t=>t.game.id===h.game.id&&t.start-120<=h.end+120&&t.end+120>=h.start-120))continue;
     out.push(h);
     if(out.length>=limit)break;
   }
   return out;
 }
 function rank(){
   if(pool===api.games)return;
   pool=api.games;
   ranked=prefs.enabled?pick(DesktopClips.highlights(pool),prefs.limit,prefs.minimum):[];
   for(const k of failed.keys())if(!ranked.some(c=>key(c)===k))failed.delete(k);
   message='';waiting=false;emit();
 }
 function loadRows(){
   for(const r of ClipShelf.rows)if(r.autoKey)seen.add(r.autoKey);
   ++readyVersion;emit();
 }
 const row=h=>ClipShelf.readyCombo(h);
 const source=(h,range)=>ClipShelf.readyCombo(h,range);
 function later(ms=1000){
   if(globalThis.Desktop?.shared)return;
   clearTimeout(timer);timer=setTimeout(tick,ms);
 }
 function configure(next){
   if(!known||next.enabled!==prefs.enabled||next.minimum!==prefs.minimum||next.limit!==prefs.limit){
     if(!next.enabled)paused9=false;
     known=true;prefs=next;pool=null;history=false;error='';failed.clear();
     rank();emit();
   }
 }
 async function save(next){
   if(writing)return;
   writing=true;++rev;emit();
   try{
     const p=await call('set?'+new URLSearchParams(next));
     configure(p);
     if(!p.enabled)await call('stop');
   }catch(e){error=e.message;api.toast(error)}
   finally{writing=false;due=0;emit();later(10)}
 }
 async function handle(st){
   if(st.state==='running'){current=st;message=st.message;waiting=false;emit();return}
   current=null;message='';waiting=false;
   if(st.state==='storage'){
     waiting=true;message=st.message;recheck9=Date.now()+30000;emit();return;
   }
   if(st.state==='done'||st.state==='skipped'){
     seen.add(st.key);
     if(st.state==='done'){
       await ClipShelf.refresh();
       if(st.warning)api.toast(st.warning);
     }
   }else if(st.state==='error')failed.set(st.key,st.message||'Could not prepare a clip.');
   else if(st.state==='busy'||st.state==='canceled'){waiting=true;message='Waiting for playback or another window';due=Date.now()+1800}
   emit();
 }
 async function cycle(){
   const v=rev,now=Date.now();
   if(writing)return;
   if(!known||now>=refreshAt){
     const p=await call('settings');
     if(v!==rev)return;
     configure(p);refreshAt=now+4000;
   }
   if(!prefs.enabled){
     if(current){await call('stop?job='+current.job);current=null;emit()}
     return;
   }
   if(!history){
     const [keys,st]=await Promise.all([call('history'),call('status'),ClipShelf.refresh()]);
     if(v!==rev)return;
     for(const k of keys)seen.add(k);
     history=true;
     if(st.state==='running')current=st;
   }
   if(api.importing)return;
   rank();
   if(current){
     const st=await call('status');
     if(v!==rev)return;
     if(st.state==='running'&&(!ranked.some(h=>key(h)===st.key)||document.querySelector('.ed-dialog[open]'))){
       await call('stop?job='+st.job);
     }
     await handle(st);
     return;
   }
   if(paused9){waiting=true;message='Paused in this window';emit();return}
   if(now<recheck9){waiting=true;message='Clip storage limit reached. Open Storage in Replay library.';emit();return}
   const h=ranked.find(c=>!seen.has(key(c))&&!failed.has(key(c)));
   if(!h){if(waiting||message){waiting=false;message='';emit()}return}
   if(playing()||now<due){
     if(!waiting){waiting=true;message='Waiting for the current task';emit()}
     return;
   }
   if(!Desktop.captureReady()){
     waiting=true;message='Check Capture setup to start rendering.';emit();return;
   }
   waiting=false;
   const game=h.game;
   try{
     const file=await api.replayFile(game.id);
     if(v!==rev||pool!==api.games||playing())return;
     if(!file)throw Error('The replay is no longer available.');
     const query=new URLSearchParams({key:key(h),replayID:game.id,replayName:file.name,port:game.me.port,
       start:h.start,end:h.end,last:h.last,player:person(game.me),opponent:person(game.opp),stage:game.stage,name:title(h)});
     const st=await call('start?'+query,file);
     if(v!==rev){if(st.state==='running')await call('stop?job='+st.job);return}
     await handle(st);
   }catch(e){
     if(v===rev){failed.set(key(h),e.message);emit()}
   }
 }
 async function tick(){
   if(busy){dirty=true;return}
   busy=true;
   try{await cycle();if(error&&!writing){error='';emit()}}
   catch(e){error=e.message;emit()}
   finally{busy=false;later(dirty?40:current?650:prefs.enabled?1300:4500);dirty=false}
 }
 function connect(a){
   api=a;
   const nav=document.querySelector('#nav [data-go="clips"]');
   if(nav)nav.insertAdjacentHTML('beforeend','<small data-fq-nav hidden></small>');
   loadRows();
   window.addEventListener('clips-changed',loadRows);
   window.addEventListener('focus',()=>{refreshAt=0;later(30)});
   window.addEventListener('studio-settings',()=>later(80));
   later(60);
 }
 function mount(shell,items,changed){
   if(globalThis.Desktop?.shared)return ()=>{};
   const bar=document.createElement('section');bar.className='dc-card fq';
   bar.innerHTML=`<div class="fq-top">
     <label class="fq-switch"><input type="checkbox" role="switch" data-fq-enable aria-label="Auto-render highlights"><i></i><span>Auto-render</span></label>
     <div class="fq-main"><span data-fq-status role="status"></span><progress data-fq-progress max="1" hidden></progress></div>
     <div class="fq-buttons"><button hidden data-fq-pause title="Let the current clip finish and hold new renders in this window">Pause</button><button data-fq-retry hidden>Retry</button><button data-fq-ready aria-pressed="false">Ready <b>0</b></button>
     <button data-fq-expand aria-expanded="false" aria-label="Auto-render settings" title="Auto-render settings"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7h5m4 0h9M3 17h9m4 0h5"/><circle cx="10" cy="7" r="2.3"/><circle cx="14" cy="17" r="2.3"/></svg>Settings</button></div>
   </div>
   <div class="fq-config" hidden><div class="fq-options">
     <label>Keep ready<select data-fq-limit>${[5,1,3,10,20].map(i=>'<option value="'+i+'">Top '+i+'</option>').join('')}</select></label>
     <label>Min. Style<select data-fq-min>${[60,40,80,100,125].map(i=>'<option value="'+i+'">'+i+' points</option>').join('')}</select></label></div>
     <p>Ranks this player’s whole replay library by Style. Skips overlapping picks and selections over 30 seconds. Adds up to 2 seconds at each end for trimming. Renders one clip at a time while the app is open.</p>
     <p>Finished cuts stay in Shared clips and use local storage. Switching off stops the queue and keeps saved clips. Removed picks stay removed.</p>
   </div></div>`;
   const top=shell.querySelector('.dc-toolbar');if(top)top.after(bar);else shell.prepend(bar);
   const el=s=>bar.querySelector(s),toggle=el('[data-fq-enable]'),max=el('[data-fq-limit]'),min=el('[data-fq-min]');
   const status=el('[data-fq-status]'),progress=el('progress'),retry=el('[data-fq-retry]'),expand=el('[data-fq-expand]'),filter=el('[data-fq-ready]');
   let viewReady=false,lastMap,available=0;
   const pause9=el('[data-fq-pause]');
   pause9.onclick=()=>{paused9=!paused9;emit();later(40)};
   function draw(){
     pause9.hidden=!prefs.enabled;
     pause9.textContent=paused9?'Resume':current?'Pause after clip':'Pause';
     pause9.title=paused9?'Resume this window’s queue':'Hold new renders in this window after the current clip';
     const change=lastMap!==readyVersion;
     if(change){lastMap=readyVersion;available=items.reduce((n,h)=>n+Number(!!row(h)),0)}
     toggle.checked=prefs.enabled;max.value=prefs.limit;min.value=prefs.minimum;
     toggle.disabled=max.disabled=min.disabled=writing||!known;
     filter.querySelector('b').textContent=available;
     filter.disabled=!available&&!viewReady;
     retry.hidden=!(failed.size||error);
     bar.classList.toggle('fq-on',prefs.enabled);
     const running=current&&prefs.enabled;
     const todo=ranked.filter(c=>!seen.has(key(c))&&!failed.has(key(c))).length;
     const complete=ranked.filter(c=>row(c)).length;
     progress.hidden=!running;
     if(running)progress.value=current.progress||0;
     status.textContent=error||(writing?'Saving…':!known?'Checking settings…':!prefs.enabled?'Prepare top highlights in the background · Up to 2s extra per side':
       running?message+' · '+Math.round(current.progress*100)+'% · '+Math.max(0,todo-1)+' waiting':
       waiting?message:todo?'Preparing '+todo+' highlight'+(todo===1?'':'s')+'…':
       failed.size?failed.size+' failed · '+[...failed.values()][0]:
       !ranked.length?'No qualifying highlights yet · Add replays or lower Min. Style':
       complete+' ready in Shared clips · Watching for new highlights');
     status.title=status.textContent;
     changed?.(change,viewReady);
   }
   toggle.onchange=()=>save({...prefs,enabled:toggle.checked});
   max.onchange=min.onchange=()=>save({...prefs,limit:+max.value,minimum:+min.value});
   expand.onclick=()=>{const box=el('.fq-config');box.hidden=!box.hidden;expand.setAttribute('aria-expanded',String(!box.hidden))};
   retry.onclick=()=>{error='';failed.clear();history=false;refreshAt=0;later(10);draw()};
   filter.onclick=()=>{viewReady=!viewReady;filter.setAttribute('aria-pressed',String(viewReady));changed?.(true,viewReady)};
   listeners.add(draw);draw();refreshAt=0;later(80);ClipShelf.refresh();
   return ()=>listeners.delete(draw);
 }
 function badge(h){
   if(!h)return '';
   if(row(h))return 'Ready';
   if(prefs.enabled&&current?.key===key(h))return 'Rendering';
   if(failed.has(key(h)))return 'Failed';
   if(prefs.enabled&&!seen.has(key(h))&&ranked.some(r=>key(r)===key(h)))return 'Queued';
   return '';
 }
 return {connect,mount,key,row,source,badge,pick};
})();
