'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
process.env.TZ='America/Chicago'
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const core=html.split('<script id="arcade-core">')[1].split('</script>')[0]
function segment(a,b){const i=core.indexOf(a),j=core.indexOf(b,i+1);assert.ok(i!=-1&&j>i,a);return core.slice(i,j)}
const nothing=()=>{},c=vm.createContext({api:{},player:'',codeText:s=>s.toUpperCase(),document:{querySelector:nothing,addEventListener:nothing},cache:new Map(),pool:new Map(),window:{Editor:{usesReplay:id=>id===0}},Desktop:{},toast:nothing,$:nothing,loadingCatalog:false})
vm.runInContext(segment('const nativeListLimit=', 'function editAccounts(')+segment('function retainPreview(', 'function replayFile(')+segment('const intake=', 'function chooseReplayRange(')+';globalThis.queue=intake;',c)
const match={name:'Game.slp',date:'2026-01-01T03:00:00.000Z',stage:'Battlefield',me:{tag:'User'},opp:{tag:'Rival',code:'FOX#10'}}
for(const key of ['12/31/2025','2025-12-31','2026-01-01'])assert.equal(c.libraryMatches([match],key,'','new')[0],match)
assert.match(c.replayOption(match,'editor'),/2025-12-31 21:00/)
const other={...match,opp:{tag:'Rival',code:'FOX#11'}}
const renamed={...match,opp:{tag:'Alt',code:'fox#10'}}
const menu=c.api.opponentMenu([match,other,renamed],'Rival')
const keys=menu.choices.map(([id])=>id)
for(const k of ['code:FOX#10','code:FOX#11','Rival'])assert.equal(keys.filter(id=>k===id).length,1)
const files=[{name:'a.slp',size:20},{name:'b.slp',size:100},{name:'c.slp',size:3}]
const estimate=c.intakeEstimate(files,2,new Set(['a.slp\n20']))
assert.equal(estimate.extra,100+16384)
assert.equal(estimate.duplicates,1)
for(let i=0;i<250;i++){c.pool.set(i,{size:4194304});c.retainPreview(i,{})}
assert.equal(c.cache.size,12)
assert.ok(c.cache.has(0)&&c.cache.has(249)&&!c.cache.has(9))
const events=[]
let ready
c.processBatch=async item=>{
  events.push(item.number)
  if(item.number===1)await new Promise(r=>ready=r)
  return [item.number]
}
;(async()=>{
 const first=c.importFiles(files),second=c.importFiles(files),third=c.importFiles(files)
 assert.equal(c.queue.waiting.length,2)
 c.queue.paused=true
 c.dropBatch(c.queue.waiting[0],'cancel')
 ready()
 assert.equal((await first)[0],1);assert.equal((await second).length,0)
 assert.deepEqual(events,[1])
 c.queue.paused=false;await c.pumpBatches()
 assert.equal((await third)[0],3)
 assert.deepEqual(events,[1,3])
 console.log('PASS local & UTC dates, aliases and duplicate tags, estimates, bounded preview cache, ordered imports and cancellation')
})().catch(e=>{console.error(e);process.exitCode=1})
