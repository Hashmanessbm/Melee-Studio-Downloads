  // Event frame numbers are always native replay frames in this index.
  // Only the view translates them to the visible source's zero-based frames.
  const jumpKinds9=[['hit','Hits'],['input','Inputs'],['button','Buttons'],['stick','Stick changes'],['grab','Grab starts'],['ko','KOs'],['received','Hits taken'],['tech','Techniques']];
  const jumpIndex9=new WeakMap();
  const signed9=n=>(n>0?'+':'')+n;
  const eventAt9=(points,f)=>{
    let l=0,r=points.length;
    while(l<r){const m=(l+r)>>1;if(points[m].frame<=f)l=m+1;else r=m}
    return l-1;
  };
  function gameEvents9(game){
    const p=game.me;
    // Reuse the loaded match. A new .slp may not be available until the
    // asynchronous editor connection has completed, so defer caching.
    const source=api.info(game.id,0)||api.info(game.id,Math.min(2,game.duration/2));
    const raw=source?.eventIndex9?.();
    if(raw&&jumpIndex9.has(raw))return jumpIndex9.get(raw);
    const ordered=entries=>entries.sort((a,b)=>a.frame-b.frame);
    const hits=who=>ordered((who.combos||[]).flatMap(c=>(c.events||[]).map(h=>({
      frame:h.frame,name:(h.move||'Hit')+(Number.isFinite(h.damage)?' · '+(+h.damage.toFixed(1))+'%':''),c
    }))));
    const ko=ordered((p.kos||[]).map(h=>({frame:h.frame,name:'KO · '+(h.move||'Stock'),c:(p.combos||[]).find(c=>c.killed&&c.endFrame===h.frame)})));
    const data={hit:hits(p),ko,tech:ordered([...(p.techniques||[])]),received:hits(game.opp),...raw};
    if(raw)jumpIndex9.set(raw,data);
    return data;
  }
  function eventSync9(x,game){
    const bar=gi.bar9;
    if(!bar)return;
    const st=gi.state;
    gi.nav9=null;
    bar.hidden=!game;
    if(!game)return;
    // Mirror the actual frame sampled by Replays.info() even when a user
    // entered an offset in fractional seconds or opened a partial capture.
    const shift=Math.floor((x.offset||0)*60+.031)-123;
    const first=Math.max(0,Math.ceil(-(x.offset||0)*60-.000001));
    const last=Math.min(giTotal(x)-1,Math.ceil((game.duration-(x.offset||0))*60-.000001)-1);
    const rows=gameEvents9(game);
    const lists={};
    for(const [key] of jumpKinds9){
      const all=rows[key]||[];
      lists[key]=all.slice(eventAt9(all,first+shift-1)+1,eventAt9(all,last+shift)+1);
    }
    if(st.navPort9!==game.me.port||st.navGame9!==game.id||st.navShift9!==shift){
      st.navMark9=null;st.navPort9=game.me.port;st.navGame9=game.id;st.navShift9=shift;
    }
    if(!st.navKey9)st.navKey9='hit';
    const select=bar.querySelector('select');
    select.innerHTML=selection(st.navKey9,jumpKinds9.map(([k,title])=>[k,title+' · '+lists[k].length]));
    gi.nav9={shift,lists,first,last,read:rows.read9};
  }
  function eventUpdate9(ready){
    const bar=gi.bar9,n=gi.nav9;
    if(!bar||!n)return;
    const x=gi.item,s=gi.state,frame=s.frame+n.shift,points=n.lists[s.navKey9];
    const i=eventAt9(points,frame),current=points[i]?.frame===frame?points[i]:null;
    const prev=points[i-(current?1:0)],next=points[i+1];
    const {prev9,next9,now9,info9,mark9,distance9,inputs9,last9,after9,range9,warning9}=gi.nodes9;
    const withFrame=event=>event.name+' · F'+event.frame;
    const tell=(node,message)=>{if(node.textContent!==message)node.textContent=message};
    const target=(btn,event,label)=>{
      const disabled=!ready||!event;
      if(btn.disabled!==disabled)btn.disabled=disabled;
      if(btn.jump9!==event){
        btn.jump9=event;
        btn.title=event?label+' · '+withFrame(event):label;
      }
    };
    target(prev9,prev,'Previous event [');target(next9,next,'Next event ]');
    const prompt=current?withFrame(current):!points.length?'No events in this source':next?'Next · '+withFrame(next):'Last · '+withFrame(points.at(-1));
    tell(now9,prompt);if(now9.title!==prompt)now9.title=prompt;
    if(now9.classList.contains('ev9-hot')!==!!current)now9.classList.toggle('ev9-hot',!!current);
    if(range9.disabled===ready)range9.disabled=!ready;
    const whole=!!current?.c;
    const hint=whole?'Select the entire punish plus up to two seconds per side':'Select up to two seconds on each side of the playhead';
    if(range9.title!==hint)range9.title=hint;
    tell(range9,whole?'Trim punish':'Trim ±2s');
    const partial=opts().hud&&(Math.round(x.from*60)<n.first||Math.round(x.to*60)-1>n.last);
    if(warning9.hidden===!!partial)warning9.hidden=!partial;
    if(!info9.open)return;
    const raw=n.lists.input,j=eventAt9(raw,frame),on=raw[j]?.frame===frame;
    const earlier=raw[j-(on?1:0)],later=raw[j+1];
    target(last9,earlier,'Previous input');target(after9,later,'Next input');
    tell(last9,earlier?'‹ '+earlier.name+'  −'+(frame-earlier.frame)+'f':'No earlier input');
    tell(after9,later?later.name+'  +'+(later.frame-frame)+'f ›':'No later input');
    tell(inputs9,s.frame<n.first||s.frame>n.last?'Outside replay':('F'+frame+' · '+(on?raw[j].name:'No new input')));
    if(mark9.disabled===ready)mark9.disabled=!ready;
    const read=s.frame>=n.first&&s.frame<=n.last?n.read?.(frame):null;
    const pair=(x,y)=>x.toFixed(2)+' / '+y.toFixed(2);
    tell(gi.nodes9.analog9,read?'Main '+pair(read.x,read.y)+'   ·   C '+pair(read.cx,read.cy)+
      '   ·   L '+Math.round(100*read.l)+'%   ·   R '+Math.round(100*read.r)+'%':'');
    const mark=s.navMark9;
    tell(mark9,mark==null?'Mark frame':'Clear mark');
    const diff=s.frame-mark;
    tell(distance9,mark==null?'Mark a frame, then move to measure.':'F'+(mark+n.shift)+' → F'+frame+' · '+signed9(diff)+'f · '+signed9(Math.round(diff*1000/60))+' ms');
  }
  function eventCommand9(action){
    if(!giReady()||!gi.nav9||job||record||gi.exporting)return;
    const n=gi.nav9,s=gi.state,x=gi.item,frame=s.frame+n.shift;
    if(action==='mark9'){
      giStop();s.navMark9=s.navMark9==null?s.frame:null;eventUpdate9(true);return;
    }
    if(action==='range9'){
      giStop();
      const all=n.lists[s.navKey9],point=all[eventAt9(all,frame)];
      const c=point?.frame===frame?point.c:null;
      if(s.active>=0){s.active=-1;if(!x.typedName)x.clipName='';x.savedClip=null}
      giSetRange((c?.startFrame??frame)-n.shift-120,(c?.endFrame??frame)-n.shift+120);
      giSeek(s.frame);return;
    }
    const dest=gi.nodes9[action]?.jump9;
    if(dest&&Number.isFinite(dest.frame))giSeek(dest.frame-n.shift);
  }
  function mountEvents9(group,signal){
    const bar=group.bar9=document.createElement('section');
    bar.className='ev9';bar.hidden=true;bar.setAttribute('aria-label','Replay events');
    bar.innerHTML='<div class="ev9-jump"><strong>Jump</strong><select aria-label="Event type" data-event9></select>'+
      '<button class="gt-btn" type="button" data-ev9="prev9" aria-label="Previous event" aria-keyshortcuts="[">‹</button>'+
      '<button class="gt-btn" type="button" data-ev9="next9" aria-label="Next event" aria-keyshortcuts="]">›</button>'+
      '<span data-ev9="now9"></span><button class="gt-btn" type="button" data-ev9="range9">Trim ±2s</button></div>'+
      '<details data-ev9="info9"><summary>Input precision</summary><div class="ev9-stats">'+
      '<button class="gt-btn" data-ev9="last9" type="button"></button><strong data-ev9="inputs9"></strong><button class="gt-btn" data-ev9="after9" type="button"></button></div>'+
      '<div class="ev9-levels" data-ev9="analog9" title="Stick X and Y, then analog trigger pressure"></div>'+
      '<div class="ev9-measure"><button class="gt-btn" type="button" data-ev9="mark9">Mark frame</button><span data-ev9="distance9"></span></div>'+
      '<p>F is the replay frame. Each frame is 1/60 s. Inputs group same-frame presses, trigger crossings and changes to a new stick direction. Sticks show X / Y. L and R show analog pressure. Use [ and ] to jump.</p></details>'+
      '<p class="ev9-warning" data-ev9="warning9" hidden>Part of this trim is outside the linked replay. Check sync or shorten it for continuous inputs.</p>';
    $('.gt-edit').after(bar);
    group.nodes9=Object.fromEntries([...bar.querySelectorAll('[data-ev9]')].map(el=>[el.dataset.ev9,el]));
    group.nodes9.info9.addEventListener('toggle',()=>{if(gi===group)giUpdate()},signal);
    bar.addEventListener('click',e=>{
      const control=e.target.closest('button[data-ev9]');if(control)eventCommand9(control.dataset.ev9);
    },signal);
    bar.addEventListener('change',e=>{
      if(!e.target.matches('select')||!group.state)return;
      group.state.navKey9=e.target.value;giUpdate();
    },signal);
  }
