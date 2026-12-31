"""Jump to a bounded achievement moment without replacing the player's working trim."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(('achievement_clip', s.count(old), old[:95]))
        s = s.replace(old, new)

    js = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
    patch('function achievementClipTitle(', js + '\nfunction achievementClipTitle(')
    patch(' let current=standard;\n window.Editor={', """ let current=standard,achievementViewer;
 window.Editor={""")
    patch("current=id==='montage'?studio:standard;",
          """current=id==='ghost'&&a.focus?.achievementClip?(achievementViewer??=makeEditor()):
       id==='montage'?studio:standard;""")
    patch("    if(mode==='montage')comboMount();", """    if(mode==='montage')comboMount();
    if(gi&&api.focus?.achievementClip){
      const a=api.focus.achievementClip,id=api.focus.id;
      const bar=document.createElement('section');
      bar.className='aw-jump-bar';
      bar.innerHTML='<button type="button" data-go="achievements">‹ Back to achievements</button>'+
        '<div><strong>'+esc(a.title)+'</strong><span>'+esc(a.name)+'</span></div>'+
        '<button type="button" data-aw-event>Jump to moment</button>';
      bar.querySelector('[data-aw-event]').onclick=()=>{
        if(job||record||gi?.exporting)return;
        if(!giReady()||gi.item.gameId!==id)return api.toast('Reopen the achievement to return to this clip.');
        giSeek(a.frame+123-Math.round(60*(gi.item.offset||0)));
      };
      root.prepend(bar);
    }""")
    # Loading a long match on every click would block browsing. Use a ready
    # Dolphin recording if available, otherwise show the replay immediately.
    patch('const match=await link(focus.id,gi?null:target,focus.frame);', """const match=await link(focus.id,gi?null:target,focus.frame);
        if(focus.achievementClip&&match){
          match.battleView=match.giGenerated?'dolphin':undefined;
          if(!match.giGenerated&&Desktop.hasReadyMatch(focus.id))match.battleView='dolphin';
          if(match.battleView==='dolphin'&&!match.video)giState(match).status='new';
          match.speed=1;
        }""")
    patch("window.Desktop={holdJob101,", """window.Desktop={hasReadyMatch:id=>readyMatch?.id===id&&readyMatch.recipe===renderRecipe()&&Date.now()-readyMatch.time<120000,holdJob101,""")
    patch("          if(focus.practiceLoop){", """          s.momentAtEnd=!!(focus.achievementClip||Number.isInteger(focus.range?.playhead))&&focus.frame===giTotal(match)-124;
          if(focus.achievementClip){
            s.frame=clamp(focus.frame+123,0,giTotal(match)-1);
            s.loop=false;
          }
          if(focus.practiceLoop){""")
    patch("if(focus)api.selectEditorPlayer(focus.id,focus.me.port);",
          "if(focus)api.selectEditorPlayer(focus.id,api.focus.achievementClip?api.focus.range.port:focus.me.port);")
    patch('</head>', """<style>
.aw-jump-bar{display:flex;gap:12px;align-items:center;background:#151d26;border:1px solid #334355;padding:10px 12px;border-radius:13px;margin-bottom:12px}
.aw-jump-bar div{min-width:0;display:grid;flex:1;gap:3px}
.aw-jump-bar strong{color:var(--accent);font-size:13px}
.aw-jump-bar span{color:var(--text);font-size:12px;overflow-wrap:anywhere}
.aw-jump-bar button{flex-shrink:0}
@container(max-width:640px){.aw-jump-bar{flex-wrap:wrap;justify-content:space-between;gap:8px}.aw-jump-bar div{order:-1;flex-basis:100%}.gi .aw-jump-bar button{padding:7px;font-size:11px}}
</style></head>""")
    patch('Main list</b>. Toggle a fighter', 'Main list</b>. Click an earned card, title or count to find clips by opponent and date. Open a moment in Ghost Inputs, adjust the green handles or use <b>Preview clip</b>, then choose <b>Back to achievements</b> to pick another. Toggle a fighter')
    return s
