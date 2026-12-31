"""Extra Melee Wrapped chapters live inside the awards closure."""
from pathlib import Path
SOURCE=Path(__file__).resolve().parent

def apply(s):
    if '<script id="arcade-awards">' not in s:
        return s
    def patch(old,new):
        nonlocal s
        assert s.count(old)==1,(old[:160],s.count(old))
        s=s.replace(old,new,1)
    patch('<script id="arcade-awards">', '<style>\n'+(SOURCE/'wrapped8.css').read_text(encoding='utf-8')+'\n</style>\n<script id="arcade-awards">')
    patch('function renderWrapped(s,period) {',(SOURCE/'wrapped8.js').read_text(encoding='utf-8')+'\nfunction renderWrapped(s,period) {')
    patch('  const latest=ranked(s.byYear).length===1;', '''  if(s.story)return wrapBody(s,period,event);
  const latest=ranked(s.byYear).length===1;''')
    patch("  let period=isArcade?'all':options[0]||'all';", """  const years=[...options];
  years.splice(isArcade?0:1,0,'all');
  let period=years[0];""")
    patch("""<option value="all">All years</option>'+options.map(y=>'<option>'+esc(y)+'</option>')""",
          """'+years.map(y=>y==='all'?'<option value="all">All years</option>':'<option>'+esc(y)+'</option>')""")
    patch("  let filter='all',tier='',summary,periodName;","""  let filter='all',tier='',summary,periodName,scope='',recap='overview',selected=[];
  function chapters(){
    return '<div class="wr8-tools"><div class="aw-filter" role="group" aria-label="Recap to show and export">'+
      Object.entries(wrapTitles).map(([key,[title,icon,tier]])=>
      '<button type="button" data-wrap-page="'+key+'" aria-pressed="'+(recap===key)+'" style="--color:'+tiers[tier][0]+'">'+pixelBadge(icon,tier)+esc(title)+'</button>').join('')+'</div><small class="aw-muted">PNG and MP4 use the selected page.</small></div>';
  }
  function chapterData(){
    // Never mutate an exported job's view, even if its page is switched.
    if(recap!=='overview'&&!summary.chapters)summary={...summary,chapters:wrapSummary(selected)};
    summary={...summary,story:wrapChapter(summary,recap)};
  }""")
    patch("    const selected=period==='all'?rows:rows.filter(r=>yearOf(r.t)===period);","""    const periodRows=period==='all'?rows:rows.filter(r=>yearOf(r.t)===period);
    const fighters=isArcade?[]:[...new Set(periodRows.map(r=>r.g.me.character).filter(Boolean))].sort();
    if(!fighters.includes(scope))scope='';
    selected=scope?periodRows.filter(r=>r.g.me.character===scope):periodRows;
    const characters=isArcade?'':'<label class="aw-year"><span>Fighter</span><select data-wrap-fighter aria-label="Your character"><option value="">All characters</option>'+fighters.map(f=>'<option'+(scope===f?' selected':'')+'>'+esc(f)+'</option>').join('')+'</select></label>';""")
    patch('    summary=summarize(selected);if(api.group)summary.player=api.group.name;',"""    summary=summarize(selected);if(api.group)summary.player=api.group.name;
    if(!isArcade&&rows.length){summary.fighter=scope;chapterData()}""")
    patch('<div class="aw-toolbar">\'+picker+', '<div class="aw-toolbar">\'+picker+characters+')
    patch("rows.length?renderWrapped(summary,periodName):''", """rows.length?chapters()+'<div data-wr-body style="display:contents">'+renderWrapped(summary,periodName)+'</div>':''""")
    patch("    if(t.matches('[data-period]')){period=t.value;draw()}", """    if(t.matches('[data-period]')){period=t.value;draw()}
    if(t.matches('[data-wrap-fighter]')){scope=t.value;draw();shell.querySelector('[data-wrap-fighter]')?.focus({preventScroll:true})}""")
    patch("    if('recapVideo' in d)return poster", """    if('wrapPage' in d){
      if(d.wrapPage===recap)return;
      recap=d.wrapPage;chapterData();
      for(const el of shell.querySelectorAll('[data-wrap-page]'))el.setAttribute('aria-pressed',String(el===btn));
      shell.querySelector('[data-wr-body]').innerHTML=renderWrapped(summary,periodName);
      return;
    }
    if(d.play?.startsWith('story')){
      const a=summary.story?.moments[+d.play.slice(5)]?.a;
      if(a?.g)api.openGame(a.g.id,a.frame);
      return;
    }
    if('recapVideo' in d)return poster""")
    patch("  const tier=b?.tier||'Platinum', accent=b?tiers[tier][0]:'#bcf55c'", "  const story=s.story,tier=b?.tier||'Platinum', accent=b?tiers[tier][0]:story?.color||'#bcf55c'")
    patch("  } else {\n    label(s.player,72,307,119,white,925,900);", """  } else if(story){
    label(s.player,74,278,96,white,925,900);
    label(story.title.toUpperCase()+'    /    '+wrapScope(s)+'    ·    '+wrapCount(s.games,'game'),76,353,39,accent,922);
    rect(74,414,932,294,accent);
    label(story.headline,108,576,130,bg,614,900);
    label(story.label.toUpperCase(),112,651,34,bg,616);
    rect(757,461,200,200,bg);stamp(story.icon,story.tier,752,456+(motion?Math.round(9*Math.sin(t*tau/2)):0),14);
    story.stats.forEach(([v,k],i)=>{
      const x=i%2?557:75,y=i<2?845:1026;
      ctx.save();
      ctx.translate(0,(1-ease(.12*i,.42))*45);
      label(v,x,y,82,white,424,900);
      label(k.toUpperCase(),x,y+53,28,pale,416);
      ctx.restore();
    });
    rect(74,1151,932,2,'#343948');
    rect(74,1151,932*ease(.15,1),3,accent);
    label(story.footer.toUpperCase(),74,1213,29,pale,930);
    label(story.detail,74,1292,56,accent,925);
  } else {
    label(s.player,72,307,119,white,925,900);""")
    patch(":'Melee_Wrapped')+'_'+period.replaceAll",":'Melee_Wrapped'+(s.story?'_'+s.story.title.replaceAll(' ','_'):'')+(s.fighter?'_'+s.fighter.replace(/[^a-zA-Z0-9]+/g,'_'):''))+'_'+period.replaceAll")
    patch(":'Melee Wrapped · '+period,",":'Melee Wrapped · '+(s.story?s.story.title+' · ':'')+period,")
    patch("'[data-period]','[data-tier]'","'[data-period]','[data-wrap-fighter]','[data-tier]'")
    patch(" const syncAnalysis=$('#module')?.captureAnalysis?.();",''' const chapter=$('[data-wrap-page][aria-pressed="true"]')?.dataset.wrapPage;
 const syncAnalysis=$('#module')?.captureAnalysis?.();''')
    patch(" if(filter&&filter!=='all')$('.aw-shell", """ if(chapter)$('[data-wrap-page="'+chapter+'"]')?.click();
 if(filter&&filter!=='all')$('.aw-shell""")
    return s
