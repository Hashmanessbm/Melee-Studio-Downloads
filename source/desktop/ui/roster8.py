"""Separate universal and fighter achievements while retaining legacy unlocks."""
from pathlib import Path
import json
def apply(s):
    def patch(a,b):
        nonlocal s
        assert s.count(a)==1,(a,s.count(a))
        s=s.replace(a,b)
    patch("character:i?['Fox','Falco','Marth','Sheik','Fox'][rival]:'Captain Falcon'", "character:i?['Fox','Falco','Marth','Sheik','Peach'][rival]:['Marth','Jigglypuff','Yoshi','Fox','Ice Climbers','Captain Falcon','Samus','Falco'][Math.floor(n/3)]")
    patch("Watch the match here, choose a combo and export it with your controller display.", "Choose the player, trim a highlight and export it with your inputs.")
    patch("const style=[['actions','Action buttons']", "const style=[['actions','Buttons + sticks']")
    def read(name):return Path(__file__).with_name(name).read_text(encoding='utf-8')
    patch("refresh();go(value?'dna':'library')", "refresh();if(mode==='clips')return go('clips');go(value?'dna':'library')")
    patch("seq.moves.push(move);seq.hits++;", """if(p.character==='Zelda'||p.character==='Sheik'){
      if(a.internal===7)ev.fighter='Sheik';
      if(a.internal===19)ev.fighter='Zelda';
    }
    seq.moves.push(move);seq.hits++;""")
    specs=json.loads(read('routes8.json'))
    assert len(specs)==26 and all(len(v)==7 for v in specs.values())
    assert len({title for rules in specs.values() for title,route,ko in rules})==182
    for name,rules in specs.items():
        assert [ko for title,route,ko in rules]==[False,False,True,False,True,False,True],name
        assert all(len(route)>=2 and all(a!=b for a,b in zip(route,route[1:])) for title,route,ko in rules),name
    patch('function summarize(rows) {','const routeSpecs='+json.dumps(specs)+';\n'+read('challenges8.js')+'\nfunction summarize(rows,includeFighters=true) {')
    patch('  const bag=subs.map(([id,title,desc,goal,tier,icon,unit])=>({id,title,desc,goal,tier,icon,unit,n:0,at:null,earned:false}));',"""  const bag=subs.map(([id,title,desc,goal,tier,icon,unit])=>({id,title,desc,goal,tier,icon,unit,n:0,at:null,earned:false,fighter:falconGoals.has(id)?'Captain Falcon':''})).filter(b=>includeFighters||!b.fighter);
  stats.played=new Set();
  const qualifyingGames=new Map();
  if(includeFighters)for(const list of routesByFighter.values()){
    for(const b of list)bag.push({...b,n:0,at:null,earned:false});
  }""")
    patch('    master(g,t,peak);',"""    master(g,t,peak);
    if(routesByFighter.has(p.character))stats.played.add(p.character);""")
    patch('      // Multi-hit throws can deal contact', '''      if(includeFighters)checkRoutes(p,c,event,stats.played,qualifyingGames,g.id||g);
      // Multi-hit throws can deal contact''')
    patch("label(b.tier.toUpperCase()+'    /    UNLOCKED'", "label((b.fighter?b.fighter.toUpperCase()+'    /    ':'')+b.tier.toUpperCase()+'    /    UNLOCKED'")
    patch("esc(b.tier)+'</small><h3>'", "esc((b.fighter?b.fighter+' · ':'')+b.tier)+'</small><h3>'")
    patch("mastered+' / '+masterBadges.length", "mastered+' / '+s.bag.filter(b=>b.tier==='Master').length")
    patch(' Forward airs include strong and weak hits. KOs and punish strings depend on the replay parser’s attribution.', """ KOs and punish strings are estimates.'+(s.bag.some(b=>b.fighter)?' Repeated contacts with the same move count as one step in arrow sequences. Forward airs include weak and strong hits.':'')+'""")
    patch('  function chapters(){',read('roster8.js')+'\n  function chapters(){')
    patch('    summary=summarize(selected);if(api.group)summary.player=api.group.name;',"""    if(isArcade){
      if(!full||fullPeriod!==period){full=summarize(selected);fullPeriod=period}
      summary=boardSummary(full,board,chosen(board));
    }else summary=summarize(selected,false);
    if(api.group)summary.player=api.group.name;""")
    patch('isArcade?renderArcade(summary,periodName)',"isArcade?boardControls()+renderArcade(summary,periodName)")
    patch('    for(const btn of shell.querySelectorAll(\'[data-filter]\'))',"""    if(!summary.bag.length)list.innerHTML='<div class="aw-empty"><h3>Choose a fighter to see their combos.</h3><button class="btn" data-roster-action="choose">Choose fighters</button></div>';
    for(const btn of shell.querySelectorAll('[data-filter]'))""")
    patch("    if(t.matches('[data-period]'))", """    if(t.matches('[data-roster]')){
      const next=new Set(chosen()),name=allFighters[+t.dataset.roster];
      if(t.checked)next.add(name);else next.delete(name);
      return rememberFighters(next,'[data-roster="'+t.dataset.roster+'"]');
    }
    if(t.matches('[data-period]'))""")
    patch("    if('wrapPage' in d){", """    if(d.board)return switchBoard(d.board,false,'[data-board="'+d.board+'"]');
    if('checkOlder' in d){
      const files=needCheck.map(({g})=>api.getReplayFile(g.id)).filter(Boolean);
      return api.importFiles(files.map(f=>f.key?{name:f.name,studioCheck8:f}:f));
    }
    if('pin' in d)return pinFighter(d.pin);
    if('pinClear' in d)return pinFighter('clear');
    if('pinView' in d){
      expanded=!expanded;draw();shell.querySelector('[data-pin-view]')?.focus({preventScroll:true});return;
    }
    if('pickFighters' in d)return switchBoard('fighters',!picking,'[data-pick-fighters]');
    if(d.rosterAction){
      const a=d.rosterAction;
      if(a==='choose'||a==='done')return switchBoard('fighters',a==='choose','[data-pick-fighters]');
      return rememberFighters(a==='auto'?null:new Set(a==='all'?allFighters:[]),'[data-roster-action="'+a+'"]');
    }
    if('wrapPage' in d){""")
    patch('<script id="arcade-awards">','<style>\n'+read('roster8.css')+'\n</style>\n<script id="arcade-awards">')
    patch(" const chapter=$('[data-wrap-page]", """ const fighterBoard=$('[data-board="fighters"][aria-pressed="true"]');
 const baseBoard=$('[data-board="base"][aria-pressed="true"]');
 const pinnedExpanded=$('[data-pin-view][aria-expanded="true"]');
 const choosing=$('[data-pick-fighters][aria-expanded="true"]');
 const chapter=$('[data-wrap-page]""")
    patch(' if(syncAnalysis)api.focus={syncAnalysis};\n render();',""" if(syncAnalysis)api.focus={syncAnalysis};
 render();
 if(baseBoard)$('[data-board="base"]')?.click();
 if(fighterBoard)$(choosing?'[data-pick-fighters]':'[data-board="fighters"]')?.click();
 if(pinnedExpanded)$('[data-pin-view]')?.click();""")
    patch(' <h3>Play on more than one account?</h3>',""" ${Object.hasOwn(tools,'achievements')?'<p><b>Achievement Arcade</b> opens on <b>Main list</b>. Toggle a fighter with + or open <b>Fighter combos → My fighters</b>. Both lists use the fighters you choose for this player or linked group. <b>Base</b> always shows universal challenges only.</p>':''}
 <h3>Play on more than one account?</h3>""")

    patch('function index(buffer,name,headerOnly=false){','function index(buffer,name,headerOnly=false,forAwards=false){')
    patch(' const followerRecords=new Map();',read('reflection8.js')+' const followerRecords=new Map();')
    patch('  if(cmd===56&&b[p+6]){', '''  if(cmd===59&&trackSheet)itemOffsets.push(p);
  if(cmd===56&&b[p+6]){''')
    patch(' if(last<123)throw Error(', ' sheetChecks();\n if(last<123)throw Error(')
    patch('version,ended,method}=index(buffer,name);','version,ended,method}=index(buffer,name,false,true);')
    patch(' return {id,name,stage,date,duration,version,players,ended,method,winner:result()};',' return {id,name,stage,date,duration,version,players,ended,method,signatureVersion:1,winner:result()};')
    patch('    seq.moves.push(move);seq.hits++;', '''    if(p.character==='Mr. Game & Watch'||p.character==='Ness')ev.attackState=s;
    seq.moves.push(move);seq.hits++;''')
    patch('const routeRules=[',read('signature8.js')+'\nconst routeRules=[')
    patch('  const qualifyingGames=new Map();','''  const qualifyingGames=new Map();
  if(includeFighters)for(const b of signatureBadges.values())bag.push({...b,n:0,at:null,earned:false});
''')
    patch('    if(routesByFighter.has(p.character))stats.played.add(p.character);','''    if(routesByFighter.has(p.character))stats.played.add(p.character);
    if(includeFighters)checkSignature(p,event,peak);''')
    patch("const entry=existing||{raw,file};", '''const entry=existing||{raw,file};
         const upgrading=existing&&!existing.raw.signatureVersion&&raw.signatureVersion;
         if(upgrading)entry.raw=raw;''')
    patch('         if(remember&&!entry.remembered){','         if(remember&&(!entry.remembered||upgrading)){')
    patch('         const file=reads?reads[k].value:meta;','''         const file=meta.studioCheck8?await ClipShelf.load(meta.studioCheck8):reads?reads[k].value:meta;''')
    patch('if(old){old.size=e.size;old.source=e.source;old.remembered=true}', 'if(old){old.size=e.size;old.source=e.source;old.remembered=true;if(!old.raw.signatureVersion&&e.raw.signatureVersion)old.raw=e.raw}')
    return s
