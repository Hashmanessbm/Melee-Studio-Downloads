'use strict'
const fs=require('fs'),assert=require('node:assert/strict')
global.window=globalThis
const doc=fs.readFileSync(process.argv[2]||'app.html','utf8')
const body=id=>doc.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(body('arcade-reader'));eval(body('arcade-awards').replace('window.Awards={mount};','window.Awards={mount,summarize,routeSpecs,boardSummary};'))
const {summarize,routeSpecs,boardSummary}=Awards
function sample(who,moves,damage=45,id=1,killed=true){
  const p={...Replays.newStats(),character:who,tag:'A',port:1,stocks:1,startStocks:4}
  const o={...Replays.newStats(),character:'Peach',tag:'B',port:2,stocks:3,startStocks:4}
  const events=moves.map((move,i)=>({frame:id*100+i*16,move,damage:damage/moves.length,percent:damage*(i+1)/moves.length}))
  p.combos=[{moves,events,startFrame:events[0].frame,endFrame:events.at(-1).frame+(killed?20:0),killed,damage,hits:events.length,startPercent:0}]
  if(killed)p.kos=[{frame:p.combos[0].endFrame,move:moves.at(-1),myStocks:2,myPercent:0,percent:70}]
  return {t:Date.parse('2026-06-01T10:12:10Z')+id*1000,g:{id:'game'+id,me:p,opp:o,win:true,stage:'Battlefield',duration:200}}
}
for(const [who,rs] of Object.entries(routeSpecs)){
 const [name,seq]=rs[6];
 const find=(rows,require=name)=>summarize(rows).bag.find(x=>x.title===require)
 let close=find([sample(who,seq,34,1),sample(who,seq,39.99,2),sample(who,seq,38,3)]);
 assert(!close.earned)
 assert.equal(close.close9.frame,200)
 assert(close.close9.hint.includes('0.01%'))
 close=find([sample(who,seq,40,1),sample(who,seq,39.99,2)])
 assert(close.earned&&!close.close9)
 close=find([sample(who,seq,42,1,false)])
 assert(!close.earned&&close.close9.hint.includes('KO'))
 close=find([sample(who,seq.slice(0,2),40,1)])
 assert(!close.earned&&close.close9.hint.includes(seq[2]))
 assert(!find([sample(who==='Fox'?'Marth':'Fox',seq,39,1)]).close9)
 const [n3,l3]=rs[3]
 close=find([sample(who,l3,15,1),sample(who,l3,15,1),sample(who,l3,18,2)],n3)
 assert(!close.earned&&close.n===2&&close.close9.hint.includes('1 more game'))
 const [n5,l5]=rs[5]
 close=find([sample(who,l5,19,1)],n5)
 assert(!close.earned&&close.close9.hint.includes('1 more.'))
 const s=summarize([sample(who,seq,39,1)])
 assert(s.bag.every(b=>!(b.tier==='Secret'&&b.close9)))
 assert.equal(boardSummary(s,'base',new Set([who])).bag.length,45)
}
console.log('PASS all 26 near misses. Exact damage 39.99/40, KO, missing follow-up, fighter mismatch, multi-game, non-secret, no base leakage.')
