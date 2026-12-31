'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const source=fs.readFileSync(process.argv[2]||'app.html','utf8')
global.window=globalThis
global.ImageData=class {}
global.document={createElement:()=>({getContext:()=>({putImageData(){}})})}
const script=id=>source.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader'))
eval(script('barrel-actions'))
eval(script('desktop-speed_stats'))
const idle={buttons:0,x:0,y:0,cx:0,cy:0,l:0,r:0}
const src={players:[{port:2},{port:4}],last:122+3600,input(i,k){
  const f=i-123
  if(f<0)return idle
  if(k)return {...idle,buttons:f%12<5?256:0}
  // Two buttons, both triggers and both sticks on one frame. The digital
  // trigger and analog threshold are the same press. D-pad and Start are UI.
  if(f===0||f===1)return {...idle,buttons:256|512|64|4096|1,x:1,cy:1,l:.8,r:.3}
  if(f===2)return {...idle,x:-1,cy:-1,l:.8,r:.8}
  if(f===59||f===60||f===3599)return {...idle,buttons:256}
  return idle
}}
const data=Replays.speedIndex(src,0)
assert.equal(Replays.speedCount(data,0,1),6)
assert.equal(Replays.speedCount(data,0,2),8)
assert.equal(Replays.speedCount(data,0,59),9)
assert.equal(Replays.speedCount(data,60,119),0)
assert.equal(Replays.speedCount(data,0,3599),10)
for(const [a,b] of [[0,0],[-1,55],[2,1],[0,3600]])assert.equal(Replays.speedCount(data,a,b),null)
const combo={startFrame:0,endFrame:59}
const peaks=(criteria,d=data)=>SpeedStats.peaks(d,[combo],{frames:60,...criteria})
assert.deepEqual(peaks({})[0],{startFrame:0,endFrame:59,frames:60,inputs:9,ipm:540})
assert.equal(peaks({scope:'outside'})[0].endFrame,3599)
assert.equal(peaks({scope:'combos'}).length,1)
assert.equal(peaks({minimum:541}).length,0)
assert.equal(peaks({frames:3600})[0].ipm,10)
assert.equal(peaks({frames:3601}).length,0)
const gap=Replays.speedIndex({...src,hasInput:i=>i!==125},0)
assert.equal(Replays.speedCount(gap,0,59),null)
assert.equal(peaks({},gap)[0].startFrame,4)
assert.equal(peaks({},Replays.speedIndex({...src,input:()=>idle},0)).length,0)
// Cross-check against the actual scrolling HUD for both player ports.
let seed=29
function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
const values=Array.from({length:1123},()=>({...idle,buttons:Math.floor(random()*8192),
  x:random()*2-1,y:random()*2-1,cx:random()*2-1,cy:random()*2-1,l:random(),r:random()}))
const sample={...src,last:1122,input:(i,k)=>k?values[1122-i]:values[i]}
for(let k=0;k<=1;k++){
  const d=Replays.speedIndex(sample,k)
  for(let f=722;f<=1122;f+=7)
    assert.equal(Replays.speedCount(d,f-599-123,f-123)*6,Barrel8.row(sample,k,f,Barrel8.prefs({actionOrder:'sequence'})).ipm)
  // Independent exhaustive enumeration catches stride, endpoint and tie errors.
  for(const frames of [60,120,121,300,600,1000]){
    for(const scope of ['all','outside','combos']){
      const combos=[{startFrame:120,endFrame:235},{startFrame:640,endFrame:680}]
      const all=[]
      for(let startFrame=0;startFrame<=1000-frames;startFrame++){
        const endFrame=startFrame+frames-1
        const touch=combos.some(c=>startFrame<=c.endFrame&&endFrame>=c.startFrame)
        if(scope!=='all'&&(scope==='combos')!==touch)continue
        const inputs=Replays.speedCount(d,startFrame,endFrame)
        all.push({startFrame,endFrame,inputs,frames,ipm:Math.round(inputs*3600/frames)})
      }
      const expected=[]
      for(const r of all.sort((a,b)=>b.inputs-a.inputs))
        if(expected.every(p=>p.endFrame<r.startFrame||p.startFrame>r.endFrame))expected.push(r)
      assert.deepEqual(SpeedStats.peaks(d,combos,{frames,scope}),expected)
    }
  }
}
;(async()=>{
 const game={me:{port:4,combos:[combo]}},api={speedSource:async()=>src}
 assert.equal(SpeedStats.combo(game,combo),null)
 assert(await SpeedStats.ensure(game,api))
 assert.equal(SpeedStats.combo(game,combo).ipm,300)
 assert.equal((await SpeedStats.read(game,api)).data.totals.at(-1),300)
 const controller=new AbortController()
 controller.abort()
 await assert.rejects(SpeedStats.ensure(game,api,{signal:controller.signal}),{name:'AbortError'})
 const absent={me:{port:3,combos:[{startFrame:0,endFrame:59}]}}
 assert.equal(await SpeedStats.ensure(absent,api),false)
 console.log('Speed Lab verified against Ghost Inputs, exhaustive windows, gaps and both ports')
})().catch(e=>{console.error(e);process.exitCode=1})
