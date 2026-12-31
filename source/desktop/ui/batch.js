  // One batch owns the modal. Encoders have separate canvases, decoders
  // and fallback video playheads. Completed pairs are saved in input order.
  async function renderCuts(cuts){
    if(record||active||job||!chosen()||!cuts.length)return 0;
    const token=live,start=performance.now();
    const tuning=await Desktop.refreshPerformance();
    if(token!==live||record||active||job||!chosen())return 0;
    if(tuning.profile==='classic'||cuts.length===1){
      let n=0;
      for(const {item,title} of cuts){
        if(token!==live||!await renderSeparateCut(item,title))break;
        n++;
      }
      if(n)Desktop.recordExport(start,n);
      return n;
    }
    ++seekToken;
    const dialog=$('.ed-dialog'),rec=record={offline:true,canceled:false};
    const check=()=>{if(rec!==record||rec.canceled||live!==token)throw Error('Canceled')};
    const audio=new Map();
    let completed=0,workers=tuning.parallelLimit,progresses=[];
    function report(i,n,total){
      check();
      progresses[i]=n/total;
      dialog.querySelector('progress').value=(completed+progresses.reduce((a,b)=>a+b,0))/cuts.length;
      dialog.querySelector('span').textContent=completed+' of '+cuts.length+' saved';
      dialog.querySelector('h3').textContent=progresses.length>1?'Rendering two clips':'Rendering clip '+(completed+1)+' of '+cuts.length;
    }
    async function run(cut,i){
      const canvas=document.createElement('canvas');
      canvas.width=ctx.canvas.width;canvas.height=ctx.canvas.height;
      const target=canvas.getContext('2d',{alpha:false});
      let copy;
      try{
        check();
        let item=cut.item;
        if(i&&item.video&&item.video===cuts[completed].item.video){
          copy=await loadVideo(item.file);check();
          item={...item,video:copy.video};
        }
        return await renderSeparateCut(item,cut.title,{rec,target,audio,update:(n,total)=>report(i,n,total)});
      }finally{
        if(copy)dispose(copy);
        canvas.width=canvas.height=1;
      }
    }
    try{
      dialog.querySelector('p').textContent='H.264 · 60 fps · Saving individual MP4 files';
      dialog.showModal();
      while(completed<cuts.length){
        check();
        const first=cuts[completed],next=cuts[completed+1];
        const short=({item})=>(item.to-item.from)/Math.max(.1,item.speed)<=30&&
          (!item.file||item.file.size<=128*1024*1024||item.giAudio!==undefined);
        let count=workers===2&&next&&short(first)&&short(next)?2:1;
        if(count===2&&completed>0&&(await Desktop.refreshPerformance()).parallelLimit!==2)count=workers=1;
        check();
        const pair=cuts.slice(completed,completed+count);
        for(const key of audio.keys())if(!pair.some(c=>c.item.file===key))audio.delete(key);
        progresses=Array(count).fill(0);report(0,0,1);
        const results=await Promise.allSettled(pair.map(run));check();
        // A driver with a one-session limit can still finish both clips.
        if(count===2&&results.some(r=>r.status==='rejected')){
          workers=1;
          for(let i=0;i<count;i++)if(results[i].status==='rejected'){
            check();results[i]={value:await run(pair[i],i)};
          }
        }
        for(const [i,r] of results.entries()){
          check();
          if(r.status==='rejected')throw r.reason;
          if(!await saveBlob(r.value,(ClipShelf.clean(pair[i].title)||fileBase())+'.mp4'))return completed;
          completed++;
        }
      }
      Desktop.recordExport(start,completed);
      return completed;
    }finally{
      audio.clear();
      if (record===rec) {
        record=null;dialog.close();syncNames();
        if(token===live)scrub(project.position);
      }
    }
  }

  async function renderSeparateCut(item,title,batch=null){
    if(!item.needsVideo||item.video)return fixedRender([item],title,false,batch);
    workerJob.check();
    const player=await loadVideo(item.file);
    try{
      workerJob.check();
      // Keep the frozen cut's timing, audio and look. Only the playhead
      // belongs to this pass, including during a software encoder retry.
      return await fixedRender([{...item,video:player.video}],title,false,batch);
    }finally{dispose(player)}
  }

