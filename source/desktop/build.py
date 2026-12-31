from pathlib import Path
import os,base64
os.chdir(Path(__file__).resolve().parent)
base=Path('../build/Melee_Studio.html')
html=base.read_text()
def source(file):
    return Path('ui/'+file).read_text()
def patch(old,new):
    global html
    assert html.count(old)==1,(old,html.count(old))
    html=html.replace(old,new)
patch('<title>Melee Studio</title>','<title>Melee Studio Desktop</title>')
patch('<aside id="sidebar">','<style>'+source('desktop.css')+'\n'+source('clips.css')+'\n'+source('finder.css')+'</style>\n<aside id="sidebar">')
patch('<div class="sidebar-foot">','<div class="sidebar-foot"><button class="nav-btn" data-ds-perf><span aria-hidden="true">⏱</span>Performance</button><button class="nav-btn" data-ds-setup><span id="desk-light"></span>Capture setup</button><button class="nav-btn" data-ds-output>Open exports ↗</button>')
patch('1.1 &nbsp; • &nbsp; LOCAL','DESKTOP &nbsp; • &nbsp; 3.0')
patch('<script id="arcade-core">','<script id="desktop-bridge">'+source('desktop.js')+'</script>\n<script id="desktop-combos">'+source('clips.js')+'\n'+source('finder.js')+'</script>\n<script id="arcade-core">')
patch('const api={esc,go,','const api={getReplayFile:id=>pool.get(id)?.file,esc,go,')
patch("home:['Overview'],library:","home:['Overview'],clips:['Combo finder','Choose a sequence, trim it to the frame and record gameplay with Slippi Playback.'],library:")
patch("btn('home')+btn('library')","btn('home')+btn('clips')+btn('library')")
patch("ic(id,17)+tools[id][0]","ic(id==='clips'?'montage':id,17)+tools[id][0]")
patch("if(mode==='home')home(root);","if(mode==='home')home(root);\n else if(mode==='clips')cleanup=DesktopClips.mount(root,api);")
patch("side();refresh();mode=Object.hasOwn","side();refresh();Desktop.connect(api);mode=Object.hasOwn")
patch("await importFiles(files);if(!isEditor(mode))go('library');else render();","await importFiles(files);if(mode==='home'||mode==='clips')go('clips');else if(!isEditor(mode))go('library');else render();")
patch("""<button class="btn primary" data-video>'+ic('cinema',17)+'Open footage""","""<button class="btn primary" data-go="clips">Find combos</button><button class="btn" data-video>'+ic('cinema',17)+'Open footage""")
patch("window.Editor={mount,unmount,addFiles};",source('bridge.js')+'\n  window.Editor={mount,unmount,addFiles,importCaptured};')
patch("function fixedRender(){","function fixedRender(requested=null){")
patch("const only=project.only&&project.items.length>1;\n    const seq=only?compose([chosen()],opts(),project.track):timeline;",'const only=!!requested||(project.only&&project.items.length>1);\n    const seq=only?compose(requested||[chosen()],opts(),project.track):timeline;')
patch("check();saveBlob(blob,fileBase()+'.mp4');","check();return await saveBlob(blob,fileBase()+'.mp4');")
patch("if(!rec.canceled && token===live)showError(e.message||'MP4 rendering failed.');","if(requested)throw e; if(!rec.canceled && token===live)showError(e.message||'MP4 rendering failed.');")
patch("function saveBlob(blob,name){","async function saveBlob(blob,name){")
patch("receipt();\n    const a=document.createElement('a');","receipt();\n    if(await Desktop.save(blob,name))return true;\n    const a=document.createElement('a');")
patch("   a.click();\n  }catch(e){if(!cancel)","   if(await Desktop.save(blob,a.download)){msg.textContent='Saved to your export folder.';a.textContent='Download a copy'}else a.click();\n  }catch(e){if(!cancel)")
patch("block('Replay sync',link)",'''block('Replay sync',link+(game && api.getReplayFile(game.id)?`<div class="ed-row ds-record">${act('ds-play','Play in Dolphin')}${act('ds-capture','Record trim')}</div><p>Use the current In and Out points for gameplay.</p>`:''))''')
patch("    if(!item)return;\n    switch(key){","    if(!item)return;\n    if(key==='ds-play'||key==='ds-capture')return desktopRange(item,key);\n    switch(key){")
patch("video.duration<.04","video.duration<.015")
patch('Start with a Slippi replay. Add the matching video for gameplay.', 'Add a replay, then use Record trim for gameplay or add your own video.')
patch('Keep this tab open. A replay alone exports a visualization.', 'Keep this window open. Use Record trim to turn a linked replay into gameplay before exporting.')
patch('Select a player in Replay sync. A replay alone shows inputs and positions. Add footage to show gameplay.', 'Choose your player, trim a range, then use Record trim under Replay sync to capture gameplay.')
patch('Use desktop Chrome or Edge. Open footage to start editing, or choose Add replays for a singles library. To scan an entire folder, open Replay library and select Scan folder. Files stay on this device.', 'Open <b>Capture setup</b> to check Slippi Playback Dolphin, your NTSC 1.02 game image and the export folder. In <b>Combo finder</b> drop .slp singles replays or select <b>Scan Slippi folder</b>. You can also open your own footage. Files stay on this PC.')
patch('<h3>2 &nbsp; Connect a recording and replay</h3>', '<h3>2 &nbsp; Record a combo</h3><p>Choose a highlight and set the first and last frames. The preview shows replay data. <b>Play in Dolphin</b> opens the game. <b>Record to editor</b> captures real gameplay with synced inputs. Check multiple highlights to export separate MP4 files or combine them. With a replay loaded, <b>Capture setup</b> offers a two-second test recording.</p><h3>Using existing recordings</h3>')
patch('Game footage needs a separate video recording.', 'Choose <b>Record trim</b> under Replay sync to capture the selected range in Dolphin.')
patch('Preview the downloaded file before sharing.', 'Select <b>Open exports</b> to find your finished MP4s. Clean captures stay in the Sources subfolder. If your export folder is unavailable, check browser downloads.')
patch('Footage, music and the timeline are session-only.', 'The current timeline and imported media links last until you close the window. Saved captures and exports remain on disk.')
patch("const fileBase=()=> 'Arcade-'+mode+'-'+new Date().toISOString().replace(/[:.]/g,'-');","const fileBase=()=> ({cinema:'Combo_Cinema',rhythm:'Rhythm_Arcade',ghost:'Ghost_Inputs',anatomy:'Combo_Anatomy',broadcast:'Retro_Broadcast',vertical:'Vertical_Arcade',montage:'Montage_Factory'})[mode]||'Clip';")
# Ghost Inputs preview, alternatives for controller art and theme rendering.
patch('<script id="arcade-effects">','<script id="desktop-controller">'+source('pads.js')+'</script>\n<script id="arcade-effects">')
patch('{padSticks:show,theme:t}', '{padSticks:show,theme:t,controllerStyle:opts.controllerStyle}')
patch("inputLayout:'classic',padSticks:true,motion:","inputLayout:'classic',padSticks:true,controllerStyle:'original',motion:")
patch('x.padSticks=src.padSticks!==false;',"""x.padSticks=src.padSticks!==false;
 x.controllerStyle=choose(src.controllerStyle,['pastel','minimal','original'],'original');""")
patch("check('padSticks','Show analog sticks on the controller')","sel('controllerStyle','Controller style',{pastel:'Pastel Pop',minimal:'Minimal',original:'Classic'})+check('padSticks','Show analog sticks on the controller')")
patch('t.padSticks=draft.padSticks;', 't.padSticks=draft.padSticks;t.controllerStyle=draft.controllerStyle;')
patch("project.opts[id] ||= defaults(id);","project.opts[id] ||= id==='ghost'?Object.assign(defaults(id),giPreferences()):defaults(id);")
patch("      (layout!=='classic'?'<label class=\"ed-check\">","      (layout!=='classic'?optSelect('Controller style','controllerStyle',[['','Theme default'],...giStyles]):'')+\n      (layout!=='classic'?'<label class=\"ed-check\">")
patch("    side.innerHTML=modeSettings()", "    if(gi){side.innerHTML=giSettings();giPaintLooks();side.scrollTop=y;return}\n    side.innerHTML=modeSettings()")
patch("ctx=$('.ed-preview').getContext('2d',{alpha:false});","ctx=$('.ed-preview').getContext('2d',{alpha:false});\n    if(mode==='ghost')giInit();")
patch("    receipt();\n    if(repaint) scrub(project.position);","    receipt();\n    if(gi){giRemember();giSync()}\n    if(repaint) scrub(project.position);")
patch("    const source=v && !record?.offline?v.currentTime:sample.source,","    const source=v && !record?.offline&&!sample.ghostFrame?v.currentTime:sample.source,")
patch('  function scrub(t,select=false) {', """  function scrub(t,select=false) {
    if(gi){if(giReady()&&!record)giSeek(gi.state.frame);return}""")
patch('  function stop(cancel=false) {','  function stop(cancel=false) {\n    if(gi)giStop();')
patch("    if(key==='export'){\n      if(active) stop();","    if(key==='export'){\n      if(gi)return giExport(false);\n      if(active) stop();")
patch("    if(!item) return 0;\n    const point=at(timeline,project.position);","    if(!item) return 0;\n    if(gi?.item===item)return gi.state.frame/60;\n    const point=at(timeline,project.position);")
patch("      if(item.file && project.game){","      if(item.file && item.giAudio!==null && project.game){")
patch('await context.decodeAudioData(await item.file.arrayBuffer())','await context.decodeAudioData(await (item.giAudio||item.file).arrayBuffer())')
patch('      const candidates=added.length?added:[...new Set([...(old?.video?[old]:[]),...unlinked])];',"""      const candidates=added.length?added:gi&&ids.length&&!unlinked.length?[]:[...new Set([...(old?.video&&!old.giGenerated?[old]:[]),...unlinked])];""")
patch("""          const prior=virtual.find(x=>x.gameId===id);
          await link(id,item);
          if(prior){
            item.offset=prior.from;""", """          const prior=gi&&old?.gameId===id&&virtual.includes(old)?old:virtual.find(x=>x.gameId===id);
          if(gi&&item.gameId===id)continue;
          await link(id,item);
          if(prior&&item.gameId===id){
            if(gi)giPairVideo(item,prior);
            else item.offset=prior.from;""")
patch('      let item=project.items.find(x=>!x.video&&x.gameId===id);','      let item=project.items.find(x=>(!x.video||gi&&x.giGenerated)&&x.gameId===id);')
patch("if(first)messages.unshift('Choose your player, trim a range, then use Record trim under Replay sync to capture gameplay.');","if(first&&!gi)messages.unshift('Select a player in Replay sync. Open Ghost Inputs to watch and clip your match.');")
patch("    if(!target?.video) {","    if(!target?.video || (gi && target.giGenerated)) {")
patch("return target?.video?target:chosen();","return target?.video&&!(gi&&target.giGenerated)?target:chosen();")
patch("    if('queue' in d)return selectClip", "    if(d.opt==='controllerStyle'&&gi){opts().hud=true;if((opts().inputLayout||currentTheme?.inputLayout||'classic')==='classic')opts().inputLayout='pad'}\n    if('queue' in d)return selectClip")
patch("    const extras=$('.ed-extras')?.open;","    const extras=Array.from(root.querySelectorAll('.ed-extras')).map(x=>x.open);")
patch("    if(extras)$('.ed-extras').open=true;","    root.querySelectorAll('.ed-extras').forEach((x,i)=>x.open=!!extras[i]);")
patch("    const point=timeline && at(timeline,project.position);","    giDestroy();\n    const point=timeline && at(timeline,project.position);")
patch("        await link(focus.id,target,focus.frame);","""        const match=await link(focus.id,gi?null:target,focus.frame);
        if(gi&&match){
          if(focus.range){match.from=(focus.range.startFrame+123)/60;match.to=Math.min(match.duration,(focus.range.endFrame+124)/60)}
          const s=giState(match);
          s.frame=Math.round(match.from*60);s.active=-1;
        }""")
patch("project.position=target?.video?fromSource(clip,source):clip.start;\n        }\n      });\n    }else if(project.items", "project.position=!gi&&target?.video?fromSource(clip,source):clip.start;\n        }\n      });\n    }else if(project.items")
patch("  window.Editor={mount,unmount,addFiles,importCaptured};",source('finder_take.js')+"\n"+source('ghost.js')+"\n  window.Editor={mount,unmount,addFiles,importCaptured};")
patch("Trace both sticks with fading trails and live buttons.", "Watch Slippi replays, select combos and export gameplay with live inputs.")
ink=source('solid.js').replace('__SOLID_WASM__',base64.b64encode(Path('model/solid_view.wasm').read_bytes()).decode())
patch(" window.Desktop={",ink+"\n"+source('performance.js')+"\n"+source('render_jobs.js')+"\n"+source('prepare.js')+"\n window.Desktop={")
assert html.count('window.Solid=Object.freeze')==1
patch('<script id="arcade-editor">','<script id="desktop-trim">'+source('trim.js')+'</script>\n<script id="arcade-editor">')
patch('<aside id="sidebar">','<style>'+source('ghost.css')+'\n'+source('trim.css')+'</style>\n<aside id="sidebar">')

import re,sys
main='ghost' if '--ghost' in sys.argv else sys.argv[sys.argv.index('--program')+1] if '--program' in sys.argv else ''
single=bool(main)
def splice(a,b,repl):
    global html
    l=html.index(a)
    r=html.index(b,l+len(a))
    html=html[:l]+repl+html[r:]
def script(name):
    return '<script id="desktop-'+name+'">\n'+source(name+'.js')+'\n</script>\n'
# Extend the replay reader, which runs both on the UI thread and in a worker.
patch(' let idx=new Int32Array(4*8192)', source('platforms.js')+'\n let idx=new Int32Array(4*8192)')
patch('let cmd=b[p],size=sizes[cmd];if(!size||p+size>end)break;', '''let cmd=b[p],size=sizes[cmd];if(!size||p+size>end)break;
  if(cmd===55||cmd===58||cmd===63||cmd===64||cmd===65)stageData(cmd,p,size);''')
patch('return {players,last,stage,date,input,post,name,edge:', 'return {players,last,stage,stageId,platformsAt,date,input,post,name,edge:')
patch('return {state:u(t+8),x:float(t+10)', '''return {internal:b[t+7],actionFrame:sizes[56]>=38?v.getFloat32(t+34):undefined,shield:float(t+26),
   air:sizes[56]>47?!!b[t+47]:undefined,ground:sizes[56]>=50?u(t+48):undefined,
   jumps:sizes[56]>50?b[t+50]:undefined,animation:sizes[56]>=81?v.getUint32(t+77):undefined,
   actionInstance:sizes[56]>=85?u(t+83):undefined,inHitlag:sizes[56]>39&&!!(b[t+39]&0x20),
   hitlag:sizes[56]>=77?float(t+73):0,state:u(t+8),x:float(t+10)''')
# Follower records occupy a separate channel from the leader's post frame.
patch(' let idx=new Int32Array(4*8192)', ' const followerRecords=new Map();\n let idx=new Int32Array(4*8192)')
patch('  if((cmd===55||cmd===56)&&!b[p+6]){', '''  if(cmd===56&&b[p+6]){
    const f=i32(p+1)+123,k=ports[b[p+5]];
    if(f>=0&&f<432000&&k>=0)followerRecords.set(f*2+k,p);
  }
  if((cmd===55||cmd===56)&&!b[p+6]){''')
patch(' function post(f,k){\n  const t=idx[4*f+2*k+1];', ' function post(f,k,follower=false){\n  const t=follower?followerRecords.get(f*2+k):idx[4*f+2*k+1];')
patch('function info(src,game,sec){', source('pose.js')+'\nfunction info(src,game,sec){')
patch('return {frame,port:game.me.port,lastTechnique:', '''return {frame,gameId:game.id,...actorPose(src,i,k,a),stageId:src.stageId,platforms:src.platformsAt?.(frame)||{},cameraTrail:cameraSeries(src,i,k),port:game.me.port,lastTechnique:''')
patch('opponent:{port:game.opp.port,character:game.opp.character,tag:game.opp.tag,percent:b.percent', 'opponent:{...actorPose(src,i,1-k,b),port:game.opp.port,character:game.opp.character,tag:game.opp.tag,percent:b.percent')
patch('<aside id="sidebar">','<style>'+source('battle.css')+'</style>\n<aside id="sidebar">')
patch('<script id="arcade-effects">',script('sound')+script('replay_surfaces')+script('stage')+'<script id="arcade-effects">')
patch('<script id="arcade-core">',script('watch')+'<script id="arcade-core">')
patch('  window.Editor={mount,unmount,addFiles,importCaptured};',source('battle.js')+'\n  window.Editor={mount,unmount,addFiles,importCaptured};')
patch("if(String(opts.broadcast)==='1999')crt(c,game);","if(source&&String(opts.broadcast)==='1999')crt(c,game);")
# A single volume level after the recording branch keeps preview mute independent.
patch('output.connect(audio.destination);',"""const speakers=audio.createGain();
      speakers.gain.value=GameSound.read();
      GameSound.follow(level=>speakers.gain.setValueAtTime(level,audio.currentTime));
      output.connect(speakers);speakers.connect(audio.destination);""")
patch("return block('Audio mix',","return block('Export audio mix',")
patch("if(mode==='ghost')giInit();","battleInit();if(mode==='ghost')giInit();")
patch("    giDestroy();","    giDestroy();battleDestroy();")
patch("    const all=timeline.clips;","    battleControls();\n    const all=timeline.clips;")
patch('Selected clip · ${i+1}',"${gi?'Match':'Selected clip'} · ${i+1}")
patch('{...opts(),ghost:opts().hud&&opts().ghost,theme:currentTheme}',"{...opts(),battleView:battleKind(item),battleCamera:item.battleCamera||'fixed',ghost:opts().hud&&opts().ghost,theme:currentTheme}")
patch('const valid=video&&(video.readyState==null||video.readyState>=2);',"""if(opts.battleView==='dots'||opts.battleView==='models'||opts.battleView==='silhouette')video=null;
      const valid=video&&(video.readyState==null||video.readyState>=2);""")
patch('}else monitor(c,game,i,t,zoom-1);', '''}else if(replay){
        c.save();try{ReplayStage.draw(c,game,i,t,opts)}finally{c.restore()}
      }else monitor(c,game,i,t,0);''')
patch('        if(gi&&match){','''        if(match&&focus.battleView){
          if(focus.battleView!=='dolphin'||gi||match.video)match.battleView=focus.battleView;
          if(focus.battleCamera)match.battleCamera=focus.battleCamera;
          if(!gi&&!match.video&&focus.battleView==='dolphin')setTimeout(()=>{if(root&&chosen()===match)battleChoose('dolphin')},0);
        }
        if(gi&&match){''')
patch('    item.audioNode?.disconnect();','    if(item.otherTake)dispose(item.otherTake);\n    item.audioNode?.disconnect();')
patch("        if(item.video){item.gameId='';item.offset=0;refresh();return;}","        if(item.video){releaseReplay(item);refresh();return;}")
patch("    if(!target?.video || (gi && target.giGenerated)) {","    if(!target?.video || target.giGenerated) {")
patch("(!x.video||gi&&x.giGenerated)&&x.gameId===id", "(!x.video||x.giGenerated)&&x.gameId===id")
patch("return target?.video&&!(gi&&target.giGenerated)?target:chosen();", "return target?.video&&!target.giGenerated?target:chosen();")
splice('async function openGame(id,frame){','function help(){', '''async function openGame(id,frame){
 return MatchWatch.open(id,frame,api,{modal,closeModal,toast,ic,esc,standalone:%s});
}
'''%('true' if single else 'false'))
patch("      if(target.gameId!==id)target.offset=0;","""      if(target.gameId!==id){
        releaseReplay(target);
        if(gi&&cue==null)target.offset=giCaptureOffset(target,game)??0;
      }""")
patch("    if(!target?.video || target.giGenerated) {", """    if(target?.giGenerated&&target.otherTake&&target.gameId!==id)releaseReplay(target);
    if(!target?.video || target.giGenerated) {""")
patch("x.gameId='';x.offset=0;return !!x.video;","releaseReplay(x);return !!x.video;")
patch("item.gameId='';return !!item.video;","releaseReplay(item);return !!item.video;")
splice("  function positionMap(c,i,t,zoom) {","  function monitor(c,box,i,t,zoom) {","")
splice("      if(num(i.x)&&num(i.y)&&num(i.opponent?.x)&&num(i.opponent?.y)) {", "      const active=num(i.frame),y=h/2;","")
# Live playback never needs a separate Dolphin window.
patch("if(key==='ds-play')return Desktop.play(range);","if(key==='ds-play')return battleChoose('dolphin');")
patch("${act('ds-play','Play in Dolphin')}${act('ds-capture','Record trim')}","${act('ds-capture','Capture selected frames')}")
patch("Use the current In and Out points for gameplay.", "For the whole match, choose Dolphin above the player.")
html=html.replace('use Record trim for gameplay','choose Dolphin to see gameplay').replace('Use Record trim to turn a linked replay into gameplay before exporting.','Choose Dolphin above the player to load gameplay.').replace('then use Record trim under Replay sync to capture gameplay.','then choose Dolphin to load gameplay.')
# The data camera intentionally remains fixed until Follow is selected.
guide="""function help(){
 modal('Quick guide',`<h3>1 &nbsp; Watch a match</h3>
 <p>Drop one or more uncompressed singles .slp files on Ghost Inputs. Select a player and a match. <b>Dolphin</b> prepares a video from your local game image once and plays it right in the editor. Capture setup shows the paths Studio uses. Reopening a prepared replay can reuse its clean video in Sources.</p>
 <p><b>Silhouettes</b> is the default for unrendered matches with a supported game image. Otherwise <b>Dots</b> marks player positions. The lines show the available stage collision surfaces. Some positions are approximate. Use Fixed to keep the stage still or Follow to track the players. Choose Dolphin for the actual game graphics and camera. Sample matches support data views only.</p>
 <p><b>Silhouettes</b> draws a single flat color on each fighter from your local uncompressed US 1.02 game image. Set it under Capture setup. Choose the color swatch for each port. This view works without launching Dolphin. Some animations are estimated on older replays or unsupported moves.</p>
 <h3>2 &nbsp; Choose your clip</h3>
 <p>In Ghost Inputs, drag the green handles or use Set start (I) and Set end (O). Both frames are included. Play pauses on the green end frame. Press Play again to continue past it. Preview clip starts at the green start handle and plays through the end. Use the arrow buttons to move one frame and Loop to repeat.</p>
 <p>Choose a controller thumbnail and a layout, or switch off Show inputs. The volume and mute above the player only affect listening. Use Export audio mix to adjust your file.</p>
 <h3>3 &nbsp; Save MP4s</h3>
 <p><b>Export MP4</b> saves the current selection. Use Add clip to keep several selections, then Export all MP4s to save them separately. Open exports shows the destination. Export your clips before closing. The saved gameplay stays on disk, while the timeline is temporary.</p>
 <p>For existing footage, add a video and its matching replay. Use Fine-tune sync for small offsets. The first Slippi frame is −123. Its time in seconds is (frame + 123) / 60.</p>
 <div class="row"><button class="btn primary" data-go="ghost">Ghost Inputs</button><button class="btn" data-go="library">Replay library</button></div>`)
}
"""
splice('function help(){',"document.addEventListener('click',e=>{\n const t=e.target.closest('button');if(!t)return;const d=t.dataset;",guide)
# Version 4 editors and persistent cuts. All editions use the same HTTP API.
patch(" ghost:'M8 19", """ clipper:'M4 3a3 3 0 1 0 .01 6A3 3 0 1 0 4 3M4 15a3 3 0 1 0 .01 6A3 3 0 1 0 4 15M6 8l15 12M6 16L21 4',
 shelf:'M3 6h18v15H3zM6 3h12M10 10l5 3.5-5 3.5z',
 ghost:'M8 19""")
patch(" ghost:['Ghost Inputs',", """ clipper:['Melee Clipper','Mark exact frames and save editable cuts across your desktop apps.','#bcf55c'],
 ghost:['Ghost Inputs',""")
patch("const groups=[['Create',['cinema'", "const groups=[['Create',['clipper','cinema'")
patch('13 tools','14 tools')
patch("DESKTOP &nbsp; • &nbsp; 3.0","DESKTOP &nbsp; • &nbsp; 6.0")
patch('<aside id="sidebar">','<style>'+source('shelf.css')+'</style>\n<aside id="sidebar">')
patch('<script id="arcade-core">',script('shelf')+'<script id="arcade-core">')
patch("Desktop.connect(api);mode=", """Desktop.connect(api);ClipShelf.connect(api,groups[0][1].filter(isEditor).map(k=>[k,tools[k][0]]),isEditor('%s')?'%s':'ghost');mode="""%(main,main))
patch("window.Editor={mount,unmount,addFiles,importCaptured};",source('cuts.js')+"\n  window.Editor={mount,unmount,addFiles,importCaptured,openShared,pauseForShelf,catalogReady};")
patch("battleInit();if(mode==='ghost')giInit();","battleInit();setupNames();if(mode==='ghost'||mode==='clipper')giInit();")
patch("if(gi){giRemember();giSync()}","if(gi){if(mode==='ghost')giRemember();giSync()}syncNames();")
patch('giPaintLooks();side.scrollTop=y;',"""giPaintLooks();ClipShelf.recent($('[data-sh-latest]'));side.scrollTop=y;""")
patch("Object.assign(defaults(id),giPreferences()):defaults(id);","Object.assign(defaults(id),giPreferences()):id==='clipper'?Object.assign(defaults(id),{inputLayout:'pad',controllerStyle:'pastel',padSticks:true,themeId:'bare',hud:false}):defaults(id);")
patch("        if(gi&&match){\n          if(focus.range){match.from=", """        if(gi&&match){
          if(focus.range){match.clipName=focus.range.name||'';match.typedName=!!match.clipName;match.savedClip=null;match.from=""")
patch('<div class="ed-note" role="status"', '<div class="sh-warning" role="alert" hidden></div><div class="ed-note" role="status"')
patch("""${act('export','Export MP4','class="btn primary" data-need')}""","""<label class="sh-title"><input type="text" autocomplete="off" spellcheck="false" maxlength="96" data-clip-name aria-label="Clip name" placeholder="Clip name (optional)"><span>.mp4</span></label>
        ${act('export','Export MP4','class="btn primary" data-need')}""")
patch("""<strong class="ed-filename" title="${esc(item.name)}">${esc(item.name)}</strong>""","""<strong class="ed-filename" title="${esc(item.name)}">${esc(item.name)}</strong>
         <label class="ed-field" hidden>Clip name<input data-cut-name type="text" maxlength="96" placeholder="Optional name for this cut"></label>
         ${act('save-cut','＋ Add clip to Shared clips')}""")
patch("    if(key==='ds-play'||key==='ds-capture')return desktopRange(item,key);","    if(key==='save-cut')return saveCut();\n    if(key==='ds-play'||key==='ds-capture')return desktopRange(item,key);")
patch("    if('only' in d){project.only=t.checked;return;}","    if('only' in d){project.only=t.checked;syncNames();return;}")
patch("project.quality=t.value;timelineUI();return;","project.quality=t.value;timelineUI();syncNames();return;")
patch("      if(active) stop();\n      if(project.quality==='fixed')fixedRender();else play(true);return;", "      return exportTimeline();")
patch("function fixedRender(requested=null){","function fixedRender(requested=null,exportName='',share=false){")
patch("      dialog.showModal();progress(0);","""      dialog.showModal();progress(0);
      if(share){
        dialog.querySelector('h3').textContent='Saving cuts and preparing MP4';
        for(const {item} of seq.clips){
          const target=gi?chosen():item;
          await saveForExport(target,cutFrames(item),seq.clips.length===1?exportName:baseTitle(item));
          check();
        }
      }""")
patch("check();return await saveBlob(blob,fileBase()+'.mp4');","check();return await saveBlob(blob,(ClipShelf.clean(exportName)||fileBase())+'.mp4');")
patch("    if(await Desktop.save(blob,name))return true;", """    const result=await Desktop.save(blob,name);
    if(result){download.name=result.name;download.saved=true;receipt();return true}""")
patch('download="${download.name}">Save last export ·', '''download="${esc(download.name)}">${download.saved?'Download another copy':'Save last export'} ·''')
patch("async function play(render=false)","async function play(render=false,exportName='')")
patch("if(render) startCapture();","if(render) startCapture(exportName);")
patch("function startCapture()","function startCapture(exportName)")
patch("const chunks=[], filename=fileBase(),duration=", "const chunks=[], filename=exportName||fileBase(),duration=")
patch("record=null;dialog.close();", "record=null;dialog.close();syncNames();")
patch("if(rec.offline){record=null;$('.ed-dialog')?.close();", "if(rec.offline){record=null;syncNames();$('.ed-dialog')?.close();")
patch("if(record===rec) record=null;", "if(record===rec){record=null;syncNames()}")
patch("function library(root){", """function library(root){
 if(restoring&&!demo){
   root.innerHTML='<section class="libbox" aria-busy="true"><div class="row spread"><div><h2>Opening replay library</h2>'+
     '<p class="dim" data-library-opening>'+esc(openingDetail||'Checking saved replays…')+'</p>'+
     '<p class="dim">'+(Desktop.shared?'Studio reads replays in place from your installed library. Nothing is imported into the private library.':'Studio is opening the copies on this PC. Wait for loading to finish before adding the same files again.')+'</p></div>'+
     '<div class="row"><button class="btn primary" data-add>'+ic('upload',16)+'Add files</button>'+
     '<button class="btn" data-folder>'+ic('folder',16)+'Choose folder</button></div></div></section>';
   paintOpeningBadge();
   if(Desktop.hasShared)describeSource(root);
   return;
 }
 const bytes=Array.from(real.values()).reduce((sum,x)=>sum+(x.file?.size||0),0);
 const size=bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':bytes>=1e6?(bytes/1e6).toFixed(2)+' MB':Math.ceil(bytes/1000)+' KB';""")
patch("""+(!db?' (unavailable)':'')+'</label>'+(real.size?""", """+(!db?' (unavailable)':'')+(real.size?' · '+size+' in replay files, plus analysis data':'')+'</label>'+(real.size?""")
patch("if(working)return;\n  working=true;", """if(working)return;
  const custom=window.ClipShelf?.clean(document.querySelector('[data-report-name]')?.value);
  if(custom)filename=custom+'.mp4';
  working=true;""")
patch("offset:item.offset});\n          project.items.splice", "offset:item.offset,clipName:item.clipName||'',savedClip:null,fromShelf:false,battleView:item.battleView,battleCamera:item.battleCamera,giGenerated:item.giGenerated,giAudio:item.giAudio,dolphinSegment:item.dolphinSegment});\n          project.items.splice")
patch("Drop game footage, music or .slp files here. Media stays in this tab.","Drop footage, music or .slp files here. Add clip saves an editable cut on this PC.")
patch('Clear the clip list? Original files stay on your device.', 'Clear the timeline? Your saved clips and original files will stay in place.')
patch('In Ghost Inputs, drag the green handles','In Melee Clipper or Ghost Inputs, drag the green handles')
patch('Export your clips before closing. The saved gameplay stays on disk, while the timeline is temporary.', '''Give the cut an optional name beside Export MP4. Click once to export immediately. Blank names use the source and frame range. A number is added for repeats.</p>
 <p><b>Shared clips</b> is available in every desktop app on this Windows account. Open a cut to reuse its media, frames and player in the editor you choose. Source files are copied locally once for reuse. Controller layouts, effects and music belong to the current editor. Use Update clip to change a saved selection or New selection to make another. Closing clears the working timeline, while saved cuts stay available.''')

report_field='<input type="text" data-report-name maxlength="96" autocomplete="off" aria-label="MP4 name" placeholder="MP4 name (optional)">'
patch("button('quick','Apply')+button('mp4'", "button('quick','Apply')+'"+report_field+"'+button('mp4'")
patch('<button type="button" class="btn primary" data-act="mp4"', report_field+'<button type="button" class="btn primary" data-act="mp4"')
patch("+(isArcade?'':'<div class=\"aw-buttons\" style=\"margin-left:auto\">", " + '"+report_field+"' + (isArcade?'':'<div class=\"aw-buttons\" style=\"margin-left:auto\">")
# Shared desktop replay catalog, including the former browser opt-in library.
patch("let db,remember=false,restoring=true;", "let db,remember=true,restoring=true;")
patch("getReplayFile:id=>pool.get(id)?.file,esc,go,", "getReplayFile:id=>pool.get(id)?.file||pool.get(id)?.source,replayFile,esc,go,")
# Scope the splice to the core's IndexedDB setup only.
idx=html.index('const req=q=>new Promise((res,rej)=>{q.onsuccess=')
l=html.index('async function setup(){',idx)
r=html.index('const identity=p=>',l)
html=html[:l]+source('recovery.js')+'\n'+source('replaydb.js')+'\n'+html[r:]
patch('const src=Replays.index(await en.file.arrayBuffer(),en.raw.name);','const src=Replays.index(await (await replayFile(id)).arrayBuffer(),en.raw.name);')
patch(' processing=true;stopped=false;alertLog=[];', ' processing=true;stopped=false;alertLog=[];await statusPreference();')
patch("""    if(!real.has(raw.id)){
     const entry={raw,file};real.set(raw.id,entry);
     if(remember&&!saveFail)try{await store('replays',raw.id,entry)}catch{saveFail=true}
    }""","""    const entry=real.get(raw.id)||{raw,file};
    entry.file ||= file;real.set(raw.id,entry);
    if(remember&&!saveFail&&!entry.remembered)try{await storeEntry(entry)}catch(e){saveFail=true;catalogMessage=e.message}""")
patch('Browser storage full. Some replays are session only.', 'Some replays could not be saved. Check Replay library.')
patch("if(remember)store('settings','player',player).catch(()=>{})","if(remember)setPlayerPreference()")
patch('render();setup();','render();startup=setup();')
patch("x.file?.size||0", "x.size||x.file?.size||0")
patch("Remember replays in this browser", "Remember replays on this PC")
patch(" if(persist)persist.onchange=async()=>{persist.disabled=true;try{await toggleStore(persist.checked)}catch{toast('Storage change failed. Check free space and browser permissions.');persist.checked=remember;persist.disabled=false}};", """ if(persist){
   persist.onchange=async()=>{persist.disabled=true;try{await toggleStore(persist.checked)}catch(e){toast(e.message);persist.checked=remember;persist.disabled=false}};
   const box=root.querySelector('.libbox');
   box.insertAdjacentHTML('beforeend','<div class="row spread sh-library"><span>Shared across desktop apps on this Windows account</span><button class="link" type="button" data-replay-refresh>Refresh library</button></div>');
   mountRecovery(box);
   box.querySelector('[data-replay-refresh]').onclick=refreshCatalog;
 }""")
patch("This removes all imported match data and saved replay copies from this browser. Your original .slp files are untouched. Replay links in the editor will be cleared.","This clears remembered matches across all desktop apps on this Windows account. Original .slp files and Shared clips are preserved. Current editor replay links will be cleared.")
splice("   $('#confirmClear').onclick=async()=>{",'\n }\n});\n$(\'#menu\')',"   $('#confirmClear').onclick=clearCatalog;")


patch("const video=document.createElement('video'), url=URL.createObjectURL(file);","const video=document.createElement('video'), url=file.streamURL||URL.createObjectURL(file);")
# V5. Keep v4 as the explicit Classic branch.
start=html.index(' if(!window.VideoDecoder||!file||!video')
end=html.index(' if(!info||info.isFragmented',start)
html=html[:start]+source('range.js')+html[end:]
patch('s.offset+s.size>bytes.byteLength','s.offset+s.size>file.size')
patch('data:new Uint8Array(bytes,s.offset,s.size)','data:await sampleBytes(s)')
patch('async function audioMix(frames,check,timeline) {','async function audioMix(frames,check,timeline,shared) {')
patch('decoded.set(item.file, await context.decodeAudioData(await (item.giAudio||item.file).arrayBuffer()));',"""
            const decode=async()=>context.decodeAudioData(await (item.giAudio||item.file).arrayBuffer());
            if(shared&&!shared.has(item.file))shared.set(item.file,decode());
            decoded.set(item.file,await (shared?shared.get(item.file):decode()));
          """)
patch("async function fixedRender(requested=null,exportName='',share=false){",source('batch.js')+"""  async function fixedRender(requested=null,exportName='',share=false,batch=null){""")
patch("if(record || active || job || !chosen())return;","if((record&&!batch) || active || job || !chosen())return;")
patch("const token=live,rec=record={offline:true,canceled:false};","const token=live,rec=batch?.rec||(record={offline:true,canceled:false});")
patch("const canvas=ctx.canvas;\n    const {width,height}=canvas;","const painter=batch?.target||ctx,canvas=painter.canvas;\n    const {width,height}=canvas;")
patch("dialog.querySelector('h3').textContent='Preparing MP4';","if(!batch){\n      dialog.querySelector('h3').textContent='Preparing MP4';")
patch('dialog.showModal();progress(0);\n      if(share){','dialog.showModal();progress(0);\n      }\n      if(share){')
patch('await audioMix(frames,check,seq)','await audioMix(frames,check,seq,batch?.audio)')
start=html.index('  function draw(t,sample=at(timeline,t),prevFrame,decoded,seq=timeline) {')
end=html.index('  async function seekVideo(video,t)',start)
html=html[:start]+html[start:end].replace('ctx','painter').replace('seq=timeline) {','seq=timeline,painter=ctx) {')+html[end:]
# A paused image can be within 3 ms of the target but still one frame early.
patch('Math.abs(video.currentTime-value)<.003 && video.readyState>=2',
      'Math.abs(video.currentTime-value)<.003 && Math.floor(video.currentTime*60)===Math.floor(value*60) && video.readyState>=2')
patch('draw(t,point,fade,image,seq);','draw(t,point,fade,image,seq,painter);')
patch("if(only){\n            dialog.querySelector('progress')","if(batch)return batch.update(n,total);\n          if(only){\n            dialog.querySelector('progress')")
patch('check();return await saveBlob(blob,(ClipShelf.clean(exportName)','check();if(batch)return blob;return await saveBlob(blob,(ClipShelf.clean(exportName)')
patch('if(record===rec){\n        record=null;dialog.close();syncNames();','if(!batch&&record===rec){\n        record=null;dialog.close();syncNames();')
patch('''      let count=0;
      for(const w of ranges){
        if(g!==gi||x!==chosen())break;
        const clip={...x,from:w.from/60,to:(w.to+1)/60};
        if(!await fixedRender([clip],w.name,!all))break;
        count++;
      }''',"""      const cuts=ranges.map(w=>({item:{...x,from:w.from/60,to:(w.to+1)/60},title:w.name}));
      const count=all?await renderCuts(cuts):Number(!!await fixedRender([cuts[0].item],cuts[0].title,true));""")
patch("    for(const group of settings.action==='each'?clips.map(c=>[c]):[clips]){","""    if(settings.action==='each'){
      const count=await renderCuts(clips.map(item=>({item,title:baseTitle(item)})));
      if(count<clips.length)throw Error('Export stopped. Check the export folder for completed clips.');
      return;
    }
    for(const group of [clips]){""")
# Prefer browser hardware only when actual codec support is reported.
# Retry a failed hardware attempt on the same inputs, before any save.
patch('async function config(width,height){','async function config(width,height,preference){')
patch('try{if((await VideoEncoder.isConfigSupported(cfg)).supported)return cfg}catch{}',"""if(preference){
      try{
        const fast={...cfg,hardwareAcceleration:preference};
        const answer=await VideoEncoder.isConfigSupported(fast);
        if(answer.supported&&answer.config.hardwareAcceleration===preference)return fast;
      }catch{}
    }
    try{if((await VideoEncoder.isConfigSupported(cfg)).supported)return cfg}catch{}""")
patch("async function encode({canvas,frames,mix=null,check=()=>{},paint,update=()=>{}}){","async function encode({canvas,frames,mix=null,check=()=>{},paint,update=()=>{},preference}){")
patch("const cfg=await config(width,height);check();","const cfg=await config(width,height,preference);check();")
patch("}finally{if(encoder.state!=='closed')encoder.close()}","""}catch(e){
   check();
   if(cfg.hardwareAcceleration==='prefer-hardware')throw Object.assign(new Error(e.message||'Video encoding stopped.'),{retryEncoder:true});
   throw e;
  }finally{if(encoder.state!=='closed')encoder.close()}""")
patch("const blob=await ClipMP4.encode({canvas,frames,mix,check,","const encodeWith=preference=>ClipMP4.encode({canvas,frames,mix,check,preference,")
patch("check();if(batch)return blob;return await saveBlob","""let blob;
      try{blob=await encodeWith(Desktop.tuning.profile==='classic'?undefined:'prefer-hardware')}
      catch(e){
        check();if(!e.retryEncoder)throw e;
        decoder?.close();decoder=null;previous=null;fade=null;
        dialog.querySelector('h3').textContent='Retrying with software video encoding';
        blob=await encodeWith('prefer-software');
      }
      check();if(batch)return blob;return await saveBlob""")


patch("video.preload='auto';video.playsInline=true;", "video.preload=file.streamURL?'metadata':'auto';video.playsInline=true;")
patch("const token=live,rec=batch?.rec", "const start=performance.now(),token=live,rec=batch?.rec")
patch("if(batch)return blob;return await saveBlob(blob,(ClipShelf.clean(exportName)||fileBase())+'.mp4');","if(batch)return blob;\n      const saved=await saveBlob(blob,(ClipShelf.clean(exportName)||fileBase())+'.mp4');\n      if(saved)Desktop.recordExport(start,1);\n      return saved;")
patch("const api={getReplayFile:", "const api={get importing(){return processing||restoring||loadingCatalog},getReplayFile:")
patch('function index(buffer,name){','function index(buffer,name,headerOnly=false){')
patch("if(players.length!==2)throw Error('Only two-player singles are supported');","if(players.length!==2)throw Error('Only two-player singles are supported');if(headerOnly)return players;")
# V7. One shared player perspective for analytics, highlight discovery
# and capture. Keep actual names, ports and inputs on every replay.
patch('<aside id="sidebar">','<style>'+source('profiles.css')+'</style>\n<aside id="sidebar">')
patch('DESKTOP &nbsp; • &nbsp; 6.0','DESKTOP &nbsp; • &nbsp; 7.0')
patch('<button class="btn" id="import" data-add>', '<button class="btn" data-alts type="button" title="Combine Slippi tags and connect codes">Link accounts</button><button class="btn" id="import" data-add>')
patch("const api={get importing()", '''const api={get group(){return activeGroup()},get playerKey(){return player},get accountGroups(){return profileMenu()},identity:p=>identity(p),clipAccount,groupMembers:g=>groupMembers(g),groupKey:g=>groupKey(g),get importing()''')
patch(" if(identity(side)===player && side.port===g.me.port)return;",''' if(activeGroup()){
   if(side.port!==g.me.port){editorPorts.set(id,side.port);refresh()}
   return;
 }
 if(identity(side)===player && side.port===g.me.port)return;''')
splice("const identity=p=>p.code?",'async function loadGame(id){',source('profiles.js')+'\n'+source('profile_picker.js')+'\n')
splice("$('#player').onchange=()=>{player=","async function accept(files){",'''$('#player').onchange=()=>changePerspective($('#player').value);
$('[data-alts]').onclick=()=>editAccounts();
''')
patch("summary=summarize(selected);","summary=summarize(selected);if(api.group)summary.player=api.group.name;")
patch('who=named(latest.me),against=', 'who=api.group?.name||named(latest.me),against=')
patch("const tag=api.games?.[0]?.me?.tag||'Player 1';","const tag=api.group?.name||api.games?.[0]?.me?.tag||'Player 1';")
assert html.count('esc(api.games[0]?.me.tag)')==2
html=html.replace('esc(api.games[0]?.me.tag)','esc(playerTitle())')
patch('[g.name,g.me.character,g.stage,g.opp.tag','[g.name,g.me.tag,g.me.code,g.me.character,g.stage,g.opp.tag')
patch('placeholder="Opponent, character, file or stage"', 'placeholder="Tag, code, character, file or stage"')
patch("esc(g.me.character)+'<small>'+g.me.stocks","esc(g.me.character)+(activeGroup()?'<small>'+esc(g.me.code||g.me.tag)+'</small>':'')+'<small>'+g.me.stocks")
patch('<h3>1 &nbsp; Watch a match</h3>', '''<h3>Play on more than one account?</h3>
 <p>Click <b>Link accounts</b> at the top. Pick your tags or paste connect codes separated by commas, then click <b>Save group</b>. Use the player menu to switch between the group and a single account. Edit group changes the list without changing your replays.</p>
 <h3>1 &nbsp; Watch a match</h3>''')

# Offer saved groups on the other side of the matchup as well.
patch("query:'',sort:'count',rival:''","query:'',sort:'count',rivalGroup:'',rival:''")
patch("  const wins=id==='dna'?",'''  const opponentMenu=id==='rivals'&&api.accountGroups.length?select('rivalGroup','Opponent group',api.accountGroups.map(g=>[api.groupKey(g),g.name]),'Individual opponents'):'';
  const wins=id==='dna'?''')
patch('common+periods+wins','common+periods+wins+opponentMenu')
patch('  gs=games.filter(g=>(!s.character', '''  const linked=api.accountGroups.find(g=>api.groupKey(g)===s.rivalGroup);
  const against=linked?new Set(api.groupMembers(linked)):null;
  gs=games.filter(g=>(!against||against.has(api.identity(g.opp)))&&(!s.character''')
patch("  rivals=sets(searchable,g=>(g.opp.code?",'''  const group=api.accountGroups.find(g=>api.groupKey(g)===s.rivalGroup);
  const searches=s.query.toLowerCase().normalize('NFKC').split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
  rivals=sets(searchable,g=>s.rivalGroup||(g.opp.code?''')
patch("   return {key,list,opp,r,title:named(opp),aliases:choices(list,g=>named(g.opp)).join(' ')+' '+identity(opp)};",'''   const aliases=[group?.name,...choices(list,g=>named(g.opp)+' '+identity(g.opp))].join(' ');
   return {key,list,opp:group?{...opp,code:'Linked accounts'}:opp,r,title:group?.name||named(opp),aliases};''')
patch('x.aliases.toLowerCase().includes(s.query.toLowerCase().trim())',"!searches.length||searches.some(q=>x.aliases.toLowerCase().includes(q))")
patch("Grouped by connect code. Tag-only names can refer to different people.",'''Choose an opponent group to combine accounts. A comma between search terms finds either tag.''')
patch("  if(key==='attemptSort')s.attemptPage=0;","  if(key==='rivalGroup')s.query='';\n  if(key==='attemptSort')s.attemptPage=0;")
patch('against=named(latest.opp);','against=(rival&&rivals.find(x=>x.key===s.rival)?.title)||named(latest.opp);')
patch("const q=$('#libSearch').value.trim().toLowerCase(),res=","const q=$('#libSearch').value.normalize('NFKC').toLowerCase().split(/[,;]+/).map(x=>x.trim()).filter(Boolean),res=")
patch("(!q||[g.name,g.me.tag,g.me.code,g.me.character,g.stage,g.opp.tag,g.opp.character,g.opp.code,g.date].join(' ').toLowerCase().includes(q))", '''(!q.length||q.some(term=>[g.name,g.me.tag,g.me.code,g.me.character,g.stage,g.opp.tag,g.opp.character,g.opp.code,g.date].join(' ').toLowerCase().includes(term)))''')
exec(compile(source('advanced_badges.py'),'advanced_badges.py','exec'),globals())
exec(compile(source("background_reports.py"),"background_reports.py","exec"),globals())
exec(compile(source("background_work.py"),"background_work.py","exec"),globals())
exec(compile(source("background_sync.py"),"background_sync.py","exec"),globals())

# Apply shared modules to the complete app before limiting standalone menus.
from ui import barrel8, ratio8, pixel8, wrapped8, finder8, usability8, suite8, roster8
for feature in (barrel8, ratio8, pixel8, wrapped8, finder8, usability8, suite8, roster8):
    html=feature.apply(html)

import importlib
for name9 in os.environ.get('STUDIO9_FEATURES','ghost9 edit9 finder9 coach9 wrapped9 awards9 core9').split():
    html=importlib.import_module('ui.'+name9).apply(html)

html=barrel8.capture_settings(html)
from ui import update10, encoding101
html=update10.apply(html)
html=encoding101.apply(html)
from ui import theme_defaults
html=theme_defaults.apply(html)
from ui import hud_themes, editor_defaults
html=hud_themes.apply(html)
html=editor_defaults.apply(html)
from ui import large_picker
html=large_picker.apply(html)
patch('<script id="arcade-core">','<script id="replay-compact">'+source('replay_compact.js')+'</script>\n<script id="arcade-core">')
version=Path('version.txt').read_text().strip()
if not re.fullmatch(r'(?:0|[1-9][0-9]{0,7})(?:\.(?:0|[1-9][0-9]{0,7})){2}',version):
    raise ValueError('Expected a major.minor.patch number in desktop/version.txt')
patch('__STUDIO_DISPLAY_VERSION__',version)

from ui import combo_studio, combo_audio, combo_nav
html=combo_nav.apply(combo_studio.apply(combo_audio.apply(html)))
from ui import achievement_counts, achievement_list, achievement_clip
html=achievement_clip.apply(achievement_list.apply(achievement_counts.apply(html)))
from ui import input_overlay, overlay_settings
html=overlay_settings.apply(input_overlay.apply(html))
# Keep replay-only previews and MP4s plain, even in portrait formats and
# with an art theme enabled. Never mutate the user's theme or video options.
patch("      const source=sw&&sh?video:null;", """      const source=sw&&sh?video:null;
      const replay=!source&&(!!i.gameId||!!i.stageId||!!i.stage||num(i.frame)||num(i.x)||
        ['dots','silhouette','models'].includes(opts.battleView));
      if(replay)opts={...opts,artLevel:'off'};""")
patch("      if(vw<w||vh<area||!source)backdrop(", """      if(replay){c.fillStyle=ReplayStage.background;c.fillRect(0,0,w,h)}
      else if(vw<w||vh<area||!source)backdrop(""")
patch('const frameBar=Pixel8.frame(', 'const frameBar=replay?bar:Pixel8.frame(')
patch('      frameEdges(c,game,t,beat,impact);', '      if(!replay)frameEdges(c,game,t,beat,impact);')

from ui import unified_fighters, speed, finder_ipm, input_defaults
html=unified_fighters.apply(html)
html=speed.apply(html)
html=finder_ipm.apply(html)
html=input_defaults.apply(html)
from ui import hashmane, hash_replay
html=hashmane.apply(html)
html=hash_replay.apply(html)
from ui import home
html=home.apply(html)
from ui import fast_reader
html=fast_reader.apply(html)
# A Finder take is only a portion of a match, even before its video arrives.
patch("let item=project.items.find(x=>(!x.video||x.giGenerated)&&x.gameId===id);",
      "let item=project.items.find(x=>!x.finderKey&&(!x.video||x.giGenerated)&&x.gameId===id);")
patch("const match=await link(focus.id,gi?null:target,focus.frame);",
      "const match=gi&&focus.finderClip?await giFinderItem(focus):await link(focus.id,gi?null:target,focus.frame);")
patch("match.from=(focus.range.startFrame+123)/60;match.to=Math.min(match.duration,(focus.range.endFrame+124)/60)",
      "giApplySelection(match,focus.range)")
patch("s.frame=Math.round(match.from*60);s.active=-1;",
      "s.frame=Number.isInteger(focus.range?.playhead)?clamp(focus.range.playhead+123,0,giTotal(match)-1):Math.round(match.from*60);s.active=-1;")
patch('<script id="arcade-editor">',
      '<style>\n'+source('ghost_combos.css')+'\n</style>\n<script id="ghost-combos">\n'+source('ghost_combos.js')+'\n</script>\n<script id="arcade-editor">')
patch('In Melee Clipper or Ghost Inputs, drag the green handles',
      'Use <b>Browse combos</b> in Ghost Inputs to open a Combo finder result with its trim. Choose <b>Auto-rendered</b> to edit finished gameplay without rendering it again.</p><p>In Melee Clipper or Ghost Inputs, drag the green handles')

from ui import studio539_editor
html=studio539_editor.apply(html)
from ui import analysis539
html=analysis539.apply(html)
from ui import workflow539
html=workflow539.apply(html)

if single:
    # A shareable edition exposes one primary tool, its player, display
    # designer, and the replay library. Unsupported routes stay unreachable.
    import json
    editors=['clipper','cinema','rhythm','ghost','anatomy','broadcast','vertical','montage']
    labs=['dna','rivals','punish','wrapped','achievements','speed']
    assert main in editors+labs+['themes']
    info={m[1]:(m[2],m[3]) for m in re.finditer(r"^ ([a-z]+):(\['([^']+)'[^\n]+\]),?$",html,re.M) if m[1] in editors+labs+['themes']}
    label=info[main][1]
    nav=list(dict.fromkeys([main,'ghost','library','themes']))
    if main=='dna':nav.insert(1,'speed')
    if main in ('wrapped','achievements'):nav.insert(1,'montage')
    finder=main in ('ghost','clipper')
    if finder:nav.insert(nav.index('library'),'clips')
    drop=[] if finder else ['desktop-combos']
    info['clips']=("['Combo finder','Review highlights and prepare top picks in the background.']",'Combo finder')
    if main not in labs[:3]:drop.append('arcade-analysis')
    if main not in labs[3:5]:drop.append('arcade-awards')
    html=re.sub(r'<script id="(?:'+'|'.join(drop)+r')">.*?</script>','',html,flags=re.S)
    tools="const tools={library:['Replay library','Select a match to review it.'],"+','.join(k+':'+info[k][0] for k in nav if k!='library')+'};\n'
    groups="const groups=[['Create',"+json.dumps([k for k in nav if k in editors+['themes']])+"]];\n"
    splice("const groups=[['Create'",'const isEditor=id=>',groups+tools)
    splice(" $('#nav').innerHTML=btn('home')", " $('[data-help]').innerHTML", " $('#nav').innerHTML="+'+'.join("btn('"+k+"')" for k in nav)+";\n")
    splice('function home(root){','function go(id,focus=null){','')
    patch("if(!Object.hasOwn(tools,id))id='home';","if(!Object.hasOwn(tools,id))id='"+main+"';")
    if not finder:patch("if(mode==='home')home(root);\n else if(mode==='clips')cleanup=DesktopClips.mount(root,api);\n else if(mode==='library')library(root);","if(mode==='library')library(root);")
    if finder:patch("if(mode==='home')home(root);\n else if(mode==='clips')","if(mode==='clips')")
    patch("if(!isEditor(mode))go(clips.every(f=>f.type.startsWith('audio/'))?'rhythm':clips.length>1?'montage':'cinema');","if(!isEditor(mode))go('"+(main if main in editors else 'ghost')+"');")
    if not finder:patch("if(mode==='home'||mode==='clips')go('clips');else if(!isEditor(mode))go('library');else render();","if(!isEditor(mode))go('library');else render();")
    patch("location.hash.slice(1):'home';render();startup=setup();","location.hash.slice(1):'"+main+"';render();startup=setup();")
    patch("location.pathname+'#ghost'","location.pathname+'#"+main+"'")
    patch("document.title=mode==='home'?'Melee Studio':title+' · Melee Studio';","document.title=mode==='"+main+"'?title:title+' · "+label+"';")
    if main!='dna':patch("""<button class="btn" data-go="dna">'+ic('dna',16)+'Melee DNA</button>""",'')
    patch("go(value?'dna':'library')","go(value?'"+(main if main in labs else "library")+"':'library')")
    if not finder:patch("api.go('clips');api.toast","api.go('library');api.toast")
    splice('   const editors=[[','   const style=[[','   const editors='+json.dumps([[k,info[k][1]] for k in nav if k in editors])+';\n')
    left,right=label.upper().split(' ',1)
    html=(html.replace('data-go="home"','data-go="'+main+'"').replace('Melee Studio home',label+' home')
        .replace('MELEE<small>STUDIO',left+'<small>'+right).replace('Melee Studio Desktop',label+' Desktop')
        .replace('MELEE STUDIO &nbsp; / &nbsp; DESKTOP',label.upper()+' &nbsp; / &nbsp; DESKTOP')
        .replace('Melee Studio.exe',label+'.exe'))
    if len(left)>8:html=html.replace('</head>','<style>.brand span{font-size:14px}</style></head>')
Path('app.html').write_text(html)
