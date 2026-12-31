'use strict'
const fs=require('fs'),assert=require('node:assert/strict')
const source=fs.readFileSync(process.argv[2]||'app.html','utf8')
global.window=globalThis
global.ImageData=class {}
global.document={createElement:()=>({getContext:()=>({putImageData(){}})})}
eval(source.split('<script id="barrel-actions">')[1].split('</script>')[0])
const idle={x:0,y:0,cx:0,cy:0,l:0,r:0,buttons:0}
const o=Barrel8.prefs({actionOrder:'current',actionSteps:'6',actionGaps:true,actionIPM:true})
const src={last:200,input(f,k){
 if(k)return {...idle,buttons:512}
 if(f===20)return {...idle,buttons:16|4096|1|8}
 if(f<=2)return {...idle,buttons:256|1024|64,l:.47,r:f===1?.30:.29}
 if(f===3)return {...idle,buttons:256}
 if(f>=50&&f<=198)return {...idle,buttons:2048,x:.9,cy:-.9}
 return idle
}}
const keys=(f,k=0,opts=o)=>{
 const row=Barrel8.row(src,k,f,opts)
 assert(row.steps.length<=1)
 assert.equal(row.active,row.steps.length?0:-1)
 if(row.steps.length)assert.equal(row.steps[0].at,f)
 return row.steps.flatMap(step=>step.keys.map(key=>key.button||key.kind))
}
assert.equal(Barrel8.prefs().actionOrder,'current')
assert.equal(Barrel8.prefs({actionOrder:'invalid'}).actionOrder,'current')
assert.equal(Barrel8.prefs().actionSticks,false)
assert.deepEqual(keys(1),['A','X','L','R'])
assert.deepEqual(keys(2),['A','X','L'])
assert.deepEqual(keys(3),['A'])
assert.deepEqual(keys(4),[])
assert.deepEqual(keys(20),['Z','D-left','D-up','Start'])
assert.deepEqual(keys(20,1),['B'])
assert.deepEqual(keys(198),['stick','c','Y'])
assert.deepEqual(keys(198,0,{...o,actionSticks:true}),['Y'])
assert.deepEqual(keys(199),[])
assert.deepEqual(keys(50,0,{...o,actionSticks:false}),['stick','c','Y'])
assert.deepEqual(keys(49,0,{...o,actionSticks:false}),[])
for(const f of [198,50,198,20,0,3]){
 const frame={input(i,k){assert.equal(i,f);return src.input(i,k)},last:200}
 Barrel8.row(frame,0,f,o)
}
const history=Barrel8.row(src,0,1,Barrel8.prefs({actionOrder:'history'}))
assert(history.steps.every(s=>s.at<=1))
assert.equal(Barrel8.row(src,0,1).steps.length,1)
assert(Barrel8.row(src,0,1,Barrel8.prefs({actionOrder:'sequence'})).steps.some(s=>s.at>1))
const palette={bg:'#080b13',panel:'#161a2b',accent:'#99dd55',accent2:'#66ccee',ink:'#ffffff'}
for(const live of [true,false])for(const [w,h] of [[1080,390],[1920,254]]){
 const icons=[],text=[]
 const canvas=new Proxy({globalAlpha:1,drawImage(...args){icons.push(args)},fillText(s){text.push(s)}},
   {get:(obj,k)=>obj[k]??(()=>{})})
 function show(f){
  icons.length=text.length=0
  Barrel8.draw(canvas,{x:0,y:0,w,h},{input:src.input(f,0),frame:f-123,
   barrelAt(){throw Error('Current mode should not need event history')}},
   {...o,actionSticks:live},palette)
  assert(!text.includes('IPM')&&!text.includes('—'))
  for(const [,x,y,u,v] of icons)assert(x>=0&&y>=0&&x+u<=w&&y+v<=h)
  return icons.length
 }
 assert.equal(show(20),4+(live?2:0))
 assert.equal(show(21),live?2:0)
 assert.equal(show(198),3)
}
console.log('PASS current inputs only, independent ports, holds, releases, analog triggers, directions and idle frames')
