'use strict'
// Drive the generated players with a controllable display clock and a
// synthetic 60 fps video. No browser profile, recordings or disc required.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const watch=script('desktop-watch'),editor=script('arcade-editor')
function part(code,first,last){
  const a=code.indexOf(first),b=code.indexOf(last,a)
  assert(a>=0&&b>a,'Missing player section '+first)
  return code.slice(a,b)
}
function player(ghost,video=false){
  const shown=[],calls=[],callbacks=new Map(),frames=[]
  let now=0,count=0
  const tick=async n=>{
    now=n*1000/60
    const batch=[...callbacks.values()]
    callbacks.clear()
    for(const cb of batch)await cb(now)
  }
  const noop=()=>{},clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
  const v=video?{duration:10,readyState:4,seeking:false,pause:noop,
    get currentTime(){return this.time},set currentTime(value){calls.push(value);this.time=value}}:null
  const item={from:1,to:64/60,duration:10,speed:1,video:v}
  const sim={ready:true,closed:false,game:{id:1},frame:60,playing:false,playToken:0,raf:0,
    markReady:noop,onPlaying:noop,onFrame(f){frames.push(f)},settings:{},
    api:{info(id,t,game){
      // A match opened outside the player filter must keep its perspective.
      assert.equal(game,sim.game)
      assert.equal(id,game.id)
      return {frame:Math.round(t*60)}
    }},window:{Effects:{draw:(ctx,track,data)=>shown.push(data.frame)}},
    saved:()=>false,theme:{},context:{},cameraMode:'fixed',view:{value:'dots'},
    real:()=>!!v,track:v,origin:0,count:600,FPS:60,sec:f=>f/60,
    lastFrame:()=>599,getRange:()=>({start:0,end:63}),limit:clamp,clamp,
    gi:{item,state:{frame:60},seq:0},giTotal:x=>Math.round(x.duration*60),giReady:()=>true,
    giUpdate:noop,job:null,record:null,musicStop:noop,musicPlay:noop,createAudio:()=>({resume:noop}),
    index:()=>0,timeline:{clips:[{}]},project:{},fromSource:(_,t)=>t,draw:t=>shown.push(Math.round(t*60)),
    showError(e){throw e},until:async()=>{},pending:0,performance:{now:()=>now},
    requestAnimationFrame(cb){callbacks.set(++count,cb);return count},
    cancelAnimationFrame(id){callbacks.delete(id)}}
  const code=ghost?
    part(editor,'async function seekVideo(video,t)','function scrub(')+
    part(editor,'function giStop()','function giSetRange('):
    part(watch,'function stop()','function cancel()')+
    part(watch,'function bounds()','function readVideo(')
  vm.runInNewContext(code,sim)
  return {tick,shown,calls,frames,v,sim,play:ghost?sim.giPlay:sim.toggle,seek:ghost?sim.giSeek:sim.seek}
}
async function test(ghost){
  const name=ghost?'Ghost':'Match'
  for(const at of [[1,2,3,4],[1,4]]){
    const p=player(ghost)
    await p.play()
    for(const n of [...at,5])await p.tick(n)
    assert.deepEqual(p.shown.filter(f=>f!==60),at.length===4?[61,62,63]:[61,63],
      name+' must draw the inclusive endpoint once, even after a delayed tick')
    assert(!p.sim.playing&&!p.sim.gi.motion)
  }
  const p=player(ghost,true)
  // This close to the boundary a time-only tolerance retains frame 59.
  p.v.time=1-.0001
  p.seek(60);await p.tick(0)
  assert.equal(p.calls.length,1,name+' left the previous image under the new frame label')
  assert.equal(Math.floor(p.v.time*60),60)
  p.v.time=1+.0001
  p.seek(60);await p.tick(1)
  assert.equal(p.calls.length,1,name+' repeated the seek within the same image')
  if(ghost){
    p.seek(61);p.seek(62);await p.tick(2)
    assert.equal(p.calls.length,2)
    assert.equal(Math.floor(p.v.time*60),62)
    p.seek(63);p.sim.giStop();await p.tick(3)
    assert.equal(p.calls.length,2,'Canceled seek changed the video clock')
  }
}
Promise.all([test(false),test(true)]).then(()=>console.log('PASS preview endpoints, delayed ticks, precise video seeks and canceled editor work'))
