"""Add combo-specific IPM to the existing Finder and its saved render rules."""
from pathlib import Path


def apply(s):
    begin = s.index('<script id="desktop-combos">')
    end = s.index('</script>', begin)
    f = s[begin:end]

    def sub(old, new):
        nonlocal f
        assert f.count(old) == 1, (old, f.count(old))
        f = f.replace(old, new)

    sub("['date','Newest games']", "['date','Newest games'],['ipmHigh','Highest IPM'],['ipmLow','Lowest IPM']")
    sub("const fields={creativity:", "const fields={minIPM:'',maxIPM:'',creativity:")
    sub("const labels={creativity:", "const labels={minIPM:'IPM ≥ ',maxIPM:'IPM ≤ ',creativity:")
    sub("const r={distinct:'',creativity:", "const r={minIPM:'',maxIPM:'',distinct:'',creativity:")
    sub("  function issue(f){", Path(__file__).with_suffix('.js').read_text(encoding='utf-8') + """  function issue(f){
    if([f.minIPM,f.maxIPM].some(v=>v&&(!Number.isSafeInteger(+v)||+v<0)))return 'Use zero or a positive whole number for IPM.';
    if(f.minIPM&&f.maxIPM&&+f.minIPM>+f.maxIPM)return 'Minimum IPM exceeds maximum IPM.';""")
    sub("function selectHighlights(items,f,api){", "function selectHighlights(items,f,api,onMissing){")
    sub("    const dates=new Map();", "    const dates=new Map(),rates=usesIPM(f)?new Map():null;")
    sub("      return !searches.length||searches.some(terms=>terms.every(s=>h.tags.includes(s)||h.common.includes(s)));",
        """      if(searches.length&&!searches.some(terms=>terms.every(s=>h.tags.includes(s)||h.common.includes(s))))return false;
      if(!rates)return true;
      const speed=comboSpeed(h);
      if(!speed){onMissing?.(h);return false}
      if(speed.ipm<+f.minIPM||f.maxIPM&&speed.ipm>+f.maxIPM)return false;
      rates.set(h,speed.ipm);
      return true;""")
    sub("      creative:(a,b)=>", """      ipmHigh:(a,b)=>rates.get(b)-rates.get(a),
      ipmLow:(a,b)=>rates.get(a)-rates.get(b),
      creative:(a,b)=>""")
    sub("    const uploads=", """    const ipmField=(name,label)=>`<label class="dc-field"><span>${label}</span><input data-filter="${name}" type="number" inputmode="numeric" min="0" step="1" placeholder="Any" value="${escape(filter[name])}"></label>`;
    const uploads=""")
    sub("        ${typed('startLow'", """        ${ipmField('minIPM','Min. IPM')}${ipmField('maxIPM','Max. IPM')}
        ${typed('startLow'""")
    sub('class="find-help f9-creative-help"', '''class="find-help find-ipm-help"><span>${ipmHint}</span></div>
        <div class="find-help"''')
    sub("<p>Almost greatness · ", "<p>'+ipmHint+' IPM searches skip single-frame events and clips without input data.</p><p>Almost greatness · ")
    sub("<span data-find-style></span>", "<span data-find-style></span><span data-find-ipm></span>")
    sub('<span class="dc-metric"><b>+', '<span class="dc-metric"><b>${speedLabel(h)}+')
    sub("    function runFilters(keep=false,revealTarget=null){", """    let ipmPass=null;
    const checked=new WeakSet();
    function collectIPM(gaps,skipped){
      ipmPass?.abort();ipmPass=null;
      const note=$('[data-find-ipm]');
      const pending=gaps.size&&window.SpeedStats?.ensure;
      const empty=$('.dc-nohit');
      empty.querySelector('h3').textContent=pending?'Checking IPM…':'No highlights match';
      empty.querySelector('p').textContent=pending?'You can keep using the filters while replays load.':
        skipped?'Try another IPM range or add replays with input data.':'Try another move, player or stage.';
      note.textContent=skipped?'Skipped '+many(skipped,'highlight')+' with one frame or missing input data.':'';
      if(!pending)return;
      const pass=ipmPass=new AbortController(),first=current;
      const progress=n=>{note.textContent='Checking IPM · '+n.toLocaleString()+' of '+many(gaps.size,'replay')};
      progress(0);
      readIPM(gaps,api,pass.signal,(n,game)=>{checked.add(game);progress(n)}).then(()=>{
        if(closed||pass.signal.aborted||searchTimer)return;
        runFilters(playing||current!==first);
      });
    }
    function runFilters(keep=false,revealTarget=null){""")
    sub("""      results=filter.only?Array.from(selected,k=>byKey.get(k)):selectHighlights(items,filter,api);
      if(onlyReady&&!filter.only)results=results.filter(h=>FinderQueue.row(h));""",
        """      const gaps=new Set();
      let skipped=0;
      results=visible(onlyReady,h=>{
        skipped++;
        if(h.c.endFrame>h.c.startFrame&&h.c.speedInputs===undefined&&!checked.has(h.game))gaps.add(h.game);
      });""")
    sub("      filterUI();list();", "      collectIPM(gaps,skipped);filterUI();list();")
    sub("      detach();closed=true;", "      ipmPass?.abort();detach();closed=true;")
    sub("matchName,parseRules,sorters};", "matchName,parseRules,sorters,readIPM,get speedRevision(){return speedRevision}};")

    # Active saved IPM rules must wait for older replay data too, including
    # on a cold start where the user hasn't opened the Finder this session.
    sub(" function plan(items,details=false){", """ function plan(items,details=false,gaps){
   const unmeasured=details?new Set():null;""")
    sub("DesktopClips.selectHighlights(items,r,api)", """DesktopClips.selectHighlights(items,r,api,h=>{
     unmeasured?.add(h);
     if(!h.game.demo&&h.c.endFrame>h.c.startFrame&&h.c.speedInputs===undefined)gaps?.add(h.game);
   })""")
    sub("h.key,r?'Outside saved filters'", "h.key,unmeasured.has(h)?'Missing IPM':r?'Outside saved filters'")
    sub(" function rank(){", " let rankingIPM=null;\n function rank(){")
    sub("   ranked=prefs.enabled?orderPriority(plan(DesktopClips.highlights(pool)).out):[];", """   rankingIPM?.abort();rankingIPM=null;
   const candidates=prefs.enabled?DesktopClips.highlights(pool):[],gaps=new Set();
   ranked=prefs.enabled?orderPriority(plan(candidates,false,gaps).out):[];
   if(gaps.size&&window.SpeedStats?.ensure){
     const pass=rankingIPM=new AbortController();
     DesktopClips.readIPM(gaps,api,pass.signal).then(()=>{
       if(pass.signal.aborted)return;
       rankingIPM=null;
       if(pool===api.games)ranked=orderPriority(plan(candidates).out);
       emit();later(10);
     });
   }""")
    sub("st.state==='running'&&(!ranked.some(h=>key(h)===st.key)", "st.state==='running'&&((!rankingIPM&&!ranked.some(h=>key(h)===st.key))")
    sub("   if(paused9){waiting=", "   if(rankingIPM)return;\n   if(paused9){waiting=")
    sub("     if(inspected!==prefs){", """     if(inspected!==prefs||inspectedIPM!==DesktopClips.speedRevision){
       inspectedIPM=DesktopClips.speedRevision;""")
    sub("   let inspect=null,", "   let inspectedIPM=-1,inspect=null,")
    sub("       waiting?message:todo?", "       rankingIPM?'Checking combo IPM…':waiting?message:todo?")
    return (s[:begin] + f + s[end:]).replace(
        "Search for moves in order, filter by damage or KOs and queue your favorites.",
        "Find move sequences, filter by IPM, damage or KOs and queue your favorites.")
