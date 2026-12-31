// Shared scenery controls. Reuse the original Barrel Arcade sprite sheets,
// bundled as ten small, locally decoded tiles. Never paint into the game box.
window.Pixel8=(()=>{
  'use strict';
  const tiles=__ARCADE_TILES__;
  const labels={theme:'Theme default',off:'Off · no art',low:'Subtle · 25%',mid:'Balanced · 60%',full:'Full · 100%'};
  const power={off:0,low:.25,mid:.6,full:1};
  const scenes=Object.fromEntries(tiles.map(t=>[t.id,t.name]));
  const builtins=tiles.map(t=>[t.id,t.name,t.id,t.bg,t.panel,t.a,t.b,'#f7f8ff']);
  const images=new Map();
  for(const tile of tiles){
    const img=new Image();img.src=tile.src;
    images.set(tile.id,img);
  }
  const valid=k=>Object.hasOwn(labels,k)?k:'theme';
  function apply(t,preferred){
    if(!t)return t;
    const level=valid(preferred);
    if(level==='theme')return t;
    if(level==='off')return {...t,artOn:false,artLevel:level};
    if(t.art==='none')return {...t,art:'arc-b2',artOn:true,artLevel:level};
    return {...t,artOn:true,artLevel:level};
  }
  function opacity(t){return t?.artOn&&t.art!=='none'?(power[t.artLevel]??1):0}
  const options=()=>Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
  function tile(c,w,h,t,time){
    const img=images.get(t.art);
    if(!img?.naturalWidth)return;
    // Keep each panorama intact. On very wide strips repeat a mirrored tile
    // rather than stretching the pixels or cropping the scene's focal point.
    const unit=Math.max(h*2.5,Math.min(w,h*2.68));
    const y=(h-unit*.4)/2;
    const first=(w-unit)/2+(t.motion==='drift'?Math.sin(time*.64)*unit*.035:0);
    c.save();c.imageSmoothingEnabled=false;
    for(let i=Math.floor(-first/unit);i<=Math.ceil((w-first)/unit);i++){
      const l=Math.round(first+i*unit),r=Math.round(first+(i+1)*unit);
      c.save();c.translate(i%2?r:l,0);if(i%2)c.scale(-1,1);
      c.drawImage(img,0,y,r-l,unit*.4);c.restore();
    }
    c.restore();
  }
  // The mobile layout uses the Barrel scene above gameplay and the
  // matching pixel terrain below. The gameplay itself stays untouched.
  function frame(c,bar,game,header,footer,t,o,i){
    const a=apply(t,o.artLevel);
    const top=Math.min(bar.y,game.y,header.y);
    if(!images.has(a.art)||!opacity(a)||!o.hud||top<bar.w*.10)return bar;
    const w=bar.w,h=Math.min(top,Math.round(w*.4));
    c.save();
    c.fillStyle=a.bg;c.fillRect(0,0,w,top);
    c.translate(0,top-h);c.beginPath();c.rect(0,0,w,h);c.clip();
    c.globalAlpha=opacity(a);tile(c,w,h,a,(i.time??(i.frame||0)/60)*a.speed);
    c.restore();
    if(bar.y<game.y+game.h)return bar;
    const bottom=footer.h?footer.y:c.canvas.height;
    const spare=bottom-bar.y-bar.h;
    if(spare<.1*w)return bar;
    const tileH=Math.min(bottom-bar.y,w*75/135);
    c.save();
    c.fillStyle=a.bg;c.fillRect(0,bar.y,w,bottom-bar.y);c.imageSmoothingEnabled=false;
    c.globalAlpha=opacity(a);c.drawImage(floorTile(a.art,a.bg),0,bottom-tileH,w,tileH);
    c.restore();
    return {...bar,y:bar.y+Math.round(spare*.32)};
  }
  __TERRAIN__
  function read(id){
    try{return valid(localStorage.getItem('pixel-art8-'+id))}catch{return 'theme'}
  }
  function remember(id,k){
    try{localStorage.setItem('pixel-art8-'+id,valid(k))}catch{}
  }
  return {labels,scenes,builtins,images,apply,opacity,options,tile,frame,valid,read,remember};
})();
