// The desktop database is shared by all processes. The browser cache is only
// for fast display. Asset identities and document revisions come from the server.
window.ClipShelf=(()=>{
  'use strict';
  let api,editions,defaultEditor,records=[],generation=0,problem='',signature=null;
  const assets=new WeakMap(),sharedFiles=new WeakSet();
  const esc=x=>api.esc(x);
  const call=(op,body,blob=false)=>Desktop.vault(op,body,blob);
  const format=f=>String(Math.floor(f/3600)).padStart(2,'0')+':'+String(Math.floor(f/60)%60).padStart(2,'0')+'.'+String(f%60).padStart(2,'0');
  const duration=r=>((r.to-r.from+1)/60).toFixed(2)+'s';
  const label=r=>[r.stage,r.player&&r.opponent?r.player+' vs '+r.opponent:'',r.video?.name||r.replay?.name].filter(Boolean).join('  ·  ');
  const clean=n=>String(n||'').trim().replace(/(?:\.mp4\s*)+$/i,'').trim();
  function suggested(game,filename,from,to){
    const title=game?.stage?game.stage+(game.opp?.tag?' vs '+game.opp.tag:''):(filename||'Clip').replace(/\.[^.]+$/,'');
    return (title||'Clip').slice(0,55)+' - F'+from+'-'+to;
  }
  // The vault retains both files even if a replay is no longer indexed.
  // Match a render by its original replay, perspective and Finder range,
  // independently of the saved title and editable green handles.
  const readyIndex=new Map();
  const validTrim=(r,n)=>Number.isSafeInteger(r.from)&&Number.isSafeInteger(r.to)&&
    r.from>=0&&r.from<=r.to&&r.to<n;
  function indexReady(){
    readyIndex.clear();
    for(const r of records){
      if(!r.autoKey||r.deleted||!r.video?.key||!r.replay?.key||
         !Number.isSafeInteger(r.autoFrames)||!Number.isFinite(r.offset)||!validTrim(r,r.autoFrames))continue;
      const [replay,port]=r.autoKey.split(':');
      if(r.replay.key==='replay-'+replay&&r.port===Number(port)&&!readyIndex.has(r.autoKey))
        readyIndex.set(r.autoKey,r);
    }
  }
  const readyCombos=()=>Array.from(readyIndex.values());
  function readyCombo(h,range){
    if(!h)return;
    const r=readyIndex.get([h.game.id,h.game.me.port,h.start,h.end].join(':'));
    if(!r||!range)return r;
    const first=Math.round(r.offset*60)-123,last=first+r.autoFrames-1;
    const start=range.start??range.startFrame,end=range.end??range.endFrame;
    // Dolphin can finish up to three frames early at the natural end.
    if(end>last&&!(end===h.last&&last>=h.last-3))return;
    const trim={from:start-first,to:Math.min(end,last)-first};
    if(validTrim(trim,r.autoFrames))return {...r,...trim};
  }
  function publish(){
    const count=document.querySelector('[data-shelf-count]');
    if(count)count.textContent=problem?'!':records.length;
    const sig=problem+'|'+records.map(r=>r.id+':'+r.revision).join(',');
    if(sig===signature)return;
    signature=sig;indexReady();
    window.dispatchEvent(new Event('clips-changed'));
    if(dialog.open&&!editing)draw();
  }
  let clipVersion='',lastFull=0,refreshing=0;
  async function refresh(mode=false){
    const poll=mode===true;
    if(poll&&refreshing)return false;
    const at=++generation;
    ++refreshing;
    try{
      // A manual refresh, or a periodic check on coarse timestamp file
      // systems, also finds changes from older apps with no revision token.
      // Checking a pick before opening it should only need the shared
      // revision token when the list was just read and hasn't changed.
      const since=(poll||mode==='verify')&&!problem&&performance.now()-lastFull<180000?clipVersion:'';
      const response=await call(Desktop.tuning?.legacy?'list':'list?watch=1&since='+encodeURIComponent(since));
      if(at!==generation)return false;
      clipVersion=response.version||'';
      const rows=Array.isArray(response)?response:response.rows;
      if(rows){records=rows;problem='';lastFull=performance.now();publish()}
      return !!rows||!!(since&&response.version===since);
    }catch(e){if(at===generation){problem=e.message;publish()}return false}
    finally{--refreshing}
  }
  function cache(r){
    ++generation;
    records=[r,...records.filter(x=>x.id!==r.id)];
    problem='';publish();return r;
  }
  function requirePrivateReplay(source){
    if(source?.shared===true||sharedFiles.has(source))throw Error('This replay belongs to the installed library. Export an MP4 here or save clips from the private library.');
  }
  async function asset(kind,file){
    if(!file)return;
    requirePrivateReplay(file);
    if(assets.has(file))return assets.get(file);
    const store=async()=>file.adopt?file.adopt():call('upload?kind='+kind,file.materialize?await file.materialize():file);
    const job=store().then(({key})=>({key,name:file.name||'Game audio.wav',type:file.type||'',modified:file.lastModified||0}));
    assets.set(file,job);
    try{const result=await job;assets.set(file,result);return result}
    catch(e){assets.delete(file);throw e}
  }
  async function load(source){
    if(!source)return;
    if(source.shared===true){
      const bytes=await Desktop.sharedReplay(source);
      const replay=new File([bytes],source.name,{type:source.type,lastModified:source.modified});
      sharedFiles.add(replay);
      return replay;
    }
    if(source.key.startsWith('video-')&&(await Desktop.refreshPerformance()).profile!=='classic'){
      try{
        const f=await Desktop.streamFile({key:source.key,name:source.name,type:source.type});
        assets.set(f,source);return f;
      }catch{/* Original file loading is still available. */}
    }
    const blob=await call('asset?key='+encodeURIComponent(source.key),null,true);
    const file=new File([blob],source.name,{type:source.type,lastModified:source.modified});
    assets.set(file,source);return file;
  }
  const who=p=>[p?.tag||p?.code,p?.character].filter(Boolean).join(' · ');
  const same=(a,b)=>a.from===b.from&&a.to===b.to&&a.port===b.port&&a.offset===b.offset&&
    a.replay?.key===b.replay?.key&&a.video?.key===b.video?.key&&a.name===b.name&&a.speed===b.speed;
  async function save({item,game,from,to,app,name,view,previous}){
    // Reject a shared source before Promise.all can start staging sibling media.
    if(game&&Desktop.shared)requirePrivateReplay(api.getReplayFile(game.id));
    const replay=game&&await api.replayFile(game.id);
    requirePrivateReplay(replay);
    if(!replay&&!item.file)throw Error('Open a real replay or video to share a clip.');
    const entry={app,name:clean(name)||suggested(game,item.name,from,to),from,to,offset:item.offset||0,
      speed:item.speed||1,view,camera:item.battleCamera||'fixed',player:who(game?.me),opponent:who(game?.opp),
      stage:game?.stage||'',port:game?.me?.port||0,generated:!!item.giGenerated,segment:!!item.dolphinSegment};
    const [slp,video,audio]=await Promise.all([asset('replay',replay),asset('video',item.file),asset('audio',item.giAudio)]);
    Object.assign(entry,{replay:slp,video,audio});
    if(previous)Object.assign(entry,{id:previous.id,revision:previous.revision});
    else{
      const duplicate=records.find(x=>same(x,entry));
      if(duplicate)return duplicate;
    }
    try{return cache(await call('put',JSON.stringify(entry)))}
    catch(e){
      if(!replay||!e.message.includes('saved replay source is missing'))throw e;
      // A different app may have cleared unreferenced replay copies.
      assets.delete(replay);entry.replay=await asset('replay',replay);
      return cache(await call('put',JSON.stringify(entry)));
    }
  }
  // Show the saved ranges tied to this precise source and perspective.
  function matches(x,game){
    const video=assets.get(x.file)?.key;
    if(x.file&&!video)return [];
    return records.filter(r=>r.replay?.key===(game?'replay-'+game.id:undefined)&&r.video?.key===video&&
      r.port===(game?.me?.port||0)&&Math.abs(r.offset-(x.offset||0))<.00001&&r.to<Math.round(x.duration*60)).reverse();
  }
  async function remove(row){
    if(!row||!confirm('Remove “'+row.name+'” from Shared clips in all apps? Your original files and exported MP4s will stay in place.'))return false;
    await call('delete',JSON.stringify({id:row.id,revision:row.revision}));
    ++generation;records=records.filter(x=>x.id!==row.id);publish();return true;
  }
  const dialog=document.createElement('dialog');
  dialog.className='shelf-dlg';dialog.setAttribute('aria-labelledby','shelf-title');
  const q=s=>dialog.querySelector(s);
  let editing=null,limit=40,opening=false;
  function notice(message){q('.sh-status').textContent=message||''}
  // A saved cut keeps its actual controller port, including when both
  // players in a match belong to different saved groups.
  const older=new Map();
  let resolving=false;
  const playerFor=r=>api.clipAccount(r)||older.get(r.replay?.key)?.get(r.port)||'';
  async function resolvePlayers(){
    if(resolving||!dialog.open)return;
    const missing=[...new Set(records.filter(r=>r.replay?.key&&!api.clipAccount(r)&&!older.has(r.replay.key)).map(r=>r.replay.key))];
    if(!missing.length)return;
    resolving=true;
    try{
      for(let i=0;i<missing.length&&dialog.open;i+=64){
        const keys=missing.slice(i,i+64);
        const headers=await call('headers',JSON.stringify(keys));
        for(const key of keys){
          const sides=new Map();
          try{
            if(headers[key]){
              const buf=Uint8Array.from(atob(headers[key]),c=>c.charCodeAt(0)).buffer;
              for(const p of Replays.index(buf,'',true))sides.set(p.port,api.identity(p));
            }
          }catch{/* Keep unavailable replays in All clips. */}
          older.set(key,sides);
        }
      }
      if(dialog.open&&!editing)draw();
    }catch{notice('Some saved accounts could not be read. Choose All clips to see every cut.')}
    finally{resolving=false}
  }
  function draw(){
    const filter=q('[data-sh-search]').value.trim().toLowerCase();
    const searches=filter.normalize('NFKC').split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
    const group=api.accountGroups.find(g=>api.groupKey(g)===q('[data-sh-account]').value);
    const wanted=group?new Set(api.groupMembers(group)):null;
    const rows=records.filter(r=>{
      const key=playerFor(r);
      if(wanted&&!wanted.has(key))return false;
      if(!searches.length)return true;
      const text=[r.name,label(r),r.app,r.replay?.name,r.video?.name,key.slice(key.indexOf(':')+1),group?.name].join(' ').normalize('NFKC').toLowerCase();
      return searches.some(term=>text.includes(term));
    });
    if(q('[data-sh-sort]').value==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    q('[data-sh-total]').textContent=rows.length+' clip'+(rows.length===1?'':'s');
    const list=q('.sh-list');
    list.innerHTML=rows.slice(0,limit).map(r=>`<article class="sh-row" data-row="${esc(r.id)}">
      <div class="sh-duration"><b>${duration(r)}</b><small>${r.autoKey?'AUTO':r.video?(r.replay?'LINKED':'VIDEO'):'REPLAY'}</small></div>
      <div class="sh-text"><strong title="${esc(r.name)}">${esc(r.name)}</strong>
      <span title="${esc(label(r))}">${esc(label(r))}</span>
      <small>${esc(r.app)} · F${r.from}–${r.to} · ${esc(new Date(r.updated).toLocaleDateString())}</small></div>
      <div class="sh-actions"><button type="button" data-sh-open class="btn">Open</button><button type="button" data-sh-rename class="btn">Rename</button>
      <button type="button" data-sh-remove title="Remove shared clip" aria-label="Remove ${esc(r.name)}" class="btn">${ic('close',15)}</button></div></article>`).join('')||
      '<div class="sh-empty">'+ic('clipper',32)+'<strong>'+(filter||wanted?'No matching clips':'No clips saved yet')+'</strong><span>'+(wanted?'Choose All clips to see other players and videos without replays.':filter?'Search by clip, player, stage or source file.':'Use Add clip or Export MP4 in any editor. Your cuts appear here automatically.')+'</span></div>';
    q('[data-sh-more]').hidden=rows.length<=limit;
    notice(problem);
    if(dialog.open&&(wanted||filter))resolvePlayers();
  }
  function recent(host){
    if(!host)return;
    host.innerHTML=records.slice(0,4).map(r=>`<button data-sh-recent="${esc(r.id)}" type="button"><span><b>${esc(r.name)}</b><small>${esc(r.stage||r.app)} · ${duration(r)}</small></span>${ic('arrow',15)}</button>`).join('')||'<p>'+esc(problem||'Add a clip or export an MP4 to save your first cut here.')+'</p>';
  }
  function destination(){
    const here=location.hash.slice(1);
    return editions.find(([k])=>k===here)?.[0]||defaultEditor;
  }
  const openReady=row=>openClip(row,'ghost',true);
  async function openClip(row,dest,readyOnly=dest==='ghost'&&!!row?.autoKey){
    if(!row||opening)return false;
    opening=true;
    try{
      if(readyOnly){
        // Another Studio window may have changed or removed the selected
        // clip since this picker was drawn. Never fall back to a new render.
        const page=location.hash;
        if(!await refresh('verify'))throw Error(problem||'Shared clips changed. Select the clip again.');
        if(location.hash!==page)return false;
        const current=readyIndex.get(row.autoKey);
        if(!current||current.id!==row.id)throw Error('This clip is no longer available in Shared clips.');
        if(current.revision!==row.revision||current.video.key!==row.video?.key||
           current.replay.key!==row.replay?.key||current.port!==row.port||current.offset!==row.offset)
          throw Error('This clip changed in another window. Select it again.');
        if(!validTrim(row,current.autoFrames))throw Error('These handles extend outside the saved footage.');
        row={...current,from:row.from,to:row.to,name:row.name||current.name,view:'dolphin'};
      }
      if(dialog.open)dialog.close();
      // Achievement and Speed Lab jumps use a separate editor with its own moment.
      // Return to the regular timeline before opening a saved cut there.
      if(location.hash!=='#'+dest||!document.querySelector('.ed-root')||document.querySelector('.aw-jump-bar'))api.go(dest);
      return await Editor.openShared(row);
    }catch(e){api.toast(e.message);return false}
    finally{opening=false}
  }
  async function action(e){
    const b=e.target.closest('button');if(!b||b.disabled)return;
    const node=b.closest('[data-row]');
    const r=records.find(x=>x.id===node?.dataset.row);
    try{
      if(b.hasAttribute('data-sh-close'))return dialog.close();
      if(b.hasAttribute('data-sh-more')){limit+=40;draw();return}
      if(b.hasAttribute('data-sh-sync')){editing=null;await refresh();draw();return}
      if(!r)return;
      if(b.hasAttribute('data-sh-open'))return openClip(r,q('[data-sh-target]').value);
      if(b.hasAttribute('data-sh-remove')){await remove(r);editing=null;draw();return}
      if(b.hasAttribute('data-sh-rename')){
        if(editing)draw();
        editing=r;
        const line=Array.from(q('.sh-list').children).find(n=>n.dataset.row===r.id);
        line.innerHTML='<form class="sh-rename"><input type="text" aria-label="New clip name" maxlength="96" required><button type="submit" class="btn primary">Save</button><button type="button" class="btn" data-sh-cancel>Cancel</button></form>';
        const input=line.querySelector('input');input.value=r.name;input.focus();input.select();
        line.querySelector('form').onsubmit=async e=>{
          e.preventDefault();
          const name=clean(input.value);if(!name){input.focus();return}
          const btn=line.querySelector('[type=submit]');btn.disabled=true;
          try{
            const saved=await call('put',JSON.stringify({...r,name}));
            editing=null;cache(saved);draw();
          }catch(err){notice(err.message);btn.disabled=false}
        };
        return;
      }
      if(b.hasAttribute('data-sh-cancel')){editing=null;draw()}
    }catch(err){notice(err.message)}
  }
  async function browse(){
    if(dialog.open)return;
    Editor.pauseForShelf?.();
    editing=null;limit=40;
    const preferred=destination();
    const editors=[...editions].sort(([a],[b])=>Number(b===preferred)-Number(a===preferred));
    q('[data-sh-target]').replaceChildren(...editors.map(([id,name])=>new Option(name,id)));
    q('[data-sh-search]').value='';
    const select=q('[data-sh-account]');
    select.replaceChildren(new Option('All clips',''),...api.accountGroups.map(g=>new Option(g.name,api.groupKey(g))));
    select.value=api.group?api.groupKey(api.group):'';
    select.hidden=api.accountGroups.length===0;
    draw();dialog.showModal();q('[data-sh-search]').focus();await refresh();
    if(select.value)resolvePlayers();
  }
  function connect(a,choices,first){
    api=a;editions=choices;defaultEditor=first;
    const button=document.createElement('button');button.className='nav-btn sh-nav';button.dataset.shelf='';
    button.innerHTML=ic('shelf',17)+'Shared clips<span data-shelf-count>0</span>';
    document.querySelector('#nav [data-go=library]').after(button);
    dialog.innerHTML=`<header><div><div class="sh-kicker">MELEE STUDIO &nbsp; / &nbsp; ON THIS PC</div><h2 id="shelf-title">Shared clips <span data-sh-total></span></h2></div>
      <button data-sh-close class="sq flat" aria-label="Close shared clips">${ic('close')}</button></header>
      <div class="sh-tools"><input type="search" data-sh-search aria-label="Search clips" placeholder="Find a clip, player or stage" title="Separate different tags or searches with commas">
      <select data-sh-account aria-label="Filter clips by account group"></select>
      <select data-sh-sort aria-label="Clip order"><option value="date">Newest first</option><option value="name">Name A–Z</option></select>
      <label>Open in <select data-sh-target aria-label="Open in editor"></select></label>
      <button class="btn" type="button" data-sh-sync>Refresh</button></div>
      <p class="sh-status" role="status"></p><div class="sh-list"></div>
      <button type="button" class="btn" data-sh-more>Show more</button>
      <footer>Opening a clip adds its editable source and trim to the timeline. Effects follow the destination editor.</footer>`;
    document.body.append(dialog);
    q('[data-sh-search]').oninput=q('[data-sh-account]').onchange=q('[data-sh-sort]').onchange=()=>{editing=null;limit=40;draw()};
    dialog.addEventListener('click',action);
    document.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(b?.hasAttribute('data-shelf'))browse();
      if(b?.dataset.shRecent)openClip(records.find(x=>x.id===b.dataset.shRecent),destination());
    });
    window.addEventListener('focus',()=>refresh(true));
    setInterval(()=>{if(!document.hidden&&(dialog.open||document.querySelector('.gi-loaded,[data-sh-latest],[data-gi-ready]')))refresh(true)},5000);
    refresh();
  }
  return {openClip,asset,rememberAsset:(file,source)=>assets.set(file,source),forget:file=>assets.delete(file),connect,save,remove,refresh,matches,load,format,clean,suggested,recent,duration,browse,
    requirePrivateReplay,readyCombos,readyCombo,openReady,get rows(){return records},get error(){return problem}};
})();
