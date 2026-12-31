"""Turn the montage route into a manual editor, leaving the other tools intact."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(('combo_studio', s.count(old), old[:90]))
        s = s.replace(old, new)

    def source(ext):
        return '\n'.join(Path(__file__).with_name('combo_' + name + '.' + ext).read_text(encoding='utf-8')
                         for name in ('studio', 'timeline', 'fx', 'projects'))

    marker = '<script id="arcade-editor">'
    patch(marker, '<style>\n' + source('css') + '</style>\n' + marker)
    patch('  function settings() {\n    const priority=', source('js') + '''
  function settings() {
    if(mode==='montage')return comboInspector();
    const priority=''')
    # Separate closures keep pending loads, undo history, song and player private
    # to this workspace. Export jobs already get their own editor per snapshot.
    patch(' window.Editor=makeEditor();', ''' const standard=makeEditor(), studio=makeEditor();
 let current=standard;
 window.Editor={
   mount(el,id,a){
     current=id==='montage'?studio:standard;
     current.mount(el,id,a);
   },
   ...Object.fromEntries(Object.keys(standard).filter(k=>k!=='mount').map(k=>[k,(...args)=>current[k](...args)]))
 };''')
    patch("snap:id==='rhythm'?'impact':id==='montage'?'cuts':'off',", "snap:id==='rhythm'?'impact':'off',")
    patch("transition:id==='montage'?'fade':'cut'", """transition:'cut',
    ...(id==='montage'?{manualCombo:true,themeId:'bare',artLevel:'off',inputLayout:'actions',
      padSticks:true,actionSticks:true,markers:[]}:{})""")
    patch("transition:mode==='montage'?'fade':'cut',", "transition:'cut',")
    patch("inputLayout:mode==='ghost'?'actions':mode==='clipper'?'pad':'',",
          "inputLayout:mode==='ghost'||mode==='montage'?'actions':mode==='clipper'?'pad':'',")
    patch("  function rebuild() {\n    timeline=compose", """  function rebuild() {
    if(mode==='montage'){
      project.only=false;
      Object.assign(opts(),{manualCombo:true,snap:'off',cinema:false,sfx:false,rhythm:false,
        anatomy:false,broadcast:'off',instant9:false,transition:'cut'});
    }
    timeline=compose""")
    patch('const beat=track ? 60/track.bpm : 0;', 'const beat=track&&!opts.manualCombo ? 60/track.bpm : 0;')
    patch('const offset=track ? ((track.phase-track.start)', 'const offset=beat ? ((track.phase-track.start)')
    patch('const hits = clipHits(item);\n      const mark = item.mark',
          'const hits = opts.manualCombo ? [] : clipHits(item);\n      const mark = opts.manualCombo ? null : item.mark')
    patch('if(sample.seg.instant9)replayLabel9(painter);',
          "if(mode==='montage')comboFXDraw(painter,clip,t,sample.source);\n    if(sample.seg.instant9)replayLabel9(painter);")
    patch('const {video,audioNode,otherTake,url,...snapshot}=item;',
          """const {video,audioNode,otherTake,url,...snapshot}=item;
      if(mode==='montage'&&item.comboFX)snapshot.comboFX=structuredClone(item.comboFX);""")
    patch("return block(titles[mode],controls[mode](),descriptions[mode])+block('Input display',",
          "const display=block('Input display',")
    patch("optSelect('Pixel art','artLevel',Object.entries(Pixel8.labels)))+\n      `<details class=\"ed-extras\"><summary>Combine effects",
          """optSelect('Pixel art','artLevel',Object.entries(Pixel8.labels)));
    if(mode==='montage')return display;
    return block(titles[mode],controls[mode](),descriptions[mode])+display+
      `<details class="ed-extras"><summary>Combine effects""")
    patch("const loop=!record && $('.ed-loop').checked;", "const loop=!record && $('[data-loop]').checked;")
    # Preserve the old generator in the versioned source, off the shipped UI.
    a=s.index('      montage:()=>`<label class="ed-line">Preset')
    b=s.index('\n    };',a)
    s=s[:a]+"      montage:()=>''"+s[b:]
    patch("    return (mode==='cinema'?controls:'') + block('Replay sync',", "    const replayPanel=block('Replay sync',")
    patch("above the player.</p>`:'')) + (mode==='cinema'?'':controls);",
          """above the player.</p>`:''));
    if(mode==='montage')return replayPanel;
    return (mode==='cinema'?controls:'') + replayPanel + (mode==='cinema'?'':controls);""")
    patch('    battleControls();\n    const all=timeline.clips;', """    battleControls();
    if(mode==='montage')return comboSequence();
    const all=timeline.clips;""")
    patch("battleInit();setupNames();if(mode==='ghost'||mode==='clipper')giInit();",
          """battleInit();setupNames();if(mode==='ghost'||mode==='clipper')giInit();
    if(mode==='montage')comboMount();""")
    patch("    $('.ed-track').value=t;", """    $('.ed-track').value=t;
    if(mode==='montage'){comboTick(t);if(comboTab==='fx')comboFXTick()}""")
    patch('    cachedFade9=null;giDestroy();battleDestroy();', """    if(mode==='montage'){comboProjects.close();comboTimelineClose()}
    cachedFade9=null;giDestroy();battleDestroy();""")
    patch('    if(!gi)document.addEventListener(\'keydown\',e=>{',
          "    if(!gi&&mode!=='montage')document.addEventListener('keydown',e=>{")
    patch("    if(key==='variant9'){if(gi)giStop();return saveCut(true)}", """    if(mode==='montage'&&!record){
      if(['in','out','trim','prev','next'].includes(key))return comboCommand(key);
      if(key==='unlink'&&chosen()){
        if(!chosen().video)return comboCommand('delete');
        comboCheckpoint();
      }
    }
    if(key==='variant9'){if(gi)giStop();return saveCut(true)}""")
    patch("    fn();\n    rebuild();\n    const clip=timeline.clips.find", """    if(mode==='montage')comboCheckpoint();
    fn();
    rebuild();
    const clip=timeline.clips.find""")
    patch("if('quality' in d){project.quality=t.value;", "if('quality' in d){if(mode==='montage')comboCheckpoint();project.quality=t.value;")
    patch("const target=await link(t.value,item);", "if(mode==='montage')comboCheckpoint();\n        const target=await link(t.value,item);")
    patch("    return busy('Opening media…',async()=>{", """    return busy('Opening media…',async()=>{
      if(mode==='montage')comboCheckpoint();""")
    patch('    const original=byId(settings.placeholder);', """    if(mode==='montage')comboCheckpoint();
    const original=byId(settings.placeholder);""")
    patch("    project.height=+settings.height;", """    if(mode!=='montage'||settings.action!=='edit'){
    project.height=+settings.height;""")
    patch("    project.only=project.items.length!==1&&clips.length===1;",
          "    project.only=project.items.length!==1&&clips.length===1;\n    }")
    patch("rememberTitle(x,row);applySavedLook(row);",
          "rememberTitle(x,row);if(mode!=='montage')applySavedLook(row);")
    patch('        if(old){project.items.splice(index(old),1,x);dispose(old)}else project.items.push(x);',
          """        if(mode==='montage'){comboCheckpoint();project.items.push(x)}
        else if(old){project.items.splice(index(old),1,x);dispose(old)}else project.items.push(x);""")
    return s
