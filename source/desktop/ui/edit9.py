"""Shared editor and queue upgrades. apply to desktop app before standalone slicing."""
from pathlib import Path
def apply(s):
    def read(ext):return Path(__file__).with_name(ext).read_text(encoding='utf8')
    def edit(key,new):
        nonlocal s
        if s.count(key)!=1:raise ValueError(('edit9',s.count(key),key[:120]))
        s=s.replace(key,new)
    edit('</head>', '<style>\n'+read('edit9.css')+'\n</style>\n</head>')
    edit('  function settings() {\n    const priority=',read('edit9.js')+'\n  function settings() {\n    const priority=')
    edit('side.innerHTML=giSettings();','side.innerHTML=giSettings()+editTools9();')
    edit("(!priority?songSettings():'')+mixSettings();","(!priority?songSettings():'')+editTools9()+mixSettings();")
    edit('    artLevel:Pixel8.read(id),','''    artLevel:Pixel8.read(id),dual9:false,instant9:false,replay9:'1.2',guides9:false,mobileInputs9:'same',mobileArt9:'same',''')
    edit('<label class="sh-title"><input type="text" autocomplete="off"', '''${ClipMP4.supportsFixed?'<label class="ed-dual9" title="Export Computer 16:9 and Mobile 9:16 with one click"><input type="checkbox" data-opt="dual9">Dual export</label>':''}
        <label class="sh-title"><input type="text" autocomplete="off"''')
    edit('      <div class="sh-warning" role="alert" hidden>', '''      <div class="ed-paired9" role="status" hidden></div>
      <div class="sh-warning" role="alert" hidden>''')
    edit('    formatEl.value=o.frameFormat;', '''    formatEl.value=o.frameFormat;
    const dual=$('[data-opt=dual9]');
    const pair=!!o.dual9&&!!dual;
    if(dual)dual.checked=pair;
    const encoder=$('[data-quality]');
    encoder.disabled=pair;encoder.value=pair?'fixed':project.quality;
    $('[data-ed=export]').textContent=pair?'Export 2 MP4s':'Export MP4';
    const msg=$('.ed-paired9');msg.hidden=!pair;
    if(pair){
      const {w,h}=StudioFormat.size('16:9',project.height);
      msg.textContent='Computer '+w+' × '+h+' and Mobile '+h+' × '+w+' · 60 fps · The aspect menu controls the preview.';
    }''')
    edit("if(project.quality==='fixed')return fixedRender(null,title,true);","if(project.quality==='fixed'||opts().dual9)return fixedRender(null,title,true);")
    edit("(!project.only||project.quality!=='fixed')","(!project.only||project.quality!=='fixed'&&!opts().dual9)")
    edit('const cuts=ranges.map(w=>({item:{...x,from:w.from/60,to:(w.to+1)/60},title:w.name}));', '''const cuts=ranges.map(w=>({
      item:{...x,from:w.from/60,to:(w.to+1)/60,
        speed:all?(w.speed||1):x.speed,
        battleCamera:all?(w.camera||x.battleCamera):x.battleCamera,
        battleView:all?(w.view||x.battleView):x.battleView,
        snapshotLook9:all&&typeof getSavedLook==='function'?getSavedLook(w):null},
      title:w.name}));''')
    edit("const title=separate?'Exporting '+n+' clips':'Exporting MP4';", """const title=snapshot.options?.dual9?'Dual export · '+(separate?n*2:2)+' MP4s':separate?'Exporting '+n+' clips':'Exporting MP4';""")
    edit("      if(snap.separate)return await renderCuts(snap.list);\n      return Number(!!await fixedRender(items,snap.list[0].title,false));",
         "      return await renderFormats9(snap,items,canvas,state);")
    edit('  async function renderSnapshot(state){',read('edit9export.js')+'\n  async function renderSnapshot(state){')
    edit('          workerJob.task.update((exportName||fileBase())+\' · \'+n+\' / \'+total+\' frames\',.99*(workerJob.saved+n/total)/count);',"""          workerJob.task.update((exportName||fileBase())+' · '+n+' / '+total+' frames',.99*(workerJob.saved+n/total)/(workerJob.expected9||count));""")
    edit("workerJob.task.update(completed+' of '+cuts.length+' saved · '+(progresses.length>1?'Rendering two clips':'Rendering clip '+(completed+1)),(completed+progresses.reduce((a,b)=>a+b,0))/cuts.length);", """const totalFiles=workerJob.expected9||cuts.length,saved=workerJob.saved;
      workerJob.task.update((workerJob.pass9||'')+saved+' of '+totalFiles+' saved · '+(progresses.length>1?'Rendering two clips':'Rendering clip '+(completed+1)),(saved+progresses.reduce((a,b)=>a+b,0))/totalFiles);""")
    # Finder direct export uses the same paired snapshots as regular editors.
    edit("'<div class=\"ds-checks\">'+toggle('sticks'", """'<div class="ds-checks">'+(ClipMP4.supportsFixed?toggle('dual9','Dual export · Computer + Mobile',false):'')+toggle('sticks'""")
    edit('       const dim=StudioFormat.size(f(\'frameFormat\').value,option.value);',"""       const dim=StudioFormat.size(f('dual9')?.checked?'16:9':f('frameFormat').value,option.value);""")
    edit("       find('#ds-hint').textContent=direct?", """       f('frameFormat').disabled=!!f('dual9')?.checked&&direct;
       find('#ds-hint').textContent=direct&&f('dual9')?.checked?'Save both 16:9 and 9:16 at the selected resolution. Both use the same gameplay recording.':direct?""")
    edit("     function done(data){dlg.close();resolve(data)}","""     if(f('dual9'))f('dual9').onchange=revise;
     function done(data){dlg.close();resolve(data)}""")
    edit("if(StudioFormat.has(settings.frameFormat))o.frameFormat=settings.frameFormat;", """o.dual9=!!settings.dual9;
    if(StudioFormat.has(settings.frameFormat))o.frameFormat=settings.frameFormat;""")
    edit("frameFormat:settings.frameFormat||StudioFormat.read(settings.mode),artLevel:settings.artLevel||'theme'", "frameFormat:settings.frameFormat||StudioFormat.read(settings.mode),dual9:!!settings.dual9,artLevel:settings.artLevel||'theme'")
    # Output-only instant replay follows the final chosen hit or the manual marker.
    edit('      clip.end=length;\n      clips.push(clip);', '''      if(opts.instant9&&workerJob&&mark!=null){
        const span=clamp(Number(opts.replay9)||1.2,.5,2.4);
        const begin=Math.max(from,mark-span+.24),finish=Math.min(to,mark+.24);
        if(finish>begin+.0001){
          add(begin,finish,.5);clip.segments.at(-1).instant9=true;
        }
      }
      clip.end=length;
      clips.push(clip);''')
    edit('    let previous=null,fade=null,decoder=null;', '    let previous=null,fade=null,decoder=null,lastSource9=-1;')
    edit('          if(clip!==previous){\n            decoder?.close();decoder=null;', '''          if(clip!==previous||point.source<lastSource9-.001){
            decoder?.close();decoder=null;''')
    edit('          const changed=previous!==clip;previous=clip;', '          const changed=previous!==clip||point.source<lastSource9-.001;previous=clip;lastSource9=point.source;')
    edit("    if(clip.start>0 && opts().transition!=='cut'){", """    if(sample.seg.instant9)replayLabel9(painter);
    if(clip.start>0 && opts().transition!=='cut'){""")
    edit('      if(opts.cinema && mark!=null) {', '      if(opts.cinema && mark!=null&&!opts.instant9) {')
    edit("    const impact=markDist<0 ?", "    const impact=opts().instant9?0:markDist<0 ?")
    edit('if(opts().sfx && opts().cinema && clip.impact!=null', 'if(!opts().instant9 && opts().sfx && opts().cinema && clip.impact!=null')
    edit('if(opts().cinema && opts().sfx && clip.impact!=null)', 'if(!opts().instant9 && opts().cinema && opts().sfx && clip.impact!=null)')
    # Inclusive editor trims shared with the Ghost slider. Right endpoint is exclusive internally.
    edit("item.from=Math.min(source,item.to-.04)","item.from=Math.max(0,Math.min(Math.round(source*60)/60,item.to-1/60))")
    edit("item.to=Math.max(source,item.from+.04)","item.to=Math.min(item.duration,Math.max((Math.round(source*60)+1)/60,item.from+1/60))")
    edit("editFields('to','Out · sec',item.to,0,item.duration,.001)", "editFields('to','Last frame · sec',Math.max(0,(Math.round(item.to*60)-1)/60),0,Math.max(0,(Math.round(item.duration*60)-1)/60),.001)")
    edit("item.from=Math.min(n,item.to-.04);","item.from=Math.max(0,Math.min(Math.round(n*60)/60,item.to-1/60));")
    edit("item.to=Math.max(n,item.from+.04);","item.to=Math.min(item.duration,Math.max((Math.round(n*60)+1)/60,item.from+1/60));")
    edit("h.time>=item.from&&h.time<=item.to","h.time>=item.from-1e-8&&h.time<item.to-1e-8")
    edit("item.mark>=from && item.mark<=to ? item.mark", "item.mark>=from && item.mark<to ? item.mark")
    edit("    side.innerHTML=modeSettings()+", """    side.innerHTML=(mode==='anatomy'?hitTools9():'')+modeSettings()+""")
    edit("      case 'align':{", """      case 'hit9':{
        const hit=clipHits(item)[+button.dataset.event9];
        if(hit)scrub(fromSource(timeline.clips[i],hit.time),true);
        return;
      }
      case 'loop9':case 'compare9':return reviewTransition9(key==='compare9');
      case 'beat9':case 'beatundo9':return alignBeat9(item,key==='beatundo9');
      case 'align':{""")
    edit("    $('.ed-track').value=t;", """    $('.ed-track').value=t;
    if(mode==='anatomy'&&chosen()){
      const clip=timeline.clips[index(chosen())];
      const source=at(timeline,t)?.source||0;
      const current=clip?.hits?.findLastIndex(h=>h.time<=source+.0001);
      const old=$('.ed-hits9 [aria-pressed=true]');
      const next=$('.ed-hits9 [data-event9="'+current+'"]');
      if(old!==next){old?.setAttribute('aria-pressed','false');next?.setAttribute('aria-pressed','true')}
    }""")
    edit("  async function play(render=false,exportName='') {","  async function play(render=false,exportName='',review=null) {")
    edit('const playing=active={raf:0,prev:null,frame:null,last:project.position-.001,token:live};','const playing=active={raf:0,prev:null,frame:null,last:project.position-.001,token:live,review};')
    edit("          if(t>=timeline.length){","""          if(review&&t>=review.to){
            stop();project.position=review.from;play(false,'',review);return;
          }
          if(t>=timeline.length){""")
    edit("if(clip.start>0 && opts().transition!=='cut'){", "if(clip.start>0 && opts().transition!=='cut'&&!active?.review?.compare){")
    edit("      draw(t0,sample);", """      if(!render&&!review?.compare){
        playing.frame=await previousFrame9(t0,sample.seg.clip,timeline,seekToken);
        if(active!==playing)return;
      }
      draw(t0,sample,playing.frame);""")
    edit("        await seekVideo(sample.seg.clip.item.video,sample.source+.0004);\n        if(token===seekToken) requestAnimationFrame(()=>{if(token===seekToken)draw(project.position,sample);});","""        const previous9=await previousFrame9(project.position,sample.seg.clip,timeline,token);
        if(token!==seekToken)return;
        await seekVideo(sample.seg.clip.item.video,sample.source+.0004);
        if(token===seekToken) requestAnimationFrame(()=>{if(token===seekToken)draw(project.position,sample,previous9);});""")
    edit("    giDestroy();battleDestroy();","    cachedFade9=null;giDestroy();battleDestroy();")
    edit("              <canvas class=\"ed-preview\" aria-label=\"Video preview\"></canvas>", """              <canvas class="ed-preview" aria-label="Video preview"></canvas>
              <div class="ed-guide9" hidden aria-hidden="true"><div><span>Caption area</span><span>Controls</span></div></div>""")
    edit("    canvas.hidden=!chosen();","""    canvas.hidden=!chosen();
    const guides=$('.ed-guide9');
    guides.hidden=!(chosen()&&o.guides9&&o.vertical);
    guides.style.setProperty('--shape9',String(w/h));""")
    edit("        drawInputs(c,frameBar,i,frameBar===bar?opts:{...opts,skipBackground:true},t);","""        let area9=frameBar;
        if(portrait&&opts.safe9){
          const scaled=Math.round(frameBar.h*.84);
          const adjusted=Math.max(bar.y,Math.min(frameBar.y,h*.79-scaled));
          area9={...frameBar,x:Math.round(w*.02),w:Math.round(w*.815),h:scaled,y:adjusted};
        }
        drawInputs(c,area9,i,frameBar===bar?opts:{...opts,skipBackground:true},t);""")
    # A dual export always uses the fixed encoder even when the last single was live.
    edit("picker.hidden||project.quality!=='fixed'", "picker.hidden||(project.quality!=='fixed'&&!opts().dual9)")
    edit("if (beat && opts.snap!=='off')", "if (beat && opts.snap!=='off'&&!opts.instant9)")
    edit("const canvas=playing.frame ||= document.createElement('canvas');", """if(playing.frame===cachedFade9?.canvas)playing.frame=null;
                const canvas=playing.frame ||= document.createElement('canvas');""")
    edit("    if(active){\n      cancelAnimationFrame(active.raf);", """    if(active){
      if(active.review&&root)reviewState9();
      cancelAnimationFrame(active.raf);""")
    edit("    const playing=active={raf:0,prev:null,frame:null,last:project.position-.001,token:live,review};", """    const playing=active={raf:0,prev:null,frame:null,last:project.position-.001,token:live,review};
    if(review)reviewState9(review);""")
    # At the far end the output duration is exclusive, while the playhead still
    # needs to show the last selected sample, not the first discarded frame.
    edit("    const sample=at(timeline,project.position);\n    if(select && sample", """    const display9=project.position>=timeline.length?Math.max(0,(Math.round(timeline.length*60)-1)/60):project.position;
    const sample=at(timeline,display9);
    if(select && sample""")
    edit("        const previous9=await previousFrame9(project.position,sample.seg.clip,timeline,token);","        const previous9=await previousFrame9(display9,sample.seg.clip,timeline,token);")
    edit("draw(project.position,sample,previous9)","draw(display9,sample,previous9)")
    edit("    const point=at(timeline,project.position);\n    return point?.seg.clip.item===item?point.source:item.from;", """    const point=at(timeline,project.position);
    return point?.seg.clip.item===item?Math.min(point.source,Math.max(item.from,(Math.round(item.to*60)-1)/60)):item.from;""")
    return s
