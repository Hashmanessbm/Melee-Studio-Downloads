// Earlier releases counted the analog and digital signals from one full
// trigger separately. Cache only corrected numeric counts by replay digest.
// Rebuilding an old summary must not copy its source or change the catalog.
window.ReplayRates=(()=>{
  'use strict';
  let db,revision=0,active,epoch=0;
  const listeners=new Set(),name='MeleeStudioInputRates2';
  const legacy=g=>!g.demo&&g.players?.some(p=>p.inputVersion!==2);
  function database(){
    if(!db)db=new Promise(resolve=>{
      try{
        const r=indexedDB.open(name,1);
        r.onupgradeneeded=()=>r.result.createObjectStore('totals');
        r.onsuccess=()=>{
          const store=r.result;
          store.onversionchange=()=>{store.close();db=null};
          resolve(store);
        };
        r.onerror=r.onblocked=()=>resolve(null);
      }catch{resolve(null)}
    });
    return db;
  }
  function transfer(store,batch,write=false){
    return new Promise(resolve=>{
      if(!store||!batch.length)return resolve([]);
      try{
        const tx=store.transaction('totals',write?'readwrite':'readonly');
        const totals=tx.objectStore('totals');
        const reads=write?[]:batch.map(g=>totals.get(g.id));
        if(write)for(const g of batch)totals.put(g.players.map(p=>[p.port,p.inputs,p.inputFrames]),g.id);
        tx.oncomplete=()=>resolve(reads.map(r=>r.result));
        tx.onabort=tx.onerror=()=>resolve([]);
      }catch{resolve([])}
    });
  }
  function apply(g,counts){
    if(!Array.isArray(counts)||counts.length!==g.players.length)return false;
    const fields=g.players.map(p=>counts.find(row=>Array.isArray(row)&&row[0]===p.port));
    if(fields.some(row=>!row||!row.slice(1,3).every(n=>Number.isSafeInteger(n)&&n>=0)||row.length!==3))return false;
    fields.forEach(([,inputs,inputFrames],i)=>Object.assign(g.players[i],{inputVersion:2,inputs,inputFrames}));
    return true;
  }
  const publish=()=>{for(const fn of listeners)fn()};
  function open(api,id){return ()=>api.go(id)}
  async function update(api,games,id,remember){
    if(active)return;
    const token=epoch;
    const request=active={cancelled:false};
    const job=StudioJobs.start({kind:'rates',title:'Update older IPM',readOnly:true,open:open(api,id),
      openLabel:'View stats',cancel:()=>{request.cancelled=true}});
    publish();
    let done=0,failed=0,last=-Infinity,batch=[];
    try{
      const store=remember?await database():null;
      for(const g of games){
        if(request.cancelled||epoch!==token)break;
        try{
          const src=await api.speedSource(g);
          if(request.cancelled||epoch!==token)break;
          if(!src)throw Error('Source unavailable');
          const corrected=src.players.map((p,k)=>{
            const {inputs,inputFrames}=Replays.speedTotals(Replays.speedIndex(src,k));
            return [p.port,inputs,inputFrames];
          });
          if(!apply(g,corrected))throw Error('Missing controller');
          if(store)batch.push(g);
        }catch{failed++}
        done++;
        if(batch.length===64){await transfer(store,batch,true);batch=[]}
        if(performance.now()-last>90){
          job.update(done.toLocaleString()+' / '+games.length.toLocaleString()+' matches',done/games.length);
          await new Promise(resolve=>setTimeout(resolve,0));last=performance.now();
        }
      }
      if(batch.length&&token===epoch)await transfer(store,batch,true);
      if(done>failed)revision++;
      if(request.cancelled||epoch!==token)job.cancelled();
      else job.done((done-failed).toLocaleString()+' updated'+(failed?' · '+failed+' unavailable':'')+'.');
    }catch(err){job.fail(err.message)}
    finally{active=null;publish()}
  }
  function attach(root,id,api,remember,cleanup){
    const games=api.games.filter(legacy);
    if(!games.length)return cleanup;
    const banner=document.createElement('section');
    banner.className='row spread libbox';banner.style.marginBottom='12px';
    banner.innerHTML='<span class="dim" role="status"></span><div class="row"><button class="btn" data-rates-refresh hidden>Refresh results</button><button class="btn" data-rates-update hidden>Update older IPM</button></div>';
    root.before(banner);
    const status=banner.querySelector('span'),button=banner.querySelector('[data-rates-update]'),refresh=banner.querySelector('[data-rates-refresh]');
    let changed=false,loading=true;
    const start=revision;
    function draw(){
      if(!banner.isConnected)return;
      const n=games.reduce((sum,g)=>sum+Number(legacy(g)),0);
      button.hidden=!n||loading||!!active;
      refresh.hidden=loading||!!active||(!changed&&start===revision);
      status.textContent=loading?'Checking older input counts…':active?'Updating input counts in Activity…':
        (n?n.toLocaleString()+' older matches use legacy input counts. Update them in the background.':'Input counts updated. Refresh to see them here.');
    }
    listeners.add(draw);draw();
    const token=epoch;
    (async()=>{
      if(remember){
        const store=await database();
        if(store)for(let i=0;i<games.length;i+=512){
          if(!banner.isConnected||epoch!==token)return;
          const batch=games.slice(i,i+512);
          const totals=await transfer(store,batch);
          if(epoch!==token)return;
          totals.forEach((v,k)=>{if(apply(batch[k],v))changed=true});
        }
      }
      if(changed)revision++;
      loading=false;draw();
    })().catch(()=>{loading=false;draw()});
    button.onclick=()=>update(api,games.filter(legacy),id,remember);
    refresh.onclick=()=>api.go(id);
    return ()=>{listeners.delete(draw);banner.remove();cleanup?.()};
  }
  function clear(){
    epoch++;
    if(active)active.cancelled=true;
    try{indexedDB.deleteDatabase(name)}catch{}
    db=null;
  }
  return {attach,clear,get revision(){return revision}};
})();
