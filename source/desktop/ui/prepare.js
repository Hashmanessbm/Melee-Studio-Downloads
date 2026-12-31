 // Render the selected replay once. The browser's player takes over afterward.
 let previewQueue=Promise.resolve();
 function renderMatch(game,signal,report,cut){
   const abort=()=>{if(signal.aborted)throw new DOMException('Stopped','AbortError')};
   const work=async()=>{
     abort();
     const inputFile=await playbackInput(game.id);
     abort();
     while(running){abort();await wait(150)}
     abort();
     running=true;
     let id=null,done=false,cancelSent=false;
     function cancel(){if(id&&!done&&!cancelSent){cancelSent=true;request('cancel?id='+id).catch(()=>{})}}
     try{
       await refreshPerformance();abort();
       const start=performance.now();
       report('Opening your replay…');
       const last=Math.round(game.duration*60)-124;
       const height=tuning.height===528?528:tuning.height===720?720:1080;
       // "last" identifies a reusable saved match. Only start..end is recorded.
       const query=cut?'capture&start='+cut.first+'&end='+cut.last+'&height='+height+'&last='+last:
         'preview&start=-123&end='+last+'&height='+height+
         (matchOpenGL&&canChooseGL(tuning)?'&renderer=ogl':'');
       // The launch endpoint checks the current settings once. Only a
       // setup failure needs the more detailed configuration report.
       const job=await request('start?mode='+query+inputFile.suffix,inputFile.file);
       id=job.job;signal.addEventListener('abort',cancel,{once:true});
       if(signal.aborted)cancel();
       const events=job.poll==='events';
       let j,live=null,attempt=0;
       do{
         j=await request('job?id='+id+(events&&j?'&wait=1':''));
         if(j.state==='running'){
           if(!cut&&j.liveReady&&!live)live=previewPictures(id);
           if(!signal.aborted)report(j.message,j.progress,j.liveReady?live:null);
           if(!events)await wait(cancelSent?120:nextPoll(attempt++));
         }
       }while(j.state==='running');
       done=true;abort();
       if(j.state!=='done'||!j.frames)throw Error(j.message||'No gameplay frames were returned.');
       // A natural replay ending can be up to three frames short.
       if(cut&&(!Number.isSafeInteger(j.frames)||j.frames>cut.last-cut.first+1||
          j.frames<cut.last-cut.first-2||j.frames<=cut.startFrame-cut.first))
         throw Error('The recording did not cover the requested combo. Check the trim and try again.');
       report(j.cached?'Opening saved gameplay…':'Loading gameplay into the player…',1);
       const video=await jobVideo(id,j);
       abort();
       let sound;
       if(j.hasAudio&&video.ticket)sound=lazyAudio(video);
       else if(j.hasAudio&&!cut){
         try{sound=await request('preview-audio?id='+id,null,true)}catch{sound=undefined}
       }else if(j.hasAudio===false)sound=null;
       abort();
       if(!cut)recordMatch(j,start);
       return {file:video,sound,frames:j.frames,warning:j.warning,cached:j.cached};
     }catch(err){
       cancel();abort();
       if(err.needsSetup){
         try{updateStatus(await request('config'))}catch{}
       }
       throw err;
     }
     finally{signal.removeEventListener('abort',cancel);running=false}
   };
   const task=previewQueue.then(work);previewQueue=task.catch(()=>{});
   return task;
 }
 function openMatch(range,fromFinder=false){
   const g=api.games.find(g=>g.id===range.id);
   if(g)api.selectEditorPlayer(g.id,range.port??g.me.port);
   api.go('ghost',{id:range.id,frame:range.startFrame,battleView:range.battleView,battleCamera:range.battleCamera,
     finderClip:fromFinder,range});
 }
