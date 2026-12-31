  // Project documents contain edit decisions and references to immutable
  // vault assets. Never serialize browser File objects, URLs or live players.
  const comboProjects=(()=>{
    let current=null,dialog,working=false,rows=[],repair=null;
    const request=(op,data={})=>Desktop.vault('projects',JSON.stringify({op,...data}));
    const find=selector=>dialog.querySelector(selector);
    const hasMedia=()=>!!(project.items.length||project.track);
    const identity=row=>row?{id:row.id,revision:row.revision}:{};
    const cutFields=['duration','from','to','speed','mark','offset','clipName','typedName','name',
      'battleView','battleCamera','giGenerated','dolphinSegment','set9','comboClipGain','comboClipMute',
      'comboClipFadeIn','comboClipFadeOut'];
    function editFields(source){
      const edit={};
      for(const key of cutFields)if(source[key]!==undefined)edit[key]=source[key];
      if(source.comboFX)edit.comboFX=comboFXClean(source.comboFX);
      return edit;
    }
    function status(message){
      const node=find('[data-project-status]');
      node.textContent=message;
    }
    function mount(){
      const host=$('[data-combo-projects]');
      if(!host||mode!=='montage')return;
      host.innerHTML='<strong></strong><button type="button" data-project-save title="Save project (Ctrl+S)">Save</button>'+
        '<button type="button" data-projects>Projects…</button>';
      host.firstChild.title=host.firstChild.textContent=current?.name||'Untitled';
      host.querySelector('[data-project-save]').onclick=save;
      host.querySelector('[data-projects]').onclick=()=>browse(false);
    }
    function reset(){current=null;mount()}
    function close(){dialog?.close()}
    function available(){
      if(!root||mode!=='montage'||working)return false;
      if(job||record||battleSession?.request){
        api.toast('Finish the current action before switching or saving projects.');
        return false;
      }
      return true;
    }
    async function action(message,fn){
      if(!available())return;
      const token=live;
      const check=()=>{if(!root||token!==live||mode!=='montage')throw Error('Reopen Combo Studio to continue.')};
      working=true;
      dialog.setAttribute('aria-busy','true');
      status(message);
      // Reserve the editor while staging sources. The original sequence stays
      // intact until every video opens and the soundtrack has decoded.
      try{
        await busy(message,async()=>{
          try{await fn(check)}
          catch(e){if(dialog.open)status(e.message);else api.toast(e.message)}
        });
      }finally{
        working=false;
        dialog.removeAttribute('aria-busy');
      }
    }
    async function writeTake(item){
      const video=await ClipShelf.asset('video',item.file);
      const audio=await ClipShelf.asset('audio',item.giAudio);
      return {video,audio,edit:{...editFields(item),silent:item.giAudio===null}};
    }
    async function write(name,asCopy){
      name=name.trim();
      if(!name)return status('Enter a project name.');
      if(!hasMedia())return status('Add footage, a replay or a song before saving.');
      await action('Saving project…',async check=>{
        // A later cut can refer to an installed replay. Check the entire
        // timeline before staging even the first video or soundtrack.
        if(Desktop.shared)for(const item of project.items){
          if(item.gameId)ClipShelf.requirePrivateReplay(api.getReplayFile(item.gameId));
        }
        const cuts=[];
        const settings={options:structuredClone(opts()),position:project.position,selected:index(chosen()),
          height:project.height,quality:project.quality,sequenceName:project.sequenceName||''};
        if(project.track&&!project.track.file)throw Error('Add the original music file in Combo Studio before saving.');
        for(const item of project.items){
          check();
          status('Saving clip '+(cuts.length+1)+' of '+project.items.length+' · '+item.name);
          const game=gameOf(item);
          const file=game&&await api.replayFile(game.id);
          if(item.gameId&&!file)throw Error('Link the original .slp for “'+item.name+'” before saving. Demo replays cannot be saved.');
          ClipShelf.requirePrivateReplay(file);
          const cut=await writeTake(item);
          if(file){
            cut.replay=await ClipShelf.asset('replay',file);
            cut.edit.port=game.me.port;
          }
          if(item.otherTake?.file)cut.alternate=await writeTake(item.otherTake);
          if(item.savedClip)cut.edit.shared=identity(item.savedClip);
          cuts.push(cut);
        }
        if(project.track)status('Saving music · '+project.track.name);
        const song=await ClipShelf.asset('audio',project.track?.file);
        check();
        const saved=await request('save',{...identity(asCopy?null:current),version:1,name,cuts,song,settings,duration:timeline.length});
        check();
        current=saved;
        mount();close();
        api.toast('Saved “'+saved.name+'” on this PC.');
      });
    }
    function readOptions(raw){
      const o=defaults('montage');
      for(const [key,val] of Object.entries(raw||{})){
        if(!Object.hasOwn(o,key)&&!/^combo[A-Z]/.test(key)&&!['controllerStyle','actionGaps'].includes(key))continue;
        if(typeof val==='boolean'||Number.isFinite(val)||typeof val==='string'&&!/[<>"']/.test(val))o[key]=val;
      }
      o.markers=Array.isArray(raw?.markers)?raw.markers.filter(m=>Number.isFinite(m?.time)&&m.time>=0&&typeof m.label==='string'):[];
      return {...o,manualCombo:true,cinema:false,sfx:false,snap:'off',rhythm:false,instant9:false};
    }
    async function stage(doc,check){
      const files=new Map(),games=new Map(),items=[],opened=[];
      function media(ref){
        if(!ref)return;
        if(!files.has(ref.key))files.set(ref.key,ClipShelf.load(ref));
        return files.get(ref.key);
      }
      async function readTake(cut,gameId){
        const file=await media(cut.video),sound=await media(cut.audio);
        check();
        const x=file?await loadVideo(file):{id:uid(),duration:api.editorGame(gameId)?.duration};
        opened.push(x);
        const edit=editFields(cut.edit);
        if(![edit.duration,edit.from,edit.to,edit.offset,edit.speed??1,x.duration].every(Number.isFinite)||
            edit.from<0||edit.to<=edit.from||edit.to>edit.duration+1/60||edit.to>x.duration+1/60||
            (edit.speed??1)<=0||(edit.speed??1)>16)throw Error('Check the saved trim for “'+(edit.name||file?.name||'this clip')+'”.');
        Object.assign(x,edit,{gameId,giAudio:sound||(cut.edit.silent?null:undefined)});
        return x;
      }
      try{
        for(const cut of doc.cuts)if(cut.replay)games.set(cut.replay.key.slice(7),cut.replay);
        const missing=[];
        for(const [id,ref] of games){
          if(!api.editorGame(id)||!api.getReplayFile(id))missing.push(await media(ref));
          check();
        }
        if(missing.length){
          status('Connecting saved replays…');
          const report={links:[]};
          await api.importFiles(missing,report);
          check();
          for(const id of games.keys())if(!api.editorGame(id))throw Error(report.firstError||'A linked replay could not be opened.');
        }
        for(const id of games.keys()){await api.loadGame(id);check()}
        for(const cut of doc.cuts){
          status('Opening clip '+(items.length+1)+' of '+doc.cuts.length+' · '+cut.edit.name);
          const id=cut.replay?.key.slice(7)||'';
          const x=await readTake(cut,id);
          if(cut.alternate)x.otherTake=battleSnapshot(await readTake(cut.alternate,id));
          if(cut.edit.shared){
            const {id,revision}=cut.edit.shared;
            x.savedClip=ClipShelf.rows.find(r=>r.id===id&&r.revision===revision);
            x.fromShelf=!!x.savedClip;
          }
          items.push(x);check();
        }
        if(doc.song)status('Opening music · '+doc.song.name);
        const track=doc.song?await comboDecodeSong(await media(doc.song)):null;
        check();
        const s=doc.settings;
        const options=readOptions(s.options);
        const quality=s.quality==='live'&&ClipMP4.live?'live':ClipMP4.supportsFixed||!ClipMP4.live?'fixed':'live';
        for(const [i,x] of items.entries())if(x.gameId)api.selectEditorPlayer(x.gameId,doc.cuts[i].edit.port);
        return {items,track,opts:{...project.opts,montage:options},selected:items[s.selected]?.id||items[0]?.id||null,
          sequenceName:String(s.sequenceName||''),height:s.height===720?720:1080,quality,
          position:Number.isFinite(s.position)?s.position:0,only:false,cursor:null};
      }catch(e){
        for(const x of opened){x.otherTake=null;dispose(x)}
        throw e;
      }
    }
    async function open(row,confirmed=false){
      if(!confirmed&&(hasMedia()||opts().markers?.length)&&!confirm('Open “'+row.name+'”? This replaces the current timeline. Unsaved edits will be lost.'))return;
      await action('Opening project…',async check=>{
        const {project:doc,missing}=await request('open',identity(row));
        check();
        if(missing.length){
          repair={row,missing};
          find('[data-project-list]').innerHTML=missing.map((a,i)=>
            '<div class="cp-source"><strong>'+esc(a.name)+'</strong><button class="btn" type="button" data-locate="'+i+'">Locate original…</button></div>').join('');
          return status('Some saved media is missing. Locate the original files to open this project. Your current timeline is unchanged.');
        }
        const next=await stage(doc,check);
        check();
        const {items,track}=project;
        Object.assign(project,next);
        current={...identity(doc),name:doc.name};
        comboProjectLoaded(items,track);
        mount();close();
        api.toast('Opened “'+doc.name+'”.');
      });
    }
    async function restore(file){
      const {row,key}=repair;
      let restored=false;
      await action('Checking original file…',async check=>{
        await Desktop.vault('projects?restore='+encodeURIComponent(key),file);
        check();restored=true;
      });
      if(restored)await open(row,true);
    }
    async function remove(row){
      if(!confirm('Delete “'+row.name+'” from this PC? Only the saved project is removed. Original files and shared media stay on disk.'))return;
      await action('Deleting project…',async check=>{
        await request('delete',identity(row));check();
        if(row.id===current?.id)reset();
        status('');
        await list();
      });
    }
    async function list(){
      const host=find('[data-project-list]');
      const response=await request('list');
      // Ignore a late response after the dialog was closed or replaced.
      if(!host.isConnected||!dialog.open)return;
      rows=response.rows;
      if(response.unreadable&&!working)status(response.unreadable+' project(s) could not be read. Check your backup.');
      host.innerHTML=rows.map((r,i)=>
        '<div class="sh-row"><div class="sh-duration">'+clock(r.duration)+'<small>'+r.count+' CLIP'+(r.count===1?'':'S')+'</small></div>'+
        '<div class="sh-text"><strong title="'+esc(r.name)+'">'+esc(r.name)+'</strong><span>'+
        (r.id===current?.id?'Current · ':'')+esc(new Date(r.updated).toLocaleString())+'</span></div>'+
        '<div class="sh-actions"><button class="btn" type="button" data-project-open="'+i+'">Open</button>'+
        '<button class="btn" type="button" data-project-delete="'+i+'" aria-label="Delete '+esc(r.name)+'">Delete</button></div></div>'
      ).join('')||'<div class="sh-empty"><strong>No saved projects yet</strong>Save your timeline to continue editing later.</div>';
    }
    function browse(naming){
      if(!available())return;
      stop();
      if(!dialog){
        dialog=document.createElement('dialog');
        dialog.className='shelf-dlg cp-dialog';
        dialog.setAttribute('aria-labelledby','cp-title');
        document.body.append(dialog);
        dialog.oncancel=e=>{if(working)e.preventDefault()};
        dialog.onclick=e=>{
          const b=e.target.closest('button');
          if(!b||working)return;
          const d=b.dataset;
          if('projectClose' in d)return close();
          if('projectNew' in d){close();return comboCommand('new')}
          if('projectOpen' in d)return open(rows[d.projectOpen]);
          if('projectDelete' in d)return remove(rows[d.projectDelete]);
          if('locate' in d){repair.key=repair.missing[d.locate].key;find('[data-repair]').click()}
        };
      }
      dialog.innerHTML='<header><div><div class="sh-kicker">COMBO STUDIO &nbsp; / &nbsp; ON THIS PC</div><h2 id="cp-title">Projects</h2></div>'+
        '<button class="btn" type="button" data-project-close>Close</button></header>'+
        '<form class="sh-tools"><input aria-label="Project name" maxlength="96" autocomplete="off" placeholder="Project name" required>'+
        '<button class="btn primary" type="submit" data-save-as>'+(current?'Save as':'Save project')+'</button>'+
        '<button class="btn" type="button" data-project-new>New project</button></form>'+
        '<p data-project-status class="sh-status" role="status"></p><div class="sh-list" data-project-list></div>'+
        '<input type="file" data-repair hidden><footer>Saving keeps your timeline, linked replays and soundtrack in the local library. Media is shared across projects. Use Export MP4 for a finished video.</footer>';
      find('[data-repair]').onchange=e=>{
        const file=e.target.files[0];
        e.target.value='';
        if(file)restore(file);
      };
      const name=find('[aria-label="Project name"]');
      name.value=current?current.name.slice(0,89)+' (copy)':project.sequenceName||'';
      find('form').onsubmit=e=>{e.preventDefault();if(!working)write(name.value,true)};
      dialog.showModal();
      if(naming){name.focus();name.select()}
      list().catch(e=>{if(dialog.open&&!working)status(e.message)});
    }
    function save(){
      if(!available())return;
      if(!hasMedia())return api.toast('Add footage, a replay or a song before saving.');
      if(!current)return browse(true);
      browse(false);
      write(current.name,false);
    }
    return {mount,save,reset,close};
  })();
