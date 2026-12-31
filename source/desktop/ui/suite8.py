from pathlib import Path

def apply(s):
    def edit(a,b):
        nonlocal s
        assert s.count(a)==1,a[:80]
        s=s.replace(a,b)
    edit('DESKTOP &nbsp; • &nbsp; 7.0','DESKTOP &nbsp; • &nbsp; 8.0')
    edit('<nav id="nav"', '''<div class="jump8"><button type="button" id="quick8" class="nav-btn" aria-haspopup="dialog" aria-keyshortcuts="Control+K"><svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>Find a tool<kbd>Ctrl K</kbd></button></div><nav id="nav"''')
    edit('</head>', '''<style>
.jump8{margin:0 13px 6px}.jump8 .nav-btn{border:1px solid #30374a;background:#191e2a;font-size:13px;padding:7px 10px}
.jump8 kbd,.quick8 small{margin-left:auto;font:11px var(--mono);color:#a1aec1}.quick8{width:min(470px,94vw);margin:auto;border:1px solid #394159;border-radius:16px;background:#151924;color:#eff2ff;padding:17px;box-shadow:0 30px 100px #0009}
.quick8::backdrop{background:#03060cba}.quick8 form>div,.quick8 button{display:flex;align-items:center;justify-content:space-between}.quick8 input{display:block;width:100%;margin:15px 0;background:#0e121b;border:1px solid #586684;border-radius:8px;color:inherit;padding:12px;font:15px inherit}.quick8 section{overflow-y:auto;max-height:min(54vh,370px);font-size:14px;padding:2px}
.quick8 section button{padding:11px 12px;width:100%;color:inherit;border-radius:7px}.quick8 button[aria-selected=true]{color:var(--accent);background:#28332b}.quick8 button:hover{background:#283143}.quick8 button[aria-label]{font:12px var(--mono);border:1px solid #394159;color:#ced5e0;border-radius:5px;padding:3px 7px}
</style></head>''')
    edit('function side(){',Path(__file__).with_suffix('.js').read_text()+'\nfunction side(){')
    edit(" const [title,desc]=tools[mode];", " quickSwitch(mode);\n const [title,desc]=tools[mode];")
    edit("Choose a controller thumbnail and a layout, or switch off Show inputs.", """Pick <b>Buttons + sticks</b> for the Barrel layout with two live sticks. Arcade cards highlight the current step. History only hides future inputs. Silver and gold show the main stick and C-stick. Choose a controller layout to bring back the full pad. Use <b>Pixel art</b> for a solid background or a stronger scene. Select an aspect ratio beside the resolution before export.""")
    edit("modal('Quick guide',`<h3>Play on more than one account?</h3>", """modal('Quick guide',`<p>Press <b>Ctrl K</b> to search tools. In a video editor, press <b>Space</b> to play or pause, <b>I / O</b> to trim, and <b>← / →</b> to step one frame. Hold Shift to step one second.</p>
 ${Object.hasOwn(tools,'clips')?'<p>In <b>Combo finder</b>, try <b>dthrow &gt; uair</b> or set the hit count and KO filters. Choose to use the filters for auto-rendering to prepare only those results. Turn Auto-render on separately.</p>':''}
 <h3>Play on more than one account?</h3>""")
    edit('Watch Slippi replays, select combos and export gameplay with live inputs.', 'Clip a replay with step-by-step Barrel buttons or a live controller.')
    edit("Choose a sequence, trim it to the frame and record gameplay with Slippi Playback.", "Search for moves in order, filter by damage or KOs and queue your favorites.")
    edit('Edit your clips, study your matches and turn your best plays into a season recap.', 'Find a combo, edit the clip and share your season highlights.')
    edit('Open footage</button><button class="btn" data-add>', 'Open footage</button><button class="btn" data-go="ghost">Ghost Inputs</button><button class="btn" data-add>')
    return s
