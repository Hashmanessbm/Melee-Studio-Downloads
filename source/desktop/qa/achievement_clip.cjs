'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader'))
eval(script('arcade-awards').replace('window.Awards={mount};',
  'window.Awards={summarize,openAchievementClip,achievementCountButton};'))
const rows=Array.from({length:1003},(_,i)=>({
  t:Date.UTC(2026,0,1)+i*1000,
  g:{id:'game'+i,win:true,duration:100,stage:'Yoshi',me:{...Replays.newStats(),port:2,character:'Marth',tag:'Player'},
     opp:{...Replays.newStats(),port:1,character:'Samus',tag:'Rival'+i}}
}))
for(const n of [0,1,2,158,317,1003]){
  const summary=Awards.summarize(rows.slice(0,n))
  const b=summary.bag.find(b=>b.id==='win'&&b.goal===1)
  assert.equal(b.completions.length,n)
  if(!n){assert.equal(!!b.earned,false);continue}
  const label=Awards.achievementCountButton(b,0)
  assert(label.includes('>'+n.toLocaleString()+'x<'),label)
  const visits=[]
  const api={editorGame:id=>rows.find(r=>r.g.id===id),go:(mode,o)=>{assert.equal(mode,'ghost');visits.push(o)}}
  b.completions.forEach((a,i)=>Awards.openAchievementClip(api,a,b,i))
  assert.equal(visits.length,n)
  visits.forEach(({id,frame,range,achievementClip:a},i)=>{
    assert.equal(id,'game'+i)
    assert.equal(range.port,2)
    assert.equal(a.count,n)
    assert.equal(a.index,i)
    assert.equal(a.name,range.name)
    assert(a.name.includes('Player vs Rival'+i+' · '))
    assert.equal(frame,range.endFrame)
    assert.equal(frame,100*60-124)
  })
  Awards.openAchievementClip(api,{...b.completions[0],frame:345,startFrame:20,endFrame:485},b,0)
  assert.deepEqual([visits.at(-1).range.startFrame,visits.at(-1).frame,visits.at(-1).range.endFrame],[-100,345,605])
  let unavailable=false
  Awards.openAchievementClip({...api,editorGame:()=>null,toast:()=>unavailable=true},b.completions[0],b,0)
  assert(unavailable)
  assert.equal(visits.length,n+1)
}
console.log('PASS exact totals from zero through 1,003, clip links, timing and unavailable replays')
