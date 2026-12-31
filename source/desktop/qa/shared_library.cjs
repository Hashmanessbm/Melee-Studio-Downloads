'use strict'
// Exercise the generated launcher bridge, the catalog loop and source switching
// together. No test profile on disk, no real replay bytes and no browser cache.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const bridge=script('desktop-bridge'),core=script('arcade-core')
function section(s,a,b){
 const i=s.indexOf(a),j=s.indexOf(b,i)
 assert.ok(i>=0&&j>i,a)
 return s.slice(i,j)
}
const startup=section(bridge,'const supplied=new URLSearchParams','const dlg=document.createElement')+
 section(bridge,'async function commitReplay(','function pending(')+
 section(bridge,'function pending(','\n }')+'\n }\n'+
 'window.Desktop={replays:replayRequest,shared:fromShared,hasShared,pending,commitReplay,sharedReplay,switchReplaySource,sendHealth};'
const catalog=section(core,'function catalogProgress(','let manualRefresh=')
const store=new Map(),calls=[],answers=[]
const sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
let reloads=0
function launch(dev=true,fresh=true,soak=false){
 const c={URLSearchParams,sessionStorage,real:new Map(),cache:new Map(),observed9:'',catalogGeneration:'',
   remember:true,restoring:true,catalogError:'',catalogSkipped:0,studioSharedSource:dev,studioSoak:soak,
   history:{replaceState(a,b,v){c.location.hash=v.slice(v.indexOf('#'))}},
   location:{hash:fresh?'#session=local':'#library',pathname:'/',reload:()=>reloads++},
   async fetch(path,opts){
     assert.equal(opts.method,'POST')
     assert.equal(opts.headers['X-Studio-Session'],'local')
     calls.push(path)
     return {ok:true,json:async()=>answers.shift(),blob:async()=>'data'}
   }}
 c.window=c
 vm.runInNewContext(startup+catalog,c)
 return c
}
const row=id=>({raw:{id,date:'2026',name:'test.slp',players:[{tag:'A'},{tag:'B'}]},source:{key:'replay-'+id}})
const page={total:2,version:'a',generation:'v',remember:true}
;(async()=>{
 const c=launch(),d=c.Desktop
 assert.equal(d.shared,true)
 assert.match(c.location.hash,/^#\w+$/)
 assert.equal(await d.pending(),null)
 for(const op of ['put','clear','remember?on=false','list?page=1&recover=1'])
   await assert.rejects(d.replays(op),/read-only/)
 await assert.rejects(d.commitReplay({},{}),/read-only/)
 assert.deepEqual(calls,[])
 answers.push({...page,next:'more',entries:[row('a')]},{...page,entries:[row('b')]})
 await c.restoreCatalog()
 assert.equal(c.real.size,2)
 assert.deepEqual(calls,['/api/shared/list?page=1','/api/shared/list?page=1&next=more'])
 assert.ok([...c.real.values()].every(r=>r.source.shared&&!r.file))
 assert.throws(()=>d.sharedReplay({key:'replay-a'}),/shared replay library/)
 assert.equal(await d.sharedReplay(c.real.get('a').source),'data')
 assert.equal(calls.pop(),'/api/shared/asset?key=replay-a')
 await d.replays('status?generation=1')
 assert.equal(calls.pop(),'/api/shared/status')
 answers.push({...page,entries:[row('c')]})
 await assert.rejects(c.restoreCatalog(),/Incomplete replay list/)
 assert.deepEqual([...c.real.keys()],['a','b'])
 d.switchReplaySource()
 assert.equal(reloads,1)
 const local=launch(true,false).Desktop
 assert.equal(local.shared,false)
 await local.replays('list?page=1')
 assert.equal(calls.pop(),'/api/replays/list?page=1')
 assert.throws(()=>local.sharedReplay(c.real.get('a').source),/shared replay library/)
 local.switchReplaySource()
 assert.equal(launch(true,false).Desktop.shared,true)
 d.switchReplaySource()
 assert.equal(launch().Desktop.shared,true)
 assert.equal(launch(false).Desktop.shared,false)
 assert.equal(launch(true,true,true).location.hash,'#library')
 assert.equal(d.sendHealth({}),undefined)
 console.log('PASS shared catalog paging, read isolation, lazy access and per-window switching')
})().catch(e=>{console.error(e);process.exitCode=1})
