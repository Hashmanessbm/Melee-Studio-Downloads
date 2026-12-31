"""Keep an overlay's placement, preview and exported video dimensions in sync."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(('overlay_settings', s.count(old), old[:100]))
        s = s.replace(old, new)

    js = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
    patch('  function giPreferences(){', js + '\n  function giPreferences(){')
    patch('Object.assign(presets,Barrel8.prefs(s));',
          'Object.assign(presets,Barrel8.prefs(s),overlayPrefs(s));')
    patch("localStorage.setItem('ghost-display-v3',JSON.stringify({...Barrel8.prefs(opts()),inputLayout,",
          "localStorage.setItem('ghost-display-v3',JSON.stringify({...Barrel8.prefs(opts()),...overlayPrefs(opts()),inputLayout,")
    patch("const lookKeys9=['inputLayout',",
          "const lookKeys9=['overlayInputs','overlayOriginal','overlayPosition','overlayScale','overlayOpacity','inputLayout',")
    patch('    Object.assign(opts(),opt);', """    if(mode!=='ghost')for(const k of Object.keys(overlayPrefs()))delete opt[k];
    Object.assign(opts(),opt);
    if(mode==='ghost')Object.assign(opts(),overlayPrefs(opts()));""")
    patch("      optCheck('Show inputs','hud')+\n      (layout===",
          "      optCheck('Show inputs','hud')+overlayPanel(chosen())+\n      (layout===")
    patch("    const {w,h,tall}=StudioFormat.size(o.frameFormat,project.height);",
          """    const native=overlayDimensions(o,chosen());
    const {w,h,tall}=native||StudioFormat.size(o.frameFormat,project.height);""")
    patch("    $('.ed-empty').hidden=!!chosen();", """    sourceChoices(formatEl,sizeEl,o,native);
    $('.ed-empty').hidden=!!chosen();""")
    patch("      if(d.opt)opts()[d.opt]=t.type==='checkbox'?t.checked:t.type==='range'?+v:v;",
          """      if(mode==='ghost'&&('size' in d||d.opt==='frameFormat')&&opts().overlayInputs){
        opts().overlayOriginal=v==='source';
        if(v==='source')return;
      }
      if(d.opt)opts()[d.opt]=t.type==='checkbox'?t.checked:t.type==='range'?+v:v;
      if(mode==='ghost'&&d.opt==='overlayInputs'&&t.checked){
        opts().hud=true;
        if(opts().frameFormat!=='16:9')opts().overlayOriginal=false;
      }""")
    # Batch variants may each have their own format and overlay recipe.
    # Separate the normal output size from the current source preview.
    patch("options:{...opts()},width:ctx.canvas.width,height:ctx.canvas.height,",
          "options:{...opts()},presetHeight:project.height,width:ctx.canvas.width,height:ctx.canvas.height,")
    patch("      const dim=StudioFormat.size(actual,short);",
          """      const dim=(!paired&&overlayDimensions(o,items[0]))||
        StudioFormat.size(actual,snap.presetHeight||short);""")
    # Level 4.2 handles standard 1080p60. Higher resolutions need level 5.2.
    patch("   for(const codec of ['avc1.42002a','avc1.4d002a','avc1.64002a','avc1.42E02A']){",
          """   const highRes=Math.ceil(width/16)*Math.ceil(height/16)>8704;
   for(const codec of highRes?['avc1.640034','avc1.4d0034','avc1.420034']:['avc1.42002a','avc1.4d002a','avc1.64002a','avc1.42E02A']){""")
    patch("framerate:60,bitrate:width*height>=1400000?18000000:9500000,",
          "framerate:60,bitrate:highRes?Math.min(65000000,Math.ceil(width*height*8)):width*height>=1400000?18000000:9500000,")
    patch('</head>', """<style>
.gi-overlay-options{display:grid;min-width:0;gap:9px;padding:10px 11px;border-radius:10px;background:#10161e;border:1px solid #2c3946}
.gi-overlay-options p{font-size:11px;color:var(--muted);line-height:1.5}
.gi-overlay-options select{min-width:0}
</style></head>""")
    return s
