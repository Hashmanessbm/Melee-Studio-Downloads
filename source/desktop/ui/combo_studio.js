  // A history entry copies edit decisions, not video decoders, audio buffers
  // or raw files. Keep references alive while either stack can restore them.
  const comboPast=[],comboFuture=[];
  let comboTab='cut';
  const comboCanUndo=()=>comboPast.length>0;
  const comboCanRedo=()=>comboFuture.length>0;
  const comboLocked=()=>!root||record||job||battleSession?.request;
  const comboCopy=x=>({...x,comboFX:x.comboFX&&structuredClone(x.comboFX)});
  const comboState=()=>({
    items:project.items.map(comboCopy),settings:structuredClone(opts()),
    track:project.track,selected:project.selected,position:project.position,
    music:project.music,game:project.game,height:project.height,quality:project.quality,
    sequenceName:project.sequenceName||''
  });
  function comboRelease(entries){
    const retained=new Set();
    function visit(item,fn){
      if(item?.video)fn(item);
      if(item?.otherTake)visit(item.otherTake,fn);
    }
    const keep=x=>retained.add(x.video);
    for(const p of [project,...comboPast,...comboFuture])for(const item of p.items)visit(item,keep);
    for(const p of entries)for(const item of p.items)visit(item,x=>{
      if(retained.has(x.video))return;
      retained.add(x.video);
      dispose({...x,audioNode:x.audioNode||comboSources.get(x.video),otherTake:null});
    });
  }
  function comboCheckpoint(pause=true){
    if(pause&&active)stop();
    comboPast.push(comboState());
    const retired=comboFuture.splice(0);
    if(comboPast.length>60)retired.push(comboPast.shift());
    if(retired.length)comboRelease(retired);
    for(const k of ['undo','redo']){
      const button=$('[data-ct="'+k+'"]');
      if(button)button.disabled=k==='undo'?!comboCanUndo():!comboCanRedo();
    }
  }
  function comboRefresh(inspector=true){
    if(!root)return;
    if(inspector)return refresh();
    rebuild();comboSequence();scrub(project.position);
  }
  function comboEdit(fn,inspector=true){
    if(comboLocked())return;
    comboCheckpoint();fn();comboRefresh(inspector);
  }
  function comboRestore(stack,other){
    if(!stack.length)return;
    stop();other.push(comboState());
    const {settings,...state}=stack.pop();
    Object.assign(project,state);
    project.opts.montage=settings;
    importStatus();
    refresh();
  }
  function comboProjectLoaded(oldItems){
    stop();
    comboRelease([{items:oldItems||[]},...comboPast.splice(0),...comboFuture.splice(0)]);
    comboTab='cut';project.cursor=null;project.only=false;
    importStatus();refresh();
  }
  function comboNew(){
    if((project.items.length||project.track||opts().markers?.length)&&
       !confirm('Start a new project? Unsaved edits will be lost. Saved projects and original files will stay on this PC.'))return;
    const old=project.items;
    stop();
    Object.assign(project,{items:[],track:null,position:0,selected:null,sequenceName:'',game:1,music:.55,
      height:1080,quality:ClipMP4.supportsFixed||!ClipMP4.live?'fixed':'live'});
    project.opts.montage=defaults('montage');
    comboProjects.reset();
    comboProjectLoaded(old);
  }
  function comboCut(item,from,to){
    if(!item||!Number.isFinite(from)||!Number.isFinite(to))return;
    const end=clamp(to,1/60,item.duration),start=clamp(from,0,end-1/60);
    if(item.from===start&&item.to===end)return;
    const source=clamp(currentSource(item),start,Math.max(start,end-1/60));
    comboEdit(()=>{
      item.from=start;item.to=end;project.selected=item.id;
      project.position=timeline.clips[index(item)].start+(source-start)/item.speed;
    });
  }
  function comboCopyCut(item,point){
    const splitting=point!==undefined;
    // The output playhead may fall between source frames on a retimed cut.
    // Preserve the exact source timestamp to keep both halves in sync.
    if(splitting&&(point<item.from+1/60-1e-7||point>item.to-1/60+1e-7))
      return api.toast('Move the playhead inside the clip to split it.');
    return busy(splitting?'Splitting clip…':'Duplicating clip…',async()=>{
      const media=item.video?await loadVideo(item.file):null;
      const copy=comboCopy(item);
      Object.assign(copy,{id:uid(),video:media?.video,url:media?.url,audioNode:null,
        otherTake:null,savedClip:null,fromShelf:false});
      comboCheckpoint();
      if(splitting){
        copy.from=item.to=point;
        comboFXSplit(item,copy);comboAudioSplit(item,copy);
      }
      project.items.splice(index(item)+1,0,copy);
      project.selected=copy.id;
      rebuild();project.position=timeline.clips[index(copy)].start;
    });
  }
  function comboCommand(action,p={}){
    if(comboLocked())return;
    if(action==='new')return comboNew();
    if(action==='undo')return comboRestore(comboPast,comboFuture);
    if(action==='redo')return comboRestore(comboFuture,comboPast);
    if(action==='tap'){
      const list=opts().markers||=[];
      if(list.some(m=>Math.abs(m.time-p.time)<1/120))return;
      comboCheckpoint(false);
      list.push({time:p.time,label:'Marker '+(list.length+1),color:'#ffcb78'});
      comboSequence();
      return;
    }
    if(action==='marker')return comboEdit(()=>{
      const list=opts().markers||=[];
      const mark={time:p.time,label:String(p.label||'').slice(0,64),color:p.color};
      if(Number.isInteger(p.index)&&list[p.index])list[p.index]=mark;
      else list.push(mark);
    });
    if(action==='removeMarker')return comboEdit(()=>opts().markers.splice(p.index,1));
    if(action==='offset')return comboEdit(()=>opts().comboMusicOffset=clamp(p.time,0,86400));
    const item=p.id?byId(p.id):chosen();
    if(action==='seek'){
      const time=p.source!=null&&item?fromSource(timeline.clips[index(item)],p.source):p.time;
      if(Number.isFinite(time))scrub(time,true);
      return;
    }
    if(!item)return;
    if(action==='select')return selectClip(item);
    if(action==='prev'||action==='next')return scrub((Math.round(project.position*60)+(action==='next'?1:-1))/60,true);
    if(action==='split'){
      const point=at(timeline,project.position);
      if(point)return comboCopyCut(point.seg.clip.item,point.source);
      return;
    }
    if(action==='duplicate')return comboCopyCut(item);
    if(action==='delete')return comboEdit(()=>{
      const i=index(item);
      project.items.splice(i,1);
      project.selected=(project.items[i]||project.items.at(-1))?.id||null;
      project.position=timeline.clips[i].start;
      importStatus();
    });
    if(action==='move'&&index(item)!==p.index&&p.index>=0&&p.index<project.items.length)
      return comboEdit(()=>{
        const source=currentSource(item);
        project.items.splice(index(item),1);
        project.items.splice(p.index,0,item);project.selected=item.id;
        rebuild();project.position=fromSource(timeline.clips[p.index],source);
      });
    if(action==='trim')return comboCut(item,p.from??0,p.to??item.duration);
    if(action==='in'||action==='out'){
      const point=at(timeline,project.position);
      if(!point)return;
      const x=point.seg.clip.item,n=Math.round(point.source*60);
      if(action==='in')return comboCut(x,Math.min(n/60,x.to-1/60),x.to);
      return comboCut(x,x.from,Math.max((n+1)/60,x.from+1/60));
    }
  }
  function comboKeys(e){
    if(e.defaultPrevented||e.isComposing||e.altKey||!root?.isConnected||comboLocked()||
       document.querySelector('dialog[open]')||document.body.classList.contains('open')||
       e.target.closest?.('textarea,select,[contenteditable],dialog,summary,[role="textbox"]'))return;
    const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
    if(e.target.closest?.('input')&&!(mod&&key==='s'))return;
    const shortcut=mod?({z:e.shiftKey?'redo':'undo',y:'redo',d:'duplicate',s:'save'}):
      ({' ':'play',arrowleft:'prev',arrowright:'next',i:'in',o:'out',s:'split',m:'marker',
        '[':'back',']':'forward',delete:'delete',home:'home',end:'end'});
    const action=shortcut[key];
    if(!action||key===' '&&e.target.closest?.('button,a'))return;
    const step=action==='prev'||action==='next';
    e.preventDefault();
    if(e.repeat&&!step)return;
    if(action==='play')return $('[data-ed=play]').click();
    if(action==='save')return comboProjects.save();
    if(action==='marker')return comboMarker();
    if(action==='back'||action==='forward')return comboMarker(action==='back'?-1:1);
    if(action==='home'||action==='end')return scrub(action==='home'?0:timeline.length,true);
    if(step&&e.shiftKey)return scrub(project.position+(action==='next'?1:-1),true);
    comboCommand(action);
  }
  const comboTabs={cut:'Cut',fx:'Picture',audio:'Audio',inputs:'Inputs'};
  function comboCuts(){
    const item=chosen();
    if(!item)return block('Build a sequence',
      '<p>Drop recordings here, or bring in saved cuts. Select a clip to set its first and last frames.</p>'+
      '<div class="ed-row"><button type="button" data-shelf>Open Shared clips</button></div>'+
      '<p>Add a song in Audio. Press M while listening to leave a marker. Use Picture for titles, color and camera moves.</p>');
    const i=index(item),f=cutFrames(item),max=Math.max(0,Math.round(item.duration*60)-1);
    const frame=(k,title,n)=>'<label class="ed-field">'+title+'<input type="number" data-cc-frame="'+k+'" min="0" max="'+max+'" step="1" value="'+n+'"></label>';
    return block('Clip '+(i+1)+' of '+project.items.length,
      '<strong class="ed-filename" title="'+esc(item.name)+'">'+esc(item.name)+'</strong>'+
      '<label class="ed-field" hidden>Cut name<input data-cut-name maxlength="96" placeholder="Optional"></label>'+
      '<div class="ed-row">'+frame('start','First frame',f.from)+frame('end','Last frame',f.to)+'</div>'+
      '<div class="ed-row">'+act('in','Set in · I')+act('out','Set out · O')+act('trim','Reset trim')+'</div>'+
      '<label class="ed-line">Speed<select data-speed>'+selection(item.speed,[1,.25,.5,.75,1.25,1.5,2].map(n=>[n,n+'×']))+'</select></label>'+
      '<p class="combo-source">'+(f.to-f.from+1)+' source frames · '+fixed((item.to-item.from)/item.speed,3)+' s on timeline</p>'+
      '<div class="ed-row"><button type="button" data-cc-review>Loop this clip</button>'+
        (project.items.length<2?'':act('loop9','Loop join '+Math.max(1,i)+' → '+(Math.max(1,i)+1),
          'title="Preview one second on each side of the cut"'))+'</div>'+
      act('save-cut','Save cut to Shared clips'))+
      block('Framing',optSelect('Backdrop','backdrop',[['gradient','Gradient'],['solid','Solid'],['blur','Blur']])+
        (opts().vertical?optCheck('Preview safe areas','guides9'):''));
  }
  function comboInspector(){
    const side=$('.ed-side'),same=side.dataset.panel===comboTab,y=same?side.scrollTop:0;
    side.dataset.panel=comboTab;
    const panel=comboTab==='fx'?comboFXSettings():comboTab==='audio'?comboAudioSettings():
      comboTab==='inputs'?modeSettings()+itemSettings():comboCuts();
    side.innerHTML='<div class="combo-tabs" role="group" aria-label="Editing controls">'+
      Object.entries(comboTabs).map(([id,name])=>'<button type="button" data-cpanel="'+id+'" aria-pressed="'+(comboTab===id)+'">'+name+'</button>').join('')+
      '</div>'+panel;
    for(const tab of side.querySelectorAll('[data-cpanel]'))tab.onclick=()=>{
      comboTab=tab.dataset.cpanel;comboInspector();
    };
    if(comboTab==='audio')comboAudioBind();
    if(comboTab==='fx')comboFXBind();
    if(comboTab==='cut'){
      const audition=$('[data-cc-review]');
      if(audition)audition.onclick=()=>{
        if(comboLocked())return;
        const clip=timeline.clips[index(chosen())];
        stop();project.position=clip.start;
        play(false,'',{from:clip.start,to:clip.end});
      };
      for(const field of side.querySelectorAll('[data-cc-frame]'))field.onchange=()=>{
        const x=chosen();
        if(!x||field.value===''||comboLocked())return comboInspector();
        const n=Math.round(clamp(+field.value,0,+field.max));
        if(field.dataset.ccFrame==='start')comboCut(x,n/60,x.to);
        else comboCut(x,x.from,Math.max(x.from+1/60,(n+1)/60));
        if(field.isConnected)comboInspector();
      };
    }
    syncNames();side.scrollTop=y;
  }
  function comboSequence(){
    const item=chosen();
    $('.ed-state').textContent=item?(item.video?'Footage':'Replay'):'Preview';
    $('.ed-dur').textContent=clock(timeline.length);
    $('.ed-track').max=timeline.length||1;
    for(const el of root.querySelectorAll('[data-need]'))el.disabled=!item;
    comboTimeline($('.combo-timeline'));
  }
  function comboMount(){
    root.classList.add('combo-editor');
    const bar=$('.ed-bar');
    bar.firstElementChild.insertAdjacentHTML('beforeend','<button type="button" data-shelf>Shared clips</button>');
    bar.before(bar.firstElementChild);
    const top=bar.previousElementSibling;
    top.className='combo-top';
    top.insertAdjacentHTML('beforeend','<div data-combo-projects></div>');
    $('.ed-main').insertAdjacentHTML('afterend','<div class="combo-timeline"></div>'+
      '<details class="combo-help"><summary>Editing shortcuts</summary>'+
      '<p>Space plays or pauses. Arrows step one frame. Hold Shift for a second. Home and End jump to either end.</p>'+
      '<p>I and O set the first and last frames. S splits at the playhead. Ctrl+D duplicates. Delete removes a clip. Ctrl+Z and Ctrl+Y undo and redo.</p>'+
      '<p>Tap M during playback to mark a moment. Pause and press M to name or edit a marker. [ and ] jump between markers. Ctrl+S saves this project on your PC.</p></details>');
    $('.ed-empty strong').textContent='Start with a clip';
    $('.ed-empty span').textContent='Drop videos, music or Slippi replays here.';
    $('.ed-list').remove();
    $('.ed-foot').remove();
    $('.ed-ruler').hidden=true;
    $('.ed-loop').title='Loop the whole sequence during playback';
    $('.ed-loop').lastChild.textContent='Loop all';
    comboProjects.mount();
    document.addEventListener('keydown',comboKeys,{signal:battleSession.life.signal});
    root.addEventListener('focusin',e=>{
      if(e.target.matches('[data-cut-name],[data-clip-name]'))delete e.target.dataset.wrote;
    });
    root.addEventListener('input',e=>{
      if(e.target.matches('[data-cut-name],[data-clip-name]')){
        if(!e.target.dataset.wrote){comboCheckpoint();e.target.dataset.wrote=1}
      }
    },true);
    root.addEventListener('change',e=>{
      if(e.target.matches('[data-cut-name],[data-clip-name]'))comboSequence();
    });
  }
