
  // The sequence uses output frames at 60 fps. Trim commands use source seconds.
  let comboTrackView;
  function comboTimeline(host){
    if(!host)return;
    if(comboTrackView?.host!==host || !host.querySelector('.ct-roll')){
      comboTimelineClose();
      comboTrackView=mountComboTrack(host);
    }
    comboTrackView.draw();
  }
  function comboTimelineClose(){ comboTrackView?.close(); comboTrackView=null; }
  function comboTick(seconds){ comboTrackView?.tick(seconds); }
  function comboMarker(direction=0){ comboTrackView?.marker(direction); }

  function mountComboTrack(host){

    const icons={
      undo:'M8 4L3 9l5 5M3 9h10a7 7 0 0 1 0 14',
      redo:'M16 4l5 5-5 5M21 9H11a7 7 0 0 0 0 14',
      split:'M10 8l11 12M10 16L21 4M10 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M10 18a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
      duplicate:'M7 7h14v14H7zM3 16V3h13',
      delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
      earlier:'M20 12H4l6-6M4 12l6 6',later:'M4 12h16l-6-6M20 12l-6 6',
      prev:'M6 5v14M18 5l-8 7 8 7',next:'M18 5v14M6 5l8 7-8 7',
      marker:'M5 3h14v18l-7-5-7 5zM9 9h6M12 6v6',list:'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',
      minus:'M5 12h14',plus:'M5 12h14M12 5v14',
      fit:'M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3',
      edit:'M3 21l1-5L17 3l4 4L8 20zM14 6l4 4',close:'M5 5l14 14M5 19L19 5',
      music:'M8 17V6l12-3v11M8 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
      video:'M2 5h20v14H2zM2 9h20M7 5v4m5-4v4m5-4v4'
    };
    const svg=key=>`<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
    const button=(key,title,label='')=>`<button type="button" data-ct="${key}" title="${title}" aria-label="${title}">${svg(key)}${label?`<span>${label}</span>`:''}</button>`;
    const colors=['#ffcb78','#6ddfee','#bcf55c','#c2a8ff','#ff929f'];
    const hue=m=>/^#[\da-f]{6}$/i.test(m.color)?m.color:colors[0];
    const pad=n=>String(n).padStart(2,'0');
    const frame=t=>Math.max(0,Math.round(t*60));
    const tc=t=>{const f=frame(t);return `${pad(Math.floor(f/3600))}:${pad(Math.floor(f/60)%60)}:${pad(f%60)}`};
    const snap=t=>Math.min(timeline.length,frame(t)/60);
    const markers=()=>opts().markers||[];
    const ordered=()=>markers().map((m,i)=>({...m,i})).sort((a,b)=>a.time-b.time);
    const pct=t=>(100*t/(timeline.length||1))+'%';
    const query=s=>host.querySelector(s);
    const btn=key=>query(`[data-ct="${key}"]`);
    host.classList.add('combo-timeline');
    host.innerHTML=`
      <div class="ct-tools">
        <div class="ct-clock" title="Position / duration in minutes, seconds and frames at 60 fps"><strong></strong><span></span></div>
        <div>${button('undo','Undo (Ctrl+Z)')}${button('redo','Redo (Ctrl+Y)')}</div>
        <div>${button('split','Split at playhead (S)','Split')}${button('duplicate','Duplicate clip (Ctrl+D)','Duplicate')}${button('delete','Remove clip (Delete)')}</div>
        <div>${button('earlier','Move selected clip earlier')}${button('later','Move selected clip later')}</div>
        <div>${button('prev','Previous marker ([)')}${button('marker','M to mark during playback or edit while paused','Marker')}${button('next','Next marker (])')}</div>
        <div class="ct-zoom">${button('minus','Zoom out')}${button('fit','Fit full timeline','Fit')}${button('plus','Zoom in')}</div>
      </div>
      <div class="ct-tracks">
        <div class="ct-labels">
          <div>60 fps</div>
          ${button('list','View, jump to and edit markers','Markers')}
          <div>${svg('video')}<span>Video</span></div>
          <div>${svg('music')}<span>Music</span></div>
        </div>
        <div class="ct-scroll">
          <div class="ct-roll">
            <canvas class="ct-grid" aria-hidden="true"></canvas>
            <div class="ct-ruler" tabindex="0" role="slider" aria-label="Playhead in frames" aria-valuemin="0" title="Drag to scrub · Left and right step one frame"></div>
            <div class="ct-marks" aria-label="Markers"></div>
            <div class="ct-clips" aria-label="Clips"></div>
            <div class="ct-music"><span></span></div>
            <div class="ct-head"></div><div class="ct-guide" hidden></div>
          </div>
        </div>
        <div class="ct-tip" hidden></div>
      </div>
      <dialog aria-label="Timeline markers" class="ct-dialog"></dialog>`;
    const scroll=query('.ct-scroll'),roll=query('.ct-roll'),grid=query('.ct-grid');
    const ruler=query('.ct-ruler'),marks=query('.ct-marks'),cuts=query('.ct-clips'),music=query('.ct-music');
    const head=query('.ct-head'),guide=query('.ct-guide'),tip=query('.ct-tip'),modal=query('dialog');
    const now=query('.ct-clock strong'),duration=query('.ct-clock span');
    const life=new AbortController(),signal=life.signal;
    let drag=null,follow=0,paint=0,zoom=1,width=1,position=-1,selected=null,editing=null;


    function draw(){
      if(drag)return;
      guide.hidden=tip.hidden=true;
      const {clips,length}=timeline;
      const focused=document.activeElement?.closest?.('.ct-clip,.ct-pin');
      const itemID=focused?.dataset.item,pin=focused?.dataset.pin;
      const all=ordered(),track=comboMusicBounds();
      const o=opts();
      duration.textContent=' / '+tc(length);
      ruler.setAttribute('aria-valuemax',frame(length));
      btn('undo').disabled=!comboCanUndo();
      btn('redo').disabled=!comboCanRedo();
      for(const key of ['marker','split','duplicate','delete'])btn(key).disabled=!length;
      btn('list').disabled=!all.length;
      btn('prev').disabled=btn('next').disabled=!all.some(m=>m.time<=length);
      marks.innerHTML=all.filter(m=>m.time<=length).map(m=>`
        <button class="ct-pin ${m.time>length*.85?'ct-tail':''}" type="button" data-pin="${m.i}" style="left:${pct(m.time)};--pin:${hue(m)}" title="${esc(m.label)} · ${tc(m.time)} · Click to jump, drag to move, M to edit">${esc(m.label)}</button>`).join('')
        ||(length?'<span class="ct-hint">Click to place a marker or press M</span>':'');
      cuts.innerHTML=clips.map(({item,start,end},i)=>{
        const name=item.clipName||item.name;
        const muted=item.comboClipMute||item.comboClipGain===0||o.comboGameMute||o.comboGameGain===0;
        const meta=[tc(end-start),item.speed!==1?`${item.speed}×`:'',comboFXActive(item)?'FX':'',muted?'Muted':''].filter(Boolean).join(' · ');
        const keys=(item.comboFX?.keys||[]).filter(k=>k.frame/60>=item.from&&k.frame/60<item.to);
        return `<button type="button" class="ct-clip" data-index="${i}" data-item="${esc(item.id)}" style="left:${pct(start)};width:${pct(end-start)}" title="${esc(name)} · ${esc(meta)} · Drag to reorder, drag edges to trim">
          <span class="ct-copy"><span><em>${pad(i+1)}</em>${esc(name)}</span><small>${esc(meta)}</small></span>
          ${keys.map(k=>`<i class="ct-key" style="left:${100*(k.frame/60-item.from)/(item.to-item.from)}%"></i>`).join('')}
          <i data-edge="from" title="Drag to adjust in point"></i><i data-edge="to" title="Drag to adjust out point"></i>
        </button>`}).join('')||'<span class="ct-hint">Add clips to start your sequence</span>';
      music.classList.toggle('ct-loaded',!!track);
      music.firstElementChild.textContent=track?(track.mute||!track.gain?'Muted · ':'')+track.name:'Add music to see the waveform';
      music.title=track?`${track.name} · Drag to move music, click to seek`:'';
      host.classList.toggle('ct-empty',!length);
      layout();
      tick(project.position,true);
      if(itemID||pin!=null)Array.from(host.querySelectorAll('.ct-clip,.ct-pin')).find(el=>itemID?el.dataset.item===itemID:el.dataset.pin===pin)?.focus({preventScroll:true});
    }

    // Paint only the visible area, even at one-frame zoom on a long project.
    const maxZoom=()=>Math.max(1,Math.min(8000000,timeline.length*60*16)/Math.max(1,scroll.clientWidth));
    const xFor=t=>t*width/(timeline.length||1);
    function layout(factor=zoom,anchor=position){
      const viewport=scroll.clientWidth;
      if(!viewport)return;
      let x=xFor(anchor)-scroll.scrollLeft;
      if(x<0||x>viewport)x=viewport/2;
      zoom=clamp(factor,1,maxZoom());
      width=Math.round(viewport*zoom);
      roll.style.width=width+'px';
      grid.style.width=viewport+'px';
      if(factor!==1)scroll.scrollLeft=xFor(anchor)-x;
      btn('minus').disabled=btn('fit').disabled=zoom===1;
      btn('plus').disabled=zoom>=maxZoom();
      btn('fit').querySelector('span').textContent=zoom===1?'Fit':`${Number(zoom.toFixed(1))}×`;
      requestGrid();
    }
    function requestGrid(){if(!paint)paint=requestAnimationFrame(drawGrid)}
    function drawGrid(){
      paint=0;
      const w=scroll.clientWidth,h=grid.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
      if(!w||!h)return;
      if(grid.width!==Math.round(w*dpr)||grid.height!==Math.round(h*dpr)){
        grid.width=Math.round(w*dpr); grid.height=Math.round(h*dpr);
      }
      const g=grid.getContext('2d');
      g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
      if(!timeline.length)return;
      const u=width/timeline.length,left=scroll.scrollLeft,top=music.offsetTop;
      const row=ruler.clientHeight;
      const major=[6,10,15,30,60,120,300,600,900,1800,3600,7200,18000,36000,72000].find(n=>n*u/60>=83)||216000;
      const minor=major/(major===6?6:5);
      g.font='10.5px "DM Mono",monospace';
      for(let f=Math.floor(left*60/u/minor)*minor;f<=(w+left)*60/u;f+=minor){
        const x=Math.round(f*u/60-left);
        g.fillStyle=f%major?'#394151':'#6b768b';
        g.fillRect(x,row-(f%major?5:10),1,10);
        if(f%major===0){
          g.fillStyle='#b9c4d5';
          g.fillText(major>=60?tc(f/60).slice(0,-3):tc(f/60),x+5,row-9);
          g.fillStyle='#adb9cf12';g.fillRect(x,row,1,h-row);
        }
      }
      const track=comboMusicBounds();
      if(track){
        const delta=drag?.kind==='music'&&drag.moved?drag.time-track.offset:0;
        const base=track.offset+delta,stop=Math.min(timeline.length,track.loop?Infinity:base+track.length);
        const x0=Math.max(0,Math.floor(base*u-left)),x1=Math.min(w,Math.ceil(stop*u-left));
        if(x1>x0){
          const muted=track.mute||!track.gain;
          g.fillStyle=muted?'#202633':'#13343f';g.fillRect(x0,top+2,x1-x0,h-top-5);
          g.fillStyle=muted?'#8a96a9':'#69dfef';
          const samples=clamp(Math.ceil(120/u),1,12);
          for(let x=x0;x<x1;x+=2){
            const t=(left+x)/u;
            let peak=0;
            for(let j=0;j<samples;j++)peak=Math.max(peak,comboMusicPeak(t-delta+j*2/u/samples,track));
            const fade=Math.min(1,track.fadeIn?(t-base)/track.fadeIn:1,track.fadeOut?(stop-t)/track.fadeOut:1);
            const size=Math.max(1,peak*fade*(h-top-8));
            g.fillRect(x,(h+top-size)/2,1.5,size);
          }
        }
      }
      g.fillStyle='#9faec9';
      for(const clip of timeline.clips){
        const x=Math.round(clip.start*u-left);
        if(x>0&&x<w)g.fillRect(x,row-4,2,5);
      }
    }

    function tick(t,reveal=false){
      const next=clamp(t,0,timeline.length);
      if(reveal||next!==position){
        position=next;
        now.textContent=tc(next);
        head.style.left=pct(next);
        ruler.setAttribute('aria-valuenow',frame(next));
        ruler.setAttribute('aria-valuetext',tc(next));
        if(zoom>1&&!drag){
          const x=xFor(next),w=scroll.clientWidth;
          if(x<scroll.scrollLeft||x>=scroll.scrollLeft+w)scroll.scrollLeft=x-w*.1;
        }
      }
      if(selected!==project.selected||reveal){
        selected=project.selected;
        const i=timeline.clips.findIndex(c=>c.item.id===selected);
        Array.from(cuts.children).forEach((c,n)=>c.setAttribute('aria-pressed',n===i?'true':'false'));
        btn('earlier').disabled=i<=0;
        btn('later').disabled=i<0||i>=timeline.clips.length-1;
      }
    }


    function openDialog(title,content){
      modal.innerHTML=`<div class="ct-dialog-head"><h3>${title}</h3>${button('close','Close')}</div>${content}`;
      if(!modal.open)modal.showModal();
    }
    function markerList(){
      openDialog('Timeline markers',`<div class="ct-mark-list">${ordered().map(m=>`
        <div style="--pin:${hue(m)}">
          <button type="button" data-jump="${m.i}" ${m.time>timeline.length?'disabled title="Beyond the end of the sequence"':''}>
            <span>${tc(m.time)}</span>${esc(m.label)}</button>
          <button type="button" data-edit="${m.i}" aria-label="Edit ${esc(m.label)}">${svg('edit')}Edit</button>
        </div>`).join('')}</div>`);
    }
    function editMarker(time,index){
      const m=markers()[index],color=m?hue(m):colors[markers().length%colors.length];
      editing={time,index};
      openDialog(m?'Edit marker':'Add marker',`
        <form>
          <label>Name<input type="text" maxlength="64" autocomplete="off" value="${esc(m?.label||'')}" placeholder="Marker ${markers().length+1}" autofocus></label>
          <div class="ct-fields">
            <label>Frame<input type="number" min="0" max="${frame(timeline.length)}" step="1" required value="${frame(time)}"></label>
            <output>${tc(time)}</output>
            <label>Color<input type="color" value="${color}"></label>
          </div>
          <div class="ct-actions">
            ${m?'<button type="button" data-ct="remove">Delete</button>':''}
            <button type="button" data-ct="close">Cancel</button>
            <button type="submit" class="ct-save">Save marker</button>
          </div>
        </form>`);
      const field=modal.querySelector('[type=text]');
      field.focus();field.select();
    }
    function marker(direction){
      if(!timeline.length||modal.open||drag||comboLocked())return;
      if(!direction&&active)return comboCommand('tap',{time:snap(project.position)});
      const all=ordered().filter(m=>m.time<=timeline.length);
      const time=snap(position);
      if(!direction){
        comboCommand('seek',{time});
        return editMarker(time,all.find(m=>frame(m.time)===frame(time))?.i);
      }
      if(direction<0)all.reverse();
      const next=all.find(m=>(frame(m.time)-frame(time))*direction>0)||all[0];
      if(next)comboCommand('seek',{time:next.time});
    }
    modal.addEventListener('input',e=>{
      e.stopPropagation();
      if(e.target.type==='number')modal.querySelector('output').textContent=tc(Number(e.target.value)/60);
    },{signal});
    modal.addEventListener('change',e=>e.stopPropagation(),{signal});
    modal.addEventListener('keydown',e=>e.stopPropagation(),{signal});
    modal.addEventListener('submit',e=>{
      e.preventDefault();
      const time=snap(Number(modal.querySelector('[type=number]').value)/60);
      const label=modal.querySelector('[type=text]').value.trim()||`Marker ${markers().length+1}`;
      const color=modal.querySelector('[type=color]').value;
      modal.close();
      comboCommand('marker',{index:editing.index,time,label,color});
    },{signal});

    function action(e){
      const b=e.target.closest('button');
      if(!b||b.disabled||drag)return;
      const {ct:key,index,pin,jump,edit}=b.dataset;
      if(index!=null)return comboCommand('select',{id:timeline.clips[index].item.id});
      if(pin!=null)return comboCommand('seek',{time:markers()[pin].time});
      if(jump!=null){modal.close();return comboCommand('seek',{time:markers()[jump].time})}
      if(edit!=null)return editMarker(markers()[edit].time,Number(edit));
      switch(key){
        case 'close':return modal.close();
        case 'remove':modal.close();return comboCommand('removeMarker',{index:editing.index});
        case 'list':return markerList();
        case 'prev':case 'marker':case 'next':return marker(key==='prev'?-1:key==='next'?1:0);
        case 'earlier':case 'later':{
          const i=timeline.clips.findIndex(c=>c.item.id===selected);
          return comboCommand('move',{id:selected,index:i+(key==='earlier'?-1:1)});
        }
        case 'minus':case 'fit':case 'plus':return layout(key==='fit'?1:zoom*(key==='plus'?2:.5));
        case 'undo':case 'redo':case 'split':case 'duplicate':case 'delete':return comboCommand(key);
      }
    }
    ruler.addEventListener('keydown',e=>{
      if(drag)return;
      const step=e.shiftKey?60:1;
      const target={Home:0,End:timeline.length,ArrowRight:position+step/60,ArrowLeft:position-step/60,
        ArrowUp:position+step/60,ArrowDown:position-step/60,PageUp:position+1,PageDown:position-1}[e.key];
      if(target==null)return;
      e.preventDefault();e.stopPropagation();
      comboCommand('seek',{time:snap(target)});
    },{signal});

    const atX=x=>(x-roll.getBoundingClientRect().left)*timeline.length/width;
    function hint(t,text){
      const x=scroll.offsetLeft+xFor(t)-scroll.scrollLeft;
      tip.hidden=false;
      tip.textContent=text;
      tip.style.left=clamp(x,tip.offsetWidth/2+4,host.clientWidth-tip.offsetWidth/2-4)+'px';
      guide.hidden=false;
      guide.style.left=pct(t);
    }
    function down(e){
      if(!timeline.length||drag||e.button!==0||!e.isPrimary||comboLocked())return;
      if(active)stop();
      e.preventDefault();
      const clip=e.target.closest('.ct-clip'),pin=e.target.closest('.ct-pin');
      const n=clip?Number(clip.dataset.index):pin?Number(pin.dataset.pin):null;
      const edge=e.target.closest('[data-edge]')?.dataset.edge;
      const kind=pin?'pin':clip?(edge||'move'):e.target.closest('.ct-marks')?'mark':
        e.target.closest('.ct-loaded')?'music':'seek';
      const target=clip||pin||ruler;
      target.focus({preventScroll:true});
      // Capture on the roll. Its children can be re-created as the selected clip changes.
      roll.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,kind,n,clip,pin,x:e.clientX,origin:e.clientX,start:atX(e.clientX),moved:false};
      if(kind==='seek')updateDrag();
    }
    function updateDrag(){
      const d=drag,raw=atX(d.x),delta=raw-d.start;
      if(d.kind==='seek'||d.kind==='mark'){
        const time=snap(raw);
        if(d.time!==time){
          d.time=time;
          comboCommand('seek',{time});
          hint(time,tc(time));
        }
        return;
      }
      if(!d.moved)return;
      if(d.kind==='pin'||d.kind==='music'){
        const origin=d.pin?markers()[d.n].time:comboMusicBounds().offset;
        d.time=snap(origin+delta);
        if(d.pin){
          d.pin.classList.toggle('ct-tail',d.time>timeline.length*.85);
          d.pin.style.left=pct(d.time);
        }
        else requestGrid();
        hint(d.time,`${d.pin?'Marker':'Music'} · ${tc(d.time)}`);
        return;
      }
      const clips=timeline.clips,c=clips[d.n],item=c.item;
      if(d.kind==='move'){
        let slot=clips.findIndex(a=>raw<(a.start+a.end)/2);
        if(slot<0)slot=clips.length;
        d.destination=slot-(slot>d.n?1:0);
        d.clip.classList.add('ct-moving');
        hint(clips[slot]?.start??timeline.length,`Move to ${d.destination+1}`);
      }else{
        const first=d.kind==='from';
        d.from=first?clamp(frame(item.from+delta*item.speed)/60,0,item.to-1/60):item.from;
        d.to=first?item.to:clamp(frame(item.to+delta*item.speed)/60,item.from+1/60,item.duration);
        const span=(d.to-d.from)/item.speed;
        const start=first?c.end-span:c.start,edge=first?start:start+span;
        d.clip.classList.add('ct-trimming');
        d.clip.style.left=pct(start);
        d.clip.style.width=pct(span);
        hint(clamp(edge,0,timeline.length),`${first?'In':'Out'} · ${tc(first?d.from:d.to)} · ${frame(span)}f`);
      }
    }
    function autoScroll(){
      follow=0;
      if(!drag?.moved||zoom===1)return;
      const box=scroll.getBoundingClientRect(),x=drag.x,old=scroll.scrollLeft;
      const v=Math.min(0,x-box.left-14)+Math.max(0,x-box.right+14);
      scroll.scrollLeft+=clamp(v,-18,18);
      if(scroll.scrollLeft!==old){updateDrag();follow=requestAnimationFrame(autoScroll)}
    }
    function move(e){
      if(!drag){
        if(timeline.length&&e.target===ruler){const time=snap(atX(e.clientX));hint(time,tc(time))}
        else guide.hidden=tip.hidden=true;
        return;
      }
      if(e.pointerId!==drag.id)return;
      drag.x=e.clientX;
      if(Math.abs(drag.x-drag.origin)>3)drag.moved=true;
      updateDrag();
      if(!follow)follow=requestAnimationFrame(autoScroll);
    }
    function finish(e,cancel=false){
      if(!drag||e.pointerId!==drag.id)return;
      if(!cancel)move(e);
      cancelAnimationFrame(follow);follow=0;
      guide.hidden=tip.hidden=true;
      const d=drag;
      drag=null;
      if(roll.hasPointerCapture(d.id))roll.releasePointerCapture(d.id);
      if(cancel||comboLocked())return draw();
      if(d.kind==='seek'||d.kind==='mark'){
        if(d.kind==='mark'&&!d.moved)marker(0);
        return;
      }
      if(d.kind==='music'){
        if(d.moved){requestGrid();return comboCommand('offset',{time:d.time})}
        return comboCommand('seek',{time:snap(d.start)});
      }
      if(d.pin){
        if(!d.moved)return comboCommand('seek',{time:markers()[d.n].time});
        return comboCommand('marker',{...markers()[d.n],index:d.n,time:d.time});
      }
      const id=timeline.clips[d.n].item.id;
      d.clip.classList.remove('ct-moving','ct-trimming');
      if(!d.moved||d.destination===d.n)return comboCommand('select',{id});
      if(d.kind==='move')return comboCommand('move',{id,index:d.destination});
      comboCommand('trim',{id,from:d.from,to:d.to});
    }
    host.addEventListener('click',action,{signal});
    roll.addEventListener('pointerdown',down,{signal});
    roll.addEventListener('pointermove',move,{signal});
    roll.addEventListener('pointerup',e=>finish(e),{signal});
    roll.addEventListener('pointercancel',e=>finish(e,true),{signal});
    roll.addEventListener('lostpointercapture',e=>finish(e,true),{signal});
    roll.addEventListener('pointerleave',()=>{if(!drag)guide.hidden=tip.hidden=true},{signal});
    host.addEventListener('keydown',e=>{
      if(!drag)return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape')finish({pointerId:drag.id},true);
    },{signal});
    scroll.addEventListener('wheel',e=>{
      if(!e.ctrlKey||!timeline.length)return;
      e.preventDefault();
      if(!drag)layout(zoom*(e.deltaY<0?1.5:1/1.5),atX(e.clientX));
    },{passive:false,signal});
    scroll.addEventListener('scroll',requestGrid,{passive:true,signal});
    const observer=new ResizeObserver(()=>layout());
    observer.observe(scroll);
    function close(){
      if(modal.open)modal.close();
      life.abort();observer.disconnect();
      cancelAnimationFrame(follow);cancelAnimationFrame(paint);
      host.replaceChildren();
    }
    return {host,draw,tick,marker,close};

  }
