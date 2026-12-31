"""Register the HUD-only collection in all editions and shared render paths."""
from pathlib import Path


def apply(html):
    def patch(before, after):
        nonlocal html
        if html.count(before) != 1:
            raise ValueError('HUD preset anchor mismatch: ' + before[:80])
        html = html.replace(before, after, 1)

    script = Path(__file__).with_suffix('.js').read_text(encoding='utf8')
    anchor = '<script id="arcade-themes">'
    patch(anchor, '<script id="hud-frames">\n' + script + '\n</script>\n' + anchor)
    pixel = 'BUILTINS.push(...Pixel8.builtins);'
    patch(pixel, """BUILTINS.splice(BUILTINS.findIndex(row=>row[0]==='bare')+1,0,...HudFrames.builtins);
""" + pixel)
    anchor = 'const copy=t=>({...t,show:[...t.show]});'
    patch(anchor, """for(const t of presets)if(HudFrames.valid(t.id))t.hudFrame=t.id;
""" + anchor)
    anchor = 'for(const k of colors)x[k]=src[k].toLowerCase();'
    patch(anchor, anchor + """
 if(HudFrames.valid(src.hudFrame))x.hudFrame=src.hudFrame;""")

    # Tiles show live HUD geometry at a fixed sample rather than a plain swatch.
    anchor = "if(t.art==='none')draw(g,{x:0,y:0,w:208,h:55},demo(1,tag),{...t,show:['stick','c','face']});"
    patch(anchor, """if(t.hudFrame){
     const sample=demo(.35,tag);sample.input.buttons=256|512;
     draw(g,{x:0,y:0,w:208,h:55},sample,{...t,show:['stick','c','face'],scale:110});
   }else """ + anchor)

    classic = """   poly([[1,15],[11,5],[width-1,5],[width-1,85],[width-11,95],[1,95]],panel,rim,1.5);
   box(12,5,width-14,2,blend(rim,accent,.65+pulse*.35));"""
    patch(classic, """   if(t.hudFrame)HudFrames.panel(ctx,1,5,width-2,90,t,accent);
   else if(!t.floatingHUD) {
""" + classic + """
   }""")
    anchor = " box(c,x-wh*.5,y-(wh+cap)*.5,wh,wh+cap,t.bg+'d9');"
    patch(anchor, """ if(t.hudFrame)HudFrames.panel(c,x-wh*.5,y-(wh+cap)*.5,wh,wh+cap,t,main?t.accent:t.accent2);
 else if(!t.floatingHUD)""" + anchor)
    anchor = "   if(!quiet){\n     box(c,x,y,width,panelH,ink+(hot?'ff':'92'));"
    patch(anchor, """   if(!quiet&&t.hudFrame)HudFrames.panel(c,x,y,width,panelH,t,ink,hot);
   else """ + anchor.lstrip().replace("if(!quiet)", "if(!quiet&&!t.floatingHUD)"))
    return html
