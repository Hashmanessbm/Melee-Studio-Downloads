"""Wiring shared by the main executable and the standalone programs."""
from pathlib import Path

def apply(html):
    def patch(old, new):
        nonlocal html
        assert html.count(old) == 1, ('workflow', old[:80], html.count(old))
        html = html.replace(old, new)
    def load(name):
        return Path(__file__).with_name(name).read_text(encoding="utf-8")
    patch('</head>', '<style>\n'+load('workflow539.css')+'\n</style>\n</head>')
    patch("function info(id,sec){return Replays.info(cache.get(id)||pool.get(id)?.src,(isEditor(mode)?editorLookup:lookup).get(id),sec)}",
          "function info(id,sec,game){return Replays.info(cache.get(id)||pool.get(id)?.src,game||(isEditor(mode)?editorLookup:lookup).get(id),sec)}")
    patch("if(pool.has(id))cache.set(id,src);","if(pool.get(id)===en)retainPreview(id,src);")
    patch("   mountRecovery(box);","   mountRecovery(box);mountImportSummary(box);")
    patch("function chooseReplayRange(",load("import_controls.js")+'\nfunction chooseReplayRange(')
    patch('const scene9=new Map();',load('recent_results.js')+'\nconst scene9=new Map();')
    patch('function go(id,focus=null){\n snapshot9();',"""function go(id,focus=null){
 snapshot9(true);
 const returning=focus?.resumeSpot;
 if(returning?.library)libraryViews.set(returning.owner,returning.library);""")
    patch("const previous=!focus&&sceneList9.includes(mode)?scene9.get(sceneKey9(mode)):null;",
          "const previous=returning?.view||(!focus&&sceneList9.includes(mode)?scene9.get(sceneKey9(mode)):null);")
    patch(" if(mode==='home')home(root);", " resultsNavigation();\n if(mode==='home')home(root);")
    patch(" if(d.match)return openGame(d.match);"," if(d.match){markMatch($('#module'),d.match);return openGame(d.match)}")
    patch("    const old=history.get(identity);","""    const resume=api.focus?.resumeSpot?.finder;
    const old=resume?{...history.get(identity),filter:resume.filter,key:resume.key,queue:resume.queue}:history.get(identity);""")
    patch("    if(old?.key)current=byKey.get(old.key)||null;","""    root.finderPosition=()=>({key:current?.key,filter:{...filter},queue:detach.snapshot(),
      description:[matchName(filter,api),current?.game.opp.tag?'vs '+current.game.opp.tag:'','Page '+(page+1)].filter(Boolean).join(' · ')});
    if(old?.key)current=byKey.get(old.key)||null;""")
    patch("if(!editorLookup.has(id))throw Error('Replay is no longer in this library.');",
          """if(!editorLookup.has(id))throw Error('Replay is no longer in this library.');
 if(cache.has(id)){const current=cache.get(id);cache.delete(id);cache.set(id,current)}""")
    return html
