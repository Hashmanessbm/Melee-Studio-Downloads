'use strict'
// Roundtrip real replay-reader shapes without shipping personal replays.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
global.window=globalThis
eval(script('arcade-reader'))
eval(script('replay-compact'))
eval(script('desktop-speed_stats'))
// The standalone editors include Finder and the reader but no Awards module.
const editorOnly=/<title>(Ghost Inputs|Melee Clipper) Desktop<\/title>/.test(html)
if(!editorOnly)eval(script('arcade-awards').replace('window.Awards={mount};','window.Awards={mount,summarize};'))
const ctx=vm.createContext({window:{addEventListener(){}},document:{querySelector:()=>null},AbortController,DOMException,setTimeout,clearTimeout})
vm.runInContext(script('desktop-combos'),ctx)
const {highlights}=ctx.window.DesktopClips
function sample(i=1){
 const players=['Captain Falcon','Peach'].map((character,k)=>({
   port:k+1,tag:'P'+k,code:'TEST#'+k,character,stocks:k?0:3,startStocks:4,...Replays.newStats()
 }))
 const p=players[0],moves=['Down Throw','Forward Air','Down Air','Forward Air']
 const events=moves.map((move,k)=>({frame:100+20*k,move,damage:25,percent:25*(k+1)}))
 p.combos=[{startFrame:100,endFrame:190,startPercent:0,damage:100,moves,killed:true,hits:4,x:-34.27,y:0,events,speedInputs:17}]
 p.techniques=[{frame:10,name:'L-cancel'},{frame:14,name:'Wavedash'},{frame:20,name:'Unlisted'}]
 p.stockHistory=[{frame:190,stocks:3,opponentStocks:0}]
 p.kos=[{frame:190,move:'Forward Air',percent:100,myStocks:3,myPercent:128.27}]
 players[1].stockHistory=[{frame:190,stocks:0,opponentStocks:3}]
 return {id:String(i).padStart(64,'0'),name:i+'.slp',stage:'Dream Land',date:'2026-01-01',duration:120,players,signatureVersion:1,winner:0}
}
const asGame=r=>({...r,me:r.players[0],opp:r.players[1],win:true})
function analysis(r){
 const game=asGame(r)
 const badges=editorOnly?[]:Awards.summarize([{g:game,t:Date.parse(r.date)}]).bag.map(b=>[b.id,b.n,b.goal,b.earned,b.completions.map(m=>[m.frame,m.startFrame,m.endFrame])])
 const clips=highlights([game]).map(h=>[h.key,h.rank,h.score,h.moves,h.c,SpeedStats.combo(game,h.c)])
 return JSON.stringify([badges,clips])
}
function evict(){
 for(let i=2;i<102;i++)assert.equal(compactReplay(sample(i)).players[0].combos[0].speedInputs,17)
}
for(const fighter of ['Captain Falcon','Zelda','Ness','Dr. Mario']){
 const raw=sample(),players=raw.players,p=players[0],c=p.combos[0]
 p.character=fighter
 if(fighter==='Zelda')c.events[2].fighter='Sheik'
 if(fighter==='Ness'){c.events[1].attackState=361;c.speedInputs=null}
 if(fighter==='Dr. Mario'){
   p.sheetFrame=15;p.sheetFrames=[15,21];c.moves[1]=c.events[1].move='Move 229'
 }
 const expected=analysis(raw),json=JSON.stringify(raw)
 assert.equal(compactReplay(raw),raw)
 assert.equal(compactReplay(raw),raw)
 assert.equal(raw.players,players)
 assert.equal(raw.players[0],p)
 assert.ok(Object.getOwnPropertyDescriptor(p,'combos').get)
 assert.equal(JSON.stringify(raw),json)
 evict()
 assert.equal(JSON.stringify(raw),json)
 assert.equal(analysis(raw),expected)
}
for(const mutate of [
 p=>p.combos[0].moves[0]='Back Air',
 p=>p.combos[0].events[0].future=1,
 p=>p.techniques[0]={name:'Wavedash',frame:1},
 p=>p.kos[0].myPercent=Infinity,
 p=>p.stockHistory[0]=null,
 p=>Object.seal(p)
]){
 const raw=sample(),p=raw.players[0]
 mutate(p)
 const combos=p.combos
 compactReplay(raw)
 assert.equal(p.combos,combos)
}
// Older summaries gain their input counts on demand. A finder result held
// across an asynchronous read and evictions must see those same counts.
;(async()=>{
 const raw=sample(),p=raw.players[0]
 delete p.combos[0].speedInputs
 const json=JSON.stringify(raw)
 compactReplay(raw)
 assert.equal(JSON.stringify(raw),json)
 const game=asGame(raw),[clip]=highlights([game])
 assert.equal(clip.c.speedInputs,undefined)
 evict()
 assert.notEqual(clip.c,p.combos[0])
 // A saved Finder row must reconstruct evicted details from the same
 // compact summary, without pinning all decoded hit objects indefinitely.
 const oldEvents=clip.c.events,oldMoves=clip.c.moves
 evict()
 assert.notStrictEqual(clip.c.events,oldEvents)
 assert.notStrictEqual(clip.c.moves,oldMoves)
 assert.deepEqual(clip.c.events,oldEvents)
 assert.deepEqual(clip.c.moves,oldMoves)
 assert.equal(JSON.stringify(raw),json)
 const source={players:raw.players,last:400,input:i=>({buttons:i%2?0:256,x:0,y:0,cx:0,cy:0,l:0,r:0})}
 const api={speedSource:async()=>{evict();return source}}
 assert.ok(await SpeedStats.ensure(game,api))
 evict()
 assert.equal(clip.c.speedInputs,45)
 assert.equal(p.combos[0].speedInputs,45)
 assert.equal(JSON.parse(JSON.stringify(raw)).players[0].combos[0].speedInputs,45)
 console.log('PASS compact summary roundtrip, fallback, awards, finder, IPM and eviction')
})().catch(e=>{console.error(e);process.exitCode=1})
