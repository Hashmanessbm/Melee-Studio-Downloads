# Keep the original badge ids and indexes stable. Master badges use the
# existing tracker, date and tier filters, replay links and export cards.
patch("const sprites = {", """const sprites = {
  wing:['........hh.','......hhha.','....hhhhaa.','..hhhhhaaa.','.hhaaaaaas.','hhaaaaass..','haahaaaa...','ahaaass....','aaaas......','aas........','s..........'],
  shield:['.....h.....','...hhhhh...','.hhhaahhhh.','haaaaahaaaa','ahaahhaaaas','ahaahhaaaas','.ahahhaaas.','.aaaahaaas.','..aaahaas..','...aaaas...','.....s.....'],
  feather:['.......hhhh','......hhaha','.....hhahaa','....hhahaaa','...hhahaaas','..hhahass..','..hahaaa...','.hahass....','.hhss......','.as........','as.........'],
  cross:['.hhh...hhh.','hhaaa.hhaaa','haaaa.haaaa','aaaassaaaas','.aass.ssas.','...sahaa...','.hhass.hhh.','hhaaa.hhaaa','haaaa.haaaa','aaaas.aaaas','.ass...ass.'],
  hourglass:['hhhhhhhhhhh','.asssssssa.','.ahaaaaasa.','.ahaaaaasa.','..sahaaas..','....aha....','..saahaas..','.a..aha..a.','.a.ahhha.a.','.ahhhhhhaa.','aaaaaaaaaaa'],""")
patch("  Secret:['#ff90c0'", "  Master:['#ff7967','#fff8dd','#ba3859'],\n  Secret:['#ff90c0'")
patch('const subs = [',source('elite.js')+'\nconst subs = [')
patch("];\nfunction summarize(rows) {","  ...masterBadges,\n];\nfunction summarize(rows) {")
patch('  const winners=new Set(),variety=new Map();','  const winners=new Set(),variety=new Map(),master=masterTracker(bag);')
patch("    event('first');","    event('first');\n    master(g,t,peak);")
patch("    (b.earned?'<div class=\"aw-date\">", """    (b.left?.length?'<small class="aw-stages">Still needed · '+esc(b.left.join(', '))+'</small>':'')+
    (b.earned?'<div class="aw-date">""")
patch('function renderArcade(s,period) {',"""function renderArcade(s,period) {
  const mastered=s.bag.filter(b=>b.tier==='Master'&&b.earned).length;""")
patch("""    '<label class="aw-tier"><span>Tier</span>""","""    '<div class="aw-selectors"><button type="button" data-master aria-pressed="false" title="Show Master achievements">'+pixelBadge('crown','Master')+'Master '+mastered+' / '+masterBadges.length+'</button><label class="aw-tier"><span>Tier</span>""")
patch("""+'</select></label></div>'+
    '<section class="aw-grid aw-tiles" ""","""+'</select></label></div></div>'+
    '<section class="aw-grid aw-tiles" """)
patch("    shell.querySelector('[data-tier]').value=tier;", """    shell.querySelector('[data-tier]').value=tier;
    shell.querySelector('[data-master]').setAttribute('aria-pressed',String(tier==='Master'));""")
patch("    if('filter' in d){filter=d.filter;updateTiles()}","""    if('master' in d){tier=tier==='Master'?'':'Master';filter='all';updateTiles();return}
    if('filter' in d){filter=d.filter;updateTiles()}""")
patch('.aw-shell .aw-kicker{display:block;', """.aw-selectors{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.aw-selectors [data-master]{display:flex;align-items:center;gap:7px;color:#ff9c85;background:#2e2027;border:1px solid #744045;border-radius:9px;font-weight:700;font-size:13px;padding:6px 13px 6px 9px;min-height:38px}
.aw-selectors [data-master]:hover,.aw-selectors [data-master][aria-pressed=true]{background:#552c36;color:#fff3de;border-color:#ff7967}
.aw-selectors [data-master] .aw-pixel{width:24px;height:24px}
.aw-stages{font-size:12px;line-height:1.4;color:var(--aw-dim)}
.aw-shell .aw-kicker{display:block;""")
