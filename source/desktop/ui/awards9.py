"""Practice review, achievement attempts and selected badge reel."""
from pathlib import Path


def apply(s):
    folder = Path(__file__).parent
    def read(file):
        return (folder/file).read_text(encoding="utf-8")
    def patch(old, new):
        nonlocal s
        assert s.count(old)==1, ('awards9', old, s.count(old))
        s=s.replace(old,new)

    patch('</head>', '<style>\n'+read('awards9.css')+'\n</style>\n</head>')
    patch(' function dna(){',read('awards9_practice.js')+'\n function dna(){')
    patch("  html+='<div class=\"sa-grid\">'+card(head('Playstyle profile'", """  html+=card(practiceContent(),'practice9');
  html+='<div class="sa-grid">'+card(head('Playstyle profile'""")
    # The editor's busy() refreshes its player in finally. Wait for that
    # specific load to finish before starting the bounded loop.
    patch('s.frame=Math.round(match.from*60);s.active=-1;', """s.frame=Math.round(match.from*60);s.active=-1;
          if(focus.practiceLoop){
            s.loop=true;
            const preview=gi;
            Promise.resolve(job).then(()=>{
              if(token===live&&gi===preview&&gi?.item===match&&giReady())giPlay(true);
            });
          }""")
    patch('function checkSignature(p,event,peak){', 'function checkSignature(p,event,peak,near9){')
    patch('function boardSummary(s,board,chosen){',read('awards9_near.js')+'\nfunction boardSummary(s,board,chosen){')
    patch('        event(id,1,frame);break;\n      }',"""        event(id,1,frame);break;
      }
      signatureGap9(badge,c,i,ev,near9,frame);""")
    patch('checkSignature(p,event,peak);','checkSignature(p,event,peak,near9);')
    patch("function checkRoutes(p,c,event,played,qualifyingGames,match){", "function checkRoutes(p,c,event,played,qualifyingGames,match,near9){")
    patch("checkRoutes(p,c,event,stats.played,qualifyingGames,g.id||g);", "checkRoutes(p,c,event,stats.played,qualifyingGames,g.id||g,near9);")
    patch("    const options=routesEnding.get(actor)?.get(move);", """    const partial=routeStarts9.get(actor)?.get(move);
    if(partial)for(const b of partial)if(run.at(-2).move===b.route[0]){
      near9(b.id,run.at(-2).frame,2/(3+Number(b.ko)+Number(!!b.damage||!!b.hits)),
          'First two steps landed. Next move is '+b.route[2]+'.',c);
    }
    const options=routesEnding.get(actor)?.get(move);""")
    patch("""    for(const {route,ko,id,hits,damage,games} of options){
      if(ko&&(!c.killed||i!==moves.length-1))continue;
      const from=run.length-route.length;
      if(from<0||!route.every((m,k)=>m===run[from+k].move))continue;""","""    for(const option of options){
      const {route,ko,id,hits,damage,games}=option;
      const from=run.length-route.length;
      if(from<0||!route.every((m,k)=>m===run[from+k].move))continue;
      if(ko||hits||damage)routeGap9(option,c,i===moves.length-1,near9,run[from].frame);
      if(ko&&(!c.killed||i!==moves.length-1))continue;""")
    patch("    const event = (id,n=1,frame,peak=false)=>{", """    const near9=(id,frame,score,hint,c)=>{
      const b=byId.get(id)?.[0];
      if(!b||b.earned||b.tier==='Secret'||!Number.isFinite(frame)||!(score>0)||score<=(b.close9?.score||0))return;
      b.close9={g,t,frame,score,hint};
    };
    const event = (id,n=1,frame,peak=false)=>{""")
    patch("""        b.n=peak?Math.max(b.n,n):b.n+n;
        if(!b.earned && b.n+1e-8>=b.goal){b.earned=true;b.at={g,t,frame:frame??0}};""", """        const was=b.n;
        b.n=peak?Math.max(b.n,n):b.n+n;
        if(!b.earned && b.n+1e-8>=b.goal){
          b.earned=true;b.at={g,t,frame:frame??0};delete b.close9;
        }else if(includeFighters&&!b.earned&&b.tier!=='Secret'&&b.n>was&&Number.isFinite(frame)&&(peak||b.games)){
          const hint=b.games?(number(b.goal-b.n)+(b.goal-b.n===1?' more game':' more games')+' with this sequence.'):
            'Best so far · '+progress(b)+'.';
          b.close9={g,t,frame,score:b.n/b.goal,hint};
        }""")
    patch("    (b.left?.length?'<small class=\"aw-stages\">", "    attemptCard9(b,i)+\n    (b.left?.length?'<small class=\"aw-stages\">")
    patch("    if(filter==='near')matches.sort((a,b)=>b.b.n/b.b.goal-a.b.n/a.b.goal);", """    if(filter==='near')matches.sort((a,b)=>attemptScore9(b.b)-attemptScore9(a.b));
    const reelBtn=shell.querySelector('[data-badge-reel]');
    if(reelBtn){
      const count=matches.filter(({b})=>b.earned&&!b.at?.g?.demo).length;
      reelBtn.disabled=!count;
      reelBtn.hidden=!window.Season9?.movie;
      reelBtn.textContent='Badge movie'+(count?' · '+number(count):'');
      reelBtn.title=count?'Review highlights from visible earned badges':'Show earned badges from your own replays first';
    }""")
    patch("""    '<div class="aw-selectors"><button type="button" data-master""", """    '<div class="aw-selectors"><button type="button" class="btn" data-badge-reel>Badge movie</button><button type="button" data-master""")
    patch("    if(d.board)return switchBoard", """    if('attempt9' in d){
      const a=summary.bag[+d.attempt9]?.close9;
      if(a?.g)api.openGame(a.g.id,a.frame);
      return;
    }
    if('badgeReel' in d){
      const list=Array.from(shell.querySelectorAll('.aw-tiles [data-badge]'),button=>summary.bag[+button.dataset.badge])
        .filter(b=>b?.earned&&b.at?.g&&!b.at.g.demo)
        .map(b=>({...b.at,badgeTitle:b.title}));
      if(list.length)window.Season9?.movie(api,list,shell.querySelector('[data-report-name]')?.value.trim()||'Badge highlights · '+periodName);
      return;
    }
    if(d.board)return switchBoard""")
    patch("if('master' in d){tier=tier==='Master'?'':'Master';filter='all';updateTiles();return}", "if('master' in d){tier=tier==='Master'?'':'Master';updateTiles();return}")
    return s
