 // Surface progress in the workspace, independent of the active screen.
 // Only the active report allocates a canvas, muxer and video encoder.
 const reports=[];
 let activeReport=null;
 function render({title='Video',filename='Clip.mp4',width=1920,height=1080,seconds=6,draw,prepare}){
  const custom=window.ClipShelf?.clean(document.querySelector('[data-report-name]')?.value);
  const name=String(custom?custom+'.mp4':filename).replace(/[\\/:*?"<>|]+/g,'-').replace(/\.mp4$/i,'')+'.mp4';
  const job={name,width,height,seconds,draw,prepare,canceled:false,saving:false};
  const promise=new Promise(resolve=>{job.resolve=resolve});
  job.task=window.StudioJobs.start({
   kind:'report',title:'Exporting '+title,
   detail:(activeReport?'Queued · ':'Preparing · ')+name,
   open:()=>document.querySelector('[data-ds-output]')?.click(),openLabel:'Open exports',
   cancel(){
    if(job.saving||job.canceled||!job.draw)return;
    job.canceled=true;
    const i=reports.indexOf(job);
    if(i>=0){
     reports.splice(i,1);job.draw=job.prepare=null;
     job.task.cancelled();job.resolve(null);
    }else job.task.update('Canceling · '+name,null);
   }
  });
  reports.push(job);
  runReports();
  return promise;
 }
 async function runReports(){
  if(activeReport)return;
  while(reports.length){
   const job=activeReport=reports.shift();
   const {task,name,width,height,seconds}=job;
   const check=()=>{if(job.canceled)throw Error('Canceled')};
   const started=performance.now();
   let canvas,file=null;
   try{
    task.update('Preparing · '+name,0);
    check();
    await Promise.all([document.fonts.ready,job.prepare?.()]);check();
    canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Could not allocate an export canvas. Try again when other exports finish.');
    const frames=Math.max(1,Math.round(seconds*60));
    const renderWith=preference=>encode({
     canvas,frames,check,preference,
     async paint(i,t){
      ctx.save();
      try{await job.draw(ctx,t,seconds)}finally{ctx.restore()}
     },
     update(n,total){task.update(name+' · '+n+' / '+total+' frames',.98*n/total)}
    });
    let blob;
    try{blob=await renderWith(Desktop.tuning?.profile==='classic'?undefined:'prefer-hardware')}
    catch(e){
     check();if(!e.retryEncoder)throw e;
     task.update('Retrying with software encoding · '+name,0);
     blob=await renderWith('prefer-software');
    }
    check();
    // Saving commits the complete file. Do not report it as canceled if
    // the user clicks while the desktop program is finishing the write.
    job.saving=true;task.update('Saving · '+name,.99);
    file=await Desktop.save(blob,name);
    if(!file){
     const url=URL.createObjectURL(blob),a=document.createElement('a');
     a.href=url;a.download=name;document.body.append(a);
     try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),90000)}
     throw Error('Could not save to the export folder. Check browser downloads for '+name+'.');
    }
    Desktop.recordExport?.(started,1);
    task.done('Saved '+(file.name||name));
   }catch(e){
    if(job.canceled)task.cancelled();else task.fail(e?.message||'Could not export '+name+'.');
   }finally{
    if(canvas)canvas.width=canvas.height=1;
    job.draw=job.prepare=null;
    job.resolve(file||null);
    activeReport=null;
   }
  }
 }
