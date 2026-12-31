  const overlayPositions=[
    ['bottom-right','Bottom right'],['bottom','Bottom center'],['bottom-left','Bottom left'],
    ['top-right','Top right'],['top','Top center'],['top-left','Top left']
  ];
  function overlayPrefs(data={}){
    return {
      overlayInputs:data.overlayInputs===true,
      overlayPosition:overlayPositions.some(([k])=>k===data.overlayPosition)?data.overlayPosition:'bottom-right',
      overlayScale:clamp(Math.round(data.overlayScale??100),60,160),
      overlayOpacity:clamp(Math.round(data.overlayOpacity??100),0,100),
      overlayOriginal:data.overlayOriginal!==false
    };
  }
  function sourceDimensions(video){
    const w=video?.videoWidth,h=video?.videoHeight;
    if(!(w>=2&&h>=2)||w%2||h%2||Math.max(w,h)>4096||w*h>3840*2160)return null;
    return {w,h,tall:h>w};
  }
  function overlayDimensions(o,item){
    if(mode!=='ghost'||!o.overlayInputs||!o.overlayOriginal||o.dual9)return null;
    // A queued batch can choose a canvas before opening its first player.
    return item?.video?sourceDimensions(item.video):item?.exportDimensions||null;
  }
  function overlayPanel(item){
    const o=opts();
    if(mode!=='ghost')return '';
    const toggle=optCheck('Overlay inputs on gameplay','overlayInputs');
    if(!o.overlayInputs)return toggle;
    const dims=sourceDimensions(item?.video);
    const note=o.dual9?'Dual export uses the computer and mobile sizes.':
      !item?.video?'Original size applies when you load a video or Dolphin gameplay.':
      !dims?'This recording needs a standard output size to encode at 60 fps.':
      o.overlayOriginal?'Keeping the full '+dims.w+' × '+dims.h+' picture.':'Using the selected output size.';
    return toggle+'<div class="gi-overlay-options">'+
      optSelect('Position','overlayPosition',overlayPositions)+
      optRange('Size · %','overlayScale',60,160,1)+
      optRange('Background opacity · %','overlayOpacity',0,100,1)+
      (!o.dual9&&(!item?.video||dims)?optCheck('Keep original video size','overlayOriginal'):'')+
      '<p>'+note+'</p></div>';
  }
  function sourceChoices(format,size,o,dims){
    if(mode!=='ghost')return;
    for(const menu of [format,size])menu.querySelector('[value="source"]')?.remove();
    if(!o.overlayInputs||o.dual9)return;
    const d=sourceDimensions(chosen()?.video);
    if(!d)return;
    format.add(new Option('Original video','source'),dims?0:null);
    size.add(new Option(d.w+' × '+d.h+' · Source','source'),dims?0:null);
    if(dims){format.value='source';size.value='source'}
  }
