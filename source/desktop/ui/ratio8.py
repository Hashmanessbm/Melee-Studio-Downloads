"""Use the selected frame shape when previewing and encoding every MP4."""
from pathlib import Path
ROOT = Path(__file__).parent


def apply(s):
    def patch(before, after):
        nonlocal s
        n = s.count(before)
        assert n == 1, (n, before[:100])
        s = s.replace(before, after, 1)

    def replace_block(first, end, new):
        a = s.index(first)
        patch(s[a:s.index(end, a)], new)

    patch("window.ClipMP4=(()=>{", (ROOT/'ratio8.js').read_text(encoding='utf-8') + "\nwindow.ClipMP4=(()=>{")
    patch('#module input[data-report-name]{', """#module [data-report-format]{width:auto;min-width:0;max-width:100%;background:#141923;color:#e5ebf6;border:1px solid #384056;border-radius:8px;height:36px;font-size:12px;font-family:inherit;font-weight:600;padding:5px 9px}
.ed-root .ed-bar [data-opt="frameFormat"]{max-width:100%;border-color:#445340;color:#d7f5a9}
.ed-root .ed-bar>div:last-child{min-width:min(100%,350px)}
.ed-root:not(.gi) .ed-screen.is-vertical{max-height:max(300px,calc(100vh - 335px))}
#module input[data-report-name]{""")

    # Move action groups below gameplay and allow the score and anatomy bars
    # to remain independent. Gameplay retains the source's native proportions.
    replace_block('      const top=portrait?Math.round((area-vh)/2):0;', '      // Skip the backing pass', """      const lower=hud&&opts.inputLayout==='actions';
      const gap=Math.round((area-vh)/2), packed=portrait||w===h||lower;
      const top=packed?gap:0;
      const game={x:Math.round((w-vw)/2),y:bh+(lower?0:hh)+gap,w:vw,h:vh};
      const header={x:0,y:top,w,h:bh};
      const bar={x:0,y:lower?game.y+vh:top+bh,w,h:hh};
      const footer={x:0,y:packed?game.y+vh+(lower?hh:0):h-ah,w,h:ah};
""")
    patch("portrait?opts.backdrop:'gradient',portrait", "opts.backdrop||'gradient',portrait")
    patch("const bw=portrait?60:106,bh=portrait?106:60;", "const bw=Math.round(w*106/Math.max(w,h)),bh=Math.round(h*106/Math.max(w,h));")
    patch("event:'', vertical:id==='vertical',", "event:'', frameFormat:StudioFormat.read(id),vertical:id==='vertical',")
    patch("vertical:'Portrait framing'", "vertical:'Video framing'")
    patch("""vertical:()=>optCheck('9 × 16 portrait','vertical')+(o.vertical?optSelect('Backdrop','backdrop',[['gradient','Gradient'],['solid','Solid'],['blur','Blur']]):''),""",
          """vertical:()=>optSelect('Backdrop','backdrop',[['gradient','Gradient'],['solid','Solid'],['blur','Blur']]),""")
    patch(",vertical:'Portrait'};", "};")
    patch("optCheck('Portrait video','vertical')+", "")
    patch('<div><select aria-label="Output resolution" data-size>', '''<div><select aria-label="Aspect ratio" data-opt="frameFormat" title="Aspect ratio">${selection(opts().frameFormat,StudioFormat.choices)}</select>
        <select aria-label="Output resolution" data-size>''')
    replace_block('    const h=project.height, w=Math.round(h*16/9);','    $(\'.ed-empty\').hidden=!!chosen();', '''    const {w,h,tall}=StudioFormat.size(o.frameFormat,project.height);
    o.vertical=tall;
    if(canvas.width!==w || canvas.height!==h){
      canvas.width=w;
      canvas.height=h;
    }
    const formatEl=$('[data-opt="frameFormat"]');
    formatEl.value=o.frameFormat;
    formatEl.title='Aspect ratio · '+w+' × '+h;
    const sizeEl=$('[data-size]');
    sizeEl.value=project.height;
    for(const choice of sizeEl.options){
      const dim=StudioFormat.size(o.frameFormat,choice.value);
      choice.textContent=dim.w+' × '+dim.h+' · 60';
    }
''')
    patch("if(d.opt==='inputLayout'){", """if(d.opt==='frameFormat')StudioFormat.remember(mode,v);
      if(d.opt==='inputLayout'){""")
    patch("$('.ed-screen').classList.toggle('is-vertical',o.vertical);", """$('.ed-screen').classList.toggle('is-vertical',o.vertical||w===h);
    $('.ed-screen').style.aspectRatio=chosen()?Math.max(1,w/h)+' / 1':'';""")
    patch("project.height=snap.options.vertical?snap.width:snap.height;", "project.height=Math.min(snap.width,snap.height);")

    # Direct Combo finder exports and the import-to-editor flow share the
    # same choices. Capture the source unmodified for future reframing.
    patch("const style=[['pad','Controller right']", "const style=[['actions','Action buttons'],['pad','Controller right']")
    patch("field('mode','Editor',editors,mode||'ghost')+", """field('frameFormat','Aspect ratio',StudioFormat.choices,StudioFormat.has(pref.frameFormat)?pref.frameFormat:StudioFormat.read(mode||'ghost'))+
       field('mode','Editor',editors,mode||'ghost')+""")
    patch("field('layout','Input display',style,pref.layout||'pad')+", """field('layout','Input display',style,pref.displayV8&&style.some(([id])=>id===pref.layout)?pref.layout:'actions')+
       '<label class="ds-field">Pixel art<select name="artLevel">'+(window.Pixel8?.options?.()||'<option value="theme">Theme default</option>')+'</select></label>'+""")
    patch("const f=name=>find('[name=\"'+name+'\"]');\n     function revise(){", """const f=name=>find('[name="'+name+'"]');
     if(Array.from(f('artLevel').options).some(o=>o.value===pref.artLevel))f('artLevel').value=pref.artLevel;
     let customFrame=false;
     function revise(){
       for(const option of f('height').options){
         const dim=StudioFormat.size(f('frameFormat').value,option.value);
         option.textContent=dim.w+' × '+dim.h;
       }
       f('artLevel').disabled=f('layout').value==='none';""")
    patch("f('sticks').disabled=f('controllerStyle').disabled=plain||layout==='classic';", "f('sticks').disabled=f('controllerStyle').disabled=plain||layout==='classic'||layout==='actions';")
    patch("f('trails').disabled=plain||layout==='solo';", "f('trails').disabled=plain||layout==='solo'||layout==='actions';")
    patch("Automatic export uses the selected display at 1× speed in landscape. For portrait or other effects, open in the editor.", "The MP4 uses the selected aspect ratio at 1× speed. Open in the editor to adjust timing and effects.")
    patch("if(field===f('mode'))f('breakdown').checked=field.value==='anatomy';revise()", """if(field===f('frameFormat'))customFrame=true;
       if(field===f('mode')){
         f('breakdown').checked=field.value==='anatomy';
         if(!customFrame)f('frameFormat').value=StudioFormat.read(field.value);
       }
       revise()""")
    patch("try{localStorage.setItem('desk-preferences',JSON.stringify(prefs))}", "prefs.displayV8=true;\n       try{localStorage.setItem('desk-preferences',JSON.stringify(prefs))}")
    patch("o.anatomy=settings.breakdown;", """o.anatomy=settings.breakdown;
    if(StudioFormat.has(settings.frameFormat))o.frameFormat=settings.frameFormat;
    if(settings.artLevel)o.artLevel=settings.artLevel;""")
    patch("ghost:layout!=='none'&&trails,anatomy:breakdown,vertical:settings.mode==='vertical'};", """ghost:layout!=='none'&&trails,anatomy:breakdown,
      frameFormat:settings.frameFormat||StudioFormat.read(settings.mode),artLevel:settings.artLevel||'theme'};""")
    patch("const h=+height,w=Math.round(h*16/9);", """const {w,h,tall}=StudioFormat.size(options.frameFormat,height);
    options.vertical=tall;""")
    patch("options,width:options.vertical?h:w,height:options.vertical?w:h,track:null", "options,width:w,height:h,track:null")

    # Theme Studio's HUD preview and short reel share native pixel sizes.
    replace_block('function previewSize(theme,tall){','function drawPreview(ctx,rect,theme,tag,time){',"""function previewSize(theme,format){
 const {w,h:height,tall}=StudioFormat.size(format);
 const diagram=theme.inputLayout!=='classic';
 const h=Math.round(height*(diagram?(tall ? .205 : .235):(tall ? .10 : .15)));
 return {w,h,height,tall};
}
""")
    replace_block('function themeReel(theme,tall,tag,offset){', " const name=theme.name.trim()", """function themeReel(theme,format,tag,offset){
 const {w,h,height,tall}=previewSize(theme,format);
 const top=Math.round((height-h)/2);
""")
    patch("+'_'+(tall?'Portrait':'Wide')+'_Preview.mp4'", "+'_'+format.replace(':','x')+'_Preview.mp4'")
    patch("'Theme Studio · '+(tall?'Portrait':'Wide')+' preview'", "'Theme Studio · '+format+' preview'")
    patch("const head=tall?166:94;", "const head=height>1500?166:94;")
    patch("layout+'    /    '+(tall?'Portrait':'Wide')", "layout+'    /    '+format")
    patch(",portrait=false,last=0", ",themeFormat=StudioFormat.read('themes'),last=0")
    patch("button('format','Wide HUD')", "StudioFormat.reportSelect('themes')")
    patch("previewSize(draft,portrait)", "previewSize(draft,themeFormat)")
    replace_block(" btn('format').title='Switch between", " btn('pause').textContent=paused?", """ const format=$('[data-report-format]');
 function updateFormat(){
   themeFormat=format.value;
   const {w,h}=StudioFormat.size(themeFormat);
   btn('mp4').title='Export this preview with simulated inputs • 6 seconds • '+w+' × '+h;
   render();
 }
 format.onchange=updateFormat;
 updateFormat();
 btn('mp4').onclick=()=>themeReel(copy(draft),themeFormat,tag,time);
""")

    # Animated report exports also get a format picker. PNG cards are unchanged.
    patch('const job={name,width,height,seconds,draw,prepare,canceled:false,saving:false};', 
          'const job={name,...StudioFormat.fit(width,height,draw),seconds,prepare,canceled:false,saving:false};')
    if '<script id="arcade-analysis">' in s:
        patch('Export CSV</button><input type="text" data-report-name',
              'Export CSV</button>${StudioFormat.reportSelect(id)}<input type="text" data-report-name')
    if '<script id="arcade-awards">' in s:
        patch(""" + '<input type="text" data-report-name maxlength="96" """,
              """ + StudioFormat.reportSelect(isArcade?'achievements':'wrapped','4:5') + '<input type="text" data-report-name maxlength="96" """)
    s = s.replace(' • 6 seconds • 1080 × 1350', ' • 6 seconds')
    return s
