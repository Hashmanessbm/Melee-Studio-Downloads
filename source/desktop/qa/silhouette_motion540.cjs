'use strict'
// Exercise the actual playback bridge and reader with invented coordinates.
// The fake WebAssembly module returns a labelled rectangular raster. These
// checks cover pose selection and compositing, not the shape of a fighter.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const end=html.indexOf('window.Solid=Object.freeze'),start=html.lastIndexOf('(() => {',html.indexOf('const codes=\'Mr Fx Ca'))
assert(start>=0&&end>start)
const bridge=html.slice(start,html.indexOf('})();',end)+5)
const noop=()=>{},requests=[],rasters=[],pixels=new WeakMap()
let fail=false
class Rig {
  constructor(){
    const buffer=new ArrayBuffer(65536)
    let kind,transition
    this.exports={
      memory:{buffer},reserve:()=>32,add_reference:()=>1,attach(id){kind=id;return 1},bounds:()=>64,
      transition(animation,frame,age){transition=[animation,frame,age]},
      render(anim,alt,time,scale,sign,dx,dy,ink){
        const prior=transition
        transition=undefined
        if(fail==='trap')throw new WebAssembly.RuntimeError('unavailable pose')
        if(fail===true||fail===anim)return 0
        const motion=anim<4096?anim:alt
        const meta={kind,motion,time,scale,sign,dx,dy,ink,prior,left:-3,top:-7}
        rasters.push(meta)
        new Int32Array(buffer,64,5).set([meta.left,meta.top,8,9,motion])
        new Uint32Array(buffer,256,72).fill(0xff000000|ink)
        pixels.set(buffer,meta)
        return 256
      }
    }
  }
}
class ImageData {
  constructor(data,width,height){Object.assign(this,{data,width,height,meta:pixels.get(data.buffer)||rasters.at(-1)})}
}
function canvas(){
  const cv={}
  const ctx={canvas:cv,putImageData(img,x=0,y=0){
    cv.meta={...img.meta,left:img.meta.left-x,top:img.meta.top-y}
  },clearRect:noop}
  cv.getContext=()=>ctx
  return cv
}
// Also load the real module embedded in the generated app. A stale build
// without transition support would otherwise pass the simulated rig tests.
async function checkEmbedded(bytes){
  const instance=await WebAssembly.instantiate(await WebAssembly.compile(bytes))
  const w=instance.exports
  for(const fn of ['transition','render','attach','reserve','add_reference','bounds'])
    assert.equal(typeof w[fn],'function','missing WASM export '+fn)
  assert.equal(w.reserve(0),0)
  assert(w.reserve(8)>0)
  assert(w.attach(1)<0)
  assert.equal(w.render(1,2,0,16,1,0,0,0),0)
  return {}
}
const timers=new Set(),canvases=[]
const env={config:{paths:{iso:'fixture'}},addEventListener:noop,TextDecoder,ImageData,atob,
  setTimeout(fn,ms){assert.equal(ms,30000);timers.add(fn);return fn},
  clearTimeout(fn){timers.delete(fn)},
  WebAssembly:{compile:checkEmbedded,Instance:Rig,RuntimeError:WebAssembly.RuntimeError},
  document:{createElement(){const cv=canvas();canvases.push(cv);return cv}},request:async file=>{requests.push(file);return {arrayBuffer:()=>new ArrayBuffer(8)}}}
env.window=env
vm.createContext(env)
for(const code of [script('arcade-reader'),script('desktop-replay_surfaces'),script('desktop-stage'),script('arcade-effects'),bridge])vm.runInContext(code,env)
const {Solid,Replays,ReplayStage}=env
const box={x:0,y:0,w:1280,h:720}
function draw(info,battleCamera='fixed',size=null,battleView='silhouette'){
  const images=[],dots=[],stack=[]
  let tx=0,ty=0
  const ctx={canvas:size,save(){stack.push([tx,ty])},restore(){[tx,ty]=stack.pop()},
    translate(x,y){tx+=x;ty+=y},beginPath:noop,rect:noop,clip:noop,fillRect:noop,
    moveTo:noop,lineTo:noop,stroke:noop,fill:noop,fillText:noop,arc:(x,y)=>dots.push([tx+x,ty+y]),
    drawImage(cv,...args){
      const [sx,sy,sw,sh]=args.length===8?args.splice(0,4):[0,0,cv.width,cv.height]
      const [x,y,w=sw,h=sh]=args,m=cv.meta
      // Reconstruct the world origin from the source pixel bounds, any
      // crop applied to the reusable bitmap and the destination transform.
      images.push({...m,x:tx+x+(m.dx-m.left-sx)*w/sw,y:ty+y+(m.dy-m.top-sy)*h/sh})
    }}
  const opts={battleView,battleCamera,cinema:true,zoom:.35}
  if(size)env.Effects.draw(ctx,null,info,opts)
  else ReplayStage.draw(ctx,box,info,null,opts)
  assert.equal(stack.length,0)
  return {images,dots}
}
function near(a,b){assert(Math.abs(a-b)<.01,a+' vs '+b)}
// The replay stores one fighter on port 2 and another on port 4. Frame
// zero is corrected by rollback, and frames 1–3 hold a fractional pose.
function fixture(external=2){
  const sizes={54:761,55:67,56:85,57:7,58:13,60:9},table=Buffer.alloc(17+3*Object.keys(sizes).length)
  table[0]=123;table[15]=53;table[16]=table.length-16
  let offset=17
  for(const [cmd,size] of Object.entries(sizes)){
    table[offset]=+cmd;table.writeUInt16BE(size-1,offset+1);offset+=3
  }
  const parts=[table]
  function packet(cmd,f=0){
    const p=Buffer.alloc(sizes[cmd]);p[0]=cmd;p.writeInt32BE(f,1);parts.push(p);return p
  }
  const hdr=packet(54)
  hdr[1]=3;hdr[2]=18;hdr.writeUInt16BE(31,19)
  for(let i=0;i<4;i++){
    const base=101+36*i
    hdr[base]=external;hdr[base+1]=i%2?0:3;hdr[base+2]=4
  }
  function frame(f,discard=false){
    packet(58,f)
    for(const i of [1,3])packet(55,f)[5]=i
    for(const i of [1,3]){
      const p=packet(56,f),left=i===1
      p[5]=i;p[7]=1;p[33]=4
      p.writeUInt16BE(left?65:66,8)
      p.writeFloatBE(discard?900:left?-17.25:7.625,10)
      p.writeFloatBE(left?27.2:0,14);p.writeFloatBE(left?1:-1,18)
      p.writeFloatBE(discard?30:left?6.25:4.75,34)
      p.writeFloatBE(Math.max(0,3-f),73)
      p.writeUInt32BE(discard?2:left?68:69,77)
    }
    packet(60,f)
  }
  for(let f=-123;f<0;f++)frame(f)
  frame(0,true)
  for(let f=0;f<=5;f++)frame(f)
  packet(57)
  const data=Buffer.concat(parts);data.writeUInt32BE(data.length-15,11)
  return Replays.index(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'test.slp')
}
// Exercise both data clocks with a stale first callback, a regressing
// timestamp and a rounded 60 Hz tick. Explicit seeks are tested separately.
function clocks(){
  const watch=script('desktop-watch'),editor=script('arcade-editor')
  const toggle=watch.slice(watch.indexOf('function toggle()'),watch.indexOf('function readVideo('))
  const play=editor.slice(editor.indexOf('async function giPlay('))
  const loop=play.slice(play.indexOf('const loop='),play.indexOf('}catch(e){if(current()'))
  for(const which of ['match','ghost']){
    const shown=[100],s={frame:100}
    const sim={ready:true,closed:false,game:{},playing:false,frame:100,playToken:0,raf:0,
      bounds:()=>({start:0,end:250}),performance:{now:()=>1000},onPlaying:noop,real:()=>false,
      FPS:60,requestAnimationFrame(fn){sim.next=fn;return 1},paint(n){
        if(which==='match')shown.push(sim.frame)
        else if(n!==s.frame){s.frame=n;shown.push(n)}
      },v:null,current:()=>true,s,m:{},b:250,t0:1000,start:100,x:{speed:1}}
    vm.runInNewContext(which==='match'?toggle+';toggle()':loop,sim)
    for(const dt of [-3,0,16.67,33.33,50,35,66.67,83.33,100])sim.next(1000+dt)
    assert.deepEqual(shown,[100,101,102,103,104,105,106],which+' playback reversed or skipped a frame')
  }
}
async function run(){
  clocks()
  const src=fixture(),game={id:'one',me:src.players[0],opp:src.players[1],players:src.players,duration:src.duration}
  const at=f=>Replays.info(src,game,(123+f)/60)
  const closeViewer=Solid.retain(),finishExport=Solid.retain()
  await Solid.prepare(game)
  const loads=requests.length
  await Solid.prepare(game)
  assert.equal(requests.length,loads,'repeat play reopened the disc')
  for(const camera of ['fixed','follow']){
    let first
    for(const f of [0,1,2,3,1,0]){
      const info=at(f),cam=ReplayStage.camera(box,info,{battleCamera:camera})
      assert.equal(info.frame,f)
      const result=draw(info,camera)
      assert.equal(result.dots.length,0)
      const [opp,me]=result.images
      assert.equal(result.images.length,2)
      assert.equal(me.kind,1);assert.equal(opp.kind,1)
      assert.equal(me.motion,68);assert.equal(opp.motion,69)
      assert.equal(me.time,6.25);assert.equal(opp.time,4.75)
      assert.equal(me.sign,1);assert.equal(opp.sign,-1)
      assert.notEqual(me.ink,opp.ink)
      near(me.x,cam.X(-17.25));near(me.y,cam.Y(27.2))
      near(opp.x,cam.X(7.625));near(opp.y,cam.Y(0))
      if(f===0&&first)assert.deepEqual(result,first,'backward seek changed the pose')
      first??=result
    }
  }
  const p=at(2)
  // The raw marker and the actor's model origin must move together
  // through a clip, including when the viewport has top/bottom padding.
  for(const [width,height] of [[384,216],[1279,719],[1080,1920],[1080,1080],[1440,1080],[3840,2160]]){
    for(const camera of ['fixed','follow']){
      const size={width,height}
      for(const f of [0,1,2,3,4,5,4,2,1]){
        const info={...at(f),impact:1,x:-32.525+f*2.839,y:27.2+f*1.25,
          opponent:{...p.opponent,x:16.625-f*1.137,y:14.5-f*1.19}}
        const {images,dots}=draw(info,camera,size)
        const markers=draw(info,camera,size,'dots').dots
        assert.equal(dots.length,0);assert.equal(images.length,2)
        for(let n=0;n<2;n++){near(images[n].x,markers[n][0]);near(images[n].y,markers[n][1])}
      }
    }
  }
  const dead=draw({...p,state:0,opponent:null})
  assert.equal(dead.images.length+dead.dots.length,0,'hidden KO pose became a dot')
  const owner={...p,gameId:'partners',internal:10,partner:{...p.opponent,internal:11},
    opponent:{...p.opponent,internal:7}}
  await Solid.prepare({id:owner.gameId,players:[{port:p.port,character:'Ice Climbers'},{port:p.opponent.port,character:'Zelda'}]})
  assert.deepEqual(draw(owner).images.map(r=>r.kind),[7,11,10])
  assert.deepEqual(draw({...owner,opponent:{...owner.opponent,internal:19}}).images.map(r=>r.kind),[19,11,10])
  const meta=draw({...p,opponent:null,renderFacing:-1,poseFrame:3.75,poseAnimation:71}).images[0]
  assert.equal(meta.sign,-1);assert.equal(meta.time,3.75);assert.equal(meta.motion,71)
  assert.equal(p.facing,1);assert.equal(p.actionFrame,6.25);assert.equal(p.animation,68)
  // The two actors share a rig but must keep their own frozen images.
  // Changing only position must never evaluate the same pose again.
  const before=draw(p),calls=rasters.length
  for(const x of [-12.2,-12.3,15.04,15,-17.25]){
    const out=draw({...p,x,opponent:{...p.opponent,x:-x}})
    assert.equal(out.images[0].motion,69);assert.equal(out.images[1].motion,68)
  }
  assert.equal(rasters.length,calls,'moving in hitlag should only reproject the raster')
  assert.deepEqual(draw(p),before)
  const solo={...p,opponent:null},one=extra=>draw({...solo,...extra})
  const blend={animation:2,frame:6.25,age:1}
  assert.deepEqual(one({transition:blend}).images[0].prior,[2,6.25,1])
  assert.deepEqual(one({transition:{...blend,age:2}}).images[0].prior,[2,6.25,2])
  assert.equal(one({}).images[0].prior,undefined)
  const guard=one({state:179,animation:0xffffffff,poseAnimation:0xffffffff,poseFrame:22}).images[0]
  assert.equal(guard.time,0);assert.equal(guard.motion,38)
  fail=350
  const retried=one({poseAnimation:350}).images[0]
  assert.equal(retried.motion,68);assert.equal(retried.time,0)
  for(const mode of [true,'trap']){
    fail=mode
    const lost=one({poseAnimation:351})
    assert.equal(lost.images.length,0,'reused an unrelated pose after a failed sample')
    assert.equal(lost.dots.length,1)
    near(lost.dots[0][0],before.images[1].x);near(lost.dots[0][1],before.images[1].y)
    fail=false
    assert.equal(one({poseAnimation:351}).images[0].motion,351)
    assert.deepEqual(draw(p),before)
  }
  // Exercise every external roster ID plus eviction/reuse of old surfaces.
  const kinds=[2,3,1,24,4,5,6,17,0,18,16,8,9,12,10,15,13,14,19,7,22,20,21,26,23,25]
  for(const [external,internal] of kinds.entries()){
    const data=fixture(external)
    const id='fighter'+external
    await Solid.prepare({id,players:data.players})
    const result=draw({...solo,gameId:id,internal})
    assert.equal(result.images[0].kind,internal)
  }
  assert.deepEqual(draw(p),before,'evicted surface leaked another fighter')
  closeViewer();closeViewer()
  assert.equal(timers.size,0,'the export still owns the rigs')
  finishExport()
  assert.equal(timers.size,1)
  const closeEditor=Solid.retain()
  assert.equal(timers.size,0,'an immediate handoff must retain the working set')
  assert.deepEqual(draw(p),before)
  closeEditor()
  assert.equal(timers.size,1)
  for(const timer of timers){timers.delete(timer);timer()}
  assert.equal(Solid.ready(game),false)
  assert.equal(Solid.ready({id:owner.gameId}),false)
  assert(canvases.length>0&&canvases.every(cv=>cv.width===1&&cv.height===1))
  const priorLoads=requests.length
  const leave=Solid.retain(),loading=Solid.prepare(game)
  leave()
  assert.equal(timers.size,0,'do not release during an in-flight load')
  await loading
  assert(requests.length>priorLoads,'the idle rig was still retained')
  assert.equal(timers.size,1,'a late load must also schedule idle release')
  assert.deepEqual(draw(p),before,'reopening changed a pose')
  console.log('PASS silhouette registration, both clocks, all fighters, mirrored ports, rollback, seeking, hitlag and pose recovery')
}
run().catch(e=>{console.error(e);process.exitCode=1})
