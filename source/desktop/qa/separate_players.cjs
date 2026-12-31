'use strict'
// Run the generated editor's queue-head, format and batch functions with
// instrumented players. No browser, recording or real export folder needed.
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
function between(start,end){
  const i=html.indexOf(start),j=html.indexOf(end,i+1)
  assert(i>=0&&j>i,start)
  return html.slice(i,j)
}
const source=between('function sourceDimensions(video){','function overlayPanel(')+
  between('async function renderCuts(cuts){','async function fixedRender(')+
  between('async function renderFormats9(','// A finder capture can finish')
const noop=()=>{}
async function run(ids,options={}){
  const {workers=1,profile='balanced',dual9=false,looks=false,separate=true,share=false,realtime=false,
    native=false,cancelAt,failAt,retryAt}=options
  const files=new Map(),live=new Set(),using=new Set(),saved=[],remembered=[],canvases=[]
  let opened=0,peak=0,cancelled=false,retried=false
  const list=ids.map((id,index)=>{
    if(id!=null&&!files.has(id))files.set(id,{name:'source'+id,size:4096})
    return {title:'Cut '+index,item:{id:index,needsVideo:id!=null,file:files.get(id),
      exportDimensions:native?{w:1920,h:1080,tall:false}:null,
      battleView:id==null?'dots':'dolphin',from:index/60,to:1+index/60,speed:1.25,
      offset:2,giAudio:{index},snapshotLook9:looks?{layout:index}:undefined}}
  })
  const snap={list,options:{dual9,overlayInputs:native,overlayOriginal:native,frameFormat:'16:9'},width:1280,height:720,mode:'ghost',
    view:{ready:async()=>{}},separate,share,realtime}
  const state={snapshot:snap,saved:0,task:{update:noop},check(){if(cancelled)throw Error('Canceled')}}
  const tuning={parallelLimit:workers,profile,freeMB:1024}
  const project={opts:{}}
  function validate(item){
    const original=list[item.id].item
    for(const k of ['file','from','to','offset','speed','giAudio','snapshotLook9']){
      assert.equal(item[k],original[k],'lost '+k)
    }
    if(item.needsVideo){
      assert(live.has(item.video),'cut needs a live player')
      assert.equal(item.video.file,item.file)
    }else assert(!item.video)
  }
  async function saveBlob(blob,name){
    assert.equal(name,blob.title+'.mp4')
    saved.push(name);state.saved++
    return true
  }
  const env={
    api:null,mode:'',ctx:null,currentTheme:null,workerJob:null,project,
    live:1,seekToken:0,active:false,audio:null,record:null,job:null,chosen:()=>project.items[0],
    Desktop:{tuning,refreshPerformance:async()=>tuning,recordExport:noop},
    performance,Pixel8:{apply:()=>null},ClipShelf:{clean:x=>x},rebuild:noop,
    StudioFormat:{size:f=>f==='16:9'?{w:1280,h:720}:{w:720,h:1280,tall:true}},
    document:{createElement(type){
      assert.equal(type,'canvas')
      const canvas={getContext:()=>({canvas})}
      canvases.push(canvas);return canvas
    }},
    async loadVideo(file){
      const video={file,ordinal:++opened}
      live.add(video);peak=Math.max(peak,live.size)
      await Promise.resolve()
      if(video.ordinal===cancelAt)cancelled=true
      return {video,file}
    },
    dispose({video}){
      assert(!using.has(video),'player disposed before render finished')
      assert(live.delete(video),'disposed the same player twice')
    },
    saveBlob,cutFrames:()=>({}),baseTitle:item=>'Cut '+item.id,
    async rememberCut(item,range,previous,title){validate(item);remembered.push(title)},
    async play(){
      project.items.forEach(validate)
      state.finishLive(1)
    },
    async fixedRender(items,title,share,batch){
      state.check()
      for(const item of items)validate(item)
      const first=items[0],video=first.video
      if(native)assert.equal((batch?.target||env.ctx).canvas.width,1920,'lost original overlay size')
      if(looks)assert.equal(project.opts.ghost.layout,first.id)
      assert(!video||!using.has(video),'simultaneous trims shared a playhead')
      if(video)using.add(video)
      try{
        await Promise.resolve()
        if(first.id===failAt)throw Error('simulated encoder failure')
        if(first.id===retryAt&&!retried){retried=true;throw Error('simulate a single-session encoder')}
        if(batch){batch.update(1,1);return {title}}
        return await saveBlob({title},title+'.mp4')
      }finally{if(video)using.delete(video)}
    }
  }
  env.window=env
  vm.runInNewContext(source,env)
  const task=env.renderSnapshot(state)
  if(cancelAt)await assert.rejects(task,/Canceled/)
  else if(failAt!=null)await assert.rejects(task,/simulated encoder failure/)
  else {
    const count=await task
    if(realtime)assert.equal(count,1)
    else{
      const base=separate?list:[list[0]]
      const expected=(dual9?[' - Computer',' - Mobile']:['']).flatMap(suffix=>
        base.map(c=>c.title+suffix+'.mp4'))
      assert.deepEqual(saved,expected)
      assert.equal(count,saved.length)
    }
  }
  if(share){
    assert(!state.warning,state.warning)
    assert.deepEqual(remembered,list.map(c=>c.title))
  }
  assert.equal(live.size,0,'players retained after export')
  assert.equal(using.size,0)
  assert(canvases.every(c=>c.width===1&&c.height===1))
  if(separate&&!share&&!realtime&&files.size>1){
    assert(list.every(c=>!c.item.video),'snapshot retained a temporary player')
  }
  return {peak,opened,saved:saved.length,retried}
}
async function main(){
  const ids=Array.from({length:40},(_,i)=>i)
  const serial=await run(ids),parallel=await run(ids,{workers:2})
  assert.equal(serial.peak,1);assert.equal(parallel.peak,2)
  assert.equal(serial.opened,40);assert.equal(parallel.opened,40)
  assert.equal((await run([0,1,null,2],{profile:'classic'})).peak,1)
  assert.equal((await run([0,0,0])).opened,1,'repeated trims should reuse one player')
  assert.equal((await run([0,0,1,1],{workers:2})).peak,2)
  assert.equal((await run([0,1],{native:true})).peak,1)
  const retry=await run([0,1,2,3],{workers:2,retryAt:1})
  assert(retry.retried);assert.equal(retry.opened,5);assert.equal(retry.peak,2)
  const styled=await run([0,1,2],{looks:true,dual9:true,workers:2})
  assert.equal(styled.peak,1);assert.equal(styled.saved,6)
  assert.equal((await run([0,1,2],{cancelAt:2})).saved,1)
  assert.equal((await run([0,1,2],{failAt:1})).saved,1)
  assert.equal((await run([0,1,0],{separate:false,share:true})).opened,2)
  assert.equal((await run([0,1],{separate:false,realtime:true})).peak,2)
  console.log('PASS 40 distinct sources, peak live players',serial.peak,'serial and',parallel.peak,
    'parallel, ordered retry, mixed looks, dual output, cancellation, failure, shared and live paths')
}
main().catch(e=>{console.error(e);process.exitCode=1})
