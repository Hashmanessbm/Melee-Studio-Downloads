'use strict'
// Exercise the shipped import loop at the upper target size. The simulated
// local bridge acknowledges distinct IDs, without reading user data or
// pretending to benchmark .slp parsing or disk write speeds.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const core=fs.readFileSync(process.argv[2]||'app.html','utf8').split('<script id="arcade-core">')[1].split('</script>')[0]
const between=(a,b)=>core.slice(core.indexOf(a),core.indexOf(b))
const script=between('function syncPipeline101(','function chooseReplayRange(')+
 between('function openReplayLibrary(','function switchDemo(')
const noop=()=>{},count=120000,real=new Map(),reports=[],tuning={syncWorkers:4}
let writes=0,compacted=0,finished=0,total=0,maxProgress=0,clock=10000
const c={
  $:noop,real,lookup:real,editorLookup:real,startup:null,mode:'library',document:{querySelector:noop},
  processing:false,loadingCatalog:false,remember:true,demo:false,observed9:'0',catalogGeneration:'current',
  statusPreference:()=>'current',refresh:noop,showSyncedReplays:noop,toast:assert.fail,hasHashmane:()=>false,
  window:{compactReplay:()=>compacted++},worker:()=>({postMessage:noop,terminate:noop}),
  readFile:(_,f)=>({id:f.key,ended:true}),ClipShelf:{rememberAsset:noop},replayNotice:noop,
  Date:{now:()=>clock},setTimeout,chooseReplayRange:n=>n,
  finishSyncMarker:()=>finished++,
  StudioJobs:{has:()=>false,start:()=>({fail:assert.fail,done:s=>{total=parseInt(s,10)},update:(s,k)=>{
    if(Number.isFinite(k)){assert.ok(k>=maxProgress&&k<=1);maxProgress=k}
  }})},
  Desktop:{tuning,pending:(action,id,n)=>{
    if(action==='begin')assert.equal(n,count)
    if(action==='progress'){assert.equal(id,'ours');reports.push(n)}
    return {id:'ours'}
  },commitReplay:async(raw,f,key,generation)=>{
    assert.equal(generation,'current')
    assert.equal(raw.id,key)
    clock+=2
    return {before:String(writes),after:String(++writes),source:{key:'replay-'+key}}
  }}
}
const folder={
  list:()=>({files:Array.from({length:count},(_,i)=>({key:String(i),size:100,name:i+'.slp'}))}),
  read:f=>f,performance:()=>tuning,stop:noop
}
vm.runInNewContext(script,c)
;(async()=>{
 const ids=await c.importFiles([],null,folder)
 assert.equal(ids.length,count)
 assert.equal(real.size,count)
 assert.equal(writes,count)
 assert.equal(compacted,count)
 assert.equal(c.observed9,String(count))
 assert.ok([...real.values()].every(e=>!e.file&&e.remembered))
 assert.ok(maxProgress>.9999&&finished===1&&total===count)
 assert.ok(reports.length>1&&reports.length<100&&reports.every((n,i)=>!i||n>reports[i-1]))
 console.log('PASS 120,000 simulated folder imports, progress rate, releases and revision tracking')
})().catch(e=>{console.error(e);process.exitCode=1})
