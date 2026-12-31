"""Per-fighter rarity, personal records and an inspectable auto queue."""
from pathlib import Path

def apply(s):
    files = Path(__file__).parent
    def read(key):
        return (files / ('finder9'+key)).read_text(encoding='utf-8')
    begin=s.index('<script id="desktop-combos">')
    end=s.index('</script>',begin)
    f=s[begin:end]
    def sub(old,new):
        nonlocal f
        assert f.count(old)==1,(old,f.count(old))
        f=f.replace(old,new)
    def section(start,stop,new):
        nonlocal f
        a=f.index(start)
        b=f.index(stop,a)
        f=f[:a]+new+f[b:]

    sub("['live','No KO']", "['live','No KO'],['almost','Almost greatness']")
    sub("['date','Newest games']", "['date','Newest games'],['creative','Most creative'],['length','Longest string']")
    sub("const fields={search:''", "const fields={creativity:'',search:''")
    sub("  const labels={who:", "  const labels={creativity:'',who:")
    sub("      if(key==='route')value+=", """      if(key==='creativity')value=creativityChoices.find(([k])=>k===f[key])?.[1]||'';
      if(key==='route')value+=""")
    sub("const r={distinct:'',...JSON.parse(text)};", "const r={distinct:'',creativity:'',...JSON.parse(text)};")
    sub("!['exact','loose'].includes(r.spacing)", "!creativityChoices.some(([k])=>k===r.creativity)||!['exact','loose'].includes(r.spacing)")
    sub("  function highlights(games){",read('metrics.js')+"  function highlights(games){")
    sub("    return items;\n  }\n  function mount(root,api)", "    return analyzeOpenings(items);\n  }\n  function mount(root,api)")
    sub("      if(f.type==='ko'&&!c.killed", """      if(f.creativity==='rare'&&!h.rare||f.creativity==='unique'&&!h.unique||f.creativity==='mix'&&h.kinds<4)return false;
      if(f.type==='almost'&&!h.almost)return false;
      if(f.type==='ko'&&!c.killed""")
    sub("      date:(a,b)=>", """      creative:(a,b)=>Number(b.rare)-Number(a.rare)||(a.ratio-b.ratio)||b.kinds-a.kinds||b.comparable-a.comparable,
      length:(a,b)=>b.hitSpan-a.hitSpan,
      date:(a,b)=>""")
    sub("within the match.</p></details>';", """within the match.</p><p>'+creativeHint+' Most creative sorts rare pairings first, then frequency and move variety. A throw with multiple contacts within ten frames counts as one Finder hit. Repeated contacts count once per pairing in each punish. Unknown moves break a pairing. Length runs from the first hit to the last recorded hit.</p><p>Almost greatness · '+almostHint+'</p></details>';""")
    sub('        <div class="dc-actions">${uploads}${setup}</div>', '''        <div class="dc-actions">${button('records','Personal records','aria-expanded="false"')}${uploads}${setup}</div>''')
    sub('      <div class="dc-bar">','''      <section class="dc-card f9-records" hidden></section>
      <div class="dc-bar">''')
    sub('        <span class="find-picks"', '''        ${button('creative','Creative','aria-pressed="false" title="3+ distinct moves and a rare pairing"')}
        <span class="find-picks"''')
    sub("        ${renderField('spacing','Match moves'", """        ${renderField('creativity','Creativity',creativityChoices)}
        ${renderField('spacing','Match moves'""")
    sub('        <div class="find-help"><span>Separate moves', '''        <div class="find-help f9-creative-help"><span>${creativeHint}</span></div>
        <div class="find-help"><span>Separate moves''')
    sub('<span data-find-style></span></div>', '''<span data-find-style></span>${button('backFilters','Restore filters','class="dc-link" hidden')}</div>''')
    sub('          <div class="dc-batch" hidden>', '''          <div class="dc-batch" hidden>
            <span class="f9-hidden" hidden></span>''')
    sub('          <div class="dc-preview">', '''          <div class="f9-tip" data-current-note></div>
          <div class="dc-preview">''')
    sub('    const titles=new Map(',read('records.js')+'    const titles=new Map(')
    sub("    function updateButtons(){","    let visibleKeys=new Set();\n    function updateButtons(){")
    sub("      ctrl('only').textContent=filter.only?'Show all':many(selected.size,'selected','selected');", """      const hidden=selected.size&&!filter.only?Array.from(selected).filter(k=>!visibleKeys.has(k)).length:0;
      $('.f9-hidden').hidden=!hidden;
      $('.f9-hidden').textContent=hidden?many(hidden,'selected highlight')+' hidden by filters. Review the selection first.':'';
      ctrl('only').textContent=filter.only?'Back to results':many(selected.size,'selected','selected');
      ctrl('only').title='Review all selected highlights, ignoring filters';""")
    sub("      ctrl('only').title='Show only selected highlights';","")
    sub("      ctrl('batch').textContent='Record '+selected.size", "      ctrl('batch').textContent=hidden?'Review selected':'Record '+selected.size")
    sub("      current=h;ready=false;", """      current=h;ready=false;
      $('[data-current-note]').textContent=h?reasonFor(h):'';
      previewPanel?.refresh?.();""")
    sub("        const view=filter.sort==='style'?", """        const view=filter.sort==='length'?'<small>'+seconds(h.hitSpan)+'</small>':
          ((filter.creativity||filter.sort==='creative')&&h.pair?'<small title="'+escape(reasonFor(h))+'">'+(h.kinds<3?h.kinds+' kinds':h.uses+' / '+h.comparable+' pair')+'</small>':'')||
          (filter.sort==='style'?""")
    sub("+' Style</small>':'';","+' Style</small>':'');")
    sub("      suggest();\n      const problem", """      suggest();refreshRecords();
      ctrl('creative').setAttribute('aria-pressed',String(!!filter.creativity));
      ctrl('creative').textContent=filter.creativity==='mix'?'4+ different moves':filter.creativity==='unique'?'One-off pairing':'Creative';
      const problem""")
    sub("      note.textContent=problem||[matchName(filter,api),filter.only?'Selected only':'',", """      note.textContent=filter.only?'Reviewing all selected clips in recording order. Filters are paused.':
        problem||[matchName(filter,api),filter.creativity&&filter.creativity!=='mix'?creativeHint:'',filter.type==='almost'?almostHint:'',""")
    sub("      ctrl('filters').innerHTML=", """      previewPanel?.refresh?.();
      ctrl('filters').innerHTML=""")
    sub("""      results=selectHighlights(items,filter,api);
      if(onlyReady||filter.only)results=results.filter(h=>(!onlyReady||FinderQueue.row(h))&&(!filter.only||selected.has(h.key)));""", """      results=filter.only?Array.from(selected,k=>byKey.get(k)):selectHighlights(items,filter,api);
      if(onlyReady&&!filter.only)results=results.filter(h=>FinderQueue.row(h));
      visibleKeys=new Set(results.map(h=>h.key));""")
    sub("function loadSearch(values,more=false){","function loadSearch(values,more=false,revealTarget=null){")
    sub("      runFilters();\n    }\n    shell.addEventListener('click'", "      runFilters(false,revealTarget);\n    }\n    shell.addEventListener('click'")
    sub("    function runFilters(keep=false){\n      clearTimeout(searchTimer);","    function runFilters(keep=false,revealTarget=null){\n      clearTimeout(searchTimer);searchTimer=0;")
    sub("      const retained=keep&&current?", "      const retained=revealTarget?results.indexOf(revealTarget):keep&&current?")
    sub("      if(retained<0||!ready)show(", "      if(retained<0||!ready||results[retained]!==current)show(")
    sub("      switch(d.dc){", """      switch(d.dc){
        case 'records':recordsOpen=!recordsOpen;return refreshRecords();
        case 'reveal':return reveal(+d.index);
        case 'backFilters':return restoreFilter();
        case 'creative':
          filter.only=false;filter.creativity=filter.creativity?'':'rare';
          $('[data-filter=creativity]').value=filter.creativity;
          return runFilters();""")
    sub("case 'tab':filter.type=d.tab;", "case 'tab':filter.only=false;filter.type=d.tab;")
    sub("case 'reset':return loadSearch({});","case 'reset':returnFilter=null;ctrl('backFilters').hidden=true;return loadSearch({});")
    sub("      if(pending)return;\n      const ds=window.Desktop;", """      if(pending)return;
      if(searchTimer&&type!=='setup'){runFilters(true);if(type!=='batch')return}
      if(type==='batch'&&!$('.f9-hidden').hidden){filter.only=true;return runFilters()}
      const ds=window.Desktop;""")
    sub("        filter[d.filter]=t.value;", "        filter.only=false;filter[d.filter]=t.value;")
    sub("t.tagName==='SELECT'){filter[d.filter]=t.value;", "t.tagName==='SELECT'){filter.only=false;filter[d.filter]=t.value;")
    sub("    const detach=FinderQueue.mount(shell,items,(changed,only)=>","    const detach=previewPanel=FinderQueue.mount(shell,items,(changed,only)=>")
    sub("      if(switched||(changed&&onlyReady))runFilters(true);", "      if(switched)filter.only=false;\n      if(switched||(changed&&onlyReady))runFilters(true);")
    sub("    },rules=>loadSearch(rules,true));", """    },rules=>loadSearch(rules,true),()=>({serial:serialize(filter),h:current,canSave:!demo&&!filter.only&&!onlyReady&&!issue(filter)}),old?.queue);""")
    sub("history.set(identity,{key:current?.key", "history.set(identity,{recordsOpen,returnFilter,queue:detach.snapshot(),key:current?.key")
    section(" function pick(items,limit,minimum,", " function loadRows(){",read('plan.js'))
    sub(" function mount(shell,items,changed,onLoad){", " function mount(shell,items,changed,onLoad,getLive,resume){")
    sub('     <button data-fq-expand', '''     <button data-fq-queue aria-expanded="false" title="Preview planned renders, priority and skip reasons">Queue preview</button>
     <button data-fq-expand''')
    sub('   <div class="fq-config" hidden>', '''   <div class="f9-rule" data-fq-changes hidden>
     <strong>Filters differ</strong><span data-fq-saved></span>
     <button type="button" data-fq-revert>Load saved</button><button type="button" data-fq-apply>Apply changes</button>
   </div>
   <div class="f9-plan" hidden></div>
   <div class="fq-config" hidden>''')
    sub("   let viewReady=false,lastMap,available=0;", read('queue.js')+'   let viewReady=false,lastMap,available=0;')
    sub("     changed?.(change,viewReady);", "     preview();changed?.(change,viewReady);")
    sub("   return ()=>listeners.delete(draw);", """   if(resume?.options)expand.click();
   if(resume?.preview)queueButton.onclick();
   if(resume?.ready&&available)filter.click();
   const destroy=()=>listeners.delete(draw);
   destroy.snapshot=()=>({options:!el('.fq-config').hidden,preview:!queueBox.hidden,ready:viewReady});
   destroy.refresh=preview;
   return destroy;""")
    return (s[:begin]+f+s[end:]).replace('</head>','<style>\n'+read('.css')+'\n</style>\n</head>')
