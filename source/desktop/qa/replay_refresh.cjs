'use strict'
// Exercise the packaged timer, focus handler and import path with a delayed
// local bridge. Simulate each side winning the race to the replay library.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const core=fs.readFileSync(process.argv[2]||'app.html','utf8').split('<script id="arcade-core">')[1].split('</script>')[0]
const between=(a,b)=>core.slice(core.indexOf(a),core.indexOf(b))
const code=core.match(/^let manualRefresh=.*$/m)[0]+'\n'+
           between('function refreshCatalog(action)','function clearLocalCopies(')+
           between('function syncPipeline101(','function chooseReplayRange(')+
           between('let observed9=','const libraryViews=new Map()')+
           between('function openReplayLibrary(','function switchDemo(')+
           '\nobserved9="a";'
const noop=()=>{},tick=()=>new Promise(resolve=>setImmediate(resolve))
const file=id=>({id,name:id+'.slp',size:120})
function gate(){
 let resolve
 const wait=new Promise(r=>{resolve=r})
 return {wait,resolve}
}
function session(){
 const real=new Map(),notices=[],reads=[],meters=[]
 let active=false
 const c={
  now:0,polls:0,profiles:0,redraws:0,imports:0,catalog:'b',reads,notices,meters,
  real,lookup:real,editorLookup:real,mode:'library',document:{querySelector:noop},$:noop,
  startup:null,processing:false,restoring:false,loadingCatalog:false,remember:true,demo:false,
  catalogGeneration:'initial',catalogError:'',catalogSkipped:0,db:true,performance:{now:()=>c.now},
  Desktop:{tuning:{},refreshPerformance:()=>({}),commitReplay:async f=>({source:{key:'replay-'+f.id}})},
  ClipShelf:{rememberAsset:noop},
  StudioPrefs:{async poll(){
    c.polls++
    if(c.pollGate)await c.pollGate.wait
    if(c.offline)throw Error('Offline')
    return {catalog:c.catalog,syncing:c.syncing,pendingID:c.pendingID}
  }},
  catalogProgress(title){
    const meter={title,updates:[],ended:false,update:s=>meter.updates.push(s),end:()=>{meter.ended=true}}
    meters.push(meter)
    return meter
  },
  async restoreCatalog(since,meter){
    reads.push({since,meter})
    if(c.loadGate)await c.loadGate.wait
    if(c.interrupted)throw Error('Read interrupted')
    c.advance(c.catalog)
    c.catalogGeneration='initial'
    c.catalogError=''
    return 0
  },
  readProfiles:()=>{c.profiles++},refresh:noop,showSyncedReplays:()=>{c.redraws++},
  pendingSync:null,replayNotice:noop,statusPreference:()=>c.catalogGeneration,toast:s=>notices.push(s),
  StudioJobs:{has:()=>active,start:()=>{
    assert.ok(!active)
    c.imports++
    active=true
    return {update:noop,fail:assert.fail,done:()=>{active=false}}
  }},
  chooseReplayRange:()=>c.rangeGate.wait,worker:()=>({postMessage:noop,terminate:noop}),readFile:(_,f)=>f,storeEntry:noop,
  hasHashmane:()=>false,setTimeout,alertLog:[]
 }
 vm.runInNewContext(code+'\nfunction advance(rev){observed9=rev}',c)
 return c
}
;(async()=>{
 const c=session()
 c.loadGate=gate()
 const refresh=c.watchLibrary9()
 await tick()
 assert.ok(c.loadingCatalog)
 c.watchLibrary9(true)
 const files=[file('new')],report={links:[]}
 const imported=c.importFiles(files,report)
 files.length=0
 await tick()
 assert.equal(c.imports,0)
 assert.deepEqual(c.notices,[])
 c.loadGate.resolve()
 await refresh
 assert.deepEqual([...(await imported)],['new'])
 assert.equal(c.profiles,1)
 assert.equal(c.imports,1)
 assert.equal(c.reads[0].since,'a')
 assert.equal(c.reads[0].meter,c.meters[0])
 assert.ok(c.meters[0].updates.length&&c.meters[0].ended)
 await c.watchLibrary9()
 await Promise.all([c.watchLibrary9(true),c.watchLibrary9(true)])
 assert.equal(c.polls,3)
 assert.equal(c.profiles,2)
 assert.equal(c.reads.length,1)
 assert.equal(c.meters.length,1)

 // A previous status can arrive just after a local commit completed.
 const late=session()
 late.pollGate=gate()
 const pendingStatus=late.watchLibrary9()
 late.advance('newer')
 late.pollGate.resolve()
 await pendingStatus
 assert.equal(late.reads.length,0)
 assert.equal(late.redraws,0)

 const s=session()
 s.pollGate=gate()
 s.rangeGate=gate()
 const checking=s.watchLibrary9()
 const scan=s.importFiles([],null,{list:()=>({files:[file('scan')]}),read:f=>f,performance:()=>({})})
 await tick()
 assert.equal(s.imports,1)
 assert.ok(!s.processing)
 s.pollGate.resolve()
 await checking
 assert.equal(s.reads.length,0)
 s.rangeGate.resolve(1)
 assert.deepEqual([...(await scan)],['scan'])
 await s.watchLibrary9()
 assert.equal(s.reads.length,1)

 for(const action of [undefined,'repair']){
   const m=session()
   m.loadGate=gate()
   const task=m.refreshCatalog(action)
   const next=m.importFiles([file('waiting')])
   await tick()
   assert.equal(m.imports,1)
   assert.deepEqual(m.notices,[])
   m.loadGate.resolve()
   await task
   assert.deepEqual([...(await next)],['waiting'])
   assert.equal(m.imports,2)
 }
 // Do not queue anything across a clear, even with an unrelated poll in flight.
 const b=session()
 b.pollGate=gate()
 const pending=b.watchLibrary9()
 b.loadingCatalog=true
 const blocked=b.importFiles([file('blocked')])
 await tick()
 assert.match(b.notices[0],/Replay storage is changing/)
 b.pollGate.resolve()
 await pending
 assert.equal((await blocked).length,0)
 assert.equal(b.reads.length,0)

 const r=session()
 r.interrupted=true
 await r.watchLibrary9()
 assert.ok(r.meters[0].ended&&!r.loadingCatalog)
 assert.equal(r.redraws,0)
 await r.watchLibrary9(true)
 assert.equal(r.polls,1)
 r.now+=31000
 r.interrupted=false
 await r.watchLibrary9()
 assert.equal(r.redraws,1)
 // While another app imports a large collection, show its progress
 // and batch changes. The last refresh must not wait for the threshold.
 const other=session()
 let remoteEnded=0,updates=0
 other.StudioJobs.start=opts=>{
   assert.ok(opts.readOnly&&opts.transient)
   return {update:()=>updates++,done:()=>remoteEnded++}
 }
 other.pendingID='run'
 other.syncing={id:'run',count:120000,done:100}
 await other.watchLibrary9()
 other.syncing.done=500
 await other.watchLibrary9()
 assert.equal(other.reads.length,0)
 other.syncing.done=8500
 await other.watchLibrary9()
 assert.equal(other.reads.length,1)
 other.catalog='c'
 other.syncing=null
 other.pendingID=''
 await other.watchLibrary9()
 assert.equal(other.reads.length,2)
 assert.equal(remoteEnded,1)
 assert.equal(updates,3)
 assert.equal(r.catalogError,'')
 r.offline=true
 await r.watchLibrary9()
 assert.equal(r.catalogError,'Offline')
 r.now+=31000
 r.offline=false
 await r.watchLibrary9()
 assert.equal(r.catalogError,'')
 assert.equal(r.redraws,1)
 // Advance a day of 4.5 s library polls. Hidden windows should stay
 // quiet. A lost bridge, focus storm and recovery must not re-import,
 // refresh a stable snapshot or erase any entries.
 const idle=session()
 idle.catalog='a'
 const saved={raw:{id:'saved'},remembered:true}
 idle.real.set('saved',saved)
 for(let i=0;i<19200;i++){
   idle.now+=4500
   idle.document.hidden=i%4===0
   idle.offline=i>=5001&&i<5013
   const polls=idle.polls
   const p=idle.watchLibrary9()
   if(i%250===1)await Promise.all([p,idle.watchLibrary9(true),idle.watchLibrary9(true)])
   else await p
   if(idle.document.hidden)assert.equal(idle.polls,polls)
   else assert.ok(idle.polls<=polls+1)
 }
 assert.equal(idle.catalogError,'')
 assert.equal(idle.imports,0)
 assert.equal(idle.reads.length,0)
 assert.equal(idle.redraws,0)
 assert.equal(idle.meters.length,0)
 assert.strictEqual(idle.real.get('saved'),saved)
 assert.ok(idle.polls>14000)
 console.log('PASS simulated 24-hour session including hidden windows, focus and reconnect')
 console.log('PASS deferred picker import, overlapping folder scan, focus coalescing, manual refresh, clear guard, progress, retry and recovery')
})().catch(err=>{console.error(err);process.exitCode=1})
