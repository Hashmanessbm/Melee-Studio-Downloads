'use strict'
// Run the packaged import loop against a controllable local bridge.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const core=html.split('<script id="arcade-core">')[1].split('</script>')[0]
const between=(a,b)=>core.slice(core.indexOf(a),core.indexOf(b))
const importer=between('async function statusPreference(','async function migrateBrowser(')+
  between('function syncPipeline101(','function chooseReplayRange(')+
  between('function openReplayLibrary(','function switchDemo(')
const noop=()=>{},file=(id,size=100)=>({id,name:id+'.slp',size,ended:true})
const entry=f=>({raw:f,size:f.size,source:{key:'replay-'+f.id},remembered:true})
async function run(files,opts={}){
  const real=new Map((opts.saved||[]).map(f=>[f.id,entry(f)]))
  const calls=[],probes=[],reads=[],acks=[],known=[],shared=[],classic=[],errors=[],report={links:[]}
  const tuning={syncWorkers:opts.workers||2,legacy:!!opts.classic}
  let cancel,busy=0,peak=0,revision=0,stopped=false,done=false
  const c={
    document:{querySelector:noop},$:noop,real,lookup:real,editorLookup:real,startup:null,mode:'library',AbortController,
    catalogGeneration:opts.cleared?'previous':'generation-A',
    restoreCatalog:()=>{real.clear();c.catalogGeneration='generation-A'},
    processing:false,loadingCatalog:false,remember:true,demo:false,observed9:'0',pendingSync:null,retryMarker:null,
    currentAwardData:()=>true,hasHashmane:()=>false,refresh:noop,replayNotice:noop,showSyncedReplays:noop,toast:noop,
    worker:()=>({postMessage:msg=>{if(Array.isArray(msg))known.push([...msg]);else shared.push(msg)},terminate:noop}),
    readFile:(_,f)=>f,storeEntry:(e,generation)=>{assert.equal(generation,'generation-A');classic.push(e.raw.id)},ClipShelf:{rememberAsset:noop},
    chooseReplayRange:n=>n,finishSyncMarker:noop,refreshWatch101:noop,setTimeout,
    performance:opts.clock, scheduler:opts.yieldToUI&&{yield:()=>opts.yieldToUI(cancel)},
    StudioJobs:{has:()=>false,start:task=>{
      cancel=task.cancel
      return {update:noop,cancelled:noop,done:()=>{done=true},fail:s=>errors.push(s)}
    }},
    Desktop:{tuning,refreshPerformance:()=>tuning,pending:()=>({id:'marker'}),
      verifyReplays:async batch=>{
        probes.push(...batch.map(x=>x.id))
        return batch.filter(x=>opts.damaged?.includes(x.id)).map(x=>x.id)
      },
      replays:route=>({remember:!opts.off,generation:route==='status?generation=1'?'generation-A':null}),
      async commitReplay(raw,f,key,generation){
        calls.push([raw.id,key,generation]);peak=Math.max(++busy,peak)
        if(calls.length===opts.cancelAt)cancel()
        // Return the second commit before the first to test revision tracking.
        if(calls.length%2)await new Promise(resolve=>setTimeout(resolve,1))
        busy--
        if(opts.fail===raw.id)throw Error('disk full')
        if(opts.clear)throw Object.assign(Error('cleared'),{status:409})
        return {source:entry(f).source,before:String(revision),after:String(++revision)}
      }}
  }
  const folder=opts.picker?null:{
    auto:!!opts.auto,list:()=>({files:files.map((f,i)=>({...f,key:String(i)}))}),performance:()=>tuning,
    probe:batch=>{probes.push(...batch.map(f=>f.key));return opts.hits||{}},
    read:meta=>{reads.push(meta.key);return files[+meta.key]},accept:meta=>acks.push(meta.key),stop:()=>{stopped=true}
  }
  vm.runInNewContext(importer,c)
  await c.importFiles(files,report,folder)
  assert.equal(busy,0)
  assert.equal(c.observed9,String(revision))
  assert.ok(calls.every(x=>x[2]==='generation-A'))
  return {real,calls,probes,reads,acks,known,shared,classic,errors,report,peak,stopped,done,pending:c.pendingSync,retry:c.retryMarker}
}
;(async()=>{
  const a=file('a'),b=file('b',200),c=file('c',300),d=file('d')
  // A saved digest hit, an absent on-disk copy repeated twice, a new size,
  // and a new replay with the same size as a remembered one.
  // A fast duplicate sweep should not incur a timer per 20 files. A long
  // sweep must still yield and stop before accepting the next batch.
  const copies=Array(600).fill({...a,signatureVersion:1})
  const hits=Object.fromEntries(copies.map((_,i)=>[i,'a']))
  let elapsed=0,yields=0
  const fast=await run(copies,{saved:[copies[0]],hits,workers:2,
    clock:{now:()=>elapsed},yieldToUI:()=>{yields++}})
  assert.equal(fast.report.duplicates,copies.length)
  assert.equal(fast.reads.length,0)
  assert.equal(yields,0)
  const halt=await run(copies,{saved:[copies[0]],hits,workers:2,
    clock:{now:()=>elapsed+=13},yieldToUI:stop=>{yields++;stop()}})
  assert.equal(yields,1)
  assert.equal(halt.report.stopped,true)
  assert.ok(halt.report.duplicates>0&&halt.report.duplicates<copies.length)
  assert.equal(halt.calls.length,0)
  const mixed=await run([a,b,b,c,d],{saved:[a,b],hits:{0:'a'},workers:4,auto:true})
  assert.deepEqual(mixed.probes,['0','1','2','4'])
  assert.deepEqual(mixed.reads,['1','2','3','4'])
  assert.deepEqual(mixed.calls.map(x=>x[0]),['b','c','d'])
  assert.deepEqual(mixed.acks.sort(),['0','1','2','3','4'])
  assert.ok(mixed.done&&mixed.real.get('b').remembered)
  assert.equal(mixed.real.get('b').file,null)
  const direct=await run([a,c,c,d],{picker:true,saved:[a,b]})
  assert.deepEqual(direct.known,[['a'],['a']])
  assert.deepEqual(direct.shared,['c','c','d','d'])
  assert.deepEqual(direct.calls.map(x=>x.slice(0,2)),[['c',null],['d',null]])
  assert.ok(!direct.real.get('a').file)
  const repaired=await run([a,b,c],{picker:true,saved:[a,b],damaged:['b']})
  assert.deepEqual(repaired.probes,['a','b'])
  assert.deepEqual(repaired.calls.map(x=>x[0]),['b','c'])
  assert.equal(repaired.report.duplicates,1)
  assert.equal(repaired.report.added,1)
  assert.equal(repaired.report.repaired,1)
  const legacy=await run([a],{classic:true,picker:true,saved:[a],damaged:['a']})
  assert.deepEqual(legacy.classic,['a'])
  assert.equal(legacy.report.repaired,1)
  const denied=await run([a],{picker:true,saved:[a],damaged:['a'],fail:'a'})
  assert.equal(denied.report.repaired,0)
  assert.equal(denied.report.duplicates,0)
  assert.equal(denied.report.saveFail,true)
  const failed=await run([a,b],{fail:'a'})
  assert.equal(failed.real.get('a').file,a)
  assert.equal(failed.real.get('a').saveError,'disk full')
  assert.equal(failed.real.get('b').file,null)
  assert.equal(failed.retry.id,'marker')
  const cleared=await run([a,b,c,d],{clear:true,workers:4})
  assert.deepEqual(cleared.errors,['cleared'])
  assert.ok(cleared.stopped&&!cleared.retry&&!cleared.pending)
  assert.ok([...cleared.real.values()].every(e=>!e.saveError&&!e.remembered))
  const idle=await run([a,b],{picker:true,saved:[a],cleared:true})
  assert.deepEqual(idle.known,[])
  assert.deepEqual(idle.calls.map(x=>x[0]),['a','b'])
  const canceled=await run([a,b,c,d],{cancelAt:2,workers:4})
  assert.ok(canceled.report.stopped&&canceled.stopped)
  assert.equal(canceled.calls.length,2)
  assert.equal(canceled.peak,2)
  assert.equal((await run([a,b,c],{workers:1})).peak,1)
  assert.equal((await run([a,b,c],{off:true})).calls.length,0)
  assert.deepEqual((await run([a,b,c],{classic:true})).classic,['a','b','c'])
  console.log('PASS replay sync filtering, stale copy repair, deduplication, generation guard, retry, cancel, opt-out and Classic')
})().catch(e=>{console.error(e);process.exitCode=1})
