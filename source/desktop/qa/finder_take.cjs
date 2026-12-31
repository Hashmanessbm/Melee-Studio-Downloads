// Check the actual editor and background job functions in the built UI.
'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
const src=fs.readFileSync(process.argv[2]||'app.html','utf8')
function section(a,b){
 const i=src.indexOf(a),j=src.indexOf(b,i)
 assert.ok(i>=0&&j>i,a)
 return src.slice(i,j)
}
const game={id:'test',name:'Replay',me:{port:2},duration:30}
const calls=[],jobs=[],opens=[]
const env={
 clamp:(v,l,h)=>Math.max(l,Math.min(v,h)),giTotal:x=>Math.round(x.duration*60),
 window:{addEventListener(){}},location:{hash:'#ghost'},AbortController,DOMException,performance,
 setTimeout(){},fromShared:false,running:false,tuning:{height:1080},refreshPerformance(){},
 updateStatus:x=>x,timing:()=>'',recordMatch(){},lastMatch:'full',jobVideo:(_,j)=>j,
 api:{games:[game],editorGame:()=>game,selectEditorPlayer(){},go:(mode,focus)=>opens.push(focus),replayFile:()=>({})},
 StudioJobs:{start:params=>{jobs.push(params);return {update(){},done(){},fail(){}}}},
 request:async path=>{
   if(path==='config')return {ready:true}
   if(path.startsWith('start?')){
     const q=new URLSearchParams(path.split('?')[1]);calls.push(q);return {job:calls.length}
   }
   assert.match(path,/^job\?id=/)
   const q=calls.at(-1)
   return {state:'done',frames:Number(q.get('end'))-Number(q.get('start'))+1,hasAudio:false}
 }
}
vm.createContext(env)
vm.runInContext(section('  function giReplayRange(', '  function giState(').split('  let giStore')[0].split('  const giStore')[0].split('  const giTotal')[0]+
 section(' async function playbackInput(', ' async function run(input,play,mode,placeholder)')+
 section(' function canChooseGL(', ' function performanceOptions101(')+
 section(' const pendingMatches=', ' // Keep the request open only during active work.'),env)
const {giFinderCut,giInstallCut,giReplayRange,prepareGame,openMatch}=env
assert.equal(giFinderCut({from:1,to:3},game),null)
let short
for(const [start,end] of [[-123,-100],[-26,15],[615,810],[1400,1661],[1675,1676],[5,5]]){
 const item={finderKey:start+':'+end,from:(start+123)/60,to:(end+124)/60,offset:0,duration:30,mark:(start+123)/60}
 const state={frame:start+123}
 const cut=giFinderCut(item,game)
 assert.deepEqual([cut.first,cut.last],[Math.max(-123,start-120),Math.min(1676,end+120)])
 giInstallCut(item,state,cut,cut.last-cut.first+1)
 assert.equal(item.dolphinSegment,true)
 assert.equal(state.frame,start-cut.first)
 assert.equal(Math.round(item.from*60),start-cut.first)
 assert.equal(Math.round(item.to*60),end-cut.first+1)
 const r=giReplayRange(item,game)
 assert.deepEqual([r.startFrame,r.endFrame],[start,end])
 if(start===615)short=cut
}
;(async()=>{
 const run=cut=>prepareGame(game,new AbortController().signal,()=>{},cut)
 const [a,b,c]=await Promise.all([run(short),run(short),run()])
 assert.strictEqual(a,b)
 assert.deepEqual([a.frames,c.frames,calls.length],[436,1800,2])
 assert.deepEqual(calls.map(q=>['mode','start','end','last','height'].map(k=>q.get(k))),[
   ['capture','495','930','1676','1080'],['preview','-123','1676',null,'1080']])
 assert.strictEqual(await run(),c)
 assert.strictEqual(await run(short),a)
 assert.equal(calls.length,2)
 jobs[0].open()
 assert.equal(opens[0].finderClip,true)
 assert.equal(opens[0].range.startFrame,615)
 openMatch({...short,battleView:'dots'},true)
 assert.equal(opens[1].finderClip,true)
 openMatch({...short,battleView:'dolphin'})
 assert.equal(opens[2].finderClip,false)
 openMatch({...short,battleView:'dolphin'},true)
 assert.equal(opens[3].finderClip,true,'Finder gameplay must stay bounded to the combo')
 // A lower-resolution preparation must not satisfy a new Balanced request.
 env.tuning={profile:'quick',height:528}
 await run();await run(short)
 assert.deepEqual(calls.slice(-2).map(q=>q.get('height')),['528','528'])
 env.tuning={profile:'balanced',height:1080}
 await run()
 assert.equal(calls.at(-1).get('height'),'1080')
 assert.equal(calls.at(-1).get('renderer'),null)
 vm.runInContext('matchOpenGL=true;invalidateMatches()',env)
 await run();await run(short)
 assert.equal(calls.at(-2).get('renderer'),'ogl')
 assert.equal(calls.at(-1).get('renderer'),null)
 assert.equal(calls.at(-1).get('mode'),'capture')
 env.fromShared=true
 const key='replay-'+'f'.repeat(64)
 env.api.getReplayFile=()=>({shared:true,key})
 env.api.replayFile=()=>assert.fail('shared match uploaded twice')
 env.tuning={profile:'quick',height:528}
 await run();await run(short)
 assert.equal(calls.at(-2).get('renderer'),'ogl')
 assert.equal(calls.at(-1).get('renderer'),null)
 assert.equal(calls.at(-1).get('sharedKey'),key)
 assert.equal(calls.at(-2).get('sharedKey'),key)
 vm.runInContext('matchOpenGL=false;invalidateMatches()',env)
 await run()
 assert.equal(calls.at(-1).get('renderer'),null)
 // Recover a segment recorded by an older build without replacing the card.
 const old={id:'original',gameId:game.id,video:{},dolphinSegment:true,
   from:120/60,to:316/60,offset:618/60,duration:436/60,clipName:'Keep',speed:.5,finderOffset:618/60,finderKey:'2:615:810'}
 const before={...old}
 let retry
 Object.assign(env,{chosen:()=>old,job:null,record:null,stop(){},giCancel(){},clearSolidRequest(){},
   battleKind:()=>'dolphin',battleSession:{},gameOf:()=>game,giState:()=>({frame:137}),gi:{},
   Desktop:{openMatch,retryMatch:(_,cut)=>{retry=cut}},project:{items:[old]},uid:()=>'resynced'})
 env.api.loadGame=async()=>{}
 vm.runInContext(section('  async function battleChoose(view)', "    if(view==='dolphin'&&g)Desktop.retryMatch")+'}',env)
 await env.battleChoose('dolphin-resync')
 const focus=opens.at(-1)
 assert.equal(focus.finderClip,true)
 assert.deepEqual([retry.first,retry.last],[495,930])
 assert.deepEqual([focus.range.startFrame,focus.range.endFrame,focus.range.playhead,focus.range.port],[615,810,632,2])
 const fresh=await env.giFinderItem(focus)
 env.giApplySelection(fresh,focus.range)
 assert.notStrictEqual(fresh,old)
 assert.equal(fresh.speed,.5)
 assert.equal(env.project.items.length,2)
 assert.deepEqual(old,before)
 assert.deepEqual([env.giFinderCut(fresh,game).first,env.giFinderCut(fresh,game).last],[495,930])
 console.log('PASS Finder combo padding, clipped boundaries, original trim, replay offset, background return and isolated full-match cache')
})().catch(e=>{console.error(e);process.exitCode=1})
