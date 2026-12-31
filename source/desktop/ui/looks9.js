  // Explicit visual recipe. Never put URLs, file handles or session data
  // into a variant. Keep export-only switches independent of clip playback.
  const lookKeys9=['inputLayout','frameFormat','artLevel','themeId','controllerStyle','padSticks','hud','trail','ghost','anatomy','cinema','zoom','slow','freeze','sfx','rhythm','backdrop','broadcast','event','actionSticks','actionStyle','actionIcons','actionOrder','actionSteps','actionFrames','actionIPM','actionGaps','safe9','actionPrecision','precision9','team9','rival9','scoreA9','scoreB9'];
  function cleanLook9(o){
    const valid={};
    for(const k of lookKeys9){
      const v=o?.[k];
      if(typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'&&v.length<160)valid[k]=v;
    }
    if(!StudioFormat.has(valid.frameFormat))delete valid.frameFormat;
    if(valid.themeId&&!Themes.get(valid.themeId))delete valid.themeId;
    return valid;
  }
  function getSavedLook(row){
    return ClipShelf.useLook()?cleanLook9(row?.look):{};
  }
  function applySavedLook(row){
    const opt=getSavedLook(row);
    Object.assign(opts(),opt);
  }
