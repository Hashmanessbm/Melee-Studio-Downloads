 // Respect the original scheduling in Classic and v10 compatibility modes.
 function fastCodec101(){
  const p=window.Desktop?.tuning;
  return !!p&&!p.legacy&&p.profile!=='classic';
 }
 function yieldCodec101(fast){
  if(fast&&typeof window.scheduler?.yield==='function')return window.scheduler.yield();
  return tick();
 }
 async function waitQueue101(encoder,fast,verify){
  const events=fast&&'ondequeue' in encoder&&typeof encoder.addEventListener==='function';
  const start=performance.now();
  while(encoder.encodeQueueSize>2){
   if(!events)await tick();
   else await new Promise(resolve=>{
    // Cancel checks still run if a driver sends no more dequeue events.
    const resume=()=>{
     clearTimeout(timer);
     encoder.removeEventListener('dequeue',resume);
     resolve();
    };
    const timer=setTimeout(resume,100);
    encoder.addEventListener('dequeue',resume,{once:true});
    if(encoder.encodeQueueSize<=2)resume();
   });
   verify();
   if(fast&&encoder.encodeQueueSize>2&&performance.now()-start>30000){
    throw Error('The video encoder stopped processing frames.');
   }
  }
 }
 async function flushCodec101(encoder,fast,verify){
  const flush=encoder.flush();
  if(!fast)return flush;
  const start=performance.now();
  let timer;
  const watchdog=new Promise((_,reject)=>{
   timer=setInterval(()=>{
    try{
     verify();
     if(performance.now()-start>30000)throw Error('The video encoder could not finish this clip.');
    }catch(e){reject(e)}
   },100);
  });
  // A stalled hardware flush must not hold the export queue forever.
  // The caller closes this encoder and can retry the same clip in software.
  try{await Promise.race([flush,watchdog])}finally{clearInterval(timer)}
 }
