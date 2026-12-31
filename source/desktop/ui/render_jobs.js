 // A view subscribes to a preparation. Closing the view only detaches
 // its progress listener. Explicit cancellation owns the Dolphin process.
 const pendingMatches=new Map(),pausedPreparations=new Map();
 const jobKey=(id,cut)=>cut?JSON.stringify([id,cut.first,cut.last]):id;
 const pausedMatch=(id,cut)=>pausedPreparations.get(jobKey(id,cut));
 const retryMatch=(id,cut)=>pausedPreparations.delete(jobKey(id,cut));
 let readyMatch=null,readyClip=null,settingsGeneration=0;
 // Window-local by design. Never change the installed Dolphin configuration.
 let matchOpenGL=false;
 const renderRecipe=()=>[settingsGeneration,tuning.profile,tuning.legacy,tuning.height,tuning.superfast,matchOpenGL].join('|');
 function invalidateMatches(){settingsGeneration++;readyMatch=readyClip=null}
 window.addEventListener('performance101',invalidateMatches);
 window.addEventListener('studio-settings',invalidateMatches);
 // Activity keeps the Open action after completion. Give it only the
 // navigation data so it cannot keep a job's media or subscribers alive.
 function matchOpener(gameId,mode,cut){
   return ()=>{
     if(!api.editorGame(gameId))return api.toast('Add this replay to the library to open it.');
     if(cut){
       api.selectEditorPlayer(gameId,cut.port);
       api.go('ghost',{id:gameId,frame:cut.startFrame,battleView:'dolphin',finderClip:true,range:cut});
     }else api.go(mode,{id:gameId,battleView:'dolphin'});
   };
 }
 function prepareGame(game,signal,report,cut=null){
   if(signal.aborted)return Promise.reject(new DOMException('Stopped','AbortError'));
   const id=jobKey(game.id,cut),ready=cut?readyClip:readyMatch;
   const recipe=renderRecipe(),key=JSON.stringify([id,recipe]);
   let work=pendingMatches.get(key);
   if(!work&&ready?.id===id&&ready.recipe===recipe&&Date.now()-ready.time<120000){
     return Promise.resolve(ready.result);
   }
   if(!work){
     const mode=['ghost','clipper'].includes(location.hash.slice(1))?location.hash.slice(1):'ghost';
     const name=cut?(cut.name||game.name)+' · F'+cut.first+'–'+cut.last:game.name||'Match';
     const controller=new AbortController();
     const watchers=new Set();
     const stop=()=>{controller.abort();work.task?.update('Stopping Dolphin…',null)};
     work={watchers,stop};
     pendingMatches.set(key,work);
     const task=work.task=StudioJobs.start({kind:'render',title:cut?'Preparing combo':'Preparing match',detail:name,cancel:stop,
       openLabel:cut?'Open combo':'Open match',open:matchOpener(game.id,mode,cut)});
     function update(text,n,live){
       work.latest=[text,n,live];
       task.update(text+' · '+name,n);
       for(const fn of watchers)fn(text,n,live);
     }
     work.promise=renderMatch(game,controller.signal,update,cut).then(result=>{
       // A superseded job can still satisfy its original subscribers.
       if(recipe===renderRecipe()){
         pausedPreparations.delete(id);
         const token=Symbol();
         const entry={id,result,time:Date.now(),recipe,token};
         if(cut)readyClip=entry;else readyMatch=entry;
         setTimeout(()=>{
           if(readyClip?.token===token)readyClip=null;
           if(readyMatch?.token===token)readyMatch=null;
         },120000);
       }
       task.done((cut?'Combo ready · ':'Match ready · ')+name+' · '+(result.timing||'Ready'));return result;
     },e=>{
       if(recipe===renderRecipe()&&!e.needsSetup)pausedPreparations.set(id,controller.signal.aborted?'Preparation stopped.':e.message||'Could not prepare gameplay.');
       if(controller.signal.aborted){task.cancelled();throw new DOMException('Match preparation stopped.','AbortError')}
       if(e.needsSetup)task.done('Choose your game and Dolphin in Capture setup.');
       else task.fail(e.message||'Dolphin could not prepare this match.');
       throw e;
     }).finally(()=>{watchers.clear();pendingMatches.delete(key);work.promise=null});
   }
   return new Promise((resolve,reject)=>{
     const detach=()=>{work.watchers.delete(report);signal.removeEventListener('abort',leave)};
     function leave(){
       detach();
       if(signal.reason==='cancel')work.stop();
       reject(new DOMException('Stopped','AbortError'));
     }
     work.watchers.add(report);
     if(work.latest)report(...work.latest);
     signal.addEventListener('abort',leave,{once:true});
     work.promise.then(res=>{detach();resolve(res)},e=>{detach();reject(e)});
   });
 }
