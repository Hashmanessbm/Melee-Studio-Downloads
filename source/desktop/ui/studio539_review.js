  // This is the exact snapshot that will go to the encoder. Batch review
  // never asks Dolphin to render, even to check whether an input is ready.
  function reviewCuts(snap){
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.className='ds-dialog timeline539';
      dialog.setAttribute('aria-label','Review batch export');
      const total=(snap.separate?snap.list.length:1)*(snap.options.dual9?2:1);
      dialog.innerHTML='<div class="ds-head"><div class="ds-kicker">EXPORT CHECK</div><h2>Review '+snap.list.length+' clips</h2></div>'+
        '<div class="ds-main"><p>'+total+' MP4'+(total===1?'':'s')+' · '+(snap.separate?'Separate clips':'Combined timeline')+
        ' · No new Dolphin jobs</p><div data-batch-rows></div><p>Source audio depends on the recording. Silent tracks stay silent.</p></div>'+
        '<div class="ds-actions"><button class="btn" data-back>Back to editing</button>'+
        '<button class="btn primary" data-batch-approve>Export '+total+' MP4'+(total===1?'':'s')+'</button></div>';
      const rows=dialog.querySelector('[data-batch-rows]');
      for(const [i,{item:x,title}] of snap.list.entries()){
        const game=gameOf(x),o={...snap.options,...x.snapshotLook9};
        const formats=snap.options.dual9?['16:9','9:16']:[o.frameFormat];
        const format=formats.map(f=>{
          const {w,h}=StudioFormat.size(f,snap.presetHeight);
          return f+' · '+w+' × '+h;
        }).join(' + ');
        const audio=[];
        const mute=mode==='montage'?(x.comboClipMute||x.comboClipGain===0||o.comboGameMute||o.comboGameGain===0):!snap.game;
        if(x.needsVideo&&x.giAudio!==null&&!mute)audio.push('Source audio');
        if(snap.track&&(mode==='montage'?!o.comboMusicMute&&o.comboMusicGain!==0:snap.music))audio.push('Music');
        if(o.cinema&&o.sfx&&!o.instant9)audio.push('Effects');
        const range=cutFrames(x),shift=game?Math.round((x.offset||0)*60)-123:0;
        const port=game?'P'+game.me.port+' '+(game.me.tag||game.me.code||game.me.character):'Video only';
        const source=x.needsVideo?(x.giGenerated||x.dolphinSegment||x.savedClip?.autoKey?'Reuse prepared footage':'Use linked video'):'Replay visualization';
        const card=document.createElement('div');card.className='timeline539-row';
        const name=ClipShelf.clean(x.clipName)||x.name||'Clip '+(i+1);
        card.innerHTML='<b>'+esc((i+1)+'. '+(snap.separate?title:name))+'</b><span>'+
          esc(port)+' · F'+(range.from+shift)+'–'+(range.to+shift)+' · '+((range.to-range.from+1)/60).toFixed(2)+'s source</span>'+
          '<span>'+esc(format)+' · '+(audio.join(' + ')||'Muted')+'</span><small>'+source+'</small>';
        rows.append(card);
      }
      dialog.querySelector('[data-back]').onclick=()=>dialog.close();
      dialog.querySelector('[data-batch-approve]').onclick=()=>dialog.close('export');
      dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='export')};
      document.body.append(dialog);dialog.showModal();
    });
  }
