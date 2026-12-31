'use strict'
// Run the actual desktop restore loop with deterministic paginated replies.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const core=fs.readFileSync(process.argv[2]||'app.html','utf8').split('<script id="arcade-core">')[1].split('</script>')[0]
const source=core.slice(core.indexOf('function catalogProgress('),core.indexOf('let manualRefresh='))
const routes=[],jobs=[],timers=new Set(),responses=[],real=new Map(),cache=new Map()
const c={
  real,cache,catalogGeneration:'initial',catalogError:'',catalogSkipped:0,observed9:'a',remember:true,
  Desktop:{async replays(route){routes.push(route);return responses.shift()}},
  StudioJobs:{start(opts){
    const task={opts,updates:[],update:(s,v)=>task.updates.push([s,v]),done:()=>task.closed=true}
    jobs.push(task)
    return task
  }},
  setTimeout(fn){timers.add(fn);return fn},clearTimeout(fn){timers.delete(fn)},
  resetRecovery(){c.reset=true}
}
vm.runInNewContext(source,c)
const row=id=>({raw:{id,date:'2025',name:id+'.slp',players:[{tag:'a'},{tag:'b'}]},source:{key:'replay-'+id}})
const page=opts=>({generation:'initial',remember:true,entries:[],version:'a',total:0,...opts})
;(async()=>{
  real.set('old',{...row('old'),remembered:true})
  const quick=c.catalogProgress('Updating replay library')
  responses.push(page({delta:true}))
  assert.equal(await c.restoreCatalog('a',quick),null)
  quick.end()
  assert.equal(timers.size,0)
  assert.equal(jobs.length,0)
  assert.equal(routes.pop(),'list?page=1&since=a')
  const meter=c.catalogProgress('Opening replay library')
  const first=page({entries:[row('new')],version:'b',total:4,skipped:1,next:'more'})
  responses.push(first,page({entries:[row('last')],version:'b',total:4}))
  const pending=c.restoreCatalog('',meter)
  for(const fire of timers)fire()
  await assert.rejects(pending,/Incomplete replay list/)
  assert.deepEqual([...real.keys()],['old'])
  assert.equal(c.observed9,'a')
  assert.equal(jobs[0].updates.at(-1)[1],.5)
  meter.end()
  assert.ok(jobs[0].closed&&jobs[0].opts.transient&&jobs[0].opts.readOnly)
  responses.push(first,page({version:'b',total:4,entries:[row('next'),row('last')]}))
  const phases=[]
  await c.restoreCatalog('',{update:(s,v)=>phases.push(v)})
  assert.deepEqual(phases,[null,.5,1])
  assert.equal(c.observed9,'b')
  assert.equal(c.catalogSkipped,1)
  assert.deepEqual([...real.keys()],['new','next','last'])
  // A concurrent clear must override even a seemingly empty delta.
  const after=page({version:'c',generation:'cleared'})
  responses.push({...after,delta:true},after)
  await c.restoreCatalog('b')
  assert.deepEqual(routes.slice(-2),['list?page=1&since=b','list?page=1'])
  assert.ok(c.reset)
  assert.equal(real.size,0)
  assert.equal(c.catalogGeneration,'cleared')
  // During a multi-page startup, expose progress even before the Activity
  // shelf appears. Only publish the complete catalog to the library page.
  const messages=[],published=[],badges=[]
  const label={set textContent(value){messages.push(value)}}
  const badge={textContent:'',set title(value){badges.push([this.textContent,value])}}
  const noop=()=>{}
  c.Desktop.pending=async()=>null
  Object.assign(c,{$:selector=>selector==='[data-library-opening]'?label:selector==='#navCount'?badge:null,
    readProfiles:noop,StudioPrefs:{poll:async()=>{}},localStorage:{getItem:()=>'yes'},
    restoring:true,mode:'library',demo:false,processing:false,pendingSync:null,
    statusPreference:async()=>{},replayNotice:noop,refresh:()=>{badge.textContent=String(real.size)},
    render:()=>published.push(real.size),window:{addEventListener:noop},
    watchLibrary9:noop,setInterval:noop})
  const begin=core.indexOf("let openingDetail="),end=core.indexOf('function refreshCatalog(',begin)
  assert.ok(begin>0&&end>begin&&core.includes('data-library-opening'))
  vm.runInContext(core.slice(begin,end),c)
  responses.push({...after,total:2,entries:[row('x')],next:'next'},
                 {...after,total:2,entries:[row('y')]})
  await c.setup()
  assert.equal(c.catalogError,'')
  assert.ok(messages.includes('1 / 2 saved entries')&&messages.includes('2 / 2 saved entries'))
  assert.match(messages.at(-1),/^Organizing matches by player/)
  assert.deepEqual(badges.map(b=>b[0]),['…','50%','99%','99%'])
  assert.match(badges.at(-1)[1],/Organizing matches by player/)
  assert.equal(badge.textContent,'2')
  assert.equal(c.restoring,false)
  assert.equal(vm.runInContext('openingDetail',c),'')
  assert.deepEqual(published,[2])
  assert.equal(timers.size,0)
  // A demo has its own nav count. Leaving the demo between page requests
  // must paint the latest progress immediately, even with Activity folded.
  const opening=core.match(/function library\(root\)\{\s*if\(restoring&&!demo\)\{[\s\S]*?return;\s*\}/)
  assert.ok(opening)
  const drawOpening=vm.runInContext('('+opening[0]+'})',c)
  c.ic=()=>'';c.esc=s=>s
  c.restoring=true;c.Desktop.shared=true
  const timer=c.setTimeout
  c.setTimeout=(fn,ms)=>ms===200?timer(fn,ms):queueMicrotask(fn)
  let retry=false
  c.Desktop.replays=async route=>{
    if(route==='list?page=1'){
      c.demo=true;badge.textContent='35'
      return {...after,total:200,entries:[row('demo-start')],next:'resume'}
    }
    assert.equal(route,'list?page=1&next=resume')
    assert.deepEqual([...real.keys()],['x','y'])
    if(!retry){
      retry=true
      assert.equal(badge.textContent,'35')
      c.demo=false;badge.textContent='…'
      const root={}
      drawOpening(root)
      assert.match(root.innerHTML,/reads replays in place/)
      assert.doesNotMatch(root.innerHTML,/adding the same files/)
      assert.equal(badge.textContent,'<1%')
      throw Error('interrupted')
    }
    assert.equal(badge.textContent,'…')
    assert.match(badges.at(-1)[1],/Retrying/)
    return {...after,total:200,entries:[row('demo-end')],skipped:198}
  }
  await c.setup()
  assert.equal(c.catalogError,'')
  assert.deepEqual([...real.keys()],['demo-start','demo-end'])
  assert.equal(badge.textContent,'2')
  assert.equal(timers.size,0)
  c.Desktop.shared=false
  // Dropped network replies, including the final one, may be retried only
  // at the same cursor. Keep the previous view until every page is valid.
  const sleeps=[]
  c.setTimeout=(fn,ms)=>{sleeps.push(ms);queueMicrotask(fn)}
  c.Desktop.replays=async route=>{
    routes.push(route)
    const next=responses.shift()
    if(next instanceof Error)throw next
    return next
  }
  const lost=()=>Object.assign(Error('Refresh the replay library. The saved collection changed while it was loading.'),{status:400})
  const firstHalf={...after,total:2,entries:[row('p')],next:'end'}
  responses.push(new SyntaxError('Truncated JSON'),{...after,total:1,entries:[row('first')]})
  await c.restoreCatalog()
  assert.deepEqual(routes.slice(-2),['list?page=1','list?page=1'])
  assert.deepEqual(sleeps.splice(0),[150])
  assert.deepEqual([...real.keys()],['first'])
  for(const invalid of [{entries:[],total:0},{...after,remember:undefined},{...after,generation:''},
     {...after,delta:true},{...firstHalf,remember:false}]){
    responses.push(invalid)
    await assert.rejects(c.restoreCatalog(),/Incomplete replay list/)
    assert.deepEqual([...real.keys()],['first'])
    assert.equal(c.remember,true)
  }
  responses.push(firstHalf,lost(),{...after,total:1,entries:[row('new')]})
  await c.restoreCatalog()
  assert.deepEqual([...real.keys()],['new'])
  assert.deepEqual(routes.slice(-3),['list?page=1','list?page=1&next=end','list?page=1'])
  responses.push(firstHalf,lost(),firstHalf,lost())
  await assert.rejects(c.restoreCatalog(),/library changed/)
  responses.push(firstHalf,{...after,total:2,entries:[row('p')]})
  await assert.rejects(c.restoreCatalog(),/Duplicate replay/)
  responses.push(firstHalf,Error('offline'),Error('offline'),Error('offline'))
  await assert.rejects(c.restoreCatalog(),/offline/)
  assert.deepEqual(sleeps.splice(0),[150,600])
  assert.deepEqual([...real.keys()],['new'])
  for(let i=0;i<4;i++)responses.push(Error('offline'),
    {...after,total:5,entries:[row('part'+i)],next:String(i+1)})
  responses.push(Error('offline'))
  await assert.rejects(c.restoreCatalog(),/offline/)
  assert.deepEqual(sleeps.splice(0),[150,150,150,150])
  assert.deepEqual([...real.keys()],['new'])
  responses.push(Object.assign(Error('Access denied'),{status:403}))
  await assert.rejects(c.restoreCatalog(),/Access denied/)
  assert.equal(sleeps.length,0)
  // Exercise the actual read-ahead loop at a large library count using
  // generated metadata only. Two interrupted responses must not restart it.
  const total=54192, retries=new Set([128,Math.floor((total-1)/128)*128])
  let reads=0,compacted=0
  c.window.compactReplay=()=>compacted++
  c.Desktop.replays=async route=>{
    assert.equal(real.size,1,'published an unverified prefix')
    reads++
    const offset=Number(new URLSearchParams(route.split('?')[1]).get('next'))
    if(retries.delete(offset))throw Object.assign(Error('interrupted'),{status:503})
    const end=Math.min(offset+128,total)
    return {...after,total,entries:Array.from({length:end-offset},(_,i)=>row('m'+(i+offset))),
      next:end<total?String(end):undefined}
  }
  await c.restoreCatalog()
  assert.equal(reads,Math.ceil(total/128)+2)
  assert.equal(real.size,total)
  assert.equal(compacted,total)
  assert.ok(real.get('m0').remembered&&real.get('m54191').remembered)
  assert.deepEqual(sleeps,[150,150])
  console.log('PASS library restore, 54,192 generated rows, bounded retries, duplicate and partial pages, concurrent clear')
})().catch(e=>{console.error(e);process.exitCode=1})
