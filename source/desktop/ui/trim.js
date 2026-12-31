/* The loaded source is seekable end to end. The two green handles choose a
   separate, inclusive export range in zero-based video frame coordinates. */
(() => {
  'use strict';
  const icons = {
    play:'M6.5 4.5 19 12 6.5 19.5Z',
    pause:'M5.5 4h4.8v16H5.5zM13.7 4h4.8v16h-4.8z',
    prev:'M5 5v14m14-14L9 12l10 7Z',
    next:'M19 5v14M5 5l10 7-10 7Z',
    loop:'M4 10V8a3 3 0 0 1 3-3h12m-3.5-3.5L19 5l-3.5 3.5M20 14v2a3 3 0 0 1-3 3H5m3.5 3.5L5 19l3.5-3.5',
    start:'M9 4H5v16h4m1-8h10m-4-4 4 4-4 4',
    end:'M15 4h4v16h-4m-1-8H4m4-4-4 4 4 4',
    preview:'M4 5v14m16-14v14M9 7l7 5-7 5Z',
    reset:'M3.5 11a8.5 8.5 0 1 1 1.1 5.3M3.5 5v6H9',
    add:'M5 12h14M12 5v14',
    remove:'m6 6 12 12M18 6 6 18',
    save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'
  };
  function icon(name){
    const fill=name==='play'||name==='pause';
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round" fill="'+(fill?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(fill?1:1.8)+'"><path d="'+icons[name]+'"/></svg>';
  }
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,Math.round(Number(v)||0)));
  const pad=x=>String(x).padStart(2,'0');
  function format(frame,detail=true){
    const secs=Math.floor(frame/60);
    return Math.floor(secs/60)+':'+pad(secs%60)+(detail?'.'+pad(Math.round(frame%60*100/60)):'');
  }
  function button(action,caption,hint,svg=action){
    return '<button type="button" class="gt-btn" data-gt="'+action+'" title="'+hint+'" aria-label="'+(caption||hint)+'">'+icon(svg)+(caption?'<span>'+caption+'</span>':'')+'</button>';
  }
  function mount(host,callbacks){
    const panel=document.createElement('section');
    panel.className='gt-panel';
    panel.setAttribute('aria-label','Choose a clip from the match');
    panel.innerHTML=`
      <div class="gt-body">
        <div class="gt-transport">
          <div class="gt-buttons">
            ${button('prev','','Previous frame')}
            ${button('play','','Play match')}
            ${button('next','','Next frame')}
          </div>
          <div class="gt-readout"><span data-gt="time"></span><span class="gt-slash"> / </span><span data-gt="total"></span></div>
          <div class="gt-label" data-gt="label"></div>
          <div class="gt-buttons gt-preview">
            ${button('preview','Preview clip','Play just the selected clip')}
            ${button('loop','','Loop playback')}
          </div>
        </div>
        <div class="gt-ruler">
          <div class="gt-surface">
            <div class="gt-bar" data-gt="track" role="slider" tabindex="0" aria-label="Seek in match" aria-valuemin="0">
              <div class="gt-range"></div>
              <div class="gt-marks"></div>
              <div class="gt-saved-marks"></div>
            </div>
            <div class="gt-handle" data-gt="from" role="slider" tabindex="0" aria-valuemin="0" aria-label="Clip start" title="Drag to set the first frame. Arrow keys move one frame."><i></i></div>
            <div class="gt-handle" data-gt="to" role="slider" tabindex="0" aria-label="Clip end" title="Drag to set the last frame. Arrow keys move one frame."><i></i></div>
            <div class="gt-head"></div>
            <div class="gt-tip" hidden></div>
          </div>
          <div class="gt-ticks" aria-hidden="true">${'<span></span>'.repeat(7)}</div>
        </div>
        <div class="gt-edit">
          <div class="gt-bounds">
            ${button('start','Set start','Start the clip at the current frame (I)')}
            ${button('end','Set end','End the clip at the current frame (O)')}
          </div>
          <div class="gt-selection"><div class="gt-stamps"><span data-gt="in-time"></span><span aria-hidden="true"> – </span><span data-gt="out-time"></span></div><div class="gt-length"><span>Length </span><span data-gt="duration"></span></div></div>
          <div class="gt-buttons">
            ${button('reset','','Select all available footage')}
            ${button('add','Add clip','Keep this range in the clip list')}
          </div>
        </div>
        <div class="gt-help"><span>Drag the green handles or set start and end while watching.</span><span class="gt-key">Hits</span></div>
        <div class="gt-saved" hidden>
          <div class="gt-saved-head"><strong data-gt="count"></strong><button class="gt-btn" type="button" data-gt="new" hidden>+ New selection</button>${button('export-all','Export all MP4s','Export each saved clip as its own MP4','save')}</div>
          <div class="gt-list"></div>
        </div>
      </div>`;
    host.replaceChildren(panel);
    const q=s=>panel.querySelector(s);
    const el=Object.fromEntries([...panel.querySelectorAll('[data-gt]')].map(n=>[n.dataset.gt,n]));
    const surface=q('.gt-surface'),tip=q('.gt-tip'),list=q('.gt-list'),saved=q('.gt-saved');
    const markers=q('.gt-marks'),bands=q('.gt-saved-marks'),key=q('.gt-key'),ticks=[...panel.querySelectorAll('.gt-ticks span')];
    const text=(node,value)=>{if(node.textContent!==String(value))node.textContent=value};
    const attr=(node,k,v)=>{if(node.getAttribute(k)!==String(v))node.setAttribute(k,v)};
    const disabled=(node,b)=>{if(node.disabled!==b)node.disabled=b};
    const empty=[];
    let current=null,dead=false,drag=null,paint=0,markSig='',savedSig='';
    function percent(index){return 100*index/Math.max(1,current.total-1)+'%'}
    function value(node,index){
      attr(node,'aria-valuenow',index);
      attr(node,'aria-valuetext',format(index)+' · frame '+index);
    }
    function renderSaved(windows,active,ready){
      const sig=[current.total,active,+ready,...windows.map(w=>JSON.stringify([w.id,w.revision,w.from,w.to,w.name]))].join('/');
      if(savedSig===sig)return;
      savedSig=sig;
      saved.hidden=!windows.length;
      text(el.count,windows.length+' saved clip'+(windows.length===1?'':'s'));
      while(list.children.length>windows.length){list.lastElementChild.remove();bands.lastElementChild.remove()}
      windows.forEach(({from,to,name},i)=>{
        if(!list.children[i]){
          const row=document.createElement('div');
          row.className='gt-chip';
          row.innerHTML='<button class="gt-btn" type="button" data-gt-select="'+i+'"><strong>'+pad(i+1)+'</strong><span></span></button><button class="gt-btn" type="button" aria-label="Remove clip '+(i+1)+'" title="Delete shared clip '+(i+1)+'" data-gt-remove="'+i+'">'+icon('remove')+'</button>';
          list.append(row);
          bands.append(document.createElement('i'));
        }
        const row=list.children[i],select=row.firstElementChild,band=bands.children[i];
        text(select.lastElementChild,name||format(from)+' – '+format(to));
        attr(select,'aria-pressed',i===active);
        attr(select,'aria-label','Select clip '+(i+1)+', '+(name||'')+' '+format(from)+' to '+format(to));
        select.title=(name||'Clip '+(i+1))+' · '+format(from)+' – '+format(to)+' · '+(to-from+1)+' frames';
        disabled(select,!ready);disabled(row.lastElementChild,!ready);
        row.classList.toggle('gt-chosen',i===active);
        band.style.left=percent(from);band.style.right=percent(current.total-1-to);
      });
    }
    function update(state){
      if(dead||!state)return;
      const prev=current;
      const total=Math.max(1,Math.round(+state.total||1));
      const last=total-1,from=clamp(state.from,0,last),to=clamp(state.to??last,from,last);
      const frame=clamp(state.frame,0,last),playing=!!state.playing,ready=!!state.ready;
      const windows=state.windows||empty,active=Number.isInteger(state.active)?state.active:-1;
      current={total,from,to,frame,playing,ready,loop:!!state.loop,windows,active};
      const size=total!==prev?.total;
      const range=size||from!==prev?.from||to!==prev?.to;
      const status=ready!==prev?.ready;
      if(size){
        attr(el.track,'aria-valuemax',last);attr(el.to,'aria-valuemax',last);
        text(el.total,format(total));
        ticks.forEach((tick,i)=>{
          const t=Math.round(i*total/(ticks.length-1));
          text(tick,format(t,total<360));tick.style.left=i*100/(ticks.length-1)+'%';
        });
      }
      if(size||frame!==prev?.frame){
        surface.style.setProperty('--gt-frame',percent(frame));
        text(el.time,format(frame));value(el.track,frame);
      }
      if(range){
        surface.style.setProperty('--gt-in',percent(from));
        surface.style.setProperty('--gt-out',percent(to));
        attr(el.from,'aria-valuemax',to);attr(el.to,'aria-valuemin',from);
        value(el.from,from);value(el.to,to);
        text(el['in-time'],format(from));text(el['out-time'],format(to));
        text(el.duration,format(to-from+1));
        el.duration.title=(to-from+1)+' frames · 60 fps';
        el.duration.setAttribute('aria-label','Clip length '+format(to-from+1));
      }
      if(size||status||frame!==prev?.frame){
        disabled(el.prev,!ready||!frame);disabled(el.next,!ready||frame===last);
      }
      if(status){
        panel.classList.toggle('gt-busy',!ready);
        for(const id of ['track','from','to']){el[id].tabIndex=ready?0:-1;attr(el[id],'aria-disabled',!ready)}
        for(const id of ['play','preview','loop','start','end','add','export-all'])disabled(el[id],!ready);
        if(!ready)stopDrag();
      }
      if(status||range)disabled(el.reset,!ready||(!from&&to===last));
      if(prev?.playing!==playing){
        el.play.innerHTML=icon(playing?'pause':'play');
        const action=playing?'Pause':'Play';
        el.play.title=action;attr(el.play,'aria-label',action);
      }
      if(current.loop!==prev?.loop)attr(el.loop,'aria-pressed',current.loop);
      if(active!==prev?.active){
        const edit=active>=0,name=edit?'Update clip':'Add clip';
        text(el.add.lastElementChild,name);
        el.add.title=edit?'Update saved clip '+(active+1):'Keep this range in the clip list';
        attr(el.add,'aria-label',name);
      }
      if(el.label.textContent!==(state.label||'')){text(el.label,state.label||'');el.label.title=state.label||''}
      const marks=state.marks||empty;
      if(size||range||prev?.active!==active||status||windows!==prev?.windows||windows.length!==list.children.length)
        renderSaved(windows,active,ready);
      if(size||marks!==prev?.marks||marks.length!==prev?.markCount){
        const sig=total+'/'+marks.join('.');
        if(sig!==markSig){
          markSig=sig;
          const hits=marks.filter(f=>Number.isFinite(f)&&f>=0&&f<=last);
          key.hidden=hits.length===0;
          markers.innerHTML=hits.map(f=>'<i style="left:'+percent(f)+'"></i>').join('');
        }
      }
      current.marks=marks;current.markCount=marks.length;
    }
    function setBoundary(which,frame,follow){
      const {total,from,to}=current;
      const f=clamp(frame,0,total-1);
      // A new start after the old end starts a fresh selection, and vice versa.
      if(which==='from')callbacks.range(f,!follow&&f>to?total-1:Math.max(f,to));
      else callbacks.range(!follow&&f<from?0:Math.min(from,f),f);
      if(follow)callbacks.seek(f);
    }
    function click(e){
      const b=e.target.closest('button');if(!b||b.disabled||!current?.ready)return;
      if('gtSelect' in b.dataset)return callbacks.select(+b.dataset.gtSelect);
      if('gtRemove' in b.dataset)return callbacks.remove(+b.dataset.gtRemove);
      switch(b.dataset.gt){
        case 'play':return callbacks.play();
        case 'prev':return callbacks.step(-1);
        case 'next':return callbacks.step(1);
        case 'preview':return callbacks.preview();
        case 'loop':return callbacks.loop(!current.loop);
        case 'start':return setBoundary('from',current.frame,false);
        case 'end':return setBoundary('to',current.frame,false);
        case 'reset':return callbacks.range(0,current.total-1);
        case 'new':return callbacks.select(-1);
        case 'add':return callbacks.add();
        case 'export-all':return callbacks.exportAll();
      }
    }
    function keyboard(e){
      if(e.target.closest("input,select,textarea,[contenteditable]")||!current?.ready||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey)return;
      const which=e.target.dataset.gt;
      const k=e.key.toLowerCase();
      if(k==='i'||k==='o'){
        e.preventDefault();e.stopPropagation();setBoundary(k==='i'?'from':'to',current.frame,false);return;
      }
      if(!['track','from','to'].includes(which))return;
      const jump=e.shiftKey?60:1;
      const x=which==='track'?current.frame:current[which];
      const min=which==='to'?current.from:0,max=which==='from'?current.to:current.total-1;
      const key={ArrowLeft:x-jump,ArrowDown:x-jump,ArrowRight:x+jump,ArrowUp:x+jump,PageUp:x+60,PageDown:x-60,Home:min,End:max};
      if(e.key===' '){e.preventDefault();e.stopPropagation();callbacks.play();return}
      if(!Object.hasOwn(key,e.key))return;
      e.preventDefault();e.stopPropagation();
      const f=clamp(key[e.key],min,max);
      if(which==='track')callbacks.seek(f);else setBoundary(which,f,true);
    }
    function atPointer(x){
      const box=surface.getBoundingClientRect(),last=current.total-1;
      const raw=clamp(((x-box.left-(drag?.offset||0))/Math.max(1,box.width))*last,0,last);
      const frame=drag?.which==='from'?Math.min(raw,current.to):drag?.which==='to'?Math.max(raw,current.from):raw;
      tip.hidden=false;text(tip,format(frame));tip.style.left='clamp(31px,'+percent(frame)+',calc(100% - 31px))';
      return frame;
    }
    function stopDrag(){
      if(paint){cancelAnimationFrame(paint);paint=0}
      if(drag){
        const id=drag.id;drag=null;
        if(surface.hasPointerCapture(id))surface.releasePointerCapture(id);
      }
      tip.hidden=true;delete surface.dataset.drag;
    }
    function send(){
      paint=0;
      if(!drag||!current?.ready||drag.pending===drag.sent)return;
      drag.sent=drag.pending;
      if(drag.which==='track')callbacks.seek(drag.sent);
      else setBoundary(drag.which,drag.sent,true);
    }
    function down(e){
      if(!current?.ready||drag||e.button!==0||!e.isPrimary)return;
      e.preventDefault();
      const which=e.target.closest('[data-gt]')?.dataset.gt||'track';
      if(!['track','from','to'].includes(which))return;
      const box=surface.getBoundingClientRect();
      const offset=which==='track'?0:e.clientX-box.left-box.width*current[which]/Math.max(1,current.total-1);
      drag={which,id:e.pointerId,offset};
      surface.dataset.drag=which;
      el[which].focus({preventScroll:true});
      surface.setPointerCapture(e.pointerId);
      drag.pending=atPointer(e.clientX);send();
    }
    function move(e){
      if(!current?.ready||drag&&e.pointerId!==drag.id)return;
      const f=atPointer(e.clientX);
      if(!drag)return;
      drag.pending=f;
      if(!paint)paint=requestAnimationFrame(send);
    }
    function up(e){
      if(e.pointerId!==drag?.id)return;
      if(paint)cancelAnimationFrame(paint);
      drag.pending=atPointer(e.clientX);send();stopDrag();
    }
    panel.addEventListener('click',click);
    panel.addEventListener('keydown',keyboard);
    surface.addEventListener('pointerdown',down);
    surface.addEventListener('pointermove',move);
    surface.addEventListener('pointerup',up);
    surface.addEventListener('pointercancel',stopDrag);
    surface.addEventListener('lostpointercapture',e=>{if(e.pointerId===drag?.id)stopDrag()});
    surface.addEventListener('pointerleave',()=>{if(!drag)tip.hidden=true});
    return {update,destroy(){stopDrag();dead=true;panel.remove()}};
  }
  window.GhostTrim={mount};
})();
