'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader'))
eval(script('arcade-awards').replace('window.Awards={mount};',
  'window.Awards={mount,summarize,boardSummary,signatureBadges,routeSpecs,masterStages};'))
function row(i,character='Fox'){
  const me={...Replays.newStats(),port:1,character,tag:'Player',startStocks:4,stocks:4}
  const opp={...Replays.newStats(),port:2,character:'Peach',code:'TEST#'+(i%10),startStocks:4,stocks:0}
  return {t:Date.UTC(2026,0,1+i),g:{id:'game'+i,win:true,duration:180,me,opp,stage:Awards.masterStages[i%6]}}
}
function combo(frame,moves,ko=true){
  const events=moves.map((move,i)=>({frame:frame+i*20,move,damage:20}))
  return {events,moves,hits:moves.length,killed:ko,startFrame:frame,endFrame:events.at(-1).frame+30,startPercent:0,damage:100}
}
function get(s,id,goal){
  const b=s.bag.find(b=>b.id===id&&(!goal||b.goal===goal))
  assert(b,id)
  assert.equal(!!b.completions.length,b.earned,b.title)
  assert.equal(b.at,b.completions[0]||null,b.title)
  return b.completions
}
const rows=Array.from({length:157},(_,i)=>row(i))
const all=Awards.summarize([...rows,rows[32],structuredClone(rows[68])])
assert.equal(get(all,'first').length,1)
assert.equal(get(all,'win',1).length,157)
assert.equal(get(all,'win',100)[0].g,rows[99].g)
assert.equal(get(all,'win',100).length,1)
assert.equal(get(all,'players').length,15)
assert.equal(get(all,'rival').length,10)
assert.equal(get(all,'world').length,26)
assert.equal(get(all,'tour').length,26)
assert.equal(get(all,'season').length,11)
assert.equal(get(all,'set',3).length,52)
assert.equal(get(all,'set',10).length,15)
assert.equal(get(all,'gauntlet').length,52)
assert.equal(get(all,'practice',120).length,3)
assert.equal(get(all,'practice',120)[0].g,rows[39].g)
assert.equal(get(all,'practice',120)[0].frame,180*60-124)
assert.equal(get(all,'practice',600).length,0)
assert(all.bag.every(b=>b.earned===!!b.completions.length))
assert.equal(all.badges,all.bag.filter(b=>b.earned).length)
assert(Awards.summarize(rows,false,false).bag.every(b=>!b.completions.length))
const run=rows.slice(0,8)
run[2].g.win=false
run[7]={...run[7],t:NaN}
assert.deepEqual(get(Awards.summarize(run),'set',3).map(x=>x.g.id),['game5'])
const data=row(200,'Captain Falcon'),p=data.g.me
p.combos=[combo(100,['Down Throw','Forward Air','Down Air','Forward Air']),combo(400,['Down Throw','Forward Air','Down Air','Forward Air'])]
p.kos=[{frame:190,move:'Forward Air'},{frame:490,move:'Forward Air'}]
p.lCancelSuccess=110;p.actions.wavedash=52
p.techniques=Array.from({length:110},(_,i)=>({frame:i+1,name:'L-cancel'}))
p.techniques.push(...Array.from({length:52},(_,i)=>({frame:i+1000,name:'Wavedash'})))
const single=Awards.summarize([data])
for(const id of ['chain','ztd','big','route/Captain Falcon/0']){
  const marks=get(single,id)
  assert.deepEqual(marks.map(m=>[m.frame,m.startFrame,m.endFrame]),[[100,100,190],[400,400,490]])
}
assert.equal(get(single,'chain',10).length,0)
assert.deepEqual(get(single,'open').map(m=>m.frame),[190,490])
assert.deepEqual(get(single,'pair').map(m=>[m.startFrame,m.endFrame]),[[190,490]])
assert.deepEqual(get(single,'hits').map(m=>m.frame),[50,100])
assert.deepEqual(get(single,'landings').map(m=>m.frame),[30,60,90])
assert.deepEqual(get(single,'moves').map(m=>m.frame),[1024,1049])
for(const [who,b] of Awards.signatureBadges){
  const match=row(0,who),p=match.g.me
  if(b.kind==='cape'){p.sheetFrame=100;p.sheetFrames=[100,400]}
  else for(let i=0;i<(b.kind==='three'?7:2);i++){
    const c=combo(100+300*i,[b.move])
    c.events[0].attackState=b.kind==='thunder'?361:372
    p.combos.push(c)
  }
  const s=Awards.summarize([match,structuredClone(match)])
  const fighter=Awards.boardSummary(s,'fighters',new Set([who]))
  assert.deepEqual(get(fighter,b.id).map(m=>m.frame),b.kind==='three'?[700,1600]:[100,400],who)
  assert(!Awards.boardSummary(s,'base',new Set([who])).bag.some(x=>x.id===b.id))
  const moves=Awards.routeSpecs[who][3][1]
  const games=Array.from({length:7},(_,i)=>{
    const r=row(i,who);r.g.me.combos.push(combo(200,moves),combo(400,moves));return r
  })
  assert.deepEqual(get(Awards.summarize(games),'route/'+who+'/3').map(m=>m.g.id),['game2','game5'])
}
const doc=row(0,'Dr. Mario')
doc.g.me.sheetFrame=120
assert.equal(get(Awards.summarize([doc]),'signature/Dr. Mario')[0].frame,120)
const zelda=row(0,'Zelda'),kick=combo(70,['Forward Air','Back Air'])
zelda.g.me.combos=[kick,structuredClone(kick)]
assert.deepEqual(get(Awards.summarize([zelda]),'signature/Zelda').map(m=>m.frame),[70,90])
console.log('PASS repeat counts, exact moments, 157 wins, threshold blocks, deduplication and all 26 fighters')

// Names in the board, report and exported card use the same Melee shorthand.
assert(html.includes("'First Strike','Get a KO.'"))
assert(html.includes("'Take Stock','Get 100 KOs.'"))
assert(html.includes("'Stock Market','Get 1,000 KOs.'"))
assert(html.includes("metric('KOs',number(s.stocks))"))
assert(html.includes("[number(s.stocks),'KOs']"))
