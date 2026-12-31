  // Keep only the finished stereo mix for a matching second format. A
  // 10-second cut uses about 3.8 MB even when its source lasts many minutes.
  // File identity, trims, speeds, music and effects must all match.
  function mixKey101(cache,frames,seq){
    const id=source=>{
      if(!source)return 0;
      if(!cache.ids.has(source))cache.ids.set(source,++cache.serial);
      return cache.ids.get(source);
    };
    const o=opts(),track=project.track;
    return JSON.stringify([frames,project.game,project.music,o.instant9,o.cinema,o.sfx,
      track&&[id(track.buffer),track.start,musicDuration()],
      seq.clips.map(({item,impact,segments})=>[
        id(item.file),item.giAudio===null?null:id(item.giAudio),impact,
        segments.map(s=>[s.rate,s.a,s.start,s.end])
      ])]);
  }
  // The offline DynamicsCompressorNode delays both channels by 6 ms.
  // Extend just the audio render by one frame to drain the delayed samples,
  // then give ClipMP4 a view of exactly the requested audio, without copying it.
  async function alignedMix101(frames,check,seq,shared){
    const mix=await audioMix(frames+1,check,seq,shared);
    check();
    const {sampleRate,numberOfChannels}=mix;
    const start=Math.round(sampleRate*.006),length=frames*800;
    return {sampleRate,numberOfChannels,length,
      getChannelData:channel=>mix.getChannelData(channel).subarray(start,start+length)};
  }
  async function exportMix101(frames,check,seq,shared){
    const cache=workerJob?.dualMix101;
    // Oversized clips keep the original streaming lifetime.
    const bytes=(frames+1)*800*2*4;
    if(!cache||bytes>cache.limit)return alignedMix101(frames,check,seq,shared);
    const key=mixKey101(cache,frames,seq);
    if(cache.mixes.has(key)){
      check();
      const sound=cache.mixes.get(key);
      if(cache.second)cache.mixes.delete(key);
      return sound;
    }
    const mix=await alignedMix101(frames,check,seq,shared);
    check();
    if(!cache.second&&!workerJob.warning&&!cache.mixes.has(key)&&cache.bytes+bytes<=cache.limit){
      cache.bytes+=bytes;
      cache.mixes.set(key,mix);
    }
    return mix;
  }
  // One queue entry and one set of source media, regardless of the number of formats.
  // Save the editable trim once using its original title. Derivative MP4s get suffixes.
  async function renderFormats9(snap,items,canvas,state){
    const base=snap.options, paired=!!base.dual9, short=Math.min(snap.width,snap.height);
    const separate=snap.separate;
    const formats=paired?['16:9','9:16']:[null];
    state.expected9=formats.length*(separate?snap.list.length:1);
    let total=0;
    const baseTheme=snap.theme;
    const stylePass=async(look,fmt)=>{
      const o=project.opts[mode]={...base,...(look||{})};
      const actual=fmt||o.frameFormat;
      const dim=StudioFormat.size(actual,short);
      o.frameFormat=actual;o.vertical=dim.tall;
      if(paired&&fmt==='9:16'){
        if(base.mobileInputs9==='off')o.hud=false;
        if(base.mobileInputs9==='actions'){
          o.hud=true;o.inputLayout='actions';o.actionSticks=true;
        }
        if(base.mobileArt9&&base.mobileArt9!=='same')o.artLevel=base.mobileArt9;
      }
      currentTheme=o.themeId&&o.themeId!==base.themeId?window.Themes?.get(o.themeId)||baseTheme:baseTheme;
      const artwork=Pixel8.apply(currentTheme,o.artLevel);
      if(artwork?.artOn)await window.Themes.ready(artwork);
      state.check();
      if(canvas.width!==dim.w||canvas.height!==dim.h){canvas.width=dim.w;canvas.height=dim.h}
    };
    const p=Desktop.tuning;
    if(paired&&p&&!p.legacy&&p.profile!=='classic'){
      const limit=(p.freeMB>=2048?32:12)*1024*1024;
      state.dualMix101={limit,bytes:0,mixes:new Map(),ids:new WeakMap(),serial:0,second:false};
    }
    try{
      for(const fmt of formats){
        if(state.dualMix101)state.dualMix101.second=fmt==='9:16';
        const label=fmt==='16:9'?'Computer':fmt==='9:16'?'Mobile':'';
        state.pass9=label?label+' · ':'';
        const named=snap.list.map(({item,title})=>{
          if(!label)return {item,title};
          const base=Array.from(ClipShelf.clean(title)||fileBase()).slice(0,84).join('').trimEnd();
          return {item,title:base+' - '+label};
        });
        const keys=named.map(c=>JSON.stringify(c.item.snapshotLook9||{}));
        if(separate&&new Set(keys).size>1){
          // Each distinct look needs its own canvas setup and theme.
          for(const cut of named){
            await stylePass(cut.item.snapshotLook9,fmt);
            if(!await renderSeparateCut(cut.item,cut.title))throw Error('Could not write the next clip.');
            total++;
          }
        }else{
          await stylePass(separate?named[0].item.snapshotLook9:null,fmt);
          const count=separate?await renderCuts(named):Number(!!await fixedRender(items,named[0].title,false));
          if(count!==(separate?named.length:1))throw Error(count+' MP4s saved. Check the export folder.');
          total+=count;
        }
      }
    }finally{
      state.dualMix101?.mixes.clear();
      state.dualMix101=null;
    }
    return total;
  }
