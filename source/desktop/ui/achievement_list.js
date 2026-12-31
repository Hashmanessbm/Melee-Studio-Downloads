const achievementDay=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
const achievementTime=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
function achievementClipTitle({g,t}){
  return who(g.me)+' vs '+who(g.opp)+' · '+(Number.isFinite(t)?achievementDay.format(t):'Undated');
}

function achievementCountButton(b,i){
  const n=b.completions.length;
  const label=number(n)+(n===1?' completion':' completions')+' for '+b.title+'. Show clips';
  return '<div class="aw-win-line"><div class="aw-date" title="First earned">✓ &nbsp; '+esc(date(b.at.t))+'</div>'+
    '<button type="button" data-aw-count="'+i+'" aria-expanded="false" aria-label="'+esc(label)+'" title="Show achievement clips">'+
    number(n)+'x<svg width="13" height="13" aria-hidden="true" viewBox="0 0 16 16"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>';
}

// The count is the keyboard-accessible trigger. Extend its click target to
// the earned card without nesting or hijacking the other buttons on it.
function achievementTrigger(target){
  const control=target.closest('button,a,input,select,textarea,summary,[contenteditable],.aw-history');
  if(control)return control.matches('[data-aw-count]')?control:null;
  return target.closest('.aw-award.aw-earned')?.querySelector('[data-aw-count]');
}

function watchAchievementClips(root,shell,api,bag){
  let current;
  const perPage=16;
  function close(focus=false){
    if(!current)return;
    const {button,panel,life}=current;
    current=null;
    life.abort();
    button.setAttribute('aria-expanded','false');
    button.removeAttribute('aria-controls');
    panel.remove();
    if(focus===true)button.focus({preventScroll:true});
  }

  function show(button,restore){
    const badge=bag()[+button.dataset.awCount];
    if(!badge?.earned||!badge.completions.length)return;
    if(current?.button===button)return close(true);
    close();
    // Index back into the original records. The first unlock used for
    // exports must never move when the displayed order or search changes.
    const entries=badge.completions;
    const order=Array.from({length:entries.length},(_,i)=>i);
    const match=i=>entries.match?entries.match(i):entries[i];
    const frame=i=>entries.frame?entries.frame(i):entries[i].frame;
    const time=i=>Number.isFinite(match(i).t)?match(i).t:-Infinity;
    order.sort((a,b)=>time(b)-time(a)||(match(b).g===match(a).g?frame(b)-frame(a):0)||b-a);
    const panel=document.createElement('div'),life=new AbortController(),{signal}=life;
    panel.id='aw-history-'+button.dataset.awCount;
    panel.className='aw-history';
    panel.setAttribute('role','group');
    panel.setAttribute('aria-label',badge.title+' clips');
    panel.setAttribute('aria-live','off');
    panel.innerHTML='<div class="aw-history-head"><strong>'+esc(badge.title)+'</strong><button type="button" data-aw-close aria-label="Close clips">×</button></div>'+
      (order.length>8?'<input type="search" data-aw-search placeholder="Find a player, date or stage" aria-label="Find a player, date or stage" autocomplete="off">':'')+
      '<div class="aw-history-info"><span role="status"></span><span>Newest first</span></div>'+
      '<div class="aw-history-results"></div>'+
      '<div class="aw-history-pages"><button type="button" data-aw-page="-1">‹ Previous</button><button type="button" data-aw-page="1">Next ›</button></div>';
    const find=s=>panel.querySelector(s);
    const search=find('[data-aw-search]'),results=find('.aw-history-results');
    const state=current={button,badge,panel,life,search,results,page:restore?.page||0};
    if(search)search.value=restore?.query||'';
    button.after(panel);
    button.setAttribute('aria-expanded','true');
    button.setAttribute('aria-controls',panel.id);
    // Use the browser's top layer to avoid clipping the menu at a grid edge.
    // On older browsers the same panel expands in the card.
    if(panel.showPopover){
      panel.setAttribute('popover','manual');
      panel.showPopover();
    }
    function align(){
      if(!panel.showPopover||current!==state)return;
      const box=button.getBoundingClientRect();
      const view=window.visualViewport;
      const left=view?.offsetLeft||0,top=view?.offsetTop||0;
      const right=left+(view?.width||document.documentElement.clientWidth);
      const bottom=top+(view?.height||document.documentElement.clientHeight);
      const card=button.closest('.aw-award').getBoundingClientRect();
      // Keep the title clickable for dismissal, even when opening upwards.
      const below=bottom-card.bottom-16,above=card.top-top-16;
      const before=card.left-left-16,after=right-card.right-16;
      const side=Math.max(above,below)<220&&Math.max(before,after)>=280;
      const up=below<Math.min(325,above);
      const room=side?bottom-top-16:Math.max(110,up?above:below);
      panel.style.maxHeight=Math.min(410,room)+'px';
      panel.style.width=side?Math.min(364,Math.max(before,after))+'px':'';
      const x=side?(after>=before?card.right+6:card.left-panel.offsetWidth-6):box.right-panel.offsetWidth;
      const y=side?card.top:(up?card.top-panel.offsetHeight-6:card.bottom+6);
      panel.style.left=Math.max(left+8,Math.min(right-panel.offsetWidth-8,x))+'px';
      panel.style.top=Math.max(top+8,Math.min(bottom-panel.offsetHeight-8,y))+'px';
    }
    function row(i){
      const a=entries.at(i),g=a.g,total=Math.max(0,Math.round(a.frame||0)+123);
      const stamp=Math.floor(total/3600)+':'+String(Math.floor(total/60)%60).padStart(2,'0')+'.'+String(Math.floor(total%60*100/60)).padStart(2,'0');
      const detail=[Number.isFinite(a.t)?achievementTime.format(a.t):'',g.stage,stamp].filter(Boolean).join(' · ');
      return '<button type="button" data-aw-jump="'+i+'" title="Open in Ghost Inputs">'+
        '<svg width="18" height="18" aria-hidden="true" viewBox="0 0 18 18"><path d="M5 3v12l10-6z" fill="currentColor"/></svg>'+
        '<span><b>'+esc(achievementClipTitle(a))+'</b><small>'+esc(detail)+'</small></span>'+
        '<span class="aw-history-n">#'+number(i+1)+'</span></button>';
    }
    let found=order;
    const searchText=new Map();
    function paint(){
      const n=found.length;
      state.page=Math.max(0,Math.min(state.page,Math.ceil(n/perPage)-1));
      const start=state.page*perPage,end=Math.min(n,start+perPage);
      results.innerHTML=n?found.slice(start,end).map(row).join(''):'<div class="aw-no-clips">No clips match your search.</div>';
      results.scrollTop=0;
      find('[role=status]').textContent=(n>perPage?number(start+1)+'–'+number(end)+' of ':'')+number(n)+(n===1?' clip':' clips');
      find('.aw-history-pages').hidden=n<=perPage;
      find('[data-aw-page="-1"]').disabled=!start;
      find('[data-aw-page="1"]').disabled=end>=n;
      align();
    }
    function filter(){
      const query=search?.value.trim().toLowerCase()||'';
      found=query?order.filter(i=>{
        if(!searchText.has(i)){
          const a=entries.at(i),g=a.g;
          searchText.set(i,[achievementClipTitle(a),g.stage,g.me.code,g.opp.code,g.me.character,g.opp.character,g.date].join(' ').toLowerCase());
        }
        return searchText.get(i).includes(query);
      }):order;
      paint();
    }
    filter();
    search?.addEventListener('input',()=>{state.page=0;filter()});
    panel.addEventListener('click',ev=>{
      const btn=ev.target.closest('button');
      if(!btn)return;
      if(btn.hasAttribute('data-aw-close'))return close(true);
      if(btn.dataset.awPage){
        state.page+=Number(btn.dataset.awPage);
        paint();find('[data-aw-jump]')?.focus({preventScroll:true});
      }
      if('awJump' in btn.dataset){
        const i=Number(btn.dataset.awJump);
        if(entries.at(i)){
          state.last=i;
          openAchievementClip(api,entries.at(i),badge,i);
        }
      }
    });
    panel.addEventListener('keydown',ev=>{
      if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();return close(true)}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(ev.key))return;
      if(ev.target===search&&ev.key!=='ArrowDown')return;
      const buttons=[...results.querySelectorAll('button')],i=buttons.indexOf(ev.target);
      if(!buttons.length)return;
      ev.preventDefault();ev.stopPropagation();
      const next=ev.key==='Home'?0:ev.key==='End'?buttons.length-1:i+(ev.key==='ArrowDown'?1:-1);
      const target=buttons[Math.max(0,Math.min(next,buttons.length-1))];
      target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
    });
    const outside=e=>{if(!panel.contains(e.target)&&achievementTrigger(e.target)!==button)close()};
    document.addEventListener('pointerdown',outside,{signal,capture:true});
    document.addEventListener('focusin',outside,{signal});
    window.addEventListener('resize',align,{signal});
    window.visualViewport?.addEventListener('resize',align,{signal});
    document.addEventListener('scroll',e=>{
      if(panel.contains(e.target))return;
      const b=button.getBoundingClientRect();
      if(b.bottom<0||b.top>window.innerHeight)close();
      else align();
    },{signal,capture:true,passive:true});
    if(restore){
      results.scrollTop=restore.scroll;
      const selected=Number.isInteger(restore.last)&&find('[data-aw-jump="'+restore.last+'"]');
      (selected||find('[data-aw-jump]')||find('[data-aw-close]')).focus({preventScroll:true});
      requestAnimationFrame(()=>{if(current===state)align()});
    }else (find('[data-aw-jump]')||find('[data-aw-close]')).focus({preventScroll:true});
  }
  shell.addEventListener('click',ev=>{
    const button=achievementTrigger(ev.target);
    if(!button||!shell.contains(button))return;
    const selection=window.getSelection();
    if(!button.contains(ev.target)&&selection&&!selection.isCollapsed&&
       button.closest('.aw-award').contains(selection.anchorNode))return;
    show(button);
  });
  root.capture9=()=>current?{badge:current.badge.id,title:current.badge.title,last:current.last,query:current.search?.value,page:current.page,scroll:current.results.scrollTop}:null;
  root.restore9=s=>{
    if(!s?.badge)return;
    const index=bag().findIndex(b=>b.id===s.badge&&b.title===s.title);
    const button=shell.querySelector('[data-aw-count="'+index+'"]');
    if(button)show(button,s);
  };
  return close;
}
