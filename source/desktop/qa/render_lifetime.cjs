'use strict'
// Exercise the production job coordinator with a delayed local renderer.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const start=html.indexOf(' const pendingMatches='),end=html.indexOf(' function renderMatch(',start)
assert(start>=0&&end>start)
const noop=()=>{},events={},timers=[],renders=[],history=[],opens=[]
const env={AbortController,DOMException,location:{hash:'#ghost'},tuning:{profile:'balanced',height:1080},
  window:{addEventListener(name,fn){events[name]=fn}},
  setTimeout(fn,ms){assert.equal(ms,120000);timers.push(fn)},
  api:{editorGame:()=>true,go:(mode,focus)=>opens.push(focus),selectEditorPlayer:noop},
  StudioJobs:{start({open}){history.push(open);return {done:noop,fail:noop,update:noop,cancelled:noop}}},
  renderMatch(){return new Promise((resolve,reject)=>renders.push({resolve,reject}))}}
vm.runInNewContext(html.slice(start,end)+';this.pending=pendingMatches;this.paused=pausedMatch;',env)
async function check(){
  const sampleStart=html.indexOf('const current=gi?.item||chosen(),g=gameOf(current);')
  const sampleEnd=html.indexOf('const point=timeline',sampleStart)
  assert(sampleStart>=0&&sampleEnd>sampleStart)
  const sample={window:{Themes:{}},gi:{item:{},state:{frame:30}},gameOf:()=>({id:'sample'}),opts:()=>({}),
    api:{info:()=>({frame:30,input:{x:1},barrelAt:()=>['A'],eventIndex9:()=>assert.fail('read full event index')})}}
  vm.runInNewContext(html.slice(sampleStart,sampleEnd),sample)
  const last=sample.window.Themes.lastInput9
  assert.equal(last.frame,30);assert.equal(last.input.x,1);assert.deepEqual(last.barrelAt(),['A'])
  assert.equal(last.eventIndex9,undefined,'theme sample retained a full replay reader')
  const game={id:'test'},run=(cut=null)=>env.prepareGame(game,new AbortController().signal,noop,cut)
  const first=run(),second=run()
  assert.equal(renders.length,1)
  const old=[...env.pending.values()][0]
  events['studio-settings']()
  const next=run()
  assert.equal(renders.length,2,'a new ISO or playback configuration joined an old capture')
  renders[1].resolve({frames:120})
  const current=await next
  renders[0].resolve({frames:119})
  assert.equal((await first).frames,119)
  assert.strictEqual(await first,await second)
  assert.strictEqual(await run(),current,'late completion replaced the new ready match')
  assert.equal(env.pending.size,0)
  assert.equal(old.promise,null,'completed jobs must release their media promise')
  assert.equal(old.watchers.size,0)
  const cut={first:5,last:125,startFrame:8,port:2}
  const oldCut=run(cut)
  events.performance101()
  const medium=run(cut)
  env.tuning.height=720
  const fresh=run(cut)
  assert.equal(renders.length,5,'pending cuts shared incompatible recipes')
  renders[2].reject(Error('old render'))
  await assert.rejects(oldCut,/old render/)
  assert.equal(env.paused(game.id,cut),undefined,'an old failure paused current work')
  renders[3].resolve({frames:100});await medium
  const peer=run(cut)
  assert.equal(renders.length,5,'old completion removed a live request')
  renders[4].resolve({frames:110})
  assert.strictEqual(await fresh,await peer)
  assert.strictEqual(await fresh,await run(cut))
  for(const open of history)open()
  assert.equal(opens.length,5);assert(opens.every(f=>f.id===game.id))
  assert.equal(opens.at(-1).frame,8)
  assert.equal(timers.length,2,'stale completions created cache entries')
  while(timers.length)timers.shift()()
  const expired=run(cut)
  assert.equal(renders.length,6)
  renders[5].resolve({frames:111})
  assert.equal((await expired).frames,111)
  console.log('PASS render expiry, subscriber handoff, late results and settings changes')
}
check().catch(err=>{console.error(err);process.exitCode=1})
