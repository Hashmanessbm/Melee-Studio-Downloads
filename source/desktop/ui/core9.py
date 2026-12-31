"""v9 shared editor recipes, persistent preferences, activity and navigation."""
from pathlib import Path
def apply(s):
 def read(n):return Path(__file__).with_name(n).read_text(encoding='utf-8')
 def sub(a,b,count=1):
  nonlocal s
  assert s.count(a)==count,(a[:95],s.count(a))
  s=s.replace(a,b)
 sub('DESKTOP &nbsp; • &nbsp; 8.0','DESKTOP &nbsp; • &nbsp; 9.0')
 sub('</head>','<style>'+read('core9.css')+'</style></head>')
 # Wrap only player-level preferences, leaving ordinary tool preferences local.
 a=s.index('<script id="arcade-analysis">')
 b=s.index('window.Awards={mount};')
 s=s[:a]+s[a:b].replace('localStorage.','StudioPrefs.')+s[b:]
 sub('<script id="arcade-reader">','<script>'+read('state9.js')+'\n'+read('storage9.js')+'</script>\n<script id="arcade-reader">')
 sub("function go(id,focus=null){","function go(id,focus=null){\n snapshot9();")
 sub("const libraryViews=new Map();",read('scene9.js')+'\nconst libraryViews=new Map();')
 sub(" render();window.scrollTo(0,0)", """ const previous=!focus&&sceneList9.includes(mode)?scene9.get(sceneKey9(mode)):null;
 if(previous?.focus)api.focus={syncAnalysis:previous.focus};
 render();window.scrollTo(0,0);resume9(previous,$('#module'));""")
 sub(' quickSwitch(mode);',' root.dataset.scene9=sceneKey9(mode);\n if(!restoring&&!loadingCatalog)replayNotice();\n quickSwitch(mode);')
 sub("box.querySelector('[data-replay-refresh]').onclick=refreshCatalog;", """box.querySelector('[data-replay-refresh]').onclick=refreshCatalog;
   box.querySelector('.sh-library').insertAdjacentHTML('beforeend','<button type="button" class="link" data-storage9>Storage &amp; removed clips</button>');
   box.querySelector('[data-storage9]').onclick=()=>Storage9.show(api);""")
 sub('  async function rememberCut(x,range=',read('looks9.js')+'\n  async function rememberCut(x,range=')
 sub("ClipShelf.save({item:x,game,from:range.from", "ClipShelf.save({item:x,game,look:cleanLook9(opts()),from:range.from")
 sub("ClipShelf.save({item,game,...range,view:'dolphin'", """ClipShelf.save({item,game,look:cleanLook9({frameFormat:settings.frameFormat||StudioFormat.read(settings.mode),themeId:settings.theme||'',controllerStyle:settings.controllerStyle||'pastel',inputLayout:settings.layout==='none'?'classic':settings.layout,hud:settings.layout!=='none',padSticks:settings.sticks,artLevel:settings.artLevel||'theme',anatomy:!!settings.breakdown,ghost:settings.layout!=='none'&&!!settings.trails}),...range,view:'dolphin'""")
 sub('        rememberTitle(x,row);\n        const s=giState(x);','        rememberTitle(x,row);applySavedLook(row);\n        const s=giState(x);')
 sub("  const same=(a,b)=>a.from===b.from", """  function useLook(){try{return localStorage.getItem('studio-look9')!=='off'}catch{return true}}
  const same=(a,b)=>a.view===b.view&&a.camera===b.camera&&JSON.stringify(a.look||{})===JSON.stringify(b.look||{})&&a.from===b.from""")
 sub('async function save({item,game,from,to,app,name,view,previous})','async function save({item,game,from,to,app,name,view,previous,look})')
 sub('    const entry={app,name:clean(name)','    const entry={app,look,name:clean(name)')
 sub("  return {openClip,asset,","  return {useLook,openClip,asset,")
 sub("      <p class=\"sh-status\"",'''      <div class="sh-look9"><label><input type="checkbox" data-use-look9> Open with saved look</label><span>Turn off to keep the destination layout.</span><button class="link" data-storage9>Storage</button></div>
      <p class="sh-status"''')
 sub('    document.body.append(dialog);\n    q(\'[data-sh-search]\')',"""    document.body.append(dialog);
    q('[data-use-look9]').checked=useLook();
    q('[data-use-look9]').onchange=e=>{try{localStorage.setItem('studio-look9',e.target.checked?'on':'off')}catch{}};
    q('[data-storage9]').onclick=()=>{dialog.close();Storage9.show(api)};
    q('[data-sh-search]')""")
 sub('Effects follow the destination editor.','New cuts remember their display settings. Older cuts use the current layout.')
 sub('<small>${esc(r.app)} · F','<small>${esc(r.app)} · ${r.look?.frameFormat?esc(r.look.frameFormat)+" · ":""}${r.speed||1}× · F')
 # Serialize heavy jobs across editors, standalone windows and reports.
 sub(' window.Desktop={',read('jobs101.js')+'\n window.Desktop={holdJob101,')
 sub('          const total=await makeEditor().renderSnapshot(entry);',"""          entry.release101=await Desktop.holdJob101(entry.task,entry.check);
          entry.check();
          const total=await makeEditor().renderSnapshot(entry);""")
 sub('}finally{entry.snapshot=null}', '}finally{entry.release101?.();entry.release101=null;entry.snapshot=null}')
 sub('    await Promise.all([document.fonts.ready,job.prepare?.()]);check();',"""    await Promise.all([document.fonts.ready,job.prepare?.()]);check();
    job.release101=await Desktop.holdJob101(task,check);
    check();""")
 sub('    job.draw=job.prepare=null;\n    job.resolve(file||null);','    job.release101?.();job.release101=null;\n    job.draw=job.prepare=null;\n    job.resolve(file||null);')
 # A manual benchmark is a cancellable local request, independent of the modal.
 sub(' async function request(route,body,raw=false){',' async function request(route,body,raw=false,signal){')
 sub("headers:{'X-Studio-Session':secret||''},body})", "headers:{'X-Studio-Session':secret||''},body,signal})")
 sub("     if(!classic)action('test',()=>run('benchmark',true));","""     if(!classic)action('test',async()=>{
       if(StudioJobs.has('benchmark')){find('[data-perf-message]').textContent='Encoder test already running. See Activity.';return}
       const ctl=new AbortController(),begin=performance.now();
       const task=StudioJobs.start({kind:'benchmark',title:'Testing encoders',open:performancePanel,openLabel:'Performance',cancel:()=>ctl.abort()});
       const tick=()=>task.update('Waiting or testing · '+p.height+'p60 · '+((performance.now()-begin)/1000).toFixed(1)+' s · continue using Studio');
       tick();const timer=setInterval(tick,500);dlg.close();
       try{
         const info=await request('performance/benchmark',null,false,ctl.signal);
         if(ctl.signal.aborted){task.cancelled();return}
         tuning=await request('performance');
         task.done('Test complete · '+info.encoder+' · '+((performance.now()-begin)/1000).toFixed(1)+' s');
       }catch(e){if(ctl.signal.aborted)task.cancelled();else task.fail(e.message)}
       finally{clearInterval(timer)}
     });""")
 sub('return {file:video,sound,frames:j.frames,warning:j.warning,cached:j.cached};','return {file:video,sound,frames:j.frames,warning:j.warning,cached:j.cached,timing:cut?timing(performance.now()-start):lastMatch};')
 sub('  function unmount() {\n    const point=timeline', '''  function unmount() {
    const current=gi?.item||chosen(),g=gameOf(current);
    if(g&&current){
     const t=(gi?.item?gi.state.frame/60:currentSource(current))+(current.offset||0);
     const info=api.info(g.id,t);
     if(info?.input){
       const buttons=info.barrelAt?.(opts());
       // Keep the single theme sample without pinning the replay reader.
       window.Themes.lastInput9={...info,eventIndex9:undefined,barrelAt:()=>buttons};
     }
    }
    const point=timeline''')
 sub(' chooseDesign(draft,dirty);raf=requestAnimationFrame(tick);', read('theme9.js')+'\n chooseDesign(draft,dirty);raf=requestAnimationFrame(tick);')
 sub('   themeFormat=format.value;', '   themeFormat=format.value;if(comparison9.open)compare9();')
 # Compare controls exist before updateFormat() is invoked.
 a=s.index(' // The four previews share one timestamp')
 b=s.index(' chooseDesign(draft,dirty);raf=requestAnimationFrame(tick);',a)
 block=s[a:b];s=s[:a]+s[b:]
 sub(" const format=$('[data-report-format]');",block+" const format=$('[data-report-format]');")
 sub('  function modeSettings() {',read('score9.js')+'\n  function modeSettings() {')
 sub('value="${esc(o.event)}"></label>`,','value="${esc(o.event)}"></label>`+setScore9(chosen()),')
 sub("    if(d.opt==='controllerStyle'&&gi)", """    if(d.team9&&item&&['tag','opp','wins','losses'].includes(d.team9)){
      const val=t.type==='number'?Math.max(0,Math.min(99,Math.round(+t.value||0))):t.value.trim().slice(0,22);
      return editAt(item,source,()=>{item.set9={...item.set9,[d.team9]:val}});
    }
    if(d.opt==='controllerStyle'&&gi)""")
 sub("    if(key==='relay')return editAt", """    if(key==='suggestset9')return editAt(item,source,suggestSet9);
    if(key==='clearset9'&&item)return editAt(item,source,()=>{delete item.set9});
    if(key==='relay')return editAt""")
 sub('    const stats=[i,p].map((v,j)=>','''    if(opts.set9){
      const r=opts.set9;
      names[0]=(r.tag||names[0])+'  ['+(r.wins||0)+']';
      names[1]=(r.opp||names[1])+'  ['+(r.losses||0)+']';
    }
    const stats=[i,p].map((v,j)=>''')
 sub('{...opts(),battleView:battleKind(item),battleCamera:item.battleCamera', '{...opts(),set9:item.set9,battleView:battleKind(item),battleCamera:item.battleCamera')
 sub('  async function saveCut(){','  async function saveCut(asVariant=false){')
 sub('prior=s?.windows[s.active],range=cutFrames(x);','prior=asVariant===true?null:s?.windows[s.active],range=cutFrames(x);')
 sub('    const title=baseTitle(x,range);','''    const title=asVariant===true&&x.savedClip&&x.savedClip.name===baseTitle(x,range)?(baseTitle(x,range).slice(0,74)+' · '+opts().frameFormat.replace(':','x')+' '+(opts().artLevel||'')).trim():baseTitle(x,range);''')
 sub('    if(key===\'cancel\'){stop(true);return;}','''    if(key==='variant9'){if(gi)giStop();return saveCut(true)}
    if(key==='cancel'){stop(true);return;}''')

 sub("    return focus+(isCut?clipperTools():", """    const variant9=item?'<div class="ed-row gi9-looks">'+act('variant9','Save as variant','title="Keep this range as another shared clip with the current name, view and look"')+'</div>':'';
    return focus+variant9+(isCut?clipperTools():""")
 return s
