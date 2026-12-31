'use strict'
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
function between(start,end){
  const i=html.indexOf(start),j=html.indexOf(end,i+1)
  assert(i>=0&&j>i,start)
  return html.slice(i,j)
}
assert(html.includes('audioNeeded?await exportMix101('))
assert(html.includes('await waitQueue101(encoder,responsive,verify)'))
const ctx={
  performance,setTimeout,clearTimeout,setInterval,clearInterval,
  Desktop:{tuning:{freeMB:1024}},project:{opts:{},game:1,music:0},
  currentTheme:null,Pixel8:{apply:()=>null},ClipShelf:{clean:x=>x},mode:'ghost',
  StudioFormat:{size:f=>f==='16:9'?{w:1280,h:720}:{w:720,h:1280,tall:true}},
  opts:()=>ctx.project.opts.ghost,workerJob:{check(){}}
}
ctx.window=ctx
vm.runInNewContext(
  between('function sourceDimensions(video)', 'function overlayPanel(item)')+
  between('function fastCodec101()','const tick=()=>new Promise')+
  between('function mixKey101(','async function renderSnapshot(state)'),ctx)
async function dual({legacy=false,profile='auto',frames=600,dual9=true,warning='',change,fail=false}={}){
  ctx.Desktop.tuning={legacy,profile,freeMB:1024}
  const item={file:{}},seg={a:1,rate:1,start:0,end:frames/60}
  const seq={clips:[{item,segments:[seg]}]}
  const snap={width:1280,height:720,options:{dual9},list:[{item,title:'pair'}]}
  const state=ctx.workerJob={check(){},warning}
  const output=[]
  let decodes=0
  ctx.audioMix=async()=>({id:++decodes})
  ctx.fixedRender=async()=>{
    if(output.length&&change)change(item,seg)
    if(output.length&&fail)throw Error('Canceled')
    output.push(await ctx.exportMix101(frames,state.check,seq))
    return true
  }
  const task=ctx.renderFormats9(snap,[item],{},state)
  if(fail)await assert.rejects(task,/Canceled/)
  else assert.equal(await task,dual9?2:1)
  assert.equal(state.dualMix101,null)
  return decodes
}
async function checkAudioBounds(){
  for(const frames of [1,30,47,600]){
    const samples=frames*800,delay=288
    const source=[new Float32Array(samples+800),new Float32Array(samples+800)]
    source[0][delay]=.25
    source[1][delay+samples-1]=.5
    source[0][delay+samples]=.75
    const seq={clips:[]},shared=new Map()
    let renders=0
    ctx.audioMix=async(n,check,timeline,cache)=>{
      assert.equal(n,frames+1)
      assert.equal(timeline,seq)
      assert.equal(cache,shared)
      renders++
      return {numberOfChannels:2,sampleRate:48000,getChannelData:k=>source[k]}
    }
    ctx.project.opts.ghost={}
    ctx.workerJob={}
    const uncached=await ctx.exportMix101(frames,()=>{},seq,shared)
    const dual=ctx.workerJob.dualMix101={ids:new WeakMap(),mixes:new Map(),serial:0,bytes:0,limit:12*1024*1024}
    const first=await ctx.exportMix101(frames,()=>{},seq,shared)
    dual.second=true
    const second=await ctx.exportMix101(frames,()=>{},seq,shared)
    assert.equal(renders,2)
    assert.equal(second,first)
    assert.equal(dual.mixes.size,0)
    assert.equal(dual.bytes,source[0].byteLength+source[1].byteLength)
    for(const result of [uncached,first]){
      assert.equal(result.length,samples)
      assert.equal(result.numberOfChannels,2)
      assert.equal(result.sampleRate,48000)
      const left=result.getChannelData(0),right=result.getChannelData(1)
      assert.equal(left.buffer,source[0].buffer)
      assert.equal(right.buffer,source[1].buffer)
      assert.equal(left.length,samples)
      assert.equal(right.length,samples)
      assert.equal(left[0],.25)
      assert.equal(right.at(-1),.5)
      assert(!left.includes(.75))
    }
  }
}
async function run(){
  await checkAudioBounds()
  assert.equal(await dual(),1)
  assert.equal(await dual({dual9:false}),1)
  assert.equal(await dual({legacy:true}),2)
  assert.equal(await dual({profile:'classic'}),2)
  assert.equal(await dual({frames:2000}),2) // above the 12 MiB budget
  assert.equal(await dual({warning:'missing audio'}),2)
  assert.equal(await dual({change:item=>item.file={}}),2)
  assert.equal(await dual({change:(item,seg)=>seg.a++}),2)
  assert.equal(await dual({change:(item,seg)=>seg.rate=.5}),2)
  assert.equal(await dual({fail:true}),1)

  let checks=0,ticks=0,yields=0
  const encoder=Object.assign(new EventTarget(),{ondequeue:null,encodeQueueSize:3})
  ctx.tick=async()=>{ticks++;encoder.encodeQueueSize=2}
  ctx.scheduler={yield:async()=>yields++}
  assert(ctx.fastCodec101())
  await ctx.yieldCodec101(true)
  const signal=()=>encoder.dispatchEvent(new Event('dequeue'))
  const waiting=ctx.waitQueue101(encoder,true,()=>checks++)
  encoder.encodeQueueSize=2;signal()
  await waiting
  assert.deepEqual([checks,ticks,yields],[1,0,1])
  encoder.encodeQueueSize=3
  const canceled=ctx.waitQueue101(encoder,true,()=>{throw Error('Canceled')})
  signal()
  await assert.rejects(canceled,/Canceled/)
  const stalled={flush:()=>new Promise(()=>{})}
  await assert.rejects(ctx.flushCodec101(stalled,true,()=>{throw Error('Canceled')}),/Canceled/)
  let clock=0
  ctx.performance={now:()=>clock+=31000}
  await assert.rejects(ctx.flushCodec101(stalled,true,()=>{}),/could not finish/)
  ctx.Desktop.tuning.legacy=true
  assert(!ctx.fastCodec101())
  await ctx.waitQueue101(encoder,false,()=>checks++)
  await ctx.yieldCodec101(false)
  assert.deepEqual([checks,ticks,yields],[2,2,1])
  console.log('PASS offline limiter alignment, dual audio reuse and limits, cache cleanup, encoder events, cancellation and v10 behavior')
}
run().catch(e=>{console.error(e);process.exitCode=1})
