window.StudioJobs=(()=>{
 'use strict';
 const active=new Set(),history=[];
 const button=document.createElement('button');
 button.type='button';button.className='nav-btn';button.dataset.jobs='';
 button.innerHTML='<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>Activity <b></b>';
 const shelf=document.createElement('section');
 shelf.className='worklist';shelf.hidden=true;shelf.setAttribute('aria-label','Background activity');
 shelf.innerHTML='<header><strong>Activity</strong><span>Keep Studio open while you work.</span><button type="button" data-jobs-hide>Hide</button></header><div class="work-items"></div>';
 const items=shelf.querySelector('.work-items');
 function connect(){
   document.querySelector('#nav [data-go=library]').after(button);
   document.querySelector('#top').after(shelf);
 }
 let expanded=false,folded=false,queued=0,queuePaused=false;
 function update(){
   const count=active.size+queued;
   button.querySelector('b').textContent=count||'';
   button.classList.toggle('working',!!count);
   button.setAttribute('aria-expanded',String(!folded&&(expanded||!!count||queuePaused)));
   shelf.hidden=folded||(!expanded&&!count&&!queuePaused);
   for(const j of history)j.el.hidden=!expanded;
   const old=items.querySelector('.work-empty');
   if(!count&&!history.length&&!old)items.insertAdjacentHTML('beforeend','<p class="work-empty">No recent jobs. Replay syncs, Dolphin renders and exports will appear here.</p>');
   else if(count||history.length)old?.remove();
 }
 button.onclick=()=>{
   document.body.classList.remove('open');document.querySelector('#menu').setAttribute('aria-expanded','false');
   if(expanded&&!folded){folded=true;expanded=false}
   else{expanded=true;folded=false}
   update();
   if(expanded)shelf.scrollIntoView({block:'nearest'});
 };
 shelf.querySelector('[data-jobs-hide]').onclick=()=>{expanded=false;folded=true;update()};
 function start({kind='job',title='Working',detail='',open,openLabel='Open',cancel,transient=false,readOnly=false,initial=0}){
   const el=document.createElement('div');
   el.className='work-job';el.dataset.jobKind=kind;el.dataset.state='running';
   el.innerHTML='<div class="work-meta"><strong></strong><span></span></div><progress max="1"></progress><small></small><div class="work-buttons"><button type="button" data-job-open></button><button type="button" data-job-cancel>Cancel</button></div>';
   const find=s=>el.querySelector(s),bar=find('progress'),txt=find('span'),pct=find('small'),stop=find('[data-job-cancel]'),view=find('[data-job-open]');
   find('strong').textContent=title;
   bar.setAttribute('aria-label',title);
   const library=kind==='catalog'||kind==='sync';
   let phaseStart=performance.now(),last=0,painted=-Infinity;
   view.textContent=openLabel;view.hidden=!open;
   if(open)view.onclick=()=>{try{Promise.resolve(open()).catch(e=>window.StudioJobs.notice?.(e.message))}catch(e){window.StudioJobs.notice?.(e.message)}};
   stop.hidden=!cancel;stop.onclick=()=>{
     if(!cancel||stop.disabled)return;
     stop.disabled=true;stop.textContent='Stopping…';
     try{Promise.resolve(cancel()).catch(e=>task.fail(e.message))}catch(e){task.fail(e.message)}
   };
   const entry={el,kind,readOnly};
   if(!active.size){folded=false;if(!transient)expanded=false}
   active.add(entry);
   items.insertBefore(el,history[0]?.el||null);
   function progress(message,value){
     if(!active.has(entry))return;
     // Thousands of duplicate files can finish between paints. Avoid
     // rewriting visible and accessible labels for every single one.
     const now=performance.now();
     if(kind==='sync'&&value>last&&value-last<.005&&value<1&&now-painted<80)return;
     painted=now;
     txt.textContent=message||'';txt.title=txt.textContent;
     if(Number.isFinite(value)){
       bar.value=Math.max(0,Math.min(1,value));pct.textContent=Math.floor(bar.value*100)+'%';
       if(library){
         if(bar.value>0&&bar.value<.01)pct.textContent='<1%';
         if(bar.value<last||!bar.value)phaseStart=now;
         last=bar.value;
         const elapsed=(now-phaseStart)/1000,delta=last-initial;
         const left=delta>0?Math.ceil(elapsed*(1-last)/delta):0;
         // Only estimate a measured phase. Never count scan or picker time.
         if(elapsed>=2&&delta>=.002&&last<1&&left>=2){
           const estimate=left<60?left+'s':left<3600?Math.ceil(left/60)+' min':
             Math.floor(left/3600)+'h '+Math.floor(left/60)%60+'m';
           pct.textContent+=' · ~'+estimate+' left';
         }
       }
     }else{
       bar.removeAttribute('value');pct.textContent='';
       if(library){last=0;phaseStart=performance.now()}
     }
     bar.setAttribute('aria-valuetext',[txt.textContent,pct.textContent].filter(Boolean).join(' · '));
   }
   function finish(state,message){
     if(!active.delete(entry))return;
     if(transient){el.remove();update();return}
     cancel=null;stop.onclick=null;stop.remove();bar.remove();
     el.dataset.state=state;pct.textContent=state==='done'?'Done':state==='failed'?'Failed':'Stopped';
     txt.textContent=message;txt.title=message;
     items.insertBefore(el,history[0]?.el||null);history.unshift(entry);
     if(history.length>8)history.pop().el.remove();
     if(state==='failed'){expanded=true;folded=false}
     update();
     if(!expanded||folded)window.StudioJobs.notice?.(message);
   }
   const task={update:progress,done:s=>finish('done',s||'Finished '+title),fail:s=>finish('failed',s||'Job failed'),cancelled:()=>finish('cancelled',title+' stopped.')};
   progress(detail,null);update();return task;
 }
 window.addEventListener('beforeunload',e=>{if(queued||[...active].some(x=>!x.readOnly)){e.preventDefault();e.returnValue=true}});
 return {start,connect,queue(n,paused){
   if(n>queued||paused&&!queuePaused)folded=false;
   queued=n;queuePaused=paused;update()
 },has:kind=>[...active].some(x=>x.kind===kind)};
})();
