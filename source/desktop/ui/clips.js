/* Local highlight browser. Every battle view plays within the selected range. */
(() => {
  'use strict';
  const FIRST=-123, FPS=60, PAGE=24;
  const escape=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,Math.round(v)));
  const timecode=f=>{
    const s=Math.floor(Math.max(0,f-FIRST)/FPS);
    return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  };
  const seconds=n=>(n/FPS).toFixed(2)+' s';
  const pct=n=>Number((+n||0).toFixed(1))+'%';
  const many=(n,a,b=a+'s')=>n.toLocaleString()+' '+(n===1?a:b);
  const clean=s=>String(s||'').toLowerCase().normalize('NFKC').replace(/[’'\-]/g,'').trim();
  const mini={'Forward Air':'fair','Back Air':'bair','Neutral Air':'nair','Down Air':'dair','Up Air':'uair','Down Throw':'dthrow','Up Throw':'uthrow','Forward Throw':'fthrow','Back Throw':'bthrow','Down Smash':'dsmash','Forward Smash':'fsmash','Up Smash':'usmash'};
  const paths={
    search:'M17.2 17.2 22 22 M19 10.5a8.5 8.5 0 1 0-17 0 8.5 8.5 0 1 0 17 0',
    sliders:'M3 6h7m4 0h7M3 18h13m4 0h1M3 12h2m4 0h12M14 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M9 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M20 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    folder:'M3 7V4h7l2 3h9v13H3V7Zm0 3h18',
    plus:'M12 4v16M4 12h16',
    play:'M6 4v16l13-8Z',pause:'M8 5v14m8-14v14',
    left:'m14 6-6 6 6 6',right:'m10 6 6 6-6 6',
    back:'M5 5v14m13-14v14L8 12Z',next:'M19 5v14M6 5v14l10-7Z',
    capture:'M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0',
    reset:'M4 4v6h6M4 10a8 8 0 1 1 1.5 7',
    screen:'M3 4h18v13H3Zm5 17h8m-4-4v4',
    external:'M14 4h6v6m0-6L9 15M9 5H4v15h15v-5'
  };
  const icon=(name,size=16)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[name]+'"/></svg>';
  const button=(action,label,props='')=>'<button type="button" data-dc="'+action+'" '+props+'>'+label+'</button>';
  const square=(action,glyph,hint)=>button(action,icon(glyph),'class="dc-square" aria-label="'+hint+'" title="'+hint+'"');
  const choices=(list,active='')=>list.map(([key,name])=>'<option value="'+escape(key)+'"'+(String(active)===String(key)?' selected':'')+'>'+escape(name)+'</option>').join('');
  const options=(items,title)=>[['',title],...[...new Set(items.filter(Boolean))].sort((a,b)=>a.localeCompare(b)).map(s=>[s,s])];
  const presets=[['all','All'],['ko','KOs'],['chain','4+ hits'],['zero','Zero-to-death']];
  const sorters=[['style','Style'],['damage','Most damage'],['hits','Most hits'],['ko','KOs first'],['date','Newest games'],['time','Match order']];
  const defaultFilters=()=>({search:'',who:'',mine:'',rival:'',stage:'',min:'',type:'all',sort:'style',only:false,more:false});
  const history=new Map();
  // Studio replaces api.games whenever the library or player changes.
  // Share the index between Finder and Ghost without retaining old libraries.
  const indexes=new WeakMap();
  // All views of the same immutable player library share expensive work.
  // Keep the key weak so changing player/library can release the entire index.
  function finderIndex(games){
    let index=indexes.get(games);
    if(!index){
      const items=highlights(games);
      index={items,suggestions:new Map()};
      indexes.set(games,index);
    }
    return index;
  }
  function finderState(api){
    const games=api.games||[],index=finderIndex(games);
    if(!index.byKey){
      index.byKey=new Map();
      for(const h of index.items)index.byKey.set(h.key,h);
    }
    const {items,byKey}=index;
    const demo=!!games.length && games.every(g=>g.demo);
    const person=games[0]?.me;
    const identity=String(+demo)+'/'+(api.playerKey||person?.code||person?.tag||person?.port||'');
    const old=history.get(identity);
    const selected=new Set((old?.selected||[]).filter(k=>byKey.has(k)));
    const edits=new Map((old?.edits||[]).filter(([k])=>byKey.has(k)));
    const filter={...defaultFilters(),...old?.filter};
    if(!selected.size)filter.only=false;
    function visible(onlyReady,onMissing){
      if(filter.only)return Array.from(selected,k=>byKey.get(k));
      // Ready rows and missing IPM change while a job runs. Re-evaluate those
      // views, and reuse the last stable ordering across editor switches.
      const stable=!onlyReady&&!usesIPM(filter);
      const key=stable&&JSON.stringify([filter,api.accountGroups]);
      if(stable&&key===index.lastKey)return index.lastRows.slice();
      const scope=onlyReady?items.filter(h=>FinderQueue.row(h)):items;
      const result=selectHighlights(scope,filter,api,onMissing);
      if(stable){index.lastKey=key;index.lastRows=result.slice()}
      return result;
    }
    return {games,demo,person,identity,old,index,items,byKey,selected,edits,filter,visible};
  }

  // Resolve the trim and any prepared video at selection time. A render can
  // finish while the user is browsing, and its handles may have been edited.
  function clipTools(edits,titles){
    function getRange(h){
      const local=edits.get(h.key);
      if(local)return local;
      const r=FinderQueue.row(h);
      if(r&&Number.isInteger(r.from)&&r.from>=0&&Number.isInteger(r.to)&&r.to>=r.from){
        const origin=Math.round(r.offset*60)-123;
        if(origin>=FIRST&&origin+r.to<=h.last)return {start:origin+r.from,end:origin+r.to};
      }
      return {start:h.start,end:h.end};
    }
    const prepared=h=>h&&FinderQueue.source(h,getRange(h));
    const describe=h=>{
      const range=getRange(h),{start,end}=range,source=FinderQueue.source(h,range);
      return {id:h.game.id,startFrame:start,endFrame:end,name:titles.get(h.key)||source?.name||'',port:h.game.me.port,prepared:source};
    };
    return {getRange,prepared,describe};
  }

  // The picker only reads the last Finder state for this player. Browsing it
  // never changes Finder's query, selection order, names or recording queue.
  function ghostResults(api){
    const {index,items,old,byKey,selected,edits,filter,visible}=finderState(api);
    const onlyReady=!filter.only&&!!old?.queue?.ready&&items.some(h=>FinderQueue.row(h));
    const filterLabel=filter.only?'Selected only':[matchName(filter,api),onlyReady?'Ready only':''].filter(Boolean).join(' · ');
    const sortLabel=filter.only?'Selection order':sorters.find(([k])=>k===filter.sort)?.[1]||'';
    const active=!!filterLabel||filter.sort!==fields.sort;
    const {describe}=clipTools(edits,new Map(old?.titles));
    // Keep the Finder's rank and each match's original combo order intact.
    index.newest??=items.slice().sort((a,b)=>b.stamp-a.stamp||
      (a.game===b.game?a.c.startFrame-b.c.startFrame:0)||a.rank-b.rank);
    return {
      rows:index.newest.slice(),filtered:visible(onlyReady),
      selected:Array.from(selected,k=>byKey.get(k)),currentKey:byKey.has(old?.key)?old.key:'',
      active,filterLabel,sortLabel,describe,ipm:h=>comboSpeed(h)?.ipm??null
    };
  }
  // Throws can produce a damage entry and a release a few frames apart.
  // Keep their original timestamps for seeking but count the throw once.
  function actions(c){
    const rows=[];
    for(const event of c.events||[]){
      const previous=rows.at(-1);
      if(previous && previous.move===event.move && event.move.endsWith('Throw') && event.frame-previous.last<=10){
        previous.last=event.frame;
        previous.damage+=event.damage;
      }else rows.push({...event,last:event.frame});
    }
    return rows;
  }
  function highlights(games){
    const items=[];
    for(const game of games){
      const common=clean([game.me.tag,game.me.code,game.me.character,game.opp.tag,game.opp.code,game.opp.character,game.name,game.stage].join(' '));
      const last=Math.max(FIRST,Math.round(game.duration*FPS)-124);
      for(const [n,c] of game.me.combos.entries()){
        if(!Number.isFinite(c.startFrame)||!Number.isFinite(c.endFrame))continue;
        const events=actions(c);
        const moves=events.length?events.map(e=>e.move):(c.moves||[]);
        const hits=moves.length||c.hits||1;
        const aliases=moves.map(m=>mini[m]||'');
        if(game.me.character==='Captain Falcon' && moves.includes('Forward Air'))aliases.push('knee');
        const damage=Math.max(0,c.damage||0);
        const zero=c.killed&&c.startPercent<.01;
        // A transparent ordering heuristic, never an execution judgment.
        const score=(c.killed?25:0)+(zero?12:0)+hits*8+new Set(moves).size*7+damage*.45;
        const start=Math.max(FIRST,c.startFrame-90),end=Math.min(last,c.endFrame+60);
        if(end<=start)continue;
        const key=JSON.stringify([game.id,game.me.port,n,c.startFrame]);
        const tags=clean(moves.join(' ')+' '+aliases.join(' ')+(c.killed?' ko kill':'')+(zero?' zero to death':''));
        items.push({game,c,key,rank:items.length,common,tags,moves,hits,damage,zero,score,last,start,end});
      }
    }
    return items;
  }
  function mount(root,api){
    const {games,demo,person,identity,old,items,byKey,selected,edits,filter,visible}=finderState(api);
    const enemyKeys=new Set(games.map(g=>api.identity(g.opp)));
    const enemies=new Map(api.accountGroups.map(g=>[api.groupKey(g),{name:g.name,keys:new Set(api.groupMembers(g))}]).filter(([,g])=>[...g.keys].some(key=>enemyKeys.has(key))));
    const opposite=options(games.map(g=>g.opp.tag||g.opp.code),'All players');
    opposite.splice(1,0,...[...enemies].map(([key,g])=>[key,'Group · '+g.name]));
    let onlyReady=false,current=null,results=[],page=0,playing=false,frame=0,raf=0,token=0,ready=false,closed=false,pending=false,searchTimer=0,silhouettes=false;
    const shell=document.createElement('div');
    shell.className='dc';
    root.replaceChildren(shell);
    const $=sel=>shell.querySelector(sel), $$=sel=>Array.from(shell.querySelectorAll(sel));
    const ctrl=name=>$('[data-dc="'+name+'"]');
    const send=(name,body)=>api.toast?.(name+(body?' · '+body:''));
    function renderField(name,label,list){
      if(!list.some(([k])=>k===filter[name]))filter[name]='';
      return '<label class="dc-field"><span>'+label+'</span><select data-filter="'+name+'">'+choices(list,filter[name])+'</select></label>';
    }
    const uploads='<div class="dc-actions"><button type="button" data-ds-scan>'+icon('folder')+'Scan Slippi folder</button><button type="button" data-folder>Choose folder</button><button type="button" data-add>'+icon('plus')+'Add replays</button></div>';
    const setup=button('setup',icon('sliders')+'Capture setup');
    const footer='<details class="dc-method"><summary>How these highlights are picked</summary><p>A sequence groups damage events that happen close together. The replay reader estimates openings and KOs, so a sequence can include a read or an opponent’s mistake. Style gives 8 points per hit, 7 per distinct move, 0.45 per damage point, 25 for a KO and 12 more for a KO from zero. The default range adds 90 frames before the opener and 60 after the last hit or KO, within the match.</p></details>';
    if(!items.length){
      shell.innerHTML='<section class="dc-card dc-empty"><div class="dc-empty-icon">'+icon('folder',32)+'</div><h2>'+(games.length?'No openings for this player':'Find highlights in your replays')+'</h2><p>'+(games.length?'Choose a different player in the top menu or add another match.':'Add uncompressed singles replays (.slp) or scan a Slippi folder. View ISO silhouettes or dots on plain stage lines, or choose Dolphin for gameplay. Trim any highlight and open it in Ghost Inputs.')+'</p>'+uploads+'<div class="dc-actions">'+setup+(!games.length?'<button type="button" data-demo>Try sample data</button>':'')+'</div></section>';
      ctrl('setup').onclick=()=>window.Desktop?.setup?.();
      const detach=FinderQueue.mount(shell,items);return ()=>{closed=true;detach()};
    }
    const self=person.tag||person.code||person.character;
    const displayPerson=api.group?.name||(self+(person.code&&person.code!==self?' · '+person.code:''));
    shell.innerHTML=`
      <div class="dc-toolbar">
        <div class="dc-owner"><b>${escape(displayPerson)}</b><span>${many(games.length,'match','matches')} · ${many(items.length,'opening')}</span></div>
        <div class="dc-actions">${uploads}${setup}</div>
      </div>
      <div class="dc-bar">
        <label class="dc-search">${icon('search',18)}<input type="search" data-filter="search" aria-label="Search highlights" placeholder="Moves, players, stages or files" title="Separate different tags or searches with commas" value="${escape(filter.search)}"></label>
        <div class="dc-tabs">${presets.map(([id,s])=>button('tab',s,'data-tab="'+id+'"')).join('')}</div>
        ${button('filters',icon('sliders')+'Filters','aria-expanded="false"')}
      </div>
      <div class="dc-filters" hidden>
        ${renderField('who','Opponent',opposite)}
        ${renderField('mine','Your character',options(games.map(g=>g.me.character),'All characters'))}
        ${renderField('rival','Their character',options(games.map(g=>g.opp.character),'All characters'))}
        ${renderField('stage','Stage',options(games.map(g=>g.stage),'All stages'))}
        <label class="dc-field"><span>Min. damage</span><input data-filter="min" type="number" min="0" max="999" step="1" placeholder="0%" value="${escape(filter.min)}"></label>
        ${button('reset','Reset filters')}
      </div>
      ${demo?'<p class="dc-tip">Sample matches use simulated input data. Add a real replay to play or record in Dolphin.</p>':''}
      <div class="dc-layout">
        <section class="dc-card dc-list">
          <div class="dc-list-heading">
            <label class="dc-all"><input type="checkbox" data-page-check aria-label="Select this page" title="Select this page"><span data-count></span></label>
            <select data-filter="sort" aria-label="Sort highlights">${choices(sorters,filter.sort)}</select>
          </div>
          <div class="dc-batch" hidden>
            ${button('only','Selected','aria-pressed="false"')}
            ${button('clear','Clear','class="dc-link"')}
            ${button('batch','Record selected','class="dc-solid"')}
          </div>
          <div class="dc-results"></div>
          <div class="dc-pager"><span></span><div class="dc-actions">${square('prev','left','Previous page')}${square('next','right','Next page')}</div></div>
        </section>
        <section class="dc-card dc-detail">
          <div class="dc-hdr">
            <div><span class="dc-eyebrow">Replay data</span><h3></h3></div>
            ${button('match','Full match '+icon('external',14),'class="dc-link"')}
          </div>
          <div class="dc-preview"><canvas width="1280" height="720" aria-label="Selected replay input and position preview"></canvas><span data-loading></span></div>
          <div class="dc-controls">
            <div class="dc-transport">
              ${square('back','back','Previous frame')}${square('play','play','Play preview')}${square('forward','next','Next frame')}
              <output data-frame></output><span data-duration></span>
            </div>
            <div class="dc-scrub"><div class="dc-marks"></div><input type="range" step="1" aria-label="Preview frame" data-scrub></div>
            <div class="dc-moves"></div>
            <div class="dc-limits">
              ${[['start','In'],['end','Out']].map(([key,label])=>`<div>
                <div class="dc-label"><label for="dc-${key}">${label} frame</label>${button('stamp','Use current','data-bound="'+key+'" class="dc-link"')}</div>
                <div class="dc-stepper">
                  ${button('step','−','aria-label="Decrease '+label.toLowerCase()+' frame" data-bound="'+key+'" data-delta="-1"')}
                  <input type="number" id="dc-${key}" data-boundary="${key}" step="1" inputmode="numeric">
                  ${button('step','+','aria-label="Increase '+label.toLowerCase()+' frame" data-bound="'+key+'" data-delta="1"')}
                </div>
              </div>`).join('')}
              ${square('range','reset','Restore default clip range')}
            </div>
            <p class="dc-ready-hint" hidden></p>
            <div class="dc-output">
              ${button('save',icon('plus')+'Add clip')}
              ${button('dolphin',icon('screen')+'Open in Ghost Inputs')}
              ${button('record',icon('capture')+'Export options','class="dc-solid"')}
            </div>
            <p class="dc-caption"></p>
          </div>
        </section>
        <div class="dc-card dc-nohit" hidden><h3>No highlights match</h3><p>Try another move, player or stage.</p>${button('reset','Clear filters')}</div>
      </div>${footer}`;
    const titles=new Map();
    const {getRange,prepared,describe}=clipTools(edits,titles);
    $('.dc-output').insertAdjacentHTML('beforebegin','<input class="sh-finder-name" aria-label="Clip name" type="text" maxlength="96" placeholder="Clip name (optional)">');
    $('.sh-finder-name').oninput=e=>{if(current)titles.set(current.key,e.target.value)};
    const canvas=$('canvas'),ctx=canvas.getContext('2d',{alpha:false});
    const slider=$('[data-scrub]'),previewFrame=$('[data-frame]');
    const theme=window.Themes?.active?.();
    const viewer=window.MatchWatch?.attach($('.dc-preview'),{
      api,toast:send,hud:false,anatomy:false,finder:true,
      getRange:()=>getRange(current),
      onFrame(f,data){frame=f;syncFrame(data)},
      onReady(ok,label){
        ready=ok;
        silhouettes=label==='Silhouettes';
        $('.dc-eyebrow').textContent=label==='Ready clip'?'Ready clip':label==='Dolphin'?'Dolphin playback':silhouettes?'Silhouettes':'Replay data';
        updateButtons();
      },
      onPlaying(value){
        playing=value;
        ctrl('play').innerHTML=icon(value?'pause':'play');
        ctrl('play').setAttribute('aria-label',value?'Pause preview':'Play preview');
        ctrl('play').title=value?'Pause preview':'Play preview';
      }
    });
    const canRecord=h=>h && !h.game.demo;
    function pause(){
      if(viewer)return viewer.stop();
      playing=false;cancelAnimationFrame(raf);
      ctrl('play').innerHTML=icon('play');ctrl('play').setAttribute('aria-label','Play preview');
    }
    function syncFrame(data){
      slider.value=frame;
      previewFrame.value='Frame '+frame;
      previewFrame.textContent='Frame '+frame;
      for(const b of $$('[data-dc=hit]'))b.setAttribute('aria-current',String(Number(b.dataset.hit)<=data.lastHit?.frame && data.lastHit.frame<=Number(b.dataset.last)));
    }
    function draw(){
      if(!ready||closed||!current)return;
      const data=api.info(current.game.id,(frame-FIRST)/FPS);
      syncFrame(data||{});
      if(!data){
        ctx.fillStyle='#090d17';ctx.fillRect(0,0,canvas.width,canvas.height);
        $('[data-loading]').textContent='No position data at this frame.';return;
      }
      $('[data-loading]').textContent='';
      window.Effects.draw(ctx,null,{...data,videoTime:(frame-FIRST)/FPS},{theme,hud:false,ghost:false,anatomy:false});
    }
    function jump(f){
      if(!current)return;
      if(viewer)return viewer.seek(f);
      pause();const {start,end}=getRange(current);
      frame=clamp(f,start,end);draw();
    }
    function toggle(){
      if(!ready||!current)return;
      if(viewer)return viewer.toggle();
      if(playing)return pause();
      const {start,end}=getRange(current);
      if(frame>=end)frame=start;
      const t0=performance.now(),f0=frame;
      playing=true;
      ctrl('play').innerHTML=icon('pause');ctrl('play').setAttribute('aria-label','Pause preview');
      function tick(now){
        if(!playing||closed)return;
        frame=Math.min(end,Math.max(frame,f0+Math.floor((now-t0)*FPS/1000+.005)));draw();
        if(frame>=end)pause();else raf=requestAnimationFrame(tick);
      }
      raf=requestAnimationFrame(tick);
    }
    function updateButtons(){
      const pageItems=results.slice(page*PAGE,(page+1)*PAGE);
      const number=pageItems.filter(h=>selected.has(h.key)).length;
      const cb=$('[data-page-check]');
      cb.disabled=!pageItems.length;cb.indeterminate=number>0&&number<pageItems.length;
      cb.checked=number>0&&number===pageItems.length;
      $('.dc-batch').hidden=!selected.size;
      ctrl('only').setAttribute('aria-pressed',String(filter.only));
      ctrl('only').textContent=filter.only?'Show all':many(selected.size,'selected','selected');
      ctrl('only').title='Show only selected highlights';
      ctrl('batch').textContent='Record '+selected.size+(silhouettes?' with Dolphin':' to editor');
      ctrl('batch').disabled=pending||!selected.size||!window.Desktop?.capture||Array.from(selected).some(k=>!canRecord(byKey.get(k)));
      // ISO previews should not hide the direct game recording action.
      // Open in Ghost Inputs keeps the selected display for data exports.
      ctrl('record').title='Record the selected range with Dolphin';
      ctrl('record').innerHTML=icon('capture')+(silhouettes?'Dolphin export':'Export options');
      ctrl('save').disabled=pending||!ready||!canRecord(current);
      $('.sh-finder-name').value=titles.get(current?.key)||'';
      ctrl('record').disabled=pending||!ready||!canRecord(current)||!window.Desktop?.capture;
      readyUI();
      ctrl('dolphin').classList.toggle('dc-solid',silhouettes);
      ctrl('dolphin').title=silhouettes?'Open your selected range with silhouettes and export as MP4':'Open in Ghost Inputs';
      ctrl('dolphin').disabled=pending||!ready||!canRecord(current)||!(window.Desktop?.openMatch||window.Desktop?.play);
      if(current){
        const g=current.game;
        $('.dc-caption').textContent=g.demo?'Sample replay • Preview only':(api.group?(g.me.code||g.me.tag)+' · ':'')+g.name+' · '+g.stage+' · '+(g.date?new Date(g.date).toLocaleDateString():'Undated');
      }
      for(const b of $$('button[data-dc=play],button[data-dc=back],button[data-dc=forward],[data-scrub]'))b.disabled=!ready;
    }
    function readyUI(){
      const pick=current&&FinderQueue.row(current);
      const cut=prepared(current);
      const use=!!cut&&!silhouettes;
      const open=ctrl('dolphin'),hint=$('.dc-ready-hint');
      open.toggleAttribute('data-fq-edit',use);
      open.innerHTML=icon('screen')+(use?'Edit ready clip':'Open in Ghost Inputs');
      hint.hidden=!pick||silhouettes;
      if(pick)hint.textContent=cut?'Ready in Shared clips · View gameplay here or adjust the green handles in Ghost Inputs.':'Outside the prepared clip. Restore the default range or record the new selection.';
      $('.sh-finder-name').placeholder=use?cut.name:'Clip name (optional)';
      if(viewer?.offer&&current&&ready)viewer.offer(cut);
    }
    function drawRange(){
      readyUI();
      const {start,end}=getRange(current);
      slider.min=start;slider.max=end;
      $('[data-duration]').textContent=seconds(end-start+1);
      for(const el of $$('[data-boundary]')){
        const name=el.dataset.boundary;
        el.value=name==='start'?start:end;
        el.min=name==='start'?FIRST:start+1;
        el.max=name==='end'?current.last:end-1;
      }
      const events=actions(current.c);
      $('.dc-marks').innerHTML=events.filter(e=>e.frame>=start&&e.frame<=end)
        .map(e=>'<i style="left:'+((e.frame-start)*100/(end-start)).toFixed(2)+'%"></i>').join('');
      $('.dc-moves').innerHTML=events.map(e=>button('hit',escape(e.move)+' <span>+'+pct(e.damage)+'</span>',
        'data-hit="'+Number(e.frame)+'" data-last="'+Number(e.last)+'" title="Frame '+Number(e.frame)+'" '+(e.frame<start||e.frame>end?'disabled':''))).join('');
      ctrl('range').disabled=!edits.has(current.key);
      const mark=$('[data-edited="'+current.rank+'"]');if(mark)mark.hidden=!edits.has(current.key);
    }
    function boundary(key,value){
      if(!current)return;
      const {start,end}=getRange(current);
      if(!Number.isFinite(value)){drawRange();return;}
      let range=key==='start'?{start:clamp(value,FIRST,end-1),end}:{start,end:clamp(value,start+1,current.last)};
      edits.set(current.key,range);
      drawRange();jump(range[key]);
    }
    async function show(h){
      pause();const t=++token;
      // Ignore a late silhouette or playback load from the previous choice
      // while the new replay is still being parsed.
      if(h&&current&&(current.game.id!==h.game.id||silhouettes&&!ready))viewer?.load(null);
      current=h;ready=false;
      $('.dc-detail').hidden=!h;
      $('.dc-nohit').hidden=!!h;
      updateButtons();
      if(!h){viewer?.load(null);return}
      const {game,c}=h;
      $('.dc-hdr h3').textContent=game.me.character+' vs '+(game.opp.tag||game.opp.character);
      $('.dc-hdr h3').title=game.me.tag+' vs '+game.opp.tag+' · '+game.stage+' · '+timecode(c.startFrame);
      $('[data-loading]').textContent='Reading replay…';
      ctx.fillStyle='#0c101b';ctx.fillRect(0,0,canvas.width,canvas.height);
      drawRange();
      frame=clamp(c.startFrame,getRange(h).start,getRange(h).end);
      previewFrame.textContent='Frame '+frame;slider.value=frame;
      try{
        await api.loadGame(game.id);
        if(closed||t!==token)return;
        if(viewer){
          $('[data-loading]').textContent='';
          viewer.load(game,frame,{prepared:prepared(h)});
        }else{ready=true;draw();updateButtons()}
      }catch(error){
        if(t!==token||closed)return;
        viewer?.load(null);ready=false;updateButtons();
        $('[data-loading]').textContent=error.message||'Unable to read replay.';
      }
    }
    function list(){
      const offset=page*PAGE,pageItems=results.slice(offset,offset+PAGE);
      const controls=$('.dc-results');
      $('[data-count]').textContent=many(results.length,'highlight');
      controls.innerHTML=pageItems.map((h,i)=>{
        const game=h.game,c=h.c;
        const moves=h.moves.length>4?[...h.moves.slice(0,2),'…',h.moves.at(-1)]:h.moves;
        const phrase=moves.map(escape).join('<i>›</i>')||'Damage event';
        const finishLabel=h.zero?'Zero-to-death':c.killed?'KO':'';
        const alt=(game.opp.tag||game.opp.character)+' · '+game.opp.character+' · '+game.stage;
        const label=h.moves.join(' → ')+' vs '+game.opp.tag;
        return `<div class="dc-row" data-index="${h.rank}">
          <label class="dc-pick"><input type="checkbox" data-select="${h.rank}" aria-label="Select ${escape(label)}" ${selected.has(h.key)?'checked':''}></label>
          <button type="button" class="dc-result" data-dc="open" data-index="${h.rank}" aria-pressed="${h===current}" title="${escape(label+' · '+game.name)}">
            <span class="dc-copy">
              <span class="dc-chain">${phrase}</span>
              <span class="dc-meta"><b data-fq-badge="${h.rank}">${FinderQueue.badge(h)}</b>${finishLabel?'<em>'+finishLabel+'</em>':''}<small data-edited="${h.rank}" ${edits.has(h.key)?'':'hidden'}>Trimmed</small><span>${escape(alt)}</span></span>
            </span>
            <span class="dc-metric"><b>+${pct(h.damage)}</b><small>${many(h.hits,'hit')} · ${timecode(c.startFrame)}</small></span>
          </button></div>`;
      }).join('')||'<p class="dc-sub">No matching sequences.</p>';
      controls.scrollTop=0;
      $('.dc-pager span').textContent=results.length?(offset+1)+'–'+(offset+pageItems.length)+' of '+results.length.toLocaleString():'';
      ctrl('prev').disabled=page<=0;ctrl('next').disabled=offset+PAGE>=results.length;
      updateButtons();
    }
    function filterUI(){
      $('.dc-filters').hidden=!filter.more;
      const n=['who','mine','rival','stage','min'].filter(field=>filter[field]).length;
      ctrl('filters').innerHTML=icon('sliders')+'Filters'+(n?' · '+n:'');
      ctrl('filters').setAttribute('aria-expanded',String(filter.more));
      for(const b of $$('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===filter.type));
    }
    function runFilters(keep=false){
      clearTimeout(searchTimer);
      const searches=clean(filter.search).split(/[,;]+/).map(x=>x.split(/\s+/).filter(Boolean)).filter(a=>a.length);
      const against=enemies.get(filter.who);
      const min=Math.max(0,+filter.min||0);
      if(!selected.size)filter.only=false;
      results=items.filter(h=>{
        const {game,c}=h;
        if(onlyReady&&!FinderQueue.row(h))return false;
        if(filter.only&&!selected.has(h.key))return false;
        if(against?!against.keys.has(api.identity(game.opp)):filter.who&&filter.who!==(game.opp.tag||game.opp.code))return false;
        if(filter.mine&&filter.mine!==game.me.character)return false;
        if(filter.rival&&filter.rival!==game.opp.character)return false;
        if(filter.stage&&filter.stage!==game.stage)return false;
        if(h.damage<min)return false;
        if(filter.type==='ko'&&!c.killed||filter.type==='zero'&&!h.zero||filter.type==='chain'&&h.hits<4)return false;
        return !searches.length||searches.some(terms=>terms.every(s=>h.tags.includes(s)||h.common.includes(s)));
      });
      const order={
        damage:(a,b)=>b.damage-a.damage,hits:(a,b)=>b.hits-a.hits,
        ko:(a,b)=>Number(b.c.killed)-Number(a.c.killed),date:(a,b)=>String(b.game.date).localeCompare(String(a.game.date)),
        time:(a,b)=>a.rank-b.rank,style:(a,b)=>b.score-a.score
      }[filter.sort]||(()=>0);
      results.sort((a,b)=>order(a,b)||b.score-a.score||a.rank-b.rank);
      const retained=keep&&current?results.indexOf(current):-1;
      page=retained>=0?Math.floor(retained/PAGE):0;
      if(retained<0||!ready)show(results[0]||null);
      filterUI();list();
    }
    function select(h){
      if(!h)return;
      if(h!==current||!ready)show(h);
      for(const b of $$('.dc-result'))b.setAttribute('aria-pressed',String(+b.dataset.index===h.rank));
    }
    function selectMany(entries,checked){
      for(const h of entries)if(checked)selected.add(h.key);else selected.delete(h.key);
      if(filter.only)return runFilters(true);
      for(const cb of $$('[data-select]'))cb.checked=selected.has(items[+cb.dataset.select].key);
      updateButtons();
    }
    async function launch(type){
      if(pending)return;
      const ds=window.Desktop;
      if(!ds)return send('Open the desktop app for capture');
      pause();
      const rows=type==='batch'?Array.from(selected,k=>byKey.get(k)):[current];
      if(type!=='setup'&&(!rows.length||!rows.every(canRecord)))return;
      pending=true;updateButtons();
      try{
        if(type==='save'){
          const r=describe(current),focus=viewer?.focus()||{};
          if(r.prepared&&!silhouettes){
            const p=r.prepared;
            const file=await ClipShelf.load(p.video);
            const saved=await ClipShelf.save({game:current.game,item:{name:p.name,file,dolphinSegment:true,offset:p.offset},from:p.from,to:p.to,view:'dolphin',app:'Combo finder',name:r.name});
            send('Saved “'+saved.name+'” in Shared clips.');return;
          }
          const row=await ClipShelf.save({game:current.game,item:{name:current.game.name,battleCamera:focus.battleCamera},from:r.startFrame+123,to:r.endFrame+123,view:focus.battleView||window.Solid.preferred(current.game),app:'Combo finder',name:r.name});
          send('Saved “'+row.name+'” in Shared clips.');
        }else if(type==='setup')await ds.setup();
        else if(type==='dolphin'&&prepared(current)&&!silhouettes){
          const {prepared:target,name}=describe(current);
          await ClipShelf.openReady({...target,name});
        }
        else if(type==='dolphin')await (ds.openMatch||ds.play)({...describe(current),...viewer?.focus()},true);
        else await ds.capture(rows.map(describe));
      }catch(error){
        if(!closed)send(error?.message||'Unable to start capture.');
      }finally{
        pending=false;if(!closed)updateButtons();
      }
    }
    shell.addEventListener('click',e=>{
      const b=e.target.closest('[data-dc]');
      if(!b||b.disabled)return;
      const d=b.dataset;
      switch(d.dc){
        case 'filters':filter.more=!filter.more;return filterUI();
        case 'tab':filter.type=d.tab;return runFilters();
        case 'reset':
          Object.assign(filter,defaultFilters());
          for(const el of $$('[data-filter]'))el.value=filter[el.dataset.filter];
          return runFilters();
        case 'prev':case 'next':
          page+=d.dc==='next'?1:-1;show(results[page*PAGE]);return list();
        case 'open':return select(items[+d.index]);
        case 'only':filter.only=!filter.only;return runFilters(true);
        case 'clear':selected.clear();filter.only=false;return runFilters(true);
        case 'play':return toggle();
        case 'back':return jump(frame-1);
        case 'forward':return jump(frame+1);
        case 'hit':return jump(+d.hit);
        case 'step':return boundary(d.bound,getRange(current)[d.bound]+Number(d.delta));
        case 'stamp':return boundary(d.bound,frame);
        case 'range':
          edits.delete(current.key);drawRange();return jump(getRange(current).start);
        case 'match':pause();return api.openGame(current.game.id,frame);
        case 'save':case 'setup':case 'record':case 'batch':case 'dolphin':return launch(d.dc);
      }
    });
    shell.addEventListener('input',e=>{
      const t=e.target,d=t.dataset;
      if('scrub' in d)return jump(Number(t.value));
      if(d.filter==='search'||d.filter==='min'){
        filter[d.filter]=t.value;
        clearTimeout(searchTimer);searchTimer=setTimeout(()=>runFilters(),110);
      }
    });
    shell.addEventListener('change',e=>{
      const t=e.target,d=t.dataset;
      if('filter' in d && t.tagName==='SELECT'){filter[d.filter]=t.value;return runFilters();}
      if('pageCheck' in d)return selectMany(results.slice(page*PAGE,(page+1)*PAGE),t.checked);
      if('select' in d)return selectMany([items[+d.select]],t.checked);
      if('boundary' in d)return boundary(d.boundary,t.valueAsNumber);
    });
    if(old?.key)current=byKey.get(old.key)||null;
    runFilters(true);
    const detach=FinderQueue.mount(shell,items,(changed,only)=>{
      if(closed)return;
      const switched=onlyReady!==only;onlyReady=only;
      if(switched||(changed&&onlyReady))runFilters(true);
      if(changed&&current&&ready&&!playing)drawRange();
      for(const el of $$('[data-fq-badge]'))el.textContent=FinderQueue.badge(items[+el.dataset.fqBadge]);
      readyUI();
    });
    return ()=>{
      detach();closed=true;token++;clearTimeout(searchTimer);pause();viewer?.destroy();
      history.set(identity,{key:current?.key,edits:Array.from(edits),selected:Array.from(selected),filter:{...filter}});
      if(history.size>24)history.delete(history.keys().next().value);
    };
  }
  window.DesktopClips={mount,highlights};
})();
