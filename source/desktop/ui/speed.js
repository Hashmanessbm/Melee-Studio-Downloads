// A session holds rankings and summary references only. The selected replay is
// decoded for the lifetime of its preview. Scanning never starts Dolphin.
window.SpeedLab=(()=>{
  'use strict';
  const clock=f=>{
    const t=(f+123)/60;
    return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')+'.'+String(Math.floor((f+123)%60*100/60)).padStart(2,'0');
  };
  const date=g=>g.date?new Date(g.date).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Undated';
  const versus=g=>g.me.tag+' vs '+g.opp.tag;
  const title=r=>r.ipm+' IPM · '+versus(r.game)+' · '+date(r.game)+' · '+clock(r.startFrame);
  const rank=(a,b)=>b.inputs-a.inputs||b.game.date.localeCompare(a.game.date)||a.startFrame-b.startFrame;
  const secondsLabel=n=>n+(n===1?' second':' seconds');
  const modes={all:'All moments',combos:'Overlaps my combo',outside:'Outside my combos'};
  const durations=[5,1,2,3,10,15,20,30,45,60];
  let session;

  function identity(api){return JSON.stringify([api.playerKey,!!api.games[0]?.demo])}
  function getSession(api){
    const key=identity(api);
    if(session?.key!==key){
      session?.controller?.abort();
      session={key,games:api.games,checked:new Set(),rows:[],selected:0,filters:{window:'5',custom:'7',character:'',scope:'all',min:'',limit:'50'},status:'idle'};
    }else if(session.games!==api.games){
      const current=new Map(api.games.map(g=>[g.id,g.me]));
      // Additions never invalidate finished work. A removal or a different
      // perspective *can* change the top N, so don't report stale rankings.
      if(session.games.some(g=>current.get(g.id)!==g.me)){
        session.controller?.abort();
        session={key,games:api.games,checked:new Set(),rows:[],selected:0,filters:{...session.filters},status:'idle',reset:true};
      }else session.games=api.games;
    }
    return session;
  }
  function waiting(s){
    if(!s.criteria||s.status==='running')return 0;
    const ch=s.criteria.character;
    return s.games.reduce((n,g)=>n+Number((!ch||ch===g.me.character)&&!s.checked.has(g.id)),0);
  }
  async function scan(s,api,criteria,append=false){
    const {character,seconds,scope,minimum,limit}=criteria,frames=seconds*60;
    if(!append)Object.assign(s,{checked:new Set(),rows:[],selected:0,done:0,failed:0,short:0});
    const games=s.games.filter(g=>(!character||g.me.character===character)&&!s.checked.has(g.id));
    const controller=new AbortController(),{signal}=controller;
    Object.assign(s,{criteria,controller,status:'running',total:s.done+games.length,reset:false});
    const key=s.key;
    const task=window.StudioJobs?.start({kind:'speed',title:'Speed Lab',readOnly:true,
      openLabel:'Open search',open:()=>key===identity(api)?api.go('speed'):api.toast('Select the original player to open this search.'),
      cancel:()=>controller.abort()});
    const report=()=>task?.update('Checked '+s.done.toLocaleString()+' / '+s.total.toLocaleString()+' matches',s.done/(s.total||1));
    report();s.draw?.();
    let lastUpdate=performance.now();
    try{
      for(const game of games){
        if(s.games!==api.games)getSession(api);
        if(s!==session||signal.aborted){controller.abort();break}
        if(Math.round(game.duration*60)-123<frames)s.short++;
        else{
          try{
            const result=await SpeedStats.read(game,api,{signal});
            if(signal.aborted)break;
            if(!result||result.data.missing.at(-1)-result.data.missing[123]>=result.src.last-122)s.failed++;
            else{
              const picks=SpeedStats.peaks(result.data,game.me.combos,{frames,scope,minimum,limit});
              if(picks.length){
                const {totals,missing}=result.data;
                const matchFrames=result.src.last-122;
                const average=missing.at(-1)===missing[123]?Math.round((totals.at(-1)-totals[123])*3600/matchFrames):null;
                s.rows.push(...picks.map(p=>({...p,average,game})));
                s.rows.sort(rank);
                if(s.rows.length>limit)s.rows.length=limit;
              }
            }
          }catch(e){if(signal.aborted)break;s.failed++}
        }
        s.checked.add(game.id);s.done++;
        if(performance.now()-lastUpdate>32){
          report();s.progress?.();
          await new Promise(resolve=>setTimeout(resolve,0));
          lastUpdate=performance.now();
        }
      }
    }finally{
      s.status=signal.aborted?'stopped':'done';
      s.controller=null;
      s.draw?.();
      if(signal.aborted)task?.cancelled();
      else task?.done('Speed Lab · '+s.rows.length+' moments ready'+(s.failed?' · '+s.failed+' unavailable':'')+'.');
    }
  }

  function mount(root,api){
    const s=getSession(api),esc=api.esc;
    root.classList.add('speed-lab');
    if(!s.games.length){
      root.innerHTML=`<section class="sp-box sp-empty"><h2>Find your fastest moments</h2>
        <p>Add a singles replay and choose your player above. Speed Lab can find a dash dance, a recovery or a punish without rendering the match.</p>
        <div class="row"><button class="btn primary" data-add>Add replays</button><button class="btn" data-go="library">Replay library</button></div></section>`;
      return;
    }
    const $=selector=>root.querySelector(selector);
    const fighters=[...new Set(s.games.map(g=>g.me.character))].sort();
    root.innerHTML=`<form class="sp-box sp-controls">
      <fieldset>
        <label>Window<select name="window">${durations.map(n=>'<option value="'+n+'">'+secondsLabel(n)+'</option>').join('')}<option value="custom">Custom</option></select></label>
        <label data-sp-custom hidden>Seconds<input type="number" name="custom" min="1" max="60" required></label>
        <label>My fighter<select name="character"><option value="">All fighters</option>${fighters.map(f=>'<option>'+esc(f)+'</option>').join('')}</select></label>
        <label>Include<select name="scope">${Object.entries(modes).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
        <label>Min IPM<input name="min" type="number" min="0" placeholder="Any"></label>
        <label>Show<select name="limit">${[50,10,25,100,250].map(n=>'<option value="'+n+'">Top '+n+'</option>').join('')}</select></label>
        <button class="btn primary" data-sp-scan>Find moments</button>
        <button type="button" class="btn" data-sp-append hidden></button>
      </fieldset>
      <div class="sp-meta"><span data-sp-status role="status"></span><button class="btn" type="button" data-sp-cancel hidden>Stop search</button></div>
      <progress hidden aria-label="Replays scanned"></progress>
    </form>
    <section data-sp-content></section>
    <details class="sp-note"><summary>How is IPM counted?</summary>
      <p>Inputs per minute counts new button presses, trigger presses and changes of direction on either stick, just like the Ghost Inputs meter. A held input counts once. Each rate uses the exact window you chose. For example, 40 inputs in 5 seconds is 480 IPM.</p>
      <p>Search starts at frame 0, checks every possible full window and keeps the fastest non-overlapping moments in each match. Windows with no inputs or missing frames are skipped. Combo filters use your own openings, including single hits. A high rate measures activity, not execution quality.</p>
    </details>`;
    const form=$('form'),fields=form.elements,content=$('[data-sp-content]'),status=$('[data-sp-status]'),progress=$('progress');
    const field=n=>fields.namedItem(n);
    for(const [key,val] of Object.entries(s.filters))field(key).value=val;
    function update(){
      const custom=field('window').value==='custom';
      $('[data-sp-custom]').hidden=field('custom').disabled=!custom;
      for(const name of Object.keys(s.filters))s.filters[name]=field(name).value;
      const changed=s.criteria&&s.criteria.settings!==JSON.stringify(s.filters);
      if(s.status!=='running')$('[data-sp-scan]').textContent=changed?'Apply & search':'Find moments';
      $('[data-sp-append]').hidden=!!changed||!s.remaining||s.status==='running';
    }
    update();
    form.oninput=update;
    form.onsubmit=e=>{
      e.preventDefault();
      if(s.controller)return;
      update();
      const f=s.filters;
      scan(s,api,{character:f.character,seconds:+(f.window==='custom'?f.custom:f.window),scope:f.scope,minimum:+f.min,limit:+f.limit,settings:JSON.stringify(f)});
    };
    $('[data-sp-append]').onclick=()=>{
      if(!s.controller&&s.criteria?.settings===JSON.stringify(s.filters))scan(s,api,s.criteria,true);
    };
    $('[data-sp-cancel]').onclick=()=>s.controller?.abort();
    let viewer,previewRead,previewGame,previewData;
    function release(){
      previewRead?.abort();previewRead=null;
      viewer?.destroy();viewer=null;
    }
    function report(){
      status.textContent='Checking '+s.done.toLocaleString()+' of '+s.total.toLocaleString()+(s.total===1?' match':' matches')+' · You can use other tools while this runs.';
      progress.max=s.total||1;progress.value=s.done;
    }
    function draw(){
      release();previewGame=null;previewData=null;
      content.replaceChildren();
      const running=s.status==='running';
      s.remaining=waiting(s);
      $('[data-sp-append]').textContent=(s.status==='stopped'?'Resume search':'Scan new games')+' ('+s.remaining.toLocaleString()+')';
      $('fieldset').disabled=running;
      progress.hidden=$('[data-sp-cancel]').hidden=!running;
      update();
      if(running){report();return}
      if(s.status==='idle'){
        status.textContent=(s.reset?'Games were removed or changed. Run a new search. ':'')+s.games.length.toLocaleString()+(s.games.length===1?' match':' matches')+' for this player · Each moment is ranked by inputs per minute (IPM).';
        content.innerHTML=`<div class="sp-box sp-empty"><h2>Find a burst of high IPM</h2>
          <p>Try 2 seconds for quick bursts of movement, 5 for a scramble or 30 for sustained speed. Choose <strong>All moments</strong> to include neutral, defense and recoveries.</p></div>`;
        return;
      }
      const c=s.criteria;
      const summary=[s.status==='stopped'?'Stopped at '+s.done+' of '+s.total+' matches':s.done+' checked',c.seconds+'s',c.character||'All fighters',modes[c.scope]];
      if(c.minimum)summary.push(c.minimum+'+ IPM');
      if(s.short)summary.push(s.short+' too short');
      if(s.failed)summary.push(s.failed+' unavailable');
      status.textContent=summary.join(' · ');
      if(!s.rows.length){
        content.innerHTML='<div class="sp-box sp-empty"><h2>No moments found</h2><p>'+(s.failed===s.total?'Reopen or re-add the original .slp files to read their inputs.':'Try a shorter window, a lower IPM minimum or All moments.')+'</p></div>';
        return;
      }
      content.innerHTML=`<div class="sp-work">
        <section class="sp-box sp-ranks"><header><h2>Fastest moments</h2><span class="eyebrow">${s.rows.length} found</span></header>
        <div class="sp-list">${s.rows.map((r,i)=>{
          const g=r.game;
          return `<button data-sp-row="${i}" aria-pressed="false"><span class="sp-order">${String(i+1).padStart(2,'0')}</span>
            <span><strong>${esc(versus(g))}</strong><small>${esc(g.me.character)} · ${clock(r.startFrame)} · ${esc(date(g))}</small></span>
            <b>${r.ipm}<small>IPM</small></b></button>`;
        }).join('')}</div></section>
        <section class="sp-box sp-view mw-match" aria-label="Selected moment"></section>
      </div>`;
      $('.sp-list').onclick=e=>{
        const b=e.target.closest('[data-sp-row]');
        if(b){
          show(+b.dataset.spRow);
          if(root.clientWidth<=820)$('.sp-view').scrollIntoView({block:'start'});
        }
      };
      show(s.selected);
      const chosen=$('.sp-list [aria-pressed=true]');
      $('.sp-list').scrollTop=Math.max(0,chosen.offsetTop-64);
    }
    async function show(i){
      release();
      const signal=(previewRead=new AbortController()).signal;
      s.selected=i;
      $('.sp-list [aria-pressed=true]')?.setAttribute('aria-pressed','false');
      $('[data-sp-row="'+i+'"]').setAttribute('aria-pressed','true');
      const r=s.rows[i],g=r.game,start=r.startFrame,end=r.endFrame,seconds=r.frames/60;
      const el=$('.sp-view');
      el.innerHTML=`<header><div><div class="eyebrow">Moment ${i+1} · ${esc(g.stage)}</div>
        <h2>${esc(versus(g))}</h2><small>${esc(g.me.character)} vs ${esc(g.opp.character)} · ${esc(date(g))}</small></div>
        <div class="sp-rate">${r.ipm} <small>IPM</small></div></header>
        <div class="sp-metrics"><span>${r.inputs} ${r.inputs===1?'input':'inputs'} in ${seconds}s</span><span>${r.average==null?'Match IPM unavailable':'Match average '+r.average+' IPM'}</span>
        <span>${clock(start)} – ${clock(end+1)}</span></div>
        <div data-sp-loading role="status">Reading replay…</div>
        <div class="sp-player" hidden>
          <div class="sp-actions">
            <button class="btn primary" data-sp-play disabled>Play</button>
            <button class="btn" data-sp-ghost>Open in Ghost Inputs</button>
            <button class="btn" data-sp-save ${g.demo?'disabled title="Add a real replay to save clips"':''}>Save clip</button>
          </div>
          <div class="mw-screen"><canvas width="1120" height="630"></canvas></div>
          <div class="sp-track"><div class="sp-bars" aria-hidden="true"></div>
            <input aria-label="Frame in moment" type="range" min="${start}" max="${end}" value="${start}" disabled></div>
          <div class="sp-meta"><span data-sp-bin></span><code data-sp-frame></code></div>
        </div>`;
      try{
        const result=previewGame===g?previewData:await SpeedStats.read(g,api,{signal});
        if(signal.aborted)return;
        if(!result)throw Error('Replay unavailable');
        previewGame=g;previewData=result;
        const {src,data}=result,barSize=seconds<=3?15:seconds<=10?30:60;
        const bins=[],first=start+123;
        for(let t=first;t<first+r.frames;t+=barSize)bins.push(data.totals[t+barSize]-data.totals[t]);
        const max=Math.max(1,...bins);
        $('.sp-bars').innerHTML=bins.map(n=>'<i style="height:'+Math.max(3,100*n/max)+'%"></i>').join('');
        const bars=$('.sp-bars').children,seek=$('.sp-track input'),play=$('[data-sp-play]');
        const count=$('[data-sp-bin]'),label=$('[data-sp-frame]');
        $('[data-sp-loading]').hidden=true;
        $('.sp-player').hidden=false;
        let previous;
        viewer=MatchWatch.attach($('.mw-screen'),{
          api:{info:(_,sec)=>Replays.info(src,g,sec)},toast:api.toast,getRange:()=>({start,end}),
          onFrame(f){
            seek.value=f;
            const idx=Math.floor((f-start)/barSize);
            previous?.classList.remove('active');previous=bars[idx];previous?.classList.add('active');
            count.textContent=(bins[idx]||0)+(bins[idx]===1?' input':' inputs')+' in this '+barSize/60+'s interval';
            label.textContent=clock(f)+' · F'+f;
          },
          onPlaying(value){play.textContent=value?'Pause':'Play'},
          onReady(ok){play.disabled=seek.disabled=!ok}
        });
        viewer.load(g,start);
        play.onclick=()=>viewer.toggle();
        seek.oninput=()=>viewer.seek(+seek.value);
        $('[data-sp-ghost]').onclick=()=>{
          const name=title(r);
          api.go('ghost',{id:g.id,frame:start,...viewer.focus(),range:{id:g.id,port:g.me.port,startFrame:start,endFrame:end,name},
            achievementClip:{returnTo:'speed',frame:start,title:'Speed Lab · '+seconds+'s',name}});
        };
        const save=$('[data-sp-save]');
        save.onclick=async()=>{
          save.disabled=true;
          const focus=viewer.focus();
          try{
            await ClipShelf.save({game:g,item:{name:g.name,battleCamera:focus.battleCamera},from:first,to:end+123,
              view:focus.battleView||Solid.preferred(g),app:'Speed Lab',name:title(r)});
            save.textContent='Saved';api.toast('Saved to Shared clips.');
          }catch(e){api.toast(e.message);save.disabled=false}
        };
      }catch(e){
        if(!signal.aborted){
          $('.sp-player').hidden=true;
          const notice=$('[data-sp-loading]');
          notice.hidden=false;notice.textContent='Could not preview this moment. Re-add the replay and search again.';
        }
      }
    }
    s.draw=draw;s.progress=report;
    draw();
    if(s.status==='idle'&&s.games[0].demo)form.requestSubmit();
    return ()=>{s.draw=null;s.progress=null;previewGame=null;previewData=null;release()};
  }
  return {mount};
})();
