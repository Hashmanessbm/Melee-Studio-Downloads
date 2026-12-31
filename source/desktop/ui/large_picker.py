"""Bound native replay and player menus. All games remain searchable."""
from pathlib import Path

def apply(html):
    def patch(old, new):
        nonlocal html
        assert html.count(old) == 1, (old, html.count(old))
        html = html.replace(old, new)

    def source(suffix):
        return Path(__file__).with_suffix(suffix).read_text(encoding='utf-8')

    anchor = "function editAccounts(id=activeGroup()?.id||''){"
    patch(anchor, source('.js') + '\n' + anchor)
    patch('</head>', '<style>\n' + source('.css') + '\n</style>\n</head>')
    patch("const gameOptions=api.editorGames.map(g=>[g.id,g.name+' · '+g.me.tag+' vs '+g.opp.tag+' · '+g.stage+' · '+(g.date||'').slice(0,16).replace('T',' ')]);",
          "const gameOptions=api.matchChoices(api.editorGames,game,'editor');")
    patch("const opposite=options(games.map(g=>g.opp.tag||g.opp.code),'All players');",
          "const opponents=api.opponentMenu(games,filter.who),opposite=opponents.choices;")
    patch("if('filter' in d && t.tagName==='SELECT'){filter.only=false;filter[d.filter]=t.value;return runFilters();}",
          """if(d.filter==='who'&&opponents.open(t,filter.who))return;
      if('filter' in d && t.tagName==='SELECT'){filter.only=false;filter[d.filter]=t.value;return runFilters();}""")
    patch("const bytes=Array.from(real.values()).reduce((sum,x)=>sum+(x.size||x.file?.size||0),0);",
          "let bytes=0;for(const entry of real.values())bytes+=entry.size||entry.file?.size||0;")
    start=html.index(" let page=view?.page||0;")
    end=html.index("   $('.matchlist').innerHTML=games.slice",start)
    patch(html[start:end], """ let page=view?.page||0,rows,timer;
 function saveView(){
   libraryViews.set(viewKey,{search:search.value,result:outcome.value,order:order.value,page});
   if(libraryViews.size>32)libraryViews.delete(libraryViews.keys().next().value);
 }
 function show(){
   clearTimeout(timer);
   const games=rows??=libraryMatches(api.games,search.value,outcome.value,order.value);
   const size=20;
   page=Math.max(0,Math.min(page,Math.ceil(games.length/size)-1));
   const from=page*size,end=Math.min(games.length,from+size);
   reset.disabled=!search.value&&!outcome.value&&order.value==='new'&&!page;
   saveView();
""")
    patch(""" search.oninput=outcome.onchange=order.onchange=()=>{page=0;show()};
 reset.onclick=()=>{search.value=outcome.value='';order.value='new';page=0;show();search.focus()};""",
          """ search.oninput=()=>{
   page=0;rows=null;
   if(api.games.length<=nativeListLimit||!search.value)return show();
   // Save keystrokes now so switching tools, syncing or changing accounts
   // during the delay never restores stale filters into the next view.
   clearTimeout(timer);saveView();reset.disabled=false;
   $('#prev').disabled=$('#next').disabled=true;
   timer=setTimeout(()=>{if(root.isConnected)show()},120);
 };
 outcome.onchange=order.onchange=()=>{page=0;rows=null;show()};
 reset.onclick=()=>{search.value=outcome.value='';order.value='new';page=0;rows=null;show();search.focus()};""")
    # The sidebar counts the whole library. Keep the default list scoped
    # to the selected player, with direct access to every saved replay.
    patch("'+pool.size+(pool.size===1?' file':' files')+' in this library. '",
          "'+pool.size.toLocaleString()+(pool.size===1?' file':' files')+' in this library. '")
    patch(" const persist=$('#persist');", """ if(pool.size){
   const actions=root.querySelector('.libbox [data-add]').parentElement;
   const browse=document.createElement('button');
   browse.className='btn';browse.type='button';browse.textContent='Browse all replays';
   browse.onclick=()=>searchChoices(browse,'library');
   actions.prepend(browse);
 }
 const persist=$('#persist');""")
    patch(""" '<section class="lib-empty">'+ic('library',36)+'<h2>Start with a singles replay</h2>""",
          """ pool.size?'<section class="lib-empty">'+ic('library',36)+'<h2>No matches for this player</h2><p class="dim">Choose a different player above or browse all replays.</p></section>':
 catalogError?'<section class="lib-empty"><h2>Saved replays could not be loaded</h2><p class="dim">Use Refresh library to try again before importing more files.</p></section>':
 '<section class="lib-empty">'+ic('library',36)+'<h2>Start with a singles replay</h2>""")
    patch(" if(!api.games.length)return;\n const viewKey=", " if(Desktop.hasShared)describeSource(root);\n if(!api.games.length)return;\n const viewKey=")
    return html
