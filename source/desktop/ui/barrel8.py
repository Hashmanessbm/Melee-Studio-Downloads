"""Wire the original Barrel action HUD into Studio's shared canvas renderer."""
from pathlib import Path

def apply(s):
    def replace(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError('Barrel HUD anchor mismatch: ' + old[:85])
        s = s.replace(old, new)
    js = Path(__file__).with_suffix('.js').read_text(encoding='utf8')
    replace('<script id="arcade-reader">', '<script id="barrel-actions">\n'+js+'\n</script>\n<script id="arcade-reader">')
    replace('return {frame,gameId:game.id,...actorPose(src,i,k,a)',
            'return {frame,gameId:game.id,barrelAt:o=>Barrel8.row(src,k,i,o),...actorPose(src,i,k,a)')
    replace("const layouts=['classic','pad','split','solo'];",
            "const layouts=['classic','pad','split','solo','actions'];")
    replace("if(layout!=='classic')controllerBar(c,bar,i,t,opts,layout);",
            """if(layout==='actions')return Barrel8.draw(c,bar,i,opts,t);
      else if(layout!=='classic')controllerBar(c,bar,i,t,opts,layout);""")
    replace("const defaults = id => ({", "const defaults = id => ({\n    ...Barrel8.prefs(),")
    # Every editor gets identical action controls. Ghost also shows a
    # small sample so you can choose a layout before loading a match.
    replace("  function modeSettings() {", """  function barrelSettings(sample=false){
    const current=opts().actionOrder==='current';
    return (sample?'<canvas width="560" height="130" class="ba-example" aria-label="Input display preview"></canvas>':'')+
      optSelect('Order','actionOrder',[['sequence','Sequence'],['history','History only'],['current','Current inputs only']])+
      optCheck('Keep both sticks visible','actionSticks')+
      optSelect('Style','actionStyle',[['cards','Arcade cards'],['line','Subtle line']])+
      optSelect('Icons','actionIcons',[['letters','Letters'],['controller','Controller icons']])+
      (current?optCheck('Show current replay frame','actionFrames'):
      optSelect('Steps','actionSteps',['2','3','4','5','6'])+
      optCheck('Show replay frame numbers','actionFrames')+
      optCheck('Inputs per minute · last 10s','actionIPM'))+
      '<p>'+(current?'Held buttons appear together and disappear on release. ':
        opts().actionOrder==='history'?'Only past and current steps appear. ':
        'The lit step is current. Faint steps are coming up. ')+
      'Silver is the main stick and gold is the C-stick.</p>';
  }
  function modeSettings() {""")
    replace("optSelect('Layout','inputLayout',[['','Use theme layout'],['classic','Classic buttons']",
            "optSelect('Layout','inputLayout',[['actions','Buttons + sticks'],['','Use theme layout'],['classic','Classic buttons']")
    replace("(layout!=='classic'?optSelect('Controller style','controllerStyle'",
            "(layout==='actions'?barrelSettings():layout!=='classic'?optSelect('Controller style','controllerStyle'")
    replace("(layout!=='classic'?'<label class=\"ed-check\"><input type=\"checkbox\" data-opt=\"padSticks\"",
            "(!['actions','classic'].includes(layout)?'<label class=\"ed-check\"><input type=\"checkbox\" data-opt=\"padSticks\"")
    replace("(mode==='ghost'?'':trails)+", "(mode==='ghost'||layout==='actions'?'':trails)+")
    replace("const presets={inputLayout:'pad',controllerStyle:'pastel'", "const presets={inputLayout:'actions',controllerStyle:'pastel'")
    # A previous first launch saved 'pad' even if the user never changed it.
    # Migrate once and do not overwrite that release's preferences.
    replace("try{s=JSON.parse(localStorage.getItem('ghost-display-v2'))||{}}catch{}",
            """try{
      const saved=localStorage.getItem('ghost-display-v3');
      s=JSON.parse(saved||localStorage.getItem('ghost-display-v2'))||{};
      if(!saved&&s.inputLayout==='pad')s.inputLayout='actions';
    }catch{}""")
    replace("if(['','classic','solo','split','pad'].includes(s.inputLayout))",
            "Object.assign(presets,Barrel8.prefs(s));\n    if(['','classic','solo','split','pad','actions'].includes(s.inputLayout))")
    replace("localStorage.setItem('ghost-display-v2',JSON.stringify({inputLayout,",
            "localStorage.setItem('ghost-display-v3',JSON.stringify({...Barrel8.prefs(opts()),inputLayout,")
    replace("return '<div class=\"gi-style-header\"><h3>Controller</h3>",
            """const controller='<div class="gi-style-header"><h3>Controller</h3>""")
    replace("""+'</span></button>').join('')+'</div>'+
      optSelect('Layout','inputLayout',[['pad','Controller right']""",
            """+'</span></button>').join('')+'</div>';
    return '<h3>Input display</h3>'+
      optSelect('Layout','inputLayout',[['actions','Buttons + sticks'],['pad','Controller right']""")
    replace("['classic','Buttons only'],['','Use theme layout']", "['classic','Classic buttons'],['','Use theme layout']")
    replace("""optCheck('Show inputs','hud')+
      (layout==='classic'?''""",
            """optCheck('Show inputs','hud')+
      (layout==='actions'?barrelSettings(true):controller+
      (layout==='classic'?''""")
    replace("optRange('Trail length · frames','trail',2,60,1):''));",
            "optRange('Trail length · frames','trail',2,60,1):'')));")
    replace("  function giPaintLooks(){", """  function giPaintLooks(){
    const sample=root.querySelector('canvas.ba-example');
    if(sample)Barrel8.swatch(sample,opts(),currentTheme||window.Themes.active());""")
    replace("        if(v==='')opts().padSticks=undefined;", """        if(v==='')opts().padSticks=undefined;
        if(v==='actions')opts().actionSticks=true;""")
    replace("</head>", """<style>.ed-root .ba-example{display:block;width:100%;max-width:380px;height:auto;margin:0 auto;border:1px solid #ffffff1f;border-radius:8px}</style></head>""")
    replace('Controller display</summary>', 'Input display</summary>')
    return s


def capture_settings(s):
    """Carry the selected action display through direct exports and saved cuts."""
    def replace(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError("Action display anchor mismatch: " + old[:80])
        s = s.replace(old, new)

    replace("field('theme','Theme',themes,pref.theme||'bare')+",
            """field('actionOrder','Button order',[['sequence','Sequence'],['history','History only'],['current','Current inputs only']],pref.actionOrder||'sequence')+
       field('theme','Theme',themes,pref.theme||'bare')+""")
    replace("f('theme').disabled=plain;", """f('theme').disabled=plain;
       f('actionOrder').closest('label').hidden=layout!=='actions';""")
    replace("o.hud=settings.layout!=='none';o.padSticks=settings.sticks;", """o.hud=settings.layout!=='none';o.padSticks=settings.sticks;
    if(settings.layout==='actions'&&settings.actionOrder)o.actionOrder=Barrel8.prefs(settings).actionOrder;""")
    replace("...defaults('ghost'),hud:layout!=='none'", "...defaults('ghost'),actionOrder:Barrel8.prefs(settings).actionOrder,hud:layout!=='none'")
    # The optional saved-look feature runs after the layout module.
    if 'look:cleanLook9({frameFormat:settings.frameFormat' in s:
        replace('look:cleanLook9({frameFormat:settings.frameFormat',
                'look:cleanLook9({actionOrder:Barrel8.prefs(settings).actionOrder,frameFormat:settings.frameFormat')
    return s
