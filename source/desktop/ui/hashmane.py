"""Wire the hidden HUD into existing editors and the Studio shell."""
from pathlib import Path


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('hashmane', html.count(old), old[:90]))
        html = html.replace(old, new)

    patch('const all=()=>[...presets,...saved];', """const visiblePresets=()=>HudFrames.unlocked()?presets:presets.filter(t=>t.id!==HudFrames.secret);
const all=()=>[...visiblePresets(),...saved];""")
    # Reuse the gallery's own markup when an unlock arrives while mounted.
    tile = html.split('presets.filter(t=>t.art==="none").map(', 1)[1].split(").join('')", 1)[0]
    html = html.replace('.map(' + tile + ')', '.map(tile)')
    mount = """ root.innerHTML='<section class="ts-ui">'+"""
    patch(mount, ' const tile=' + tile + ';\n' + mount)
    patch('presets.filter(t=>t.art==="none")', 'visiblePresets().filter(t=>t.art==="none")')
    patch(' for(const preset of presets){', ' for(const preset of visiblePresets()){')
    patch(" for(const card of $$('[data-preset]'))card.onclick=()=>{", """ for(const group of $$('.ts-tiles'))group.onclick=e=>{
   const card=e.target.closest('[data-preset]');
   if(!card)return;""")
    patch('   if(stop||visibleArt===showArt())return;', """   if(stop)return;
   if(HudFrames.unlocked()&&!$('[data-preset="hud-hashmane"]')){
     const design=get(HudFrames.secret);
     $('.ts-tiles').insertAdjacentHTML('beforeend',tile(design));
     options9.push(design);
     gallery();status();
     if(comparison9.open)compare9();
   }
   if(visibleArt===showArt())return;""")

    # The default Input display draws a separate stick gate in Ghost Inputs.
    patch("    polygon(c,pts,theme.floatingHUD?null:'rgba(2,7,16,.76)','rgba(229,240,255,.38)',r*.032);",
          """    const signed=theme.hudFrame==='hud-hashmane';
    polygon(c,pts,theme.floatingHUD?null:'rgba(2,7,16,.76)',signed?color:'rgba(229,240,255,.38)',signed?r*.047:r*.032);
    if(signed)HudFrames.hashMark(c,x-r*.81,y-r*.81,r*.32,color);""")
    anchor = "function help(){\n modal('Quick guide',"
    patch(anchor, Path(__file__).with_suffix('.js').read_text() + '\n' + anchor)
    patch('Replay library</button></div>`)', 'Replay library</button><span class="guide-signature">Hashmane :)</span></div>`)')
    patch('</head>', """<style>
#pop .guide-signature{margin-left:auto;color:var(--accent);font:14px var(--mono);white-space:nowrap}
</style></head>""")
    return html
