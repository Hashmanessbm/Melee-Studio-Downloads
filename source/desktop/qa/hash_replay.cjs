'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const core=html.split('<script id="arcade-core">')[1].split('</script>')[0]
const noop=()=>{},real=new Map(),document=new EventTarget()
document.querySelector=()=>null
const notices=[],summaries=[]
const note={set textContent(s){if(s)notices.push(s)}}
const context={
  document,$:s=>s==='#hash-replay'?note:null,
  real,lookup:real,startup:null,processing:false,loadingCatalog:false,remember:true,demo:false,mode:'library',
  catalogGeneration:'initial',statusPreference:()=>'initial',worker:noop,replayNotice:noop,currentAwardData:()=>true,storeEntry:noop,
  observed9:'',ClipShelf:{rememberAsset:noop},refresh:noop,showSyncedReplays:noop,
  Desktop:{pending:noop,tuning:{},refreshPerformance:()=>({legacy:true}),
    commitReplay:async raw=>({source:{key:'replay-'+raw.id}})},
  StudioJobs:{has:()=>false,start:()=>({update:noop,done:s=>summaries.push(s),fail:assert.fail})},
  readFile:(_,f)=>f,clearTimeout:noop,setTimeout:(fn,ms)=>{if(!ms)fn()}
}
const normalize=core.match(/^const codeText=.*$/m)[0]
const imports=core.slice(core.indexOf('function hasHashmane('),core.indexOf('function switchDemo('))
const pipeline=core.slice(core.indexOf('function syncPipeline101('),core.indexOf('function chooseReplayRange('))
vm.runInNewContext(normalize+'\n'+pipeline+'\n'+imports,context)
const game=(id,p1='',p2='')=>({id,name:id+'.slp',players:[{code:p1,tag:'Hashmane'},{code:p2,tag:'HASH#410'}],ended:true})
const hit=game('a','HASH#410'),other=game('b','','hash＃410')
const scan=files=>context.importFiles([],null,{auto:true,list:()=>({files}),probe:()=>({}),
  read:f=>f,accept:noop,performance:()=>({})})
;(async()=>{
  await context.importFiles([game('similar','HASH#4100','HASH#41'),game('tags'),{...hit,id:'demo',demo:true}])
  assert.equal(notices.length,0)
  await context.importFiles([hit,hit,other])
  assert.deepEqual(notices,["hey that's me!! :D"])
  assert.match(summaries.at(-1),/2 added.*1 already loaded/)
  await scan([hit,other,{...hit,id:'unfinished',ended:false}])
  assert.equal(notices.length,1)
  document.hidden=true
  await scan([game('new','','hash#410')])
  assert.equal(notices.length,1)
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(notices.length,2)
  console.log('PASS new replay greetings, exact normalized codes on both ports, batch deduplication and background sync')
})().catch(error=>{console.error(error);process.exitCode=1})
