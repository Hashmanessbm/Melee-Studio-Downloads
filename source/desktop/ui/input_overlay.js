  // Render into one small reusable alpha layer per player or queued export.
  const overlayLayers=new WeakMap(),overlayArt=new WeakMap(),overlayContexts=new WeakSet();
  function drawInputOverlay(c,game,i,t,o){
    const layout=inputLayout(o,t);
    const action=layout==='actions';
    const current=action&&o.actionOrder!=='sequence'&&o.actionOrder!=='history';
    const ratio=action?(current?3.65:5.1):
      layout==='solo'?1.68:layout==='classic'?(o.ghost?3.65:6.55):3.35;
    const pos=['top','top-left','top-right','bottom','bottom-left','bottom-right'].includes(o.overlayPosition)?
      o.overlayPosition:'bottom-right';
    const scale=clamp(o.overlayScale??100,60,160)/100;
    const alpha=clamp(o.overlayOpacity??100,0,100)/100;
    const {width,height}=c.canvas;
    const safe=width<height&&o.safe9;
    const margin=Math.round(Math.min(game.w,game.h)*.018);
    const left=game.x+margin, top=game.y+margin;
    const right=Math.min(game.x+game.w-margin,safe?Math.round(width*.835):width);
    const bottom=Math.min(game.y+game.h-margin,safe?Math.round(height*.79):height);
    const space=right-left;
    if(space<2||bottom-top<2)return;
    // Use a compact horizontal layout at every scale. A portrait output
    // may have large letterboxes, so anchor to the actual video, not the page.
    const maxHeight=game.h*(layout==='solo' ? .16 : layout==='classic'&&!o.ghost ? .11 : .135);
    const base=Math.min(maxHeight,game.w*(layout==='solo' ? .30 : .44)/ratio);
    const h=Math.min(bottom-top,Math.max(1,Math.round(Math.min(base*scale,space/ratio))));
    const w=Math.min(space,Math.max(1,Math.round(h*ratio)));
    const x=pos.endsWith('-right')?right-w:pos.endsWith('-left')?left:left+Math.round((space-w)/2);
    const y=pos.startsWith('top')?top:bottom-h;
    let layer=overlayLayers.get(c);
    if(!layer){
      layer=document.createElement('canvas').getContext('2d');
      overlayLayers.set(c,layer);overlayContexts.add(layer);
    }
    const surface=layer.canvas;
    if(surface.width!==w||surface.height!==h){surface.width=w;surface.height=h}
    else layer.clearRect(0,0,w,h);
    layer.save();
    try{
      const box={x:0,y:0,w,h};
      // Finish the controls on a clear surface. Drawing them over artwork
      // first can tint even opaque pixels where the glyphs overlap.
      if(drawInputs(layer,box,i,o,{...t,floatingHUD:true})===false)return;
      if(alpha>0){
        const theme=Pixel8.apply(t,o.artLevel);
        layer.globalCompositeOperation='destination-over';
        layer.globalAlpha=alpha;
        layer.fillStyle=theme.bg||fallback.bg;
        if(theme.artOn&&theme.art&&theme.art!=='none'&&!theme.hudFrame&&window.Themes?.draw){
          // Flatten illustrated themes before applying the slider once.
          // Solid backgrounds never need this second surface.
          let art=overlayArt.get(layer);
          if(!art){
            art=document.createElement('canvas').getContext('2d');
            overlayArt.set(layer,art);
          }
          if(art.canvas.width!==w||art.canvas.height!==h){art.canvas.width=w;art.canvas.height=h}
          else art.clearRect(0,0,w,h);
          art.save();
          try{
            window.Themes.draw(art,box,i,theme,true);
            art.globalAlpha=.6;
            art.fillStyle=layer.fillStyle;
            art.fillRect(0,0,w,h);
          }finally{art.restore()}
          layer.drawImage(art.canvas,0,0);
        }else layer.fillRect(0,0,w,h);
      }
    }finally{layer.restore()}
    c.save();
    // Clip only at composition. Clearing a rounded, antialiased backing
    // in place leaves a faint outline when the last held button is released.
    if(c.roundRect){
      c.beginPath();c.roundRect(x,y,w,h,Math.min(w,h)*.095);c.clip();
    }
    c.drawImage(surface,x,y);
    c.restore();
  }
