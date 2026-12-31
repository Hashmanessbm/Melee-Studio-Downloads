  // The song is only decoded for playback and a peak display. Source times
  // and timeline times are always seconds, including when a clip is retimed.
  async function comboDecodeSong(file){
    const buffer=await createAudio().decodeAudioData(await file.arrayBuffer());
    if(buffer.duration<.15)throw Error('Choose a longer soundtrack.');
    const width=Math.max(1,Math.round(buffer.sampleRate/100));
    const wave=new Float32Array(Math.ceil(buffer.length/width));
    let max=0;
    for(let channel=0;channel<buffer.numberOfChannels;channel++){
      const samples=buffer.getChannelData(channel);
      for(let i=0;i<wave.length;i++){
        const end=Math.min(samples.length,(i+1)*width);
        let peak=wave[i];
        for(let j=i*width;j<end;j++)peak=Math.max(peak,Math.abs(samples[j]));
        wave[i]=peak;max=Math.max(max,peak);
        if(i%6000===5999)await next();
      }
    }
    if(max)for(let i=0;i<wave.length;i++)wave[i]/=max;
    return {name:file.name,file,buffer,wave,start:0};
  }
  function comboSetSong(track){
    project.track=track;
    Object.assign(opts(),{comboMusicStart:0,comboMusicEnd:track?.buffer.duration||0,
      comboMusicOffset:0,comboMusicLoop:false,comboMusicFadeIn:0,comboMusicFadeOut:0,comboMusicMute:false});
  }
  function comboLevel(kind,item=opts()){
    const prefix='combo'+kind;
    return {gain:clamp(item[prefix+'Gain']??(kind==='Music'?.55:1),0,2),mute:!!item[prefix+'Mute']};
  }
  function comboFades(span,inTime,outTime){
    const a=clamp(inTime,0,span),b=clamp(outTime,0,span);
    const scale=a+b>span?span/(a+b):1;
    return {fadeIn:a*scale,fadeOut:b*scale};
  }
  function comboMusicBounds(total=timeline?.length||0){
    if(!project.track)return null;
    const o=opts(),duration=project.track.buffer.duration;
    const start=clamp(o.comboMusicStart,0,duration-.05);
    const end=clamp(o.comboMusicEnd||duration,start+.05,duration);
    const length=end-start,loop=!!o.comboMusicLoop,offset=clamp(o.comboMusicOffset,0,86400);
    const stop=loop?total:Math.min(total,offset+length);
    return {name:project.track.name,start,end,length,offset,duration,loop,stop,
      ...comboLevel('Music'),...comboFades(Math.max(0,stop-offset),o.comboMusicFadeIn,o.comboMusicFadeOut)};
  }
  function comboMusicPeak(t,bounds=comboMusicBounds()){
    if(!bounds||t<bounds.offset||(!bounds.loop&&t>=bounds.offset+bounds.length))return 0;
    const source=bounds.start+(t-bounds.offset)%bounds.length;
    return project.track.wave[Math.floor(source*project.track.buffer.sampleRate/Math.round(project.track.buffer.sampleRate/100))]||0;
  }
  function comboClipSound(clip){
    const item=clip.item;
    return {...comboLevel('Clip',item),...comboFades(clip.end-clip.start,item.comboClipFadeIn,item.comboClipFadeOut)};
  }
  function comboAudioSplit(left,right){
    left.comboClipFadeOut=0;
    right.comboClipFadeIn=0;
  }
  // Both the live player and the offline MP4 renderer use the same gain
  // envelopes. Resuming midway through a fade starts at the current level.
  function comboEnvelope(param,base,seek,a,b,{fadeIn,fadeOut,gain,mute}){
    const t=Math.max(seek,a);
    if(t>=b)return;
    const on=a+fadeIn,off=b-fadeOut;
    const level=mute?0:gain;
    const scale=t<on?(t-a)/fadeIn:t>off?(b-t)/fadeOut:1;
    param.setValueAtTime(level*scale,base+(t-seek));
    if(t<on)param.linearRampToValueAtTime(level,base+(on-seek));
    if(fadeOut){
      if(t<off)param.setValueAtTime(level,base+(off-seek));
      param.linearRampToValueAtTime(0,base+(b-seek));
    }
  }
  function comboMaster(){
    const game=comboLevel('Game');
    return game.mute?0:game.gain;
  }
  function comboGameMix(param,sequence,base,seek){
    const master=comboMaster();
    param.cancelScheduledValues(0);
    for(const clip of sequence.clips){
      if(clip.end<=seek)continue;
      const volume=comboClipSound(clip);
      volume.gain*=master;
      comboEnvelope(param,base,seek,clip.start,clip.end,volume);
    }
  }
  function comboPlaySong(context,dest,total,base,seek){
    const b=comboMusicBounds(total);
    if(!b||Math.max(b.offset,seek)>=b.stop)return null;
    const node=context.createBufferSource(),envelope=context.createGain();
    node.buffer=project.track.buffer;
    node.loop=b.loop;
    node.loopStart=b.start;node.loopEnd=b.end;
    dest.gain.cancelScheduledValues(0);
    dest.gain.value=b.mute?0:b.gain;
    comboEnvelope(envelope.gain,base,seek,b.offset,b.stop,{...b,mute:false,gain:1});
    node.connect(envelope);envelope.connect(dest);
    node.start(base+Math.max(0,b.offset-seek),b.start+Math.max(0,seek-b.offset)%b.length);
    node.stop(base+(b.stop-seek));
    node.onended=()=>{node.disconnect();envelope.disconnect()};
    return node;
  }
  function comboNeedsAudio(seq){
    const b=comboMusicBounds(seq.length);
    if(b&&!b.mute&&b.gain&&b.stop>b.offset)return true;
    return !!comboMaster()&&seq.clips.some(comboHasGameSound);
  }
  function comboHasGameSound(clip){
    const {gain,mute}=comboLevel('Clip',clip.item);
    return clip.item.file&&clip.item.giAudio!==null&&!mute&&gain>0;
  }
  // Repeated cuts can share one video in a real-time export. A media element
  // may have only one Web Audio source, regardless of how often it is used.
  const comboSources=new WeakMap();
  function comboConnectVideo(item){
    const v=item.video;
    if(!item.audioNode){
      item.audioNode=comboSources.get(v)||audio.createMediaElementSource(v);
      comboSources.set(v,item.audioNode);
      item.audioNode.connect(bus);
    }
    v.preservesPitch=false;
  }
  function comboAudioSettings(){
    const song=comboMusicBounds(),item=chosen();
    const level=(kind,label,data)=>{
      const {gain,mute}=comboLevel(kind,data);
      const percent=Math.round(100*gain);
      return `<div class="combo-level"><label class="ed-range"><span>${label}</span><output>${percent}%</output>
        <input type="range" aria-label="${label}" data-sound="combo${kind}Gain" min="0" max="200" value="${percent}"></label>
        <label class="ed-check"><input type="checkbox" data-sound="combo${kind}Mute" aria-label="Mute ${label.toLowerCase()}" ${mute?'checked':''}>Mute</label></div>`;
    };
    const number=(k,name,v,max,min=0,step=.001)=>`<label class="ed-field">${name}
      <input data-sound="${k}" type="number" min="${min}" max="${max}" step="${step}" value="${+fixed(v,3)}"></label>`;
    const fades=(kind,data,max)=>'<div class="ed-row">'+['In','Out'].map(dir=>{
      const k='combo'+kind+'Fade'+dir;
      return number(k,'Fade '+dir.toLowerCase()+' · s',data[k],Math.max(.01,max),0,.01);
    }).join('')+'</div>';
    const cmd=(id,label)=>'<button type="button" data-sound-do="'+id+'">'+label+'</button>';
    const music=song?`
      <strong class="ed-filename" title="${esc(song.name)}">${esc(song.name)}</strong>
      <div class="ed-row">${act('song','Replace')}${cmd('full','Full song')}${cmd('remove','Remove')}</div>
      <div class="combo-wave"><canvas width="600" height="80" aria-label="Music source waveform. Set the selection with the song in and out fields."></canvas>
        <p>Drag either edge to trim · ${clock(song.duration)}</p></div>
      <div class="ed-row">${number('comboMusicStart','Song in · s',song.start,song.end-.05)}
        ${number('comboMusicEnd','Song out · s',song.end,song.duration,song.start+.05)}</div>
      <div class="ed-row combo-place">${number('comboMusicOffset','Timeline start · s',song.offset,86400)}
        ${cmd('here','Set to playhead')}</div>
      <label class="ed-check"><input data-sound="comboMusicLoop" type="checkbox" ${song.loop?'checked':''}>Loop selected section</label>
      ${level('Music','Music volume')}${fades('Music',opts(),86400)}
      ${song.offset>=timeline.length&&timeline.length?'<p class="combo-audio-warning">The music starts after the video ends.</p>':''}`
      :`<div class="ed-row">${add('song','Add music')}</div><p>Choose a local MP3, WAV or other audio file. Set the start and end by ear.</p>`;
    const clip=item?.file&&item.giAudio!==null?
      `<strong class="ed-filename">${esc(item.clipName||item.name)}</strong>
      ${level('Clip','Clip volume',item)}${fades('Clip',item,(item.to-item.from)/item.speed)}`
      :'<p>'+(item?'This clip has no recorded game audio.':'Choose a clip to mix its game audio.')+'</p>';
    return '<div class="combo-audio">'+block('Soundtrack',music)+
      block('Game audio',level('Game','All clips'))+
      block('Selected clip',clip)+'</div>';
  }

  function comboAudioBind(){
    const panel=$('.combo-audio');
    if(!panel)return;
    const owner=key=>key.startsWith('comboClip')?chosen():opts();
    const locked=()=>comboLocked()||!panel.isConnected;
    // Gain and mute can be auditioned without interrupting the player.
    const liveLevel=(el,amount)=>{
      const k=el.dataset.sound;
      if(!el.dataset.dragging){comboCheckpoint(false);el.dataset.dragging='1'}
      owner(k)[k]=amount;
      if(active&&audio){
        if(k.startsWith('comboMusic')){
          const b=comboLevel('Music');
          musicBus.gain.setTargetAtTime(b.mute?0:b.gain,audio.currentTime,.005);
        }else comboGameMix(bus.gain,timeline,audio.currentTime,project.position);
      }
    };
    panel.oninput=e=>{
      const el=e.target;
      if(locked()||!el.dataset.sound||el.type!=='range')return;
      el.previousElementSibling.textContent=el.value+'%';
      liveLevel(el,+el.value/100);
    };
    panel.onchange=e=>{
      const el=e.target,k=el.dataset.sound;
      if(locked()||!k)return;
      if(el.type==='range'||k.endsWith('Mute')){
        if(el.type==='checkbox')liveLevel(el,el.checked);
        delete el.dataset.dragging;
        timelineUI();
        return;
      }
      if(el.type==='number'&&el.value===''){el.value=el.defaultValue;return}
      const value=el.type==='checkbox'?el.checked:clamp(+el.value,+el.min,+el.max);
      comboEdit(()=>owner(k)[k]=value);
    };
    panel.onkeydown=e=>{
      if(e.key==='Enter'&&e.target.type==='number'){e.preventDefault();e.target.blur()}
    };
    panel.onclick=e=>{
      const action=e.target.closest('[data-sound-do]')?.dataset.soundDo;
      if(locked()||!action)return;
      comboEdit(()=>{
        const o=opts();
        if(action==='here')o.comboMusicOffset=project.position;
        if(action==='full'){o.comboMusicStart=0;o.comboMusicEnd=project.track.buffer.duration}
        if(action==='remove')comboSetSong(null);
      });
    };
    const canvas=panel.querySelector('canvas');
    if(!canvas)return;
    const context=canvas.getContext('2d'),n=canvas.width/2,h=canvas.height;
    const bars=new Float32Array(n),wave=project.track.wave;
    for(let i=0;i<n;i++){
      for(let j=Math.floor(i*wave.length/n);j<(i+1)*wave.length/n;j++)bars[i]=Math.max(bars[i],wave[j]);
    }
    function paint(){
      const {start,end,duration}=comboMusicBounds();
      const a=start*n/duration,b=end*n/duration;
      context.clearRect(0,0,n*2,h);
      context.fillStyle='#66d9e918';context.fillRect(2*a,0,2*(b-a),h);
      for(let i=0;i<n;i++){
        context.fillStyle=i<a||i>b?'#556070':'#80e2ee';
        const size=Math.max(1,bars[i]*(h-8));
        context.fillRect(2*i,(h-size)/2,1.6,size);
      }
      context.fillStyle='#bcf55c';
      for(const edge of [a,b])context.fillRect(clamp(2*edge-2,0,n*2-4),0,4,h);
    }
    paint();
    let drag=null;
    const time=e=>{
      const rect=canvas.getBoundingClientRect();
      return (e.clientX-rect.left)*project.track.buffer.duration/rect.width;
    };
    function move(e){
      if(locked()||drag?.id!==e.pointerId)return;
      const {start,end,duration}=comboMusicBounds();
      const k=drag.key;
      const t=clamp(time(e),k==='comboMusicStart'?0:start+.05,k==='comboMusicStart'?end-.05:duration);
      opts()[k]=t;
      panel.querySelector('[data-sound="'+k+'"]').value=+fixed(t,3);
      paint();comboRefresh(false);
    }
    canvas.onpointerdown=e=>{
      if(locked()||drag||e.button!==0)return;
      e.preventDefault();
      const {start,end}=comboMusicBounds();
      comboCheckpoint();
      drag={id:e.pointerId,key:time(e)<(start+end)/2?'comboMusicStart':'comboMusicEnd'};
      canvas.setPointerCapture(e.pointerId);
      move(e);
    };
    canvas.onpointermove=move;
    canvas.onlostpointercapture=e=>{
      if(drag?.id!==e.pointerId)return;
      drag=null;
      if(!locked())comboRefresh();
    };
  }
