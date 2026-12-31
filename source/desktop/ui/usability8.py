"""Desktop convenience controls shared by the full suite and single editions."""
def apply(s):
    def edit(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError("usability8: expected one match for " + repr(old[:80]))
        s = s.replace(old, new)

    # Keep filters in this window only. Separate each player's view and never
    # carry a search made in the example library over to the real catalog.
    edit("function library(root){", """const libraryViews=new Map();
function library(root){""")
    edit('<option value="null">Unresolved</option></select>',
         '<option value="null">Unresolved</option></select>'
         '<select id="libOrder" aria-label="Replay order">'
         '<option value="new">Newest first</option><option value="old">Oldest first</option>'
         '<option value="long">Longest first</option><option value="short">Shortest first</option></select>'
         '<button class="btn" id="libReset" type="button">Reset filters</button>')
    edit('Tag, code, character, file or stage" aria-label="Search matches"',
         'Tag, code, character, stage or date" title="Search by file, stage, character, date or player. Use commas to search for multiple players." aria-label="Search matches"')
    edit(" if(!api.games.length)return;\n let page=0;\n function show(){", """ if(!api.games.length)return;
 const viewKey=JSON.stringify([demo,player]);
 const search=$('#libSearch'),outcome=$('#outcome'),order=$('#libOrder'),reset=$('#libReset');
 const view=libraryViews.get(viewKey);
 search.value=view?.search||'';outcome.value=view?.result||'';order.value=view?.order||'new';
 let page=view?.page||0;
 function show(){""")
    edit("   const size=20,from=page*size,end=Math.min(games.length,from+size);", """   // api.games already comes in descending date order.
   if(order.value==='old')games.sort((a,b)=>Number(!a.date)-Number(!b.date)||(a.date||'').localeCompare(b.date||''));
   if(order.value==='long')games.sort((a,b)=>b.duration-a.duration);
   if(order.value==='short')games.sort((a,b)=>a.duration-b.duration);
   const size=20;
   page=Math.max(0,Math.min(page,Math.ceil(games.length/size)-1));
   const from=page*size,end=Math.min(games.length,from+size);
   reset.disabled=!search.value&&!outcome.value&&order.value==='new'&&!page;
   libraryViews.set(viewKey,{search:search.value,result:outcome.value,order:order.value,page});
   if(libraryViews.size>32)libraryViews.delete(libraryViews.keys().next().value);""")
    edit(" $('#libSearch').oninput=$('#outcome').onchange=()=>{page=0;show()};show()", """ search.oninput=outcome.onchange=order.onchange=()=>{page=0;show()};
 reset.onclick=()=>{search.value=outcome.value='';order.value='new';page=0;show();search.focus()};
 show()""")
    edit("await Desktop.replays('clear');clearLocalCopies(false);",
         "await Desktop.replays('clear');libraryViews.clear();clearLocalCopies(false);")

    # Keep search, account and kind filters independent. Durations use frames
    # instead of formatted seconds so 9.99 always precedes 10.00.
    edit('      <select data-sh-sort aria-label="Clip order"><option value="date">Newest first</option><option value="name">Name A–Z</option></select>', '''      <select data-sh-kind aria-label="Clip type"><option value="">All types</option><option value="auto">Auto picks</option><option value="manual">Manual cuts</option><option value="linked">Linked video</option><option value="video">Video only</option><option value="replay">Replay only</option></select>
      <select data-sh-sort aria-label="Clip order"><option value="date">Newest first</option><option value="name">Name A–Z</option><option value="short">Shortest first</option><option value="long">Longest first</option></select>''')
    edit("    const rows=records.filter(r=>{", """    const kind=q('[data-sh-kind]').value;
    const rows=records.filter(r=>{
      if((kind==='auto'&&!r.autoKey)||(kind==='manual'&&r.autoKey))return false;
      if(kind==='linked'&&!(r.video&&r.replay))return false;
      if(kind==='video'&&(!r.video||r.replay))return false;
      if(kind==='replay'&&(r.video||!r.replay))return false;""")
    edit("    if(q('[data-sh-sort]').value==='name')rows.sort(", """    const sort=q('[data-sh-sort]').value;
    if(sort==='short'||sort==='long'){
      const sign=sort==='short'?1:-1;
      rows.sort((a,b)=>sign*((a.to-a.from)-(b.to-b.from)));
    }
    if(sort==='name')rows.sort(""")
    edit("filter||wanted?'No matching clips'", "filter||wanted||kind?'No matching clips'")
    edit("wanted?'Choose All clips to see other players and videos without replays.'", "kind?'Choose All types to include other kinds of clips.':wanted?'Choose All clips to see other players and videos without replays.'")
    edit("q('[data-sh-search]').value='';",
         "q('[data-sh-search]').value=q('[data-sh-kind]').value='';")
    edit("q('[data-sh-sort]').onchange=()=>{editing=null;limit=40;draw()};",
         "q('[data-sh-sort]').onchange=q('[data-sh-kind]').onchange=()=>{editing=null;limit=40;draw();q('.sh-list').scrollTop=0};")

    # The other six editors share one timeline and use different in/out
    # controls from Ghost Inputs and Clipper. Call their own buttons so
    # writing an export or showing a file dialog keeps the same guards.
    edit("    root.addEventListener('click',click);", """    root.addEventListener('click',click);
    if(!gi)document.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||
         !root?.isConnected||!chosen()||job||record||battleSession?.request||
         document.querySelector('dialog[open]')||document.body.classList.contains('open')||
         e.target.closest?.('input,textarea,select,[contenteditable],dialog,summary,[role="textbox"]'))return;
      const key=e.key.toLowerCase();
      const command=({' ':'play',arrowleft:'prev',arrowright:'next',i:'in',o:'out'})[key];
      if(!command||key===' '&&e.target.closest?.('button,a'))return;
      const step=command==='prev'||command==='next';
      e.preventDefault();
      if(e.repeat&&!step)return;
      // A playing montage may have crossed into a different cut.
      if(active&&(command==='in'||command==='out'))scrub(project.position,true);
      const button=$('[data-ed="'+command+'"]');
      if(!button||button.disabled)return;
      if(e.shiftKey&&step)scrub(project.position+(command==='prev'?-1:1),true);
      else button.click();
    },{signal:battleSession.life.signal});""")
    edit("      settings();timelineUI();", "      settings();timelineUI();syncNames();")
    edit('title="Back 1/60 second"', 'title="Previous frame (←) · Shift + ← for one second"')
    edit('title="Advance 1/60 second"', 'title="Next frame (→) · Shift + → for one second"')
    edit("${act('in','Set in')}${act('out','Set out')}", """${act('in','Set in','title="Set in (I)"')}${act('out','Set out','title="Set out (O)"')}""")

    # Preserve typed report filenames during period, metric and rival changes.
    # Assign via .value so names cannot create markup when a report redraws.
    for host, anchor in [('box', 'box.innerHTML=`<div class="sa-root">'), ('shell','shell.innerHTML=actions+notice+')]:
        start=s.index(anchor)
        end=s.index('\n',start)
        line=s[start:end]
        edit(line, f"""const reportDraft={host}.querySelector('[data-report-name]')?.value;
    {line}
    const reportField={host}.querySelector('[data-report-name]');
    if(reportField&&reportDraft!=null)reportField.value=reportDraft;""")
    return s
