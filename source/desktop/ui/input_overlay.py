"""Draw the live input display inside the fitted gameplay rectangle."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(("input_overlay", s.count(old), old[:80]))
        s = s.replace(old, new)

    source = Path(__file__).with_suffix(".js").read_text(encoding="utf-8")
    marker = '  function draw(c,video,info={},opts={}) {'
    patch(marker, source + '\n' + marker)
    # Overlay mode takes no space in the layout pass. This also makes the
    # game rectangle identical to hiding the HUD with other effects enabled.
    patch('      const hh=hud?Math.round(h*(diagram?',
          '''      const floating=hud&&opts.overlayInputs===true;
      const hh=hud&&!floating?Math.round(h*(diagram?''')
    patch("const lower=hud&&inputLayout(opts,t)==='actions';",
          "const lower=hud&&!floating&&inputLayout(opts,t)==='actions';")
    patch('      if(hud){\n        const frameBar=Pixel8.frame(',
          '      if(hud&&!floating){\n        const frameBar=Pixel8.frame(')
    patch('      frameEdges(c,game,t,beat,impact);',
          '''      frameEdges(c,game,t,beat,impact);
      if(floating&&i.input)drawInputOverlay(c,game,i,t,opts);''')

    # The overlay has its own backing pass. Keep the existing solid panels
    # for the separate input strip and Theme Studio's normal gallery.
    patch(' paintArt(ctx,w,h,t,tick);', ' if(!t.floatingHUD)paintArt(ctx,w,h,t,tick);')
    patch('        else rect(c,bar.x,bar.y,bar.w,bar.h,t.bg);',
          '        else if(!t.floatingHUD)rect(c,bar.x,bar.y,bar.w,bar.h,t.bg);')
    for fill in ("rect(c,0,0,w,h,'rgba(3,9,17,.74)');",
                 "rect(c,0,0,w,h,layout==='solo'?'#03091149':'#030911a9');"):
        patch(fill, "if(!t.floatingHUD)"+fill)

    # Empty analog gates, released buttons and trigger tracks should let the
    # game through too. Keep caps, trails, active buttons and text intact.
    patch("polygon(c,pts,'rgba(2,7,16,.76)',",
          "polygon(c,pts,theme.floatingHUD?null:'rgba(2,7,16,.76)',")
    patch("on?col:'#00000066',on?'#ffffff':col", "on?col:t.floatingHUD?'transparent':'#00000066',on?'#ffffff':col")
    patch('poly(q,bg,blend(rim,c,', 'poly(q,t.floatingHUD?null:bg,blend(rim,c,')
    patch('ball(x,y,r,hit?color:bg,hit?ink:rim,2.4);',
          'ball(x,y,r,hit?color:t.floatingHUD?null:bg,hit?ink:t.floatingHUD?dim:rim,2.4);')
    patch('box(35,y-8,60,16,bg);', "box(35,y-8,60,16,t.floatingHUD?'#ffffff34':bg);")
    patch('box(13,34,56,16,bg);box(33,14,16,56,bg);',
          'if(!t.floatingHUD){box(13,34,56,16,bg);box(33,14,16,56,bg)}')

    # Fine keylines give labels and controls contrast against bright footage.
    # Only the actual glyphs are outlined, with no label or slot background.
    patch('    c.fillText(String(txt),x,y,Math.max(width||2000,.1));', """    if(overlayContexts.has(c)){
      c.save();c.lineJoin='round';c.lineWidth=size*.19;c.strokeStyle='#081327db';
      c.strokeText(String(txt),x,y,Math.max(width||2000,.1));c.restore();
    }
    c.fillText(String(txt),x,y,Math.max(width||2000,.1));""")
    patch('ctx.fillText(txt,x,y,width);', """
   if(t.floatingHUD&&color!==bg){
     ctx.save();ctx.lineWidth=size*.15;ctx.strokeStyle='#081327dc';
     ctx.strokeText(txt,x,y,width);ctx.restore();
   }
   ctx.fillText(txt,x,y,width);""")
    patch("    polygon(c,pts,theme.floatingHUD?null:", """    if(theme.floatingHUD)polygon(c,pts,null,'#081327cc',r*.066);
    polygon(c,pts,theme.floatingHUD?null:""")
    patch("      disk(c,cx,cy,size*.495,", """      if(t.floatingHUD)disk(c,cx,cy,size*.495,'transparent','#081327dd',size*.085);
      disk(c,cx,cy,size*.495,""")
    return s
