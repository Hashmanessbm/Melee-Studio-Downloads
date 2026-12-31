  // One editor batch at a time, even across tools. The existing performance
  // preference still decides how many clips within the batch run together.
  const exportsWaiting=[];
  let exporting=false;
  function scheduleExport(name,n,separate,snapshot){
    const title=separate?'Exporting '+n+' clips':'Exporting MP4';
    const entry={snapshot,cancelled:false,saved:0};
    const promise=new Promise(resolve=>entry.resolve=resolve);
    entry.check=()=>{if(entry.cancelled)throw Error('Canceled')};
    entry.task=StudioJobs.start({
      kind:'export',title,detail:(exporting?'Queued · ':'Preparing · ')+name,
      openLabel:'Open exports',open:()=>document.querySelector('[data-ds-output]').click(),
      cancel(){
        entry.cancelled=true;
        const i=exportsWaiting.indexOf(entry);
        if(i>=0){
          exportsWaiting.splice(i,1);entry.task.cancelled();entry.resolve(0);entry.snapshot=null;
        }else entry.task.update('Stopping export…',null);
      }
    });
    exportsWaiting.push(entry);
    drainExports();
    return promise;
  }
  async function drainExports(){
    if(exporting)return;
    exporting=true;
    try{
      while(exportsWaiting.length){
        const entry=exportsWaiting.shift();
        try{
          entry.task.update('Preparing · '+entry.snapshot.list[0].title,0);
          const total=await makeEditor().renderSnapshot(entry);
          if(!total)throw Error('Could not save the MP4. Check browser downloads for a backup.');
          const message=total===1?'Saved '+entry.filename:'Saved '+total+' MP4 files.';
          entry.task.done(message+(entry.warning?' · '+entry.warning:''));
          entry.resolve(total);
        }catch(e){
          if(entry.cancelled)entry.task.cancelled();else entry.task.fail(e.message||'Export failed.');
          entry.resolve(0);
        }finally{entry.snapshot=null}
      }
    }finally{exporting=false}
  }
