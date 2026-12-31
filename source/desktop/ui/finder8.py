"""One set of explicit combo criteria for browsing and opt-in shared rendering."""
from pathlib import Path
base=Path(__file__).resolve().parent
def apply(s):
    if '<script id="desktop-combos">' not in s:return s
    a=s.index('<script id="desktop-combos">')
    b=s.index('</script>',a)
    source=s[a:b]
    def sub(old,new):
        nonlocal source
        if source.count(old)!=1:raise ValueError('Finder expected one '+repr(old[:90]))
        source=source.replace(old,new)
    def section(start,end,new):
        i=source.index(start);j=source.index(end,i)
        sub(source[i:j],new)
    sub("['ko','KOs'],['chain'", "['ko','KOs'],['live','No KO'],['clutch','Last-stock KO'],['chain'")
    section('  const sorters=','  const history=',(base/'finder8.js').read_text())
    sub("const common=clean(", "const stamp=Date.parse(game.date)||0;\n      const common=clean(")
    section('        const aliases=moves.map','        const damage=Math.max', '        const aliases=aliasesFor(moves,game.me.character);\n')
    sub('const score=(c.killed?25:0)+(zero?12:0)+hits*8+new Set(moves).size*7+damage*.45;', 'const variety=new Set(moves).size;\n        const score=(c.killed?25:0)+(zero?12:0)+hits*8+variety*7+damage*.45;')
    sub('items.push({game,c,key,rank:', 'items.push({game,c,key,stamp,variety,rank:')
    sub("if(!list.some(([k])=>k===filter[name]))filter[name]='';","if(!list.some(([k])=>k===filter[name]))list.push([filter[name],filter[name]]);")
    sub('    const uploads=', '''    let examples=[],suggestedFor=null;
    function suggest(){
      if(suggestedFor===filter.mine)return;
      suggestedFor=filter.mine;
      examples=suggestions(items,filter.mine);
      $('[data-find-picks]').innerHTML=examples.map(([name,_,n],i)=>button('example',escape(name),'data-example="'+i+'" title="'+escape((n?many(n,'opening')+' in '+(filter.mine||'all your games')+'. ':'')+'Replace filters and keep the chosen character.')+'"')).join('');
      const route=examples.find(([,v])=>v.route)?.[1].route;
      $('[data-filter=route]').placeholder=route||'dair > fair';
      $('[data-find-example]').textContent=route||'Down Air > Forward Air';
    }
    const names=new Set();
    for(const h of items)for(const m of h.moves)if(m)names.add(m);
    const moveList=[['','Any move'],...[...names].sort().map(m=>[m,m])];
    const typed=(k,name,placeholder='',date=false)=>`<label class="dc-field"><span>${name}</span><input data-filter="${k}" type="${date?'date':'number'}" ${date?'':'min="0" max="999" step="'+(['hits','distinct'].includes(k)?'1':'any')+'"'} placeholder="${placeholder}" value="${escape(filter[k])}"></label>`;
    const uploads=''')
    sub("        ${renderField('mine','Your character',options(games.map(g=>g.me.character),'All characters'))}", "        ${typed('distinct','Min. distinct moves','Any')}")
    sub('value="${escape(filter.search)}"', 'maxlength="180" value="${escape(filter.search)}"')
    sub('      <div class="dc-filters" hidden>', '''      <div class="find-presets">
        <label class="find-fighter"><span>Your character</span><select data-filter="mine">${choices(options(games.map(g=>g.me.character),'All characters'),filter.mine)}</select></label>
        <span class="find-picks" data-find-picks></span>
        ${button('reset','Clear filters','class="dc-link"')}
      </div>
      <div class="dc-filters" hidden>
        <label class="dc-field find-order"><span>Move sequence</span><input data-filter="route" type="text" maxlength="150" autocomplete="off" spellcheck="false" placeholder="dthrow > uair > fair" value="${escape(filter.route)}"></label>
        ${renderField('spacing','Match moves',[['exact','Consecutive'],['loose','In order with gaps']])}
        ${renderField('first','First move',moveList)}
        ${renderField('lastMove','Last move',moveList)}
        ${typed('hits','Min. hits','Any')}${typed('min','Min. damage','Any %')}
        ${typed('startLow','Opponent start % · min','0')}${typed('startHigh','Opponent start % · max','Any')}''')
    section('        <label class="dc-field"><span>Min. damage','      ${demo?', '''        ${typed('since','Played from','',true)}${typed('until','Played through','',true)}
        <div class="find-help"><span>Separate moves with &gt;. Try <b data-find-example></b> or <b>dair &gt; fair</b>. Pick KOs above to require a kill.</span>
          ${button('autoRules','Use for auto-render','title="Save the current filters and sort. Auto-render stays off until enabled."')}
        </div>
      </div>
      <div class="find-tags" role="status"><span class="find-brief" data-find-count></span><span data-find-text></span><span data-find-style></span></div>
''')
    sub('    const titles=new Map();','    const titles=new Map((old?.titles||[]).filter(([k])=>byKey.has(k)));')
    sub('    $(\'.sh-finder-name\').oninput=e=>{if(current)titles.set(current.key,e.target.value)};', '''    $('.sh-finder-name').insertAdjacentHTML('afterend','<div class="find-jump"><span data-find-name></span>'+button('similar','Find this sequence','class="dc-link" title="Search for the same moves in order"')+'</div>');
    const draftNote=()=>{$('[data-find-name]').textContent=titles.get(current?.key)?'Name kept between tools':''};
    $('.sh-finder-name').oninput=e=>{if(current)titles.set(current.key,e.target.value);draftNote()};''')
    sub("$('.sh-finder-name').value=titles.get(current?.key)||'';", """if($('.sh-finder-name').value!==(titles.get(current?.key)||''))$('.sh-finder-name').value=titles.get(current?.key)||'';
      draftNote();
      ctrl('similar').disabled=!current?.moves.length||current.moves.join(' > ').length>150;""")
    sub('const label=h.moves.join(\' → \')+\' vs \'+game.opp.tag;', '''const label=h.moves.join(' → ')+' vs '+game.opp.tag;
        const scoreText=h.hits+' hits × 8 + '+h.variety+' moves × 7 + '+pct(h.damage)+' × 0.45'+(c.killed?' + 25 KO':'')+(h.zero?' + 12 zero-to-death':'');
        const view=filter.sort==='style'?'<small title="'+escape(scoreText)+'">'+h.score.toFixed(1)+' Style</small>':'';
        const played=h.stamp?new Date(h.stamp).toLocaleDateString():'Undated';''')
    sub('<span class="dc-metric"><b>+${pct(h.damage)}</b><small>${many(h.hits,\'hit\')} · ${timecode(c.startFrame)}</small></span>', '''<span class="dc-metric"><b>+${pct(h.damage)}</b><small>${many(h.hits,'hit')} · ${Number.isFinite(c.startPercent)?pct(c.startPercent)+' start':timecode(c.startFrame)}</small>${view||'<small>'+escape(played)+' · '+timecode(c.startFrame)+'</small>'}</span>''')
    sub("const n=['who','mine','rival','stage','min'].filter(field=>filter[field]).length;",'''const n=Object.keys(labels).filter(k=>filter[k]&&k!=='search').length;
      suggest();
      const problem=issue(filter);
      $('[data-find-count]').textContent=results.length.toLocaleString()+' of '+items.length.toLocaleString()+' highlights';
      const note=$('[data-find-text]');
      note.textContent=problem||[matchName(filter,api),filter.only?'Selected only':'',onlyReady?'Ready only':'',filter.type==='clutch'?'You had one stock when the KO happened.':'',parsePath(filter.route).some(t=>t.fighters)?'Nicknames match move categories, including all hit strengths.':''].filter(Boolean).join('  ·  ');
      note.classList.toggle('find-alert',!!problem);
      const explanation=$('[data-find-style]');
      explanation.textContent=filter.sort==='style'?'How points work ⓘ':'';
      explanation.title='8 per hit + 7 per distinct move + 0.45 per damage point + 25 per KO + 12 for zero-to-death.';
      ctrl('autoRules').disabled=!!problem||demo||onlyReady||filter.only;
      ctrl('autoRules').title=onlyReady||filter.only?'Clear Ready and Selected first.':demo?'Use real Slippi files to save auto-render rules.':'Save these filters and sort for all players. Auto-render stays off until enabled.';''')
    section('      const searches=clean(filter.search)', '      const retained=keep', '''      if(!selected.size)filter.only=false;
      results=selectHighlights(items,filter,api);
      if(onlyReady||filter.only)results=results.filter(h=>(!onlyReady||FinderQueue.row(h))&&(!filter.only||selected.has(h.key)));
''')
    sub('if(retained<0||!ready)show(results[0]||null);','if(retained<0||!ready)show(retained>=0?results[retained]:results[0]||null);')
    sub('const r=describe(current),focus=viewer?.focus()||{};', 'const source=rows[0],r=describe(source),focus=viewer?.focus()||{};')
    sub('ClipShelf.save({game:current.game,item:{name:p.name','ClipShelf.save({game:source.game,item:{name:p.name')
    sub('    shell.addEventListener(\'click\',e=>{','''    function loadSearch(values,more=false){
      clearTimeout(searchTimer);
      if(onlyReady)$('[data-fq-ready]').click();
      Object.assign(filter,defaultFilters(),values,{more});
      for(const el of $$('[data-filter]')){
        const k=el.dataset.filter;
        if(el.tagName==='SELECT'&&filter[k]&&![...el.options].some(o=>o.value===filter[k]))el.add(new Option(filter[k],filter[k]));
        el.value=filter[k];
      }
      runFilters();
    }
    shell.addEventListener('click',e=>{''')
    section("        case 'reset':","        case 'prev':", """        case 'reset':return loadSearch({});
        case 'example':return loadSearch({...examples[Number(d.example)][1],mine:filter.mine,sort:filter.sort});
        case 'similar':return loadSearch({mine:current.game.me.character,route:current.moves.join(' > '),sort:filter.sort},true);
        case 'autoRules':
          if(!issue(filter)&&!demo&&!onlyReady&&!filter.only)FinderQueue.useRules(serialize(filter));
          return;
""")
    sub("if(d.filter==='search'||d.filter==='min'){","if(d.filter&&t.tagName==='INPUT'){")
    sub('      readyUI();\n    });\n    return ()=>{','''      readyUI();
    },rules=>loadSearch(rules,true));
    return ()=>{''')
    sub('history.set(identity,{key:current?.key,edits:', 'history.set(identity,{key:current?.key,titles:Array.from(titles),edits:')
    sub('window.DesktopClips={mount,highlights};','window.DesktopClips={mount,highlights,selectHighlights,ghostResults,matchName,parseRules,sorters};')
    sub('function pick(items,limit,minimum){','function pick(items,limit,minimum,preserveOrder=false){')
    sub('args.sort((a,b)=>b.score-a.score||a.rank-b.rank);','if(!preserveOrder)args.sort((a,b)=>b.score-a.score||a.rank-b.rank);')
    sub('ranked=prefs.enabled?pick(DesktopClips.highlights(pool),prefs.limit,prefs.minimum):[];', '''ranked=[];
   if(prefs.enabled){
     const items=DesktopClips.highlights(pool);
     const rules=DesktopClips.parseRules(prefs.rules);
     if(rules)ranked=pick(DesktopClips.selectHighlights(items,rules,api),prefs.limit,0,true);
     else if(!prefs.rules)ranked=pick(items,prefs.limit,prefs.minimum);
   }''')
    sub('next.limit!==prefs.limit){','next.limit!==prefs.limit||next.rules!==prefs.rules){')
    sub("if(!p.enabled)await call('stop');", """if(!p.enabled)await call('stop');
     if(next.rules&&!p.rules)throw Error('Cannot save these filters using this app version.');
     return p;""")
    sub(' function mount(shell,items,changed){',''' async function useRules(rules){
   if(!known||writing){api.toast('Wait for auto-render settings to finish loading.');return}
   if(rules&&!DesktopClips.parseRules(rules))return;
   const p=await save({...prefs,rules});
   if(p)api.toast((rules?'Filters and sort saved for auto-render.':'Style ranking restored.')+(p.enabled?'':' Turn on Auto-render when ready.'));
 }
 function mount(shell,items,changed,onLoad){''')
    sub('     <label>Min. Style<select data-fq-min>', '     <label data-fq-floor>Min. Style<select data-fq-min>')
    sub('     <p>Ranks this player’s whole replay library by Style. Skips overlapping picks and selections over 30 seconds. Adds up to 2 seconds at each end for trimming. Renders one clip at a time while the app is open.</p>', '''     <p data-fq-how></p>''')
    sub('   </div></div>`;','''     <div class="find-recipe">
       <span data-fq-recipe></span><button data-fq-review>Load saved filters</button>
       <button data-fq-default>Use Style</button>
     </div>
   </div>`;''')
    sub("     filter.querySelector('b').textContent=available;", """     const custom=!!prefs.rules;
     const recipe=DesktopClips.parseRules(prefs.rules);
     el('[data-fq-floor]').hidden=custom;
     el('[data-fq-how]').textContent=(custom?'Saved filters apply to the selected player, with no minimum score. ':'Ranks by Style across the selected player’s games. Choose Filters → Use for auto-render to switch. ')+
       'Skips overlapping picks and selections over 30 seconds. Records one at a time with up to 2s extra per side.';
     el('[data-fq-review]').hidden=!onLoad||!recipe;
     el('[data-fq-default]').hidden=!custom;
     el('.find-recipe').hidden=!custom;
     el('[data-fq-default]').disabled=writing;
     el('[data-fq-recipe]').textContent=recipe?'Saved · '+(DesktopClips.matchName(recipe,api)||'All highlights')+' · '+DesktopClips.sorters.find(([key])=>key===recipe.sort)[1]:
       'Reapply filters to start the queue.';
     filter.querySelector('b').textContent=available;""")
    sub("!prefs.enabled?'Prepare top highlights in the background · Up to 2s extra per side':", """custom&&!recipe?'Saved filters unavailable. Reapply filters or choose Style.':
       !prefs.enabled?(custom?'Saved filters · Up to '+prefs.limit+' clips · No score minimum':'Prepare top highlights in the background · Up to 2s extra per side'):""")
    sub("!ranked.length?'No qualifying highlights yet · Add replays or lower Min. Style':", """!ranked.length?(custom?'No eligible clips for saved filters · Check Settings':'No qualifying highlights yet · Add replays or lower Min. Style'):""")
    sub('     status.title=status.textContent;',"""     if(custom&&prefs.enabled&&recipe)status.textContent='Saved filters · '+status.textContent;
     status.title=status.textContent;""")
    sub('   toggle.onchange=',"""   el('[data-fq-review]').onclick=()=>{
     const r=DesktopClips.parseRules(prefs.rules);
     if(r&&onLoad)onLoad(r);
   };
   el('[data-fq-default]').onclick=()=>useRules('');
   toggle.onchange=""")
    sub('return {connect,mount,key,row,source,badge,pick};','return {connect,mount,key,row,source,badge,pick,useRules};')
    return (s[:a]+source+s[b:]).replace('</head>','<style>'+ (base/'finder8.css').read_text()+'</style></head>',1)
