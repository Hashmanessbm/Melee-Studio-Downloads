  // Score the player's inputs over the combo itself. Finder's handles and
  // auto-render padding can move without changing the score or its order.
  const ipmHint='IPM measures your inputs per minute during the combo, regardless of how you trim the clip.';
  const usesIPM=f=>!!(f.minIPM||f.maxIPM||f.sort==='ipmHigh'||f.sort==='ipmLow');
  function comboSpeed(h){
    if(h.c.endFrame<=h.c.startFrame)return null;
    const speed=window.SpeedStats?.combo(h.game,h.c);
    return Number.isFinite(speed?.ipm)&&speed.ipm>=0?speed:null;
  }
  function speedLabel(h){
    const speed=comboSpeed(h);
    if(!speed)return '';
    const tip=many(speed.inputs,'input')+' over '+seconds(speed.frames)+' · Frames '+speed.startFrame+'–'+speed.endFrame;
    return '<span title="'+escape(tip)+'">'+speed.ipm.toLocaleString()+' IPM</span> · ';
  }
  // Only older replays need disk access. Read each eligible game once per
  // pass, serially so large libraries do not flood the parser.
  let speedRevision=0;
  async function readIPM(games,api,signal,onProgress){
    let done=0;
    for(const game of games){
      if(signal.aborted)return;
      try{await window.SpeedStats.ensure(game,api,{signal})}
      catch{if(signal.aborted)return} // A missing replay must not stop the rest.
      if(signal.aborted)return;
      done++;
      onProgress?.(done,game);
      if(done%24===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(!signal.aborted)speedRevision++;
  }
