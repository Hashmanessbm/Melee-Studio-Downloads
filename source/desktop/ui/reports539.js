// One scope per tool per catalog snapshot. The view is a subscriber, not
// the owner of a calculation. Navigation can detach it and return later.
const reportScopes=new WeakMap(),reportChoices=new Map();
function finishPass(pass){
  let step;
  do{step=pass.next()}while(!step.done);
  return step.value;
}
const seasonResults=new WeakMap();
function seasonCache(rows){
  let cache=seasonResults.get(rows);
  if(!cache)seasonResults.set(rows,cache=new Map());
  return cache;
}
function seasonValue(rows,key,make){
  const cache=seasonCache(rows);
  if(!cache.has(key))cache.set(key,finishPass(make()));
  return cache.get(key);
}
function selectReport(games,id,key,selection){
  let tools=reportScopes.get(games);
  if(!tools)reportScopes.set(games,tools=new Map());
  let report=tools.get(id);
  if(report?.key!==key){
    if(report){report.notify=null;report.stop?.()}
    report={key,selection,progress:0};
    tools.set(id,report);
  }
  return report;
}
function reportPass(r,id,chapter,group){
  const rows=r.selection,cache=seasonCache(rows),arcade=id==='achievements';
  if(!r.base)return ['Overview',()=>summarizePass(rows,arcade,arcade),value=>r.base=value];
  if(arcade||chapter==='overview')return;
  const label=wrapTitles[chapter][0];
  if(!Object.hasOwn(seasonFields,chapter)){
    if(!r.details)return [label,()=>wrapSummaryPass(rows),value=>r.details=value];
    return;
  }
  if(chapter==='records'&&!cache.has('records'))
    return [label,()=>seasonRecordsPass(rows),value=>cache.set('records',value)];
  if(chapter==='signature'&&!cache.has('strings'))
    return [label,()=>seasonStringsPass(rows),value=>cache.set('strings',value)];
  if(chapter==='evolution'){
    const mode=seasonGrouping(rows,group).mode;
    if(!cache.has(mode))return [label,()=>seasonTrendPass(rows,mode),value=>cache.set(mode,value)];
  }
}
// Slice execution into short turns even when the replay data is already
// resident. Stop keeps the generator alive to resume at the previous game.
function prepareReport(r,api,id,chapter,group){
  if(r.running||r.paused||r.error)return false;
  let next=reportPass(r,id,chapter,group);
  if(!next)return true;
  if(r.selection.length<256||!window.StudioJobs){
    do{
      next[2](finishPass(next[1]()));
      next=reportPass(r,id,chapter,group);
    }while(next);
    return true;
  }
  const games=api.games,key=api.playerKey,arcade=id==='achievements';
  const title=arcade?'Achievement Arcade':'Melee Wrapped';
  r.running=true;
  let stopped=false;
  r.stop=()=>{stopped=true};
  // Never keep the source snapshot in the Activity history's Open button.
  const task=StudioJobs.start({kind:id,title,readOnly:true,
    openLabel:'View results',open:openReport(api,id,key),cancel:r.stop});
  let lastPaint=-Infinity;
  function end(){
    r.running=false;r.stop=null;
    r.notify?.(true);
  }
  function advance(){
    try{
      if(stopped||api.games!==games){
        r.paused=true;task.cancelled();end();return;
      }
      const until=performance.now()+9;
      do{
        if(!r.pass){r.pass=next[1]();r.label=next[0];r.progress=0}
        const step=r.pass.next();
        if(step.done){
          next[2](step.value);r.pass=null;
          next=reportPass(r,id,chapter,group);
          if(!next){
            task.done(title+' · '+r.selection.length.toLocaleString()+' matches ready.');
            end();return;
          }
        }else r.progress=step.value;
      }while(performance.now()<until);
      if(performance.now()-lastPaint>90){
        lastPaint=performance.now();
        task.update(reportStatus(r),r.progress/r.selection.length);
        r.notify?.(false);
      }
      if(window.scheduler?.postTask)window.scheduler.postTask(advance);
      else setTimeout(advance,0);
    }catch(err){
      r.error=err.message||'Unable to calculate this report.';r.pass=null;
      task.fail(r.error);end();
    }
  }
  setTimeout(advance,0);
  return false;
}
function openReport(api,id,key){
  return ()=>key===api.playerKey?api.go(id):api.toast('Select the original player to reopen this analysis.');
}
function reportStatus(r){
  return (r.label||'Preparing')+' · '+r.progress.toLocaleString()+' / '+r.selection.length.toLocaleString()+' matches';
}
