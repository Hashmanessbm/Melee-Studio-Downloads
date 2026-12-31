 // Keep the request open only during active work. Explicit cancellation
 // also stops a queued request in another Studio window.
 async function holdJob101(task,check){
   check();
   const ctl=new AbortController();
   const close=()=>ctl.abort();
   const message=setTimeout(()=>task.update('Waiting for another Studio job to finish…',null),300);
   const waitCancel=setInterval(()=>{try{check()}catch{close()}},150);
   try{
     const r=await fetch('/api/jobs/hold',{method:'POST',headers:{'X-Studio-Session':secret||''},signal:ctl.signal});
     check();
     if(!r.ok)throw Error(await r.text()||'Could not join the render queue.');
     if(r.status===204)return close;
     const stream=r.body.getReader();
     if((await stream.read()).done)throw Error('The local render queue stopped.');
     check();
     (async()=>{while(!(await stream.read()).done){}})().catch(()=>{});
     return close;
   }catch(e){
     close();check();throw e;
   }finally{clearInterval(waitCancel);clearTimeout(message)}
 }
