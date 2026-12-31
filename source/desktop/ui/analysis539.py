"""Wire the desktop's cooperative analysis jobs into the generated modules."""
from pathlib import Path


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('analysis539', html.count(old), old[:100]))
        html = html.replace(old, new)

    def source(name):
        return Path(__file__).with_name(name+'.js').read_text(encoding='utf-8')

    # Replace the second, inconsistent button counter with the timeline's
    # own edge counts. Count only frames after the countdown with known input.
    patch(',old=[zero(),zero()],run=[null,null]', ',run=[null,null]')
    start = html.index('w=p.actions,c=controls[k],d=old[k];')
    end = html.index('   const tech=name=>',start)
    patch(html[start:end], 'w=p.actions;\n   p.stocks=a.stocks;\n')
    patch(' for(let k=0;k<2;k++)for(const c of players[k].combos)\n   c.speedInputs=speedCount(speed[k],c.startFrame,c.endFrame);',
          ''' for(let k=0;k<2;k++){
   Object.assign(players[k],speedTotals(speed[k]));
   for(const c of players[k].combos)c.speedInputs=speedCount(speed[k],c.startFrame,c.endFrame);
 }''')
    patch('stages,attacks,speedIndex,speedCount};','stages,attacks,speedIndex,speedCount,speedTotals};')
    patch('    const last=p.kos?.at(-1)?.frame;', '    const last=p.stockHistory?.at(-1)?.frame??p.kos?.at(-1)?.frame;')
    patch("if(o.damage===0)event('perfect',1,last);","if(o.damage===0&&p.kos?.length===4)event('perfect',1,last);")
    patch("&&final.myPercent>=100)event('clutch',", "&&final.frame===last&&final.myPercent>=100)event('clutch',")
    patch(' let inputs=0,off=0,offTime=0,time=0,la=0,', ' let inputTime=0,inputs=0,off=0,offTime=0,time=0,la=0,')
    patch('  inputs+=num(p.inputs);if(trackedStages', '  inputs+=num(p.inputs);inputTime+=p.inputVersion===2?p.inputFrames/60:num(g.duration);if(trackedStages')
    patch('ipm:div(inputs*60,time),opening:', 'ipm:div(inputs*60,inputTime),opening:')
    patch('if(Number.isFinite(p.inputs)&&g.duration>0){b.ip+=p.inputs;b.secs+=g.duration}', '''const play=p.inputVersion===2?p.inputFrames/60:g.duration;
    if(Number.isFinite(p.inputs)&&play>0){b.ip+=p.inputs;b.secs+=play}''')
    patch('''    if(g.duration>0&&Number.isFinite(p.inputs)){
      movement.inputs+=p.inputs;movement.duration+=g.duration;
      if(g.duration>=60)peak(movement,'fast',at(0),60*p.inputs/g.duration);''',
          '''    const play=p.inputVersion===2?p.inputFrames/60:g.duration;
    if(play>0&&Number.isFinite(p.inputs)){
      movement.inputs+=p.inputs;movement.duration+=play;
      if(play>=60)peak(movement,'fast',at(0),60*p.inputs/play);''')
    patch('Input rate uses recorded game time, including the countdown.', 'Updated IPM uses known gameplay frames after the countdown. One full trigger press counts once.')
    # Wrapped's overview consumes the totals but doesn't display awards. Skip
    # the badge trackers and distinct-route scoring on that calculation only.
    patch('const history=collect?achievementHistory():null;', '''const history=collect?achievementHistory():null;
  const wrappedOnly=!collect&&!includeFighters;''')
    patch('    master(g,t,peak);','    if(!wrappedOnly)master(g,t,peak);')
    patch('    const event = (id,n=1,frame,peak=false,c,value)=>{',
          '    const event = (id,n=1,frame,peak=false,c,value)=>{\n      if(wrappedOnly)return;')
    patch('      add(stats.finishes,title);','      add(stats.finishes,title);\n      if(wrappedOnly)continue;')
    patch('      // Multi-hit throws can deal contact and release damage a few frames apart.', '''      if(wrappedOnly){
        if(c.killed&&c.startPercent===0)stats.zero++;
        if(!(+c.damage>0)||stats.best&&stats.best.dmg>=+c.damage)continue;
      }
      // Multi-hit throws can deal contact and release damage a few frames apart.''')
    patch("      peak('chain',hits,c.startFrame,c);peak('big',dmg,c.startFrame,c);",
          "      if(wrappedOnly)continue;\n      peak('chain',hits,c.startFrame,c);peak('big',dmg,c.startFrame,c);")

    # Keep the existing controls, report and comparison paths, but prepare
    # compact attempts only when the selection changes.
    start = html.index(' function punishView(){')
    end = html.index('  if(!cohorts.length)return opts', start)
    view = html[start:end]
    options = next(line for line in view.splitlines() if 'const opts=card(' in line)
    options = options.replace('choices(rows,x=>x.move)','groupOptions.moves').replace('[...new Set(rows.map(x=>x.range))].sort((a,b)=>a-b).map(t=>[t,band(t)])','groupOptions.ranges')
    patch(view, source('punish539')+"""
 function punishView(){
  buildPunishes();
  if(!groupOptions.all.length)return info('No openings recorded','Select a game with a damaging sequence.',resetButton);
"""+options+'\n')
    patch('high=list[0],multi=list.filter(x=>follow(x.c)).length;', 'high=list[0],multi=selected.multi;')
    start=html.index('   const paths=sets(list,x=>x.c.moves[1]')
    end=html.index('  const start=s.attemptPage*6;',start)
    patch(html[start:end],"""   right+=card(head('What came next','Damage includes the starter. Repeated hits may come from one move.')+
     tbl(['Second hit','Attempts','Avg dmg','Best','KO rate'],selected.paths.map(a=>
       [e(a.name),count(a.n),damage(a.damage/a.n),damage(a.best),pct(a.ko/a.n)])));
  }
  if(attemptGroup!==selected||attemptOrder!==s.attemptSort){
    attempts=list;
    if(s.attemptSort==='recent')attempts=list.slice().sort((a,b)=>dateMS(b.g)-dateMS(a.g)||b.start-a.start);
    if(s.attemptSort==='low')attempts=list.slice().reverse();
    attemptGroup=selected;attemptOrder=s.attemptSort;
  }
  s.attemptPage=Math.max(0,Math.min(s.attemptPage,Math.ceil(n/6)-1));
""")
    # Keep the synchronous calculation interface available to small collections
    # and report exports. Larger reports use the exact same calculation as a
    # generator, yielding a progress checkpoint every sixteen games.
    def make_pass(name, args, call, loop, key=None):
        signature = 'function '+name+'('+args+')'+(' {' if name=='summarize' else '{')
        point = html.index(signature)
        body = html[point:html.index(loop,point)+len(loop)]
        fn=name+'Pass('+call+')'
        result = 'finishPass('+fn+')' if not key else 'seasonValue(rows,'+key+',()=>'+fn+')'
        replacement = signature+'return '+result+'}\nfunction* '+name+'Pass('+args+'){'
        patch(body, body.replace(signature,replacement).replace(loop,
              'let visited=0;\n  '+loop+'\n    if((visited++&15)===0)yield visited-1;'))
    make_pass('summarize','rows,includeFighters=true,collect=true','rows,includeFighters,collect','for(const row of rows) {')
    make_pass('wrapSummary','rows','rows','for(const row of rows){')
    make_pass('seasonRecords','rows','rows','for(const row of rows){',"'records'")
    make_pass('seasonStrings','rows','rows','for(const row of rows){',"'strings'")
    make_pass('seasonTrend','rows,mode','rows,mode','for(const {g,t} of rows){','mode')
    patch('function mount(root,id,api) {\n  const isArcade=',source('reports539')+'\nfunction mount(root,id,api) {\n  const isArcade=')
    patch("  let seasonStep='',seasonMetric;", """  let seasonStep='',seasonMetric,seasonPage=0,attached,awaitingHistory,draft;
  const choiceKey=JSON.stringify([id,api.playerKey,!!rows[0]?.g.demo]);
  const restore=reportChoices.get(choiceKey);
  if(restore){
    if(years.includes(restore.period))period=restore.period;
    ({scope,seasonStep,seasonMetric,seasonPage,recap,board,tier,filter,expanded,picking,draft}=restore);
  }
  function rememberView(){
    reportChoices.set(choiceKey,{period,scope,seasonStep,seasonMetric,seasonPage,recap,board,tier,filter,expanded,picking,draft});
    if(reportChoices.size>16)reportChoices.delete(reportChoices.keys().next().value);
  }
  function status(done){
    if(done)return draw();
    const label=shell.querySelector('[data-report-progress]');
    if(label)label.textContent=reportStatus(attached);
  }
  function loading(){
    closeClips?.();
    const failed=!!attached.error;
    const resume=!!(attached.paused||failed);
    shell.innerHTML='<section class="aw-block"><h3>'+(isArcade?'Achievement Arcade':'Melee Wrapped')+' · '+esc(periodName)+'</h3>'+
      '<p role="status" data-report-progress>'+esc(failed?attached.error:reportStatus(attached))+'</p>'+
      '<p>'+(failed?'Try this analysis again.':resume?'Your progress is saved until you leave this library.':'You can use other tools. Check Activity to return here.')+'</p>'+
      '<button class="btn" data-report-task>'+(failed?'Try again':resume?'Resume analysis':'Stop analysis')+'</button></section>';
  }""")
    patch("if(body&&recap==='evolution'){chapterData();body.innerHTML=renderWrapped(summary,periodName)}", "if(body&&recap==='evolution')draw()")
    patch("    if(recap!=='overview'&&!summary.chapters)summary={...summary,chapters:wrapSummary(selected)};",
          "    if(recap!=='overview')summary={...summary,chapters:attached.details||{rows9:selected}};")
    patch('summary={...summary,seasonStep,seasonMetric};','summary={...summary,seasonStep,seasonMetric,seasonPage};')
    patch('const closeClips=isArcade?watchAchievementClips(root,shell,api,()=>summary.bag):null;', '''const closeClips=isArcade?watchAchievementClips(root,shell,api,()=>summary?.bag||[]):null;
  if(isArcade){
    const restoreHistory=root.restore9;
    root.restore9=value=>{
      if(attached?.running||attached?.paused)awaitingHistory=value;
      else restoreHistory?.(value);
    };
  }''')
    patch("""    if(isArcade){
      if(!full||fullPeriod!==period){full=summarize(selected);fullPeriod=period}
      summary=boardSummary(full,board,chosen(board));
    }else summary=summarize(selected,false,false);""","""    draft=shell.querySelector('[data-report-name]')?.value??draft;
    rememberView();
    if(attached)attached.notify=null;
    const revision=window.ReplayRates?.revision||0;
    attached=selectReport(api.games,id,JSON.stringify([period,scope,isArcade?0:revision]),selected);
    selected=attached.selection;attached.notify=status;
    if(!prepareReport(attached,api,id,recap,seasonStep)){loading();return}
    if(isArcade){
      full=attached.base;fullPeriod=period;
      summary=boardSummary(full,board,chosen(board));
    }else summary={...attached.base};""")
    patch("    const reportDraft=shell.querySelector('[data-report-name]')?.value;", "    const reportDraft=draft;")
    patch('    if(isArcade)updateTiles();', '''    if(isArcade)updateTiles();
    if(awaitingHistory){root.restore9(awaitingHistory);awaitingHistory=null}''')
    patch("""      chapterData();
      shell.querySelector('[data-wr-body]').innerHTML=renderWrapped(summary,periodName);""","""      if(control==='[data-season-step]')seasonPage=0;
      draw();""")
    patch("""      recap=d.wrapPage;chapterData();
      for(const el of shell.querySelectorAll('[data-wrap-page]'))el.setAttribute('aria-pressed',String(el===btn));
      shell.querySelector('[data-wr-body]').innerHTML=renderWrapped(summary,periodName);""","""      recap=d.wrapPage;draw();
      shell.querySelector('[data-wrap-page="'+recap+'"]')?.focus({preventScroll:true});""")
    patch("    if('attempt9' in d){", """    if('reportTask' in d){
      if(attached.running)attached.stop?.();
      else{attached.paused=false;attached.error='';draw()}
      return;
    }
    if('seasonPage' in d){seasonPage=+d.seasonPage;draw();return}
    if('attempt9' in d){""")
    patch('  return closeClips;\n}\nwindow.Awards={mount};', '''  return ()=>{
    if(attached)attached.notify=null;
    draft=shell.querySelector('[data-report-name]')?.value??draft;
    rememberView();closeClips?.();
  };
}
window.Awards={mount};''')
    patch('<script id="desktop-speed_stats">', '<script id="rate-upgrade">\n'+source('rates539')+'\n</script>\n<script id="desktop-speed_stats">')
    patch('function resetRecovery(){', 'function resetRecovery(){\n window.ReplayRates?.clear();')
    patch(' else cleanup=Analysis.mount(root,mode,api);', """ else cleanup=Analysis.mount(root,mode,api);
 if(['dna','rivals','wrapped'].includes(mode))cleanup=ReplayRates.attach(root,mode,api,remember,cleanup);""")
    return html
