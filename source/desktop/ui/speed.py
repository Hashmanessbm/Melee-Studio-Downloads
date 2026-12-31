"""Add local, frame-exact input rates to the worker and replay lab."""
from pathlib import Path


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('speed', html.count(old), old[:95]))
        html = html.replace(old, new)

    def source(name):
        return Path(__file__).with_name(name).read_text(encoding="utf-8")

    # The worker has no DOM or HUD, so inline only the two pure definitions.
    barrel = source('barrel8.js').splitlines()
    constants = [s for s in barrel if s.startswith(('const buttons=', 'const direction='))]
    assert len(constants) == 2
    reader = source('speed_reader.js').replace('/* barrel constants */', '\n  '.join(constants))
    patch('function summarize(buffer,name,id){', reader+'\nfunction summarize(buffer,name,id){')
    patch('stageId,platformsAt,date,input,post,name,edge:', 'stageId,platformsAt,date,input,hasInput:(i,k)=>!!idx[4*i+k*2],post,name,edge:')
    patch('const {players,last,stage,date,input,post,edge,result,duration,version,ended,method}=index(buffer,name,false,true);',
          '''const {players,last,stage,date,input,hasInput,post,edge,result,duration,version,ended,method}=index(buffer,name,false,true);
 const speed=players.map(()=>speedAccumulator(last)),controls=[null,null];''')
    patch('  const now=[post(i,0),post(i,1)],frame=i-123;', '''  for(let k=0;k<2;k++){
    controls[k]=input(i,k);
    speed[k].add(i,hasInput(i,k)?controls[k]:null);
  }
  const now=[post(i,0),post(i,1)],frame=i-123;''')
    patch('w=p.actions,c=input(i,k),d=old[k];','w=p.actions,c=controls[k],d=old[k];')
    patch(' return {id,name,stage,date,duration,version,players,ended,method,signatureVersion:',
          ''' for(let k=0;k<2;k++)for(const c of players[k].combos)
   c.speedInputs=speedCount(speed[k],c.startFrame,c.endFrame);
 return {id,name,stage,date,duration,version,players,ended,method,signatureVersion:''')
    patch('g.Replays={index,summarize,info,newStats,stages,attacks};',
          'g.Replays={index,summarize,info,newStats,stages,attacks,speedIndex,speedCount};')
    patch('const api={exportView,', '''async function speedSource(game){
 const entry=pool.get(game.id);
 if(!entry||entry.raw.players!==game.players)return null;
 const src=entry.src||cache.get(game.id);
 if(src)return src;
 const file=entry.file||(entry.source&&await ClipShelf.load(entry.source));
 if(!file)return null;
 return Replays.index(await file.arrayBuffer(),entry.raw.name);
}
const api={speedSource,exportView,''')
    patch(" dna:'M4 3q", " speed:'M3 18a10 10 0 1 1 18 0M12 15l5-6M4 14h2m12 0h2M12 5v2M6 8l1 1M9 19h6',\n dna:'M4 3q")
    patch("['Replay lab',['dna','rivals'", "['Replay lab',['dna','speed','rivals'")
    patch(" dna:['Melee DNA',", """ speed:['Speed Lab','Find high-IPM moments anywhere in a match, from a burst of movement to a full minute.','#65e2c1'],
 dna:['Melee DNA',""")
    patch("dna:'stats habits'", "speed:'inputs per minute ipm speed windows fast clips moments',dna:'stats habits'")
    patch("clips:'highlight combos auto", "clips:'ipm highlight combos auto")
    patch(" if(mode==='home'||mode==='clips')go('clips');", """ if(mode==='speed')return go('speed');
 if(mode==='home'||mode==='clips')go('clips');""")
    patch("set the hit count and KO filters.", "filter by hits and KOs. Sort by Highest IPM or Lowest IPM to compare input speed.")
    patch(' <h3>Play on more than one account?</h3>', """ ${Object.hasOwn(tools,'speed')?'<p>In <b>Speed Lab</b>, choose a 1–60 second window and click <b>Find moments</b>. Keep <b>All moments</b> to include movement and defense. Open a result in Ghost Inputs or save it to Shared clips.</p>':''}
 <h3>Play on more than one account?</h3>""")
    patch('14 tools</div>', '15 tools</div>')
    patch(" else if(isEditor(mode)){Editor.mount", """ else if(mode==='speed')cleanup=SpeedLab.mount(root,api);
 else if(isEditor(mode)){Editor.mount""")
    # Use the transient Ghost viewer, leaving an unfinished edit intact.
    patch("bar.innerHTML='<button type=\"button\" data-go=\"achievements\">‹ Back to achievements</button>'+",
          """bar.innerHTML=(a.returnTo==='speed'?'<button type="button" data-go="speed">‹ Back to Speed Lab</button>':
        '<button type="button" data-go="achievements">‹ Back to achievements</button>')+""")
    patch('Reopen the achievement to return to this clip.', 'Reopen the moment to return to this clip.')
    patch('</head>', '<style>\n'+source('speed.css')+'\n</style></head>')
    anchor = '<script id="desktop-combos">'
    patch(anchor, ''.join('<script id="desktop-'+n+'">\n'+source(n+'.js')+'\n</script>\n'
                          for n in ('speed_stats','speed'))+anchor)
    return html
