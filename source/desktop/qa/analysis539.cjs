// Generated desktop integration tests for v10.3.9 analysis behavior.
// Run with: node qa/analysis539.cjs app.html
'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader').replace('=index(buffer,name,false,true);','=buffer;'))
eval(script('arcade-awards').replace('window.Awards={mount};',
 'window.Awards={summarize,wrapSummary,seasonTrend,seasonEvolution,selectReport,prepareReport};'))
eval(script('desktop-speed').replace('return {mount};','return {mount,getSession,scan,waiting};'))
const players=()=>['Fox','Samus'].map((character,i)=>({...Replays.newStats(),character,tag:'P'+i,port:i+1,stocks:4,startStocks:4}))
function replay(digital,analog,missing=()=>false){
 const src={players:players(),last:3722,duration:3723/60,date:'2026-01-01',stage:'Battlefield',
  result:()=>-1,hasInput:(i,k)=>!missing(i,k),
  input(i,k){
   const held=i>=123&&(i-123)%60<4&&!k
   return {buttons:held&&digital?64:0,x:0,y:0,cx:0,cy:0,l:held&&analog?1:0,r:0}
  },post:()=>({state:14,stocks:4,x:0,y:0,percent:0,attack:0,lc:0})}
 const g=Replays.summarize(src,'triggers.slp','a')
 return {...g,me:g.players[0],opp:g.players[1],win:null}
}
for(const [d,a] of [[true,true],[true,false],[false,true]]){
 const g=replay(d,a),rows=[{g,t:0}]
 assert.equal(g.me.inputs,60)
 assert.equal(g.me.inputVersion,2)
 assert.equal(g.me.inputFrames,3600)
 const m=Awards.wrapSummary(rows).movement
 assert.equal(m.inputs*60/m.duration,60)
 assert.equal(Awards.seasonTrend(rows,'day')[0].values[5],60)
}
const gap=replay(true,true,i=>i===123)
assert.equal(gap.me.inputs,59)
assert.equal(gap.me.inputFrames,3598)
function sample(i){
 const [me,opp]=players()
 opp.stocks=0
 me.stockHistory=[{frame:700,stocks:4,opponentStocks:1},{frame:1700,stocks:4,opponentStocks:0}]
 return {g:{id:'game'+i,date:'2026-01-01',duration:90,me,opp,win:true},t:1+i}
}
const row=sample(1)
const match=id=>Awards.summarize([row]).bag.find(b=>b.id===id)
assert(!match('perfect').earned)
const ko=frame=>({myPercent:120,myStocks:1,frame,move:'Up Air',percent:130})
row.g.me.kos=[300,410,700,1700].map(ko)
assert(match('perfect').earned)
row.g.me.stocks=1
assert(match('clutch').earned)
row.g.me.kos.pop()
assert(!match('clutch').earned)
assert.equal(match('win').at.frame,1700)

const many=Array.from({length:2051},(_,i)=>sample(i))
const wins=Awards.summarize(many).bag.find(b=>b.id==='win'&&b.goal===1)
assert.equal(wins.completions.length,2051)
for(const i of [0,1023,1024,2050])assert.equal(wins.completions.at(i).g.id,'game'+i)

let decoded=0
const batch=many.slice(0,70)
for(const r of batch){
 const combos=Array.from({length:4},(_,i)=>({moves:['Up Air','Up Tilt'],events:[],startFrame:i*20,endFrame:i*20+10,damage:20+i,hits:2,killed:i===3,startPercent:0}))
 Object.defineProperty(r.g.me,'combos',{get(){decoded++;return combos}})
}
Awards.seasonEvolution(batch,'day',1)
const loaded=decoded
Awards.seasonEvolution(batch,'day',3)
assert.equal(decoded,loaded)
global.StudioFormat={reportSelect:()=>''}
eval(script('arcade-analysis'))
const events={},box={clientWidth:1000,querySelector(){return null},addEventListener(k,cb){events[k]=cb}}
global.document={createElement:()=>box}
const root={replaceChildren(){}},api={games:batch.map(r=>r.g),accountGroups:[],playerKey:'A'}
Analysis.mount(root,'punish',api)
const total=decoded
events.click({target:{closest:()=>({dataset:{act:'pager',v:1,field:'attemptPage'}})}})
assert.equal(root.captureAnalysis().attemptPage,1)
assert(decoded-total<30,'paging should only load visible details')
const tasks=[]
global.StudioJobs={start(opts){
 const t={opts,update(){},done(){t.result='done'},cancelled(){t.result='stopped'},fail(m){throw Error(m)}}
 tasks.push(t)
 return t
}}
async function waitFor(test){
 for(let i=0;i<500;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,10))}
 throw Error('timed out waiting for test job')
}
;(async()=>{
 const replayApi={games:many.map(r=>r.g),playerKey:'B'}
 const r=Awards.selectReport(replayApi.games,'achievements','all',many)
 assert(!Awards.prepareReport(r,replayApi,'achievements','overview',''))
 tasks.at(-1).opts.cancel()
 await waitFor(()=>r.paused)
 assert.equal(tasks.at(-1).result,'stopped')
 r.paused=false
 Awards.prepareReport(r,replayApi,'achievements','overview','')
 await waitFor(()=>r.base)
 assert.equal(r.base.games,many.length)
 assert.equal(tasks.at(-1).result,'done')
 let reads=0
 global.SpeedStats={read:async ()=>{
   if(!reads++){api.games=api.games.concat(many[70].g);SpeedLab.getSession(api)}
   return null
 }}
 const current=SpeedLab.getSession(api)
 current.filters.window='2'
 await SpeedLab.scan(current,api,{seconds:2,character:'',limit:20})
 assert.equal(current.status,'done')
 assert.equal(current.done,70)
 assert.equal(SpeedLab.waiting(current),1)
 assert.equal(current.filters.window,'2')
 await SpeedLab.scan(current,api,current.criteria,true)
 assert.equal(reads,71)
 assert.equal(current.done,71)
 assert.equal(SpeedLab.waiting(current),0)
 api.games=api.games.slice(1)
 assert.equal(SpeedLab.getSession(api).status,'idle')
 console.log('PASS trigger counts and gaps, KO attribution, compact history, resumable analysis, cached charts, Punish paging and incremental Speed Lab')
})().catch(e=>{console.error(e);process.exitCode=1})
