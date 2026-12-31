  const roster=isArcade?fighterSelection(StudioPrefs,rows.some(r=>r.g.demo),api.playerKey||api.group?.id||''):null;
  let board='main',expanded=false,picking=false,full,fullPeriod,storageWarning='';
  const chosen=(view='fighters')=>roster.forBoard(view,full.played);
  function mainToggles(){
    if(board==='base'||picking)return '';
    const pinned=chosen('main');
    const visible=allFighters.filter(f=>full.played.has(f)||pinned.has(f));
    const showAll=expanded;
    const names=showAll?allFighters:visible;
    const folded=visible.length<26||expanded;
    return '<div role="group" aria-label="Fighters on Main list and in Fighter combos" class="roster8-row main8"><strong>Show on both lists</strong>'+
      names.map(name=>{
        const i=allFighters.indexOf(name),on=pinned.has(name);
        return '<button type="button" class="btn" data-pin="'+i+'" aria-label="'+esc(name)+'" aria-pressed="'+on+'"><span aria-hidden="true">'+(on?'✓':'+')+'</span> '+esc(name)+'</button>';
      }).join('')+
      (folded?'<button type="button" class="btn" data-pin-view aria-expanded="'+expanded+'">'+(expanded?'Done':visible.length?'More fighters':'Choose fighters')+'</button>':'')+
      (pinned.size?'<button type="button" class="btn" data-pin-clear>Clear fighters</button>':'')+'</div>';
  }
  function saveFighters(next){
    try{
      roster.save(next);
      storageWarning='';
    }catch{storageWarning='Your fighter choices could not be saved. They will apply for this visit.'}
  }
  function pinFighter(key){
    const next=new Set(chosen('main')),fighter=allFighters[+key];
    if(key==='clear')next.clear();
    else if(next.has(fighter))next.delete(fighter);
    else next.add(fighter);
    saveFighters(next);
    draw();
    (shell.querySelector('[data-pin="'+key+'"]')||shell.querySelector('[data-board="'+board+'"]'))?.focus({preventScroll:true});
  }
  // Refresh only older summaries that lack the action or projectile fields.
  // Reuse the normal cancellable replay job. Keep .slp assets in place.
  const needCheck=isArcade?rows.filter(({g})=>!g.demo&&!g.signatureVersion&&
    ['Dr. Mario','Mr. Game & Watch','Ness','Zelda','Sheik'].includes(g.me.character)&&api.getReplayFile?.(g.id)):[];
  function boardControls(){
    const pinned=chosen('main'),active=chosen(),names=allFighters.filter(f=>active.has(f)),n=names.length;
    const label=n===26?'All fighters':n>3?n+' fighters':names.join(', ')||'Choose fighters';
    return '<div class="roster8"><div class="roster8-row"><div role="group" aria-label="Achievement collection" class="aw-filter">'+
      [['main','Main list'],['base','Base'],['fighters','Fighter combos']].map(([k,title])=>'<button type="button" data-board="'+k+'" aria-pressed="'+(board===k)+'">'+title+'</button>').join('')+'</div>'+
      (board!=='fighters'?'':'<button type="button" class="btn" data-pick-fighters aria-expanded="'+picking+'" aria-controls="fighter-list">My fighters '+(picking?'▴':'▾')+'</button>')+
      (board==='fighters'?'<span class="roster8-info">'+(roster.auto?'Auto · ':'')+esc(label)+'</span>' :'<span class="roster8-info">'+(board==='base'?'Shared across all fighters':pinned.size?'Base + '+pinned.size+(pinned.size===1?' fighter':' fighters'):'Base only')+'</span>')+'</div>'+
      mainToggles()+
      (board!=='base'&&needCheck.length?'<div class="roster8-row"><button class="btn" data-check-older>Check saved replays ('+needCheck.length+')</button><span class="roster8-info">Update older match data for signature moves and transformations.</span></div>':'')+
      '<div id="fighter-list" '+(picking?'':'hidden')+'><div class="roster8-row"><strong>My fighters</strong><button class="btn" data-roster-action="auto" aria-pressed="'+roster.auto+'">Auto · Played</button>'+
      '<button class="btn" data-roster-action="all">All 26</button><button class="btn" data-roster-action="none">Clear</button>'+
      '<button class="btn" data-roster-action="done">Done</button></div>'+
      '<p>Your picks apply to Main list and Fighter combos. Auto resets Main list to Base and shows the fighters you played in this period under Fighter combos.</p>'+
      '<div class="roster8-grid" role="group" aria-label="Choose fighters">'+allFighters.map((name,i)=>'<label><input type="checkbox" data-roster="'+i+'" '+(active.has(name)?'checked':'')+'>'+esc(name)+'</label>').join('')+'</div></div>'+
      (storageWarning?'<p role="status">'+storageWarning+'</p>':'')+'</div>';
  }
  function switchBoard(next,show,focus){
    if(board!==next){filter='all';tier=''}
    if(board!==next)expanded=false;
    board=next;picking=show;draw();
    shell.querySelector(focus)?.focus({preventScroll:true});
  }
  function rememberFighters(next,focus){
    saveFighters(next);
    switchBoard('fighters',true,focus);
  }
