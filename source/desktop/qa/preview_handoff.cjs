'use strict'
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const page=fs.readFileSync(process.argv[2]||'app.html','utf8')
const source=page.split('<script id="desktop-bridge">')[1].split('</script>')[0]
const start=source.indexOf(' async function playbackInput('),end=source.indexOf(' async function run(input,play,mode,placeholder)',start)
assert.ok(start>0&&end>start)
const key='replay-'+'a'.repeat(64),file={name:'private.slp'}
let current={shared:true,key},loads=0
const requests=[]
const api={getReplayFile:()=>current,replayFile:async()=>{loads++;return file}}
const fetch=async(url,opts)=>{
 requests.push({url,opts})
 const same=opts.headers['X-Studio-Frame']==='one'
 return {status:same?204:200,headers:new Map([['Content-Type','image/jpeg'],['X-Studio-Frame','one']]),blob:async()=>({size:500})}
}
async function test(){
 const ctx={api,fetch,secret:'test',fromShared:true}
 vm.runInNewContext(source.slice(start,end)+';this.next=nextPoll',ctx)
 const shared=await ctx.playbackInput('id')
 assert.equal(shared.suffix,'&sharedKey='+key)
 assert.equal(shared.file,undefined)
 assert.equal(loads,0)
 current={shared:true,key:'../invalid'}
 await assert.rejects(ctx.playbackInput('id'),/Refresh/)
 current=file
 assert.equal((await ctx.playbackInput('local')).file,file)
 assert.equal(loads,1)
 const first=new AbortController(),second=new AbortController()
 const job=ctx.previewPictures('a+b')
 assert.equal((await job.frame(first.signal)).size,500)
 assert.equal(await job.frame(first.signal),null)
 assert.equal((await job.frame(second.signal)).size,500)
 first.abort()
 assert.equal(await job.frame(first.signal),null)
 assert.equal(requests.length,3)
 assert.ok(requests.every(r=>r.opts.headers['X-Studio-Session']==='test'&&r.opts.method==='POST'&&r.opts.cache==='no-store'&&r.url==='/api/preview-frame?id=a%2Bb'))
 assert.deepEqual([0,1,2,3,4,5,100].map(ctx.next),[45,90,160,250,350,500,500])
 console.log('PASS shared job handoff and live picture reader lifecycle')
}
test().catch(e=>{console.error(e);process.exitCode=1})
const glStart=source.indexOf(' function canChooseGL('),glEnd=source.indexOf(' function performanceOptions101(',glStart)
assert.ok(glStart>0&&glEnd>glStart)
const gl={}
vm.runInNewContext(source.slice(glStart,glEnd),gl)
assert.equal(gl.canChooseGL({profile:'balanced',height:1080}),true)
assert.equal(gl.canChooseGL({profile:'quick',height:528}),true)
for(const p of [{profile:'classic',height:1080},{profile:'custom',height:1080},{profile:'quick',height:720},{profile:'balanced',height:1080,legacy:true}])assert.equal(gl.canChooseGL(p),false)
assert.ok(source.includes('let matchOpenGL=false;'))
assert.ok(source.includes('matchOpenGL&&canChooseGL(tuning)'))
