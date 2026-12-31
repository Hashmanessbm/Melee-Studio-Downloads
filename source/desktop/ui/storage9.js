window.Storage9=(()=>{
 const call=StudioPrefs.call;
 const size=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':n?Math.ceil(n/1024)+' KB':'0 B';
 async function show(api){
  const d=document.createElement('dialog');d.className='ds-dialog storage9';d.setAttribute('aria-label','Storage and removed clips');
  const esc=api.esc;
  d.innerHTML='<div class="ds-head"><div class="ds-kicker">ON THIS PC</div><h2>Storage</h2></div><div class="ds-main"><p>Checking saved clips…</p></div><div class="ds-actions"><button class="btn primary" data-close9>Done</button></div>';
  d.querySelector('[data-close9]').onclick=()=>d.close();
  d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  const main=d.querySelector('.ds-main');
  async function run(x){
   for(const el of main.querySelectorAll('button,select'))el.disabled=true;
   try{
    const r=await call(x);
    if(x.op==='budget'||x.op==='purge')window.dispatchEvent(new Event('storage-limit9'));
    if(x.op==='restore'||x.op==='purge')await ClipShelf.refresh();
    if(!d.open)return;
    const cards=[['Replay files',r.Replay],['Clip video',r.Video],['Clip audio',r.Audio],['Dolphin Sources',r.Captures]];
    main.innerHTML='<div class="storage9-cards">'+cards.map(([k,v])=>'<div>'+k+'<strong>'+size(v)+'</strong></div>').join('')+'</div>'+
    '<label class="ds-field">Pause new auto-renders when clip video and audio reach<select data-budget9>'+[0,1,2,5,10,20,50,100,250,500].map(n=>'<option value="'+n+'" '+(n===r.Budget?'selected':'')+'>'+(n?n+' GB':'No limit')+'</option>').join('')+'</select></label>'+
    '<p>'+size(r.Used)+' in clip media · '+r.Clips+' active clips. The limit applies before each automatic render. Manual exports and full matches stay available.</p>'+
    '<h3>Removed clips</h3><p>Restore a cut while its files are still here. After 24 hours, unreferenced video and audio copies are eligible for cleanup. Original files, replays, active clips, exports and Sources are protected.</p>'+
    '<button class="btn" data-purge9 '+(r.Files?'':'disabled')+'>Clean up '+size(r.Available)+' · '+r.Files+' files</button>'+
    (r.Archived||[]).map(row=>'<div class="storage9-row"><span>'+esc(row.name)+'<small>'+esc(row.app)+' · '+new Date(row.updated).toLocaleDateString()+'</small></span><button class="btn" data-revive="'+esc(row.id)+'" data-rev="'+row.revision+'">Restore</button></div>').join('')+
    '<p role="status">'+(x.op==='storage'?'':x.op==='budget'?'Storage limit saved.':x.op==='restore'?'Restored to Shared clips.':'Cleanup complete.')+'</p>';
   }catch(e){main.innerHTML='<p class="ds-error">'+esc(e.message)+'</p><button class="btn" data-retry9>Check again</button>'}
  }
  main.onchange=e=>{if(e.target.hasAttribute('data-budget9'))run({op:'budget',budget:+e.target.value})};
  main.onclick=e=>{
    const t=e.target.closest('button');if(!t||t.disabled)return;
    if(t.hasAttribute('data-retry9'))run({op:'storage'});
    if(t.dataset.revive)run({op:'restore',id:t.dataset.revive,revision:+t.dataset.rev});
    if(t.hasAttribute('data-purge9')&&confirm('Permanently remove unused video and audio copies from older removed clips? These clips can no longer be restored.'))run({op:'purge'});
  };
  await run({op:'storage'});
 }
 return {show};
})();
