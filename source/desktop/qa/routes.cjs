'use strict'
const fs=require('fs'),assert=require('node:assert/strict')
global.window=globalThis
const doc=fs.readFileSync(process.argv[2]||'app.html','utf8')
const body=id=>doc.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(body('arcade-reader').replace('g.Replays={index','g.Replays={chars,attacks,index'))
eval(body('arcade-awards').replace('window.Awards={mount};','window.Awards={mount,summarize,boardSummary};'))
const routes=JSON.parse(fs.readFileSync(__dirname+'/../ui/routes8.json','utf8'))
assert.deepEqual(Object.keys(routes).sort(),Replays.chars.slice().sort())
const row=(me,opp,id)=>({t:Date.parse('2026-06-01T10:12:10Z')+id*1000,g:{id:'game'+id,me,opp,win:false,stage:'Battlefield',duration:151}})
function sample(who,list,ko,damage=45,id=1){
  const p={...Replays.newStats(),character:who,tag:'AAA',port:1,stocks:1,startStocks:4}
  const o={...Replays.newStats(),character:'Peach',tag:'BBB',port:2,stocks:ko?3:4,startStocks:4}
  const moves=list.slice(),events=moves.map((move,i)=>({frame:id*100+i*16,move,damage:damage/moves.length,percent:damage*(i+1)/moves.length}))
  p.combos=[{moves,events,startFrame:events[0].frame,endFrame:events.at(-1).frame+(ko?20:0),killed:ko,damage,hits:events.length,startPercent:0}]
  if(ko)p.kos=[{frame:p.combos[0].endFrame,move:moves.at(-1),myStocks:2,myPercent:0,percent:damage}]
  return row(p,o,id)
}
const titles=new Set()
for(const [who,rs] of Object.entries(routes)){
 assert.equal(rs.length,7)
 for(const [index,[title,moves,ko]] of rs.entries()){
  assert(!titles.has(title));titles.add(title)
  for(const move of moves)assert(Replays.attacks.includes(move),title+' invalid move '+move)
  const min=index===4?3:index===5?4:0
  const lead=Array(Math.max(0,min-moves.length)).fill(moves[0]==='Up Air'?'Neutral Air':'Up Air')
  const seq=[...lead,...moves]
  const get=rows=>Awards.summarize(rows).bag.find(b=>b.title===title)
  const check=(ch,m,k,d=45)=>get(Array.from({length:index===3?3:1},(_,i)=>sample(ch,m,k,d,i+1)))
  const accepted=check(who,seq,ko)
  assert(accepted.earned,title+' missed')
  assert.equal(accepted.at.frame,(index===3?300:100)+16*lead.length,title)
  assert(check(who,[seq[0],...seq,seq.at(-1)],ko).earned,title+' repeated contacts')
  for(const bad of ['Unknown','Jab 1','Move 99']){
   if(bad===moves[0]||bad===moves[1])continue
   assert(!check(who,[...lead,moves[0],bad,...moves.slice(1)],ko).earned,title+' skipped '+bad)
  }
  assert(!check(who==='Marth'?'Fox':'Marth',seq,ko).earned,title+' used by wrong fighter')
  if(ko){
   assert(!check(who,seq,false).earned,title+' requires KO')
   assert(!check(who,[...seq,seq.at(-1)==='Up Air'?'Neutral Air':'Up Air'],true).earned,title+' finisher mismatch')
  }
  if(index===3){
   const a=sample(who,moves,false),b=sample(who,moves,false,45,2),c=sample(who,moves,false,45,3)
   a.g.me.combos.push({...a.g.me.combos[0]})
   assert.equal(get([a,a,a]).n,1)
   assert.equal(get([a,b,b]).n,2)
   assert(!get([a,b,b]).earned)
   assert.equal(get([a,b,c]).at.g.id,'game3')
  }
  if(lead.length)assert(!check(who,moves,ko).earned,title+' too few hits')
  if(index===6){
   assert.equal(accepted.tier,'Master')
   assert(!check(who,seq,true,39.99).earned,title+' insufficient damage')
   assert(check(who,seq,true,40).earned,title+' threshold')
  }
 }
}
console.log('PASS',titles.size,'fighter badges, move order, KO, hit count, damage and distinct match requirements')
if(process.argv[3]){
 const data=fs.readFileSync(process.argv[3])
 const raw=Replays.summarize(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'game.slp','sample')
 for(const [i,p] of raw.players.entries()){
  const s=Awards.summarize([row(p,raw.players[1-i],1)])
  const own=s.bag.filter(b=>b.earned&&b.fighter===p.character)
  console.log(p.character,'unlocks',own.map(x=>[x.title,x.at.frame]))
  assert(own.some(b=>b.title===(p.character==='Falco'?'Feather Flash':'Knee Delivery')))
 }
}
