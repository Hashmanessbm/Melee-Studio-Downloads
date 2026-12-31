"""Ghost Inputs, Clipper and shared timeline fixes."""
from pathlib import Path

def apply(s):
    def read(suffix):return Path(__file__).with_name('ghost9'+suffix).read_text(encoding='utf-8')
    def replace(old,new):
        nonlocal s
        assert s.count(old)==1,(old,s.count(old))
        s=s.replace(old,new)

    # Independent raw navigation and export labels. Input rows retain the
    # original quick-flick grouping, but intervals use real replay frames.
    replace('actionFrames:o.actionFrames===true','actionFrames:o.actionFrames===true,actionGaps:o.actionGaps===true')
    replace('events.push({at,keys,run});','events.push({at,keys,run,gap:events.length?at-events.at(-1).at:null});')
    replace('const font=o.actionFrames?Math.min','const font=o.actionFrames||o.actionGaps?Math.min')
    replace("if(font)label(c,String(step.at-123)+'f',","if(font)label(c,o.actionGaps?(step.gap==null?'—':'+'+step.gap+'f'):String(step.at-123)+'f',")
    replace('display.actionFrames=false;', 'display.actionFrames=false;display.actionGaps=false;')
    replace('...prefs(o),actionFrames:false,actionIPM:false','...prefs(o),actionFrames:false,actionGaps:false,actionIPM:false')
    replace('return Object.freeze({prefs,draw,row,swatch});',read('-events.js')+'\nreturn Object.freeze({prefs,draw,row,swatch,eventIndex9});')
    replace('barrelAt:o=>Barrel8.row(src,k,i,o),','barrelAt:o=>Barrel8.row(src,k,i,o),eventIndex9:()=>Barrel8.eventIndex9(src,k),')
    replace("optCheck('Show replay frame numbers','actionFrames')+", """optCheck('Show replay frame numbers','actionFrames')+
      optCheck('Frames between displayed inputs','actionGaps')+""")
    replace("      if(d.opt==='frameFormat')StudioFormat.remember(mode,v);","""      if(d.opt==='actionFrames'&&t.checked)opts().actionGaps=false;
      if(d.opt==='actionGaps'&&t.checked)opts().actionFrames=false;
      if(d.opt==='frameFormat')StudioFormat.remember(mode,v);""")

    # A missing replay should never shrink plain video. Derive this once
    # per item, rather than changing the canvas geometry at every sync edge.
    replace("ghost:opts().hud&&opts().ghost,theme:currentTheme","hud:!!game&&opts().hud,ghost:!!game&&opts().hud&&opts().ghost,theme:currentTheme")
    replace("    if(!game&&!library.length)where+=", """    if(item?.video&&!game&&opts().hud)where+='<p>Link a replay to show inputs. Until then the video uses the full frame.</p>';
    if(!game&&!library.length)where+=""")
    replace('  function giReady(){',read('.js')+'\n  function giReady(){')
    replace('    cutSummary();','    cutSummary();\n    eventUpdate9(ready&&!record&&!gi.exporting&&!job);')
    replace('    if(x){s.visual=dataViews.includes(battleKind(x));syncCuts()}',"""    eventSync9(x,game);
    if(x){s.visual=dataViews.includes(battleKind(x));syncCuts()}""")
    replace("    $('.ed-preview').addEventListener('click',()=>giPlay(),optsEvent);","""    mountEvents9(group,optsEvent);
    $('.ed-preview').addEventListener('click',()=>giPlay(),optsEvent);""")
    replace("      if(key===' '&&!e.target.closest('button'))giPlay();","""      if(group.nav9&&(key==='['||key===']'))eventCommand9(key==='['?'prev9':'next9');
      else if(key===' '&&!e.target.closest('button'))giPlay();""")
    replace('</head>','<style>'+read('.css')+'</style>\n</head>')

    # Save the source frame before destroying the player. The playhead can
    # sit outside a trim, which has no corresponding edit timeline position.
    replace('      project.position=fromSource(timeline.clips[index(chosen())],project.cursor.source);',"""      project.position=fromSource(timeline.clips[index(chosen())],project.cursor.source);
      if(id==='ghost'||id==='clipper')giState(chosen()).frame=clamp(Math.round(project.cursor.source*60),0,giTotal(chosen())-1);""")
    replace('    giDestroy();battleDestroy();\n    const point=timeline && at(timeline,project.position);\n    project.cursor=point?{id:point.seg.clip.item.id,source:point.source}:null;',"""    const point=timeline && at(timeline,project.position);
    project.cursor=gi?.item?{id:gi.item.id,source:gi.state.frame/60}:
      point?{id:point.seg.clip.item.id,source:point.source}:null;
    giDestroy();battleDestroy();""")
    replace('        item.from=Math.max(0,cue-5);item.to=Math.min(item.duration,cue+3);item.mark=cue;',"""        item.from=Math.max(0,cue-5);item.to=Math.min(item.duration,cue+3);item.mark=cue;
        item.clipName='';item.typedName=false;item.savedClip=null;item.fromShelf=false;""")
    replace('    giSetRange(w.from,w.to);s.active=i;\n    x.clipName=w.name;x.savedClip=w;x.typedName=false;\n    syncNames();giSeek(w.from);',"""    giStop();
    giSetRange(w.from,w.to);s.active=i;
    x.clipName=w.name;x.savedClip=w;x.typedName=false;
    if(typeof applySavedLook==='function')applySavedLook(w);
    if(Number.isFinite(w.speed)&&w.speed>0)x.speed=w.speed;
    if(w.camera)x.battleCamera=w.camera;
    if(w.view)x.battleView=w.view;
    s.frame=w.from;
    refresh();""")

    # A second corresponding damage tick measures drift at the other end
    # of the recording. Never silently retime the user's own footage.
    replace('Align hit to playhead</button></details>\';',"""Align hit to playhead</button>'+
      (gi?'<div class="ev9-sync"><p>After aligning, pause at another impact and choose that hit above. Check the difference without moving inputs.</p><button class="btn" data-ed="check9">Check second hit</button><p data-sync9 role="status"></p></div>':'')+'</details>';""")
    replace("      case 'align':{", """      case 'check9':{
        const hit=$('[data-hit]')?.value,anchor=gi?.state?.sync9,note=$('[data-sync9]');
        if(!note)return;
        if(!anchor||anchor.id!==item.gameId||anchor.offset!==item.offset){note.textContent='Align the first hit before checking another one.';return}
        if(!hit||+hit===anchor.frame||Math.round(source*60)===anchor.video){note.textContent='Pause at a different hit and select it above.';return}
        const observed=Math.round(source*60)-anchor.video,expected=+hit-anchor.frame;
        if(observed*expected<=0){note.textContent='Check the order of the two hits.';return}
        const diff=observed-expected;
        note.classList.toggle('ev9-adjust',!!diff);
        note.textContent=diff===0?'Both hits align to the same frame.':
          'Video is '+Math.abs(diff)+'f '+(diff>0?'late':'early')+' at this hit ('+Math.round(Math.abs(diff)*1000/60)+' ms). Check both impacts for drift. Sync is unchanged.';
        return;
      }
      case 'align':{""")
    replace('        editAt(item,source,()=>item.offset=offset);',"""        if(gi)gi.state.sync9={id:item.gameId,offset,frame:Number(hit),video:Math.round(source*60)};
        editAt(item,source,()=>item.offset=offset);
        if(gi&&$('[data-sync9]')){
          const note=$('[data-sync9]');note.closest('.ed-extras').open=true;note.closest('details').open=true;
          note.textContent='First point saved at replay F'+hit+'. Choose a second hit to check sync.';
        }""")
    # An arriving background library update must not rebuild the open
    # sync dialog, clear a chosen hit or discard a partially typed offset.
    replace('  function catalogReady(){if(root&&!record&&!job&&!active&&!gi?.motion)settings()}',"""  function catalogReady(){
    gi?.catalogChanged?.();
    if(!root||record||job||active||gi?.motion)return;
    const x=gi?.item,g=gameOf(x),list=$('[data-gi-library]');
    if(!x||!g||!list||+($('[data-replay-player]')?.value)!==g.me.port)return settings();
    const library=api.group?api.games:api.editorGames;
    list.innerHTML=selection(g.id,[['','Choose a match…'],...api.matchChoices(library,g,'open')]);
    const link=$('[data-replay]');
    if(link)link.innerHTML=selection(g.id,[['','Choose a replay…'],...api.matchChoices(library,g,'link')]);
    eventSync9(x,g);giUpdate();
  }""")
    return s
