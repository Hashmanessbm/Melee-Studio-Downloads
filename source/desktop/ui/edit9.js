  function editTools9(){
    const o=opts();
    const tools=(o.dual9?optSelect('Mobile inputs','mobileInputs9',[['same','Same as preview'],['actions','Buttons + sticks'],['off','Hide inputs']])+
      optSelect('Mobile art','mobileArt9',[['same','Same as preview'],...Object.entries(Pixel8.labels)]):'')+
      optCheck('Replay the finish at ½ speed','instant9')+
      (o.instant9?optSelect('Replay span','replay9',[['0.8','0.8 s'],['1.2','1.2 s'],['2','2 s']])+
        (gi&&chosen()?'<div class="ed-row">'+act('mark','Set finish here')+(chosen().mark!=null?act('unmark','Clear'):'')+'</div>':'')+
        '<p>MP4 only · Plays the main cut at the selected speed, then repeats the last hit or marked finish. Overrides beat sync and Cinema timing. Cuts without a hit or marker play once.</p>':'');
    return (mode==='montage'?transition9():'')+
      (['rhythm','montage'].includes(mode)?beatTools9():'')+
      block('Export options',tools+phoneTools9());
  }
  function replayLabel9(c){
    const scale=Math.min(c.canvas.width,c.canvas.height)/1080;
    c.save();c.scale(scale,scale);
    c.fillStyle='#0b0f1de6';c.fillRect(24,24,238,54);
    c.fillStyle='#c8f58e';c.fillRect(24,24,5,54);
    c.font='bold 25px Arial';c.textAlign='left';c.textBaseline='middle';
    c.fillText('REPLAY   ·   0.5×',45,52);c.restore();
  }

  // Preview the previous output frame even when the user seeks into a dissolve.
  // A chain of very short cuts can still have an unfinished fade behind that frame.
  let cachedFade9=null;
  async function previousFrame9(t,clip,seq,token){
    if(!clip||opts().transition!=='fade'||clip.start<=0||t-clip.start>=.25)return;
    if(cachedFade9?.seq===seq&&cachedFade9.clip===clip)return cachedFade9.canvas;
    const canvas=document.createElement('canvas');
    canvas.width=ctx.canvas.width;canvas.height=ctx.canvas.height;
    const painter=canvas.getContext('2d',{alpha:false});
    let next=clip;
    const points=[];
    while(next.start>0){
      const at9=Math.max(0,(Math.ceil(next.start*60-1e-7)-1)/60);
      const sample=at(seq,at9);
      if(!sample||sample.seg.clip===next)break;
      points.push({sample,at9});
      next=sample.seg.clip;
      if(at9-next.start>=.25)break;
    }
    let last=null;
    while(points.length){
      const {sample,at9}=points.pop(),v=sample.seg.clip.item.video;
      await seekVideo(v,sample.source+.0004);
      if(token!==seekToken||seq!==timeline||!root)return;
      draw(at9,{...sample,ghostFrame:true},last,undefined,seq,painter);
      if(points.length){
        last||=document.createElement('canvas');
        last.width=canvas.width;last.height=canvas.height;
        last.getContext('2d').drawImage(canvas,0,0);
      }
    }
    cachedFade9={seq,clip,canvas};
    return canvas;
  }
  function phoneTools9(){
    return (opts().dual9||opts().vertical)?
      optCheck('Allow space for mobile controls','safe9')+
      (opts().vertical?optCheck('Preview phone guides','guides9'):'')+
      '<p>Guides show approximate caption and button areas on vertical video. They are hidden in exports.</p>':'';
  }
  function hitTools9(){
    const item=chosen();
    const hits=item?clipHits(item):[];
    if(!hits.length)return block('Step through hits','<p>Link a replay and trim to a punish to see hits, damage and timing.</p>');
    const selected=hits.findLastIndex(h=>h.time<=currentSource(item)+.0001);
    return block('Step through hits','<div class="ed-hits9">'+hits.map((h,i)=>
      '<button type="button" data-ed="hit9" data-event9="'+i+'" aria-pressed="'+(selected===i)+'">'+
      '<span>'+esc(h.move)+' · +'+Number(h.damage||0).toFixed(1)+'%</span><b>F'+h.frame+(i?' · +'+(h.frame-hits[i-1].frame)+'f':'')+'</b></button>').join('')+
      '</div><p>Select a hit to see its frame and inputs. Gaps count frames since the previous damage event.</p>');
  }
  function beatTools9(){
    const item=chosen(),clip=item&&timeline.clips[index(item)];
    const ok=!!project.track&&clip?.mark!=null;
    return block('Land on a beat','<div class="ed-row">'+act('beat9','Align impact at 1×',ok?'':'disabled')+
      (item?.beatUndo9?act('beatundo9','Undo'):'')+
      '</div><p>Add music and set an impact, or use the last replay hit. This adjusts the lead-in to the nearest available beat and disables speed effects.</p>');
  }
  function alignBeat9(item,restore){
    const o=opts();
    if(restore){
      const back=item.beatUndo9;
      if(back)editAt(item,currentSource(item),()=>{
        item.from=back.from;item.speed=back.speed;item.beatUndo9=null;
        o.snap=back.snap;o.cinema=back.cinema;
      });
      return;
    }
    if(!project.track)return;
    const prior={from:item.from,speed:item.speed,snap:o.snap,cinema:o.cinema};
    const clean=compose(project.items,{...o,cinema:false,snap:'off'},project.track);
    const {mark,start}=clean.clips[index(item)];
    if(mark==null)return;
    const beat=clean.beat,phase=clean.offset;
    const first=Math.ceil((start-phase)/beat-1e-7);
    const last=Math.floor((start+mark-phase)/beat+1e-7);
    if(last<first)return api.toast('There is not enough lead-in before this hit. Choose a later hit or change the first beat.');
    const k=clamp(Math.round((start+mark-item.from-phase)/beat),first,last);
    const lead=phase+k*beat-start;
    editAt(item,mark,()=>{
      item.beatUndo9=prior;item.speed=1;o.cinema=false;o.snap='off';
      item.from=clamp(Math.round((mark-lead)*60)/60,0,Math.min(mark,item.to-1/60));
    });
    api.toast('Aligned impact to beat at '+clock(phase+k*beat)+' · 1×');
  }
  function transition9(){
    const list=timeline.clips,i=index(chosen());
    const target=i>0?i:1;
    const clip=list[target];
    return block('Review transition','<div class="ed-row">'+
      act('loop9',clip?'Loop cut '+target+' → '+(target+1):'Loop transition',clip?'':'disabled')+
      act('compare9','Compare cut',clip?'':'disabled')+
      '</div><p>Loop one second on either side of the join. Compare uses a hard cut without changing the export. Press Pause to stop.</p>');
  }
  function reviewTransition9(compare){
    const clip=timeline.clips[Math.max(1,index(chosen()))];
    if(!clip)return;
    const range={from:Math.max(0,clip.start-1),to:Math.min(timeline.length,clip.start+1),compare};
    project.position=range.from;play(false,'',range);
  }
  function reviewState9(review){
    for(const key of ['loop9','compare9']){
      const control=$('[data-ed='+key+']');
      if(control)control.setAttribute('aria-pressed',String(!!review&&(review.compare===(key==='compare9'))));
    }
  }
