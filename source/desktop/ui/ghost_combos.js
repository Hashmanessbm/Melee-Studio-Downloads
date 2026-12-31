// Pull from the live Finder index and the persistent Shared clips catalog.
// No replay parsing, media downloads or rendering while browsing.
window.GhostCombos=(()=>{
  'use strict';
  const pagesize=24, preferences=new Map();
  const fmt=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  const date=value=>value&&Number.isFinite(+new Date(value))?fmt.format(new Date(value)):'';
  const time=f=>Math.floor(f/3600)+':'+String(Math.floor(f/60)%60).padStart(2,'0');
  const who=p=>p.tag||p.code||p.character;
  const join=parts=>parts.filter(Boolean).join(' · ');
  const normalize=str=>str.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  function ordered(items,query,sort,text,ipm){
    const words=normalize(query).split(/\s+/).filter(Boolean);
    const rows=words.length?items.filter(h=>{
      const s=normalize(text(h));
      return words.every(w=>s.includes(w));
    }):items;
    const speeds=new Map();
    function measured(h){
      if(!speeds.has(h))speeds.set(h,ipm(h));
      return speeds.get(h);
    }
    const order={
      damage:(a,b)=>b.damage-a.damage,
      hits:(a,b)=>b.hits-a.hits,
      ko:(a,b)=>Number(b.c.killed)-Number(a.c.killed)||b.damage-a.damage,
      date:(a,b)=>b.stamp-a.stamp,
      ipm:(a,b)=>(measured(b)??-1)-(measured(a)??-1),
      low:(a,b)=>(measured(a)??Infinity)-(measured(b)??Infinity),
      saved:(a,b)=>b.updated-a.updated,
      length:(a,b)=>(b.to-b.from)-(a.to-a.from),
      name:(a,b)=>a.name.localeCompare(b.name)
    }[sort];
    return order?rows.slice().sort(order):rows;
  }
  const icon=(path,size=16)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  const listIcon=icon('M4 5h16M4 12h5M4 19h5M13 10l7 5-7 5z',18);
  const movie=icon('M3 6h18v13H3zM3 10h18M9 6l-3 4m9-4-3 4m9-4-3 4');
  const chevron=icon('m9 6 6 6-6 6');
  const count=n=>n.toLocaleString();
  function attach(root,api,signal,editor){
    const finder=window.DesktopClips?.ghostResults;
    const esc=api.esc;
    const bar=document.createElement('div');
    bar.className='gc-bar';
    bar.innerHTML=(finder?'<button type="button" data-gi-combos aria-haspopup="dialog">'+listIcon+'Browse combos</button>':'')+
      '<button type="button" data-gi-ready aria-haspopup="dialog">'+movie+'Auto-rendered <span data-gc-count>0</span></button>';
    root.querySelector('.ed-view').prepend(bar);
    const dlg=document.createElement('dialog');
    dlg.className='gc-picker';dlg.dataset.giPicker='';
    dlg.setAttribute('aria-labelledby','gc-title');
    document.body.append(dlg);
    const q=s=>dlg.querySelector(s);
    dlg.innerHTML='<header><h2 id="gc-title">Browse combos</h2><button type="button" data-gc-close aria-label="Close combo browser">'+icon('M6 6l12 12M6 18 18 6',19)+'</button></header>'+
      '<div class="gc-tabs" role="group" aria-label="Clip source">'+
      (finder?'<button type="button" data-gc-tab="finder">'+listIcon+'Combo finder</button>':'')+
      '<button type="button" data-gc-tab="ready">'+movie+'Auto-rendered <span data-gc-count></span></button></div>'+
      '<div class="gc-tools"><label>'+icon('M21 21l-5-5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0')+
      '<input type="search" data-gc-search aria-label="Search combos" placeholder="Player, move or stage" autocomplete="off"></label>'+
      '<select data-gc-scope aria-label="Choose Finder results"></select><select data-gc-sort aria-label="Sort combos"></select></div>'+
      '<div class="gc-info"><span data-gc-help></span><button type="button" data-gc-reset>Reset</button></div>'+
      '<div class="gc-list" aria-label="Combos"></div>'+
      '<footer><span role="status" data-gc-status></span><div class="gc-pages"><button type="button" data-gc-page="-1">Previous</button><button type="button" data-gc-page="1">Next</button></div>'+
      (finder?'<button type="button" data-gc-finder>Open Combo finder '+icon('M5 19 19 5M6 5h13v13',14)+'</button>':'')+'</footer>';
    const list=q('.gc-list'),search=q('[data-gc-search]'),scope=q('[data-gc-scope]'),sort=q('[data-gc-sort]');
    const busy=()=>editor.blocked()||signal.aborted;
    let tab,state,snapshot,visible=[],timer,catalogTimer,opening=false,orderedPage;
    const readyRows=()=>ClipShelf.readyCombos();
    function counts(){
      const n=readyRows().length;
      for(const el of [bar,dlg])el.querySelector('[data-gc-count]').textContent=count(n);
      bar.querySelector('[data-gi-ready]').classList.toggle('gc-has-video',n>0);
    }
    function options(box,rows,value){
      box.replaceChildren(...rows.map(([key,label])=>new Option(label,key)));
      if(rows.some(([k])=>k===value))box.value=value;
    }
    function fields(){
      const ready=tab==='ready';
      for(const b of dlg.querySelectorAll('[data-gc-tab]'))b.setAttribute('aria-pressed',String(b.dataset.gcTab===tab));
      search.placeholder=ready?'Clip name, player or stage':'Player, move or stage';
      search.value=state.query;
      scope.hidden=ready;
      if(!ready){
        const choices=[['filtered','Finder results'],['all','All combos']];
        if(snapshot.selected.length)choices.push(['selected','Selected in Finder ('+count(snapshot.selected.length)+')']);
        if(editor.current()?.gameId)choices.push(['match','Current match']);
        options(scope,choices,state.scope);
        state.scope=scope.value;
      }
      const defaults=state.scope==='all'?[['date','Newest matches']]:state.scope==='match'?
        [['match','Match order']]:[['finder',state.scope==='selected'?'Selection order':'Finder order'],['date','Newest matches']];
      options(sort,ready?[['saved','Recently saved'],['length','Longest first'],['name','Name A–Z']]:
        [...defaults,['damage','Most damage'],['hits','Most hits'],['ko','KOs first'],['ipm','Highest IPM'],['low','Lowest IPM']],state.sort);
      state.sort=sort.value;
    }
    function rowHTML(h,i){
      const ready=tab==='ready';
      let title,subtitle,detail,start,n,video,status,stamp,highlight=false;
      if(ready){
        const g=api.editorGame(h.replay.key.slice(7));
        title=h.name;
        subtitle=[h.player,h.opponent].filter(Boolean).join(' vs ');
        detail=join([h.stage,date(g?.date)||('Saved '+date(h.updated))]);
        start=Math.round(h.offset*60)+h.from;
        n=h.to-h.from+1;video=true;
        highlight=h.id===editor.current()?.savedClip?.id;
      }else{
        const {game:g}=h,r=snapshot.describe(h);
        const matchup=who(g.me)+' vs '+who(g.opp);
        const speed=snapshot.ipm(h);
        const moves=h.moves.length>5?[...h.moves.slice(0,3),'…',h.moves.at(-1)]:h.moves;
        const sequence=moves.join(' → ');
        title=r.name||sequence||matchup;
        subtitle=join([title===matchup?'':matchup,g.me.character+' vs '+g.opp.character,g.stage,date(g.date)]);
        const stats=join([h.hits+(h.hits===1?' hit':' hits'),Math.round(h.damage)+'%',h.c.killed?'KO':'',Number.isFinite(speed)?Math.round(speed)+' IPM':'']);
        detail=join([stats,sequence!==title?sequence:'']);
        start=r.startFrame+123;n=r.endFrame-r.startFrame+1;
        video=!!r.prepared;
        status=g.demo?'Sample':video?'':FinderQueue.badge(h);
        if(status==='Ready')status='Outside trim';
        highlight=h.key===snapshot.currentKey;
      }
      stamp=time(start);
      const badge=video?'Ready':['Rendering','Queued','Outside trim','Sample'].includes(status)?status:'Replay';
      return '<button type="button" class="gc-row" data-gc-row="'+i+'" data-gc-video="'+video+'"'+(!ready&&h.game.demo?' disabled':'')+
        ' title="'+esc(join([title,subtitle,detail]))+'"><span class="gc-time"><b>'+(n/60).toFixed(2)+'s</b><small>at '+stamp+'</small></span>'+
        '<span class="gc-desc"><strong>'+esc(title)+'</strong><span>'+esc(subtitle)+'</span><small>'+esc(detail)+'</small></span>'+
        '<span class="gc-tags">'+(highlight?'<small>'+(ready?'In editor':'In Finder')+'</small>':'')+'<b>'+badge+'</b></span>'+chevron+'</button>';
    }
    function empty(message,action='',label=''){
      return '<div class="gc-none"><strong>'+esc(message)+'</strong>'+(action?'<button type="button" data-gc-empty="'+action+'">'+esc(label)+'</button>':'')+'</div>';
    }
    function paint(keep=false){
      clearTimeout(timer);
      const ready=tab==='ready',id=editor.current()?.gameId;
      const signature=JSON.stringify([tab,state.scope,id,state.query,state.sort,window.DesktopClips?.speedRevision]);
      if(!orderedPage||orderedPage.snapshot!==snapshot||signature!==orderedPage.signature){
        const rows=ready?readyRows():state.scope==='selected'?snapshot.selected:
          state.scope==='match'?snapshot.rows.filter(h=>h.game.id===id):state.scope==='all'?snapshot.rows:snapshot.filtered;
        const text=h=>ready?[h.name,h.player,h.opponent,h.stage,h.replay.name].join(' '):
          [h.common,h.tags,snapshot.describe(h).name,h.game.date].join(' ');
        orderedPage={signature,snapshot,rows,results:ordered(rows,state.query,state.sort,text,snapshot?.ipm)};
      }
      const {rows,results}=orderedPage;
      const n=results.length,max=Math.max(0,Math.ceil(n/pagesize)-1);
      state.page=Math.max(0,Math.min(max,state.page));
      const a=state.page*pagesize,b=Math.min(a+pagesize,n);
      const active=list.contains(document.activeElement)?visible[+document.activeElement.dataset.gcRow]:null;
      visible=results.slice(a,b);
      const old=list.scrollTop;
      const pos=active?visible.findIndex(h=>ready?h.id===active.id:h.key===active.key):-1;
      let message=ready?'All players · Saved gameplay opens with its inputs and trim.':
        state.scope==='filtered'&&snapshot.active?join([snapshot.filterLabel,snapshot.sortLabel]):
        'Ready opens the saved video. Replay opens the trim without rendering.';
      if(ClipShelf.error)message='Could not refresh saved clips. '+ClipShelf.error;
      else if(!ready&&rows[0]?.game.demo)message='Sample data is for preview only. Add a real replay to edit a combo.';
      q('[data-gc-help]').textContent=message;
      q('[data-gc-reset]').hidden=!(state.query||state.scope&&state.scope!=='filtered'||sort.selectedIndex>0);
      if(n)list.innerHTML=visible.map(rowHTML).join('');
      else if(ClipShelf.error&&ready)list.innerHTML=empty('Saved clips are unavailable.','retry','Try again');
      else if(state.query)list.innerHTML=empty('No matching combos.','clear','Clear search');
      else if(ready)list.innerHTML=empty(finder?'Turn on Auto-render in Combo finder to prepare gameplay here.':'No auto-rendered clips yet.',finder?'finder':'','Open Combo finder');
      else if(!api.games.length)list.innerHTML=empty('Add a Slippi replay to find combos.','library','Open replay library');
      else if(snapshot.rows.length)list.innerHTML=empty('No combos in this selection.','all','Show all combos');
      else list.innerHTML=empty('No combos for this player.','library','Open replay library');
      q('[data-gc-status]').textContent=n?(max?count(a+1)+'–'+count(b)+' of ':'')+count(n)+(n===1?' combo':' combos'):'';
      q('.gc-pages').hidden=!max;
      q('[data-gc-page="-1"]').disabled=!state.page;
      q('[data-gc-page="1"]').disabled=state.page===max;
      list.scrollTop=keep?old:0;
      if(keep&&pos>=0)list.querySelector('[data-gc-row="'+pos+'"]')?.focus({preventScroll:true});
    }
    function switchTab(next,fresh=false){
      clearTimeout(timer);
      if(state)state.top=list.scrollTop;
      tab=next;
      const key=JSON.stringify([api.playerKey,api.games[0]?.demo,tab]);
      state=preferences.get(key)||{page:0,query:'',top:0};
      if(!preferences.has(key)&&preferences.size>=12)preferences.delete(preferences.keys().next().value);
      preferences.set(key,state);
      snapshot=tab==='finder'?finder(api):null;
      fields();paint();list.scrollTop=state.top;
      if(fresh)search.focus({preventScroll:true});
    }
    function reload(){
      orderedPage=null;counts();
      if(!dlg.open)return;
      if(tab==='finder')snapshot=finder(api);
      paint(true);
    }
    function open(next){
      if(busy()||opening)return api.toast('Finish the current action before opening a combo.');
      editor.pause();
      dlg.showModal();
      switchTab(next,true);
      ClipShelf.refresh('verify');
    }
    function close(){
      clearTimeout(timer);clearTimeout(catalogTimer);
      if(state)state.top=list.scrollTop;
      orderedPage=state=snapshot=null;visible=[];
      dlg.close();list.replaceChildren();
    }
    async function choose(h){
      if(!h||busy()||opening)return;
      const video=tab==='ready';
      const r=video?null:snapshot.describe(h);
      if(!video&&(h.game.demo||!api.games.some(g=>g.id===r.id&&g.me.port===r.port)||!api.editorGame(r.id))){
        api.toast('Reopen Browse combos to use your current replay library.');close();return;
      }
      const prepared=video?h:r.prepared;
      opening=true;close();
      try{
        if(prepared)await ClipShelf.openReady(video?h:{...prepared,name:r.name});
        else Desktop.openMatch(r,true);
      }catch(e){api.toast(e.message||'Could not open this combo.')}
      finally{opening=false}
    }
    bar.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(button)open(button.hasAttribute('data-gi-ready')?'ready':'finder');
    });
    search.oninput=()=>{
      state.query=search.value.trim();state.page=0;
      clearTimeout(timer);timer=setTimeout(paint,100);
    };
    scope.onchange=()=>{
      state.scope=scope.value;state.page=0;fields();paint();
    };
    sort.onchange=()=>{state.sort=sort.value;state.page=0;paint()};
    dlg.addEventListener('cancel',e=>{e.preventDefault();close()});
    dlg.addEventListener('click',e=>{
      if(e.target===dlg){
        const b=dlg.getBoundingClientRect();
        if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();
        return;
      }
      const btn=e.target.closest('button');
      if(!btn||btn.disabled)return;
      const d=btn.dataset;
      if('gcClose' in d)return close();
      if(d.gcTab)return switchTab(d.gcTab);
      if(d.gcPage){state.page+=Number(d.gcPage);paint();return}
      if('gcFinder' in d||d.gcEmpty==='finder'||d.gcEmpty==='library'){
        close();return api.go(d.gcEmpty==='library'?'library':'clips');
      }
      if(d.gcEmpty==='retry')return ClipShelf.refresh();
      if(d.gcEmpty==='clear'){state.query=search.value='';state.page=0;paint();search.focus();return}
      if('gcReset' in d||d.gcEmpty==='all'){
        Object.assign(state,{page:0,scope:d.gcEmpty==='all'?'all':undefined,sort:'',query:''});
        fields();paint();return;
      }
      if('gcRow' in d)choose(visible[+d.gcRow]);
    });
    dlg.addEventListener('keydown',e=>{
      if(e.target.tagName==='SELECT')return;
      if(e.key==='Enter'&&e.target===search){
        e.preventDefault();paint();list.querySelector('button[data-gc-row]:enabled')?.click();
      }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        const rows=Array.from(list.querySelectorAll('button[data-gc-row]:enabled'));
        if(!rows.length)return;
        e.preventDefault();
        const i=rows.indexOf(e.target);
        rows[Math.max(0,Math.min(rows.length-1,i+(e.key==='ArrowDown'?1:-1)))].focus();
      }
    });
    window.addEventListener('clips-changed',reload,{signal});
    signal.addEventListener('abort',()=>{close();dlg.remove()},{once:true});
    counts();
    // A background sync may replace the library without remounting Ghost.
    // Debounce re-indexing and keep it off the normal playback path.
    return ()=>{
      if(!dlg.open)return;
      clearTimeout(catalogTimer);
      catalogTimer=setTimeout(reload,350);
    };
  }
  return {attach};
})();
