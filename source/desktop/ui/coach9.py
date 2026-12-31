"""Add synchronized opening comparisons and opponent-specific history windows."""
from pathlib import Path

def apply(s):
    base=Path(__file__).parent
    read=lambda name:(base/name).read_text(encoding='utf8')
    prefix,section=s.split('<script id="arcade-analysis">',1)
    script,tail=section.split('</script>',1)
    def patch(old,new):
        nonlocal script
        assert script.count(old)==1,(old,script.count(old))
        script=script.replace(old,new)
    patch(' const perPage=8;', ' const perPage=8;\n'+read('coach9.js'))
    patch("  const periods=select('period','Games',[['10','Last 10'],['25','Last 25'],['100','Last 100']],'All games');","""  const periods=select('period','Games',id==='rivals'?
   [10,25,100].map(n=>['r'+n,'Last '+n+' per rival']).concat([10,25,100].map(n=>[String(n),'Last '+n+' overall'])):
   [['10','Last 10'],['25','Last 25'],['100','Last 100']],'All games');""")
    patch('  if(s.period)gs=gs.slice(-Number(s.period));',"  if(s.period&&!String(s.period).startsWith('r'))gs=gs.slice(-Number(s.period));")
    patch("   const {opp}=list.at(-1),r=gameStats(list);","""   const aliasesInScope=list;
   if(String(s.period).startsWith('r'))list=list.slice(-Number(s.period.slice(1)));
   const {opp}=list.at(-1),r=gameStats(list);""")
    patch("const aliases=[group?.name,...choices(list,", "const aliases=[group?.name,...choices(aliasesInScope,")
    patch("s.period?'Last '+s.period:''","s.period?String(s.period).startsWith('r')?'Last '+s.period.slice(1)+' per rival':'Last '+s.period+(rival?' overall':''):''")
    patch("   right+=card(head('Head to head'", "   right+=adaptation9(list);\n   right+=card(head('Head to head'")

    patch('>Export MP4</button>','>Export MP4 report</button>')
    patch('>MP4</button></div></div>${route(c)}','>MP4 report</button></div></div>${route(c)}')
    patch("  if(n>1){\n   const paths=", "  right+=comparison9(selected);\n  if(n>1){\n   const paths=")
    patch('<button class="btn" type="button" data-act="attempt-video"', '''<button class="btn" type="button" data-punish-clip="${start+i}" title="Open the full punish with two seconds on each side">Clip play</button><button class="btn" type="button" data-act="attempt-video"''')
    patch('${route(c)}${meter(div(c.damage,best))}', '''${route(c)}${n>1?'<div class="co9-actions"><button type="button" data-pair-pick="a" data-index="'+(start+i)+'">Set A</button><button type="button" data-pair-pick="b" data-index="'+(start+i)+'">Set B</button></div>':''}${meter(div(c.damage,best))}''')
    patch("  if(!games.length){box.innerHTML", "  pausePair9();\n  if(!games.length){box.innerHTML")
    patch("\n}\nwindow.Analysis={mount};","\n return pausePair9;\n}\nwindow.Analysis={mount};")
    patch("    if(reportField&&reportDraft!=null)reportField.value=reportDraft;","""    if(reportField&&reportDraft!=null)reportField.value=reportDraft;
    if(id==='punish')setupComparison9();""")
    return prefix+'<style>\n'+read('coach9.css')+'\n</style>\n<script id="arcade-analysis">'+script+'</script>'+tail
