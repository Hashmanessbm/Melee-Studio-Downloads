'use strict'
// Feed the real replay index synthetic Slippi events without game assets.
const fs=require('node:fs'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
eval(html.split('<script id="arcade-reader">')[1].split('</script>')[0])
const sentinel=0xffffffff
function fixture(postSize=85){
  const sizes={54:761,55:67,56:postSize,57:7,58:13,63:10}
  const table=Buffer.alloc(17+3*Object.keys(sizes).length),parts=[table]
  table[0]=123;table[15]=53;table[16]=table.length-16
  let i=17
  for(const [cmd,size] of Object.entries(sizes)){
    table[i]=Number(cmd);table.writeUInt16BE(size-1,i+1);i+=3
  }
  function packet(cmd,f=0){
    const data=Buffer.alloc(sizes[cmd]);parts.push(data)
    data[0]=cmd;data.writeInt32BE(f,1)
    return data
  }
  const start=packet(54)
  start[1]=3;start[2]=19;start.writeUInt16BE(2,19)
  for(let k=0;k<4;k++){
    const i=101+36*k
    start[i]=k===0?14:2;start[i+1]=k===0||k===3?0:3;start[i+2]=4
  }
  function add(f,p={},partner,other={},platform){
    packet(58,f)
    if(platform!=null)packet(63,f).writeFloatBE(platform,6)
    for(const k of [0,3])packet(55,f)[5]=k
    function post(k,s,isFollower=false){
      if(!s)return
      const b=packet(56,f);b[5]=k;b[6]=Number(isFollower)
      b[7]=s.id??(k?1:isFollower?11:10);b[33]=s.stocks??4
      b.writeUInt16BE(s.state??14,8);b.writeFloatBE(s.x??k,10)
      b.writeFloatBE(s.y??0,14);b.writeFloatBE(s.dir??1,18)
      if(postSize>=38)b.writeFloatBE(s.time??0,34)
      if(postSize>=40&&s.flag)b[39]|=32
      if(postSize>=77)b.writeFloatBE(s.lag??0,73)
      if(postSize>=81)b.writeUInt32BE(s.anim??2,77)
      if(postSize>=85)b.writeUInt16BE(s.instance??1,83)
    }
    post(0,p);post(0,partner,true);post(3,other)
  }
  function finish(){
    packet(57)
    const buf=Buffer.concat(parts);buf.writeUInt32BE(buf.length-15,11)
    const src=Replays.index(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length),'test.slp')
    const at=(f,k=0)=>Replays.info(src,{id:'one',me:src.players[k],opp:src.players[1-k],duration:src.duration},(f+123)/60)
    return {at,src}
  }
  return {add,finish}
}
{
  const {add,finish}=fixture()
  add(-5,{state:323,anim:238,time:10})
  add(-4,{state:324,anim:sentinel,time:-1})
  add(-3,{state:324,anim:sentinel,time:-1})
  add(-2,{state:178,anim:sentinel,time:-1})
  add(-1,{state:178,anim:sentinel,time:-1})
  const turn=(n,dir=1)=>({state:18,anim:10,time:n,instance:222,dir})
  const run=(n,dir=-1)=>({state:19,anim:11,time:n,instance:255,dir})
  for(let f=0;f<6;f++){
    add(f,turn(f,f<3?1:-1),run(f,f<2?-1:1),run(f,f<2?-1:1))
  }
  add(6,{...turn(0,-1),instance:223})
  add(7,{state:20,anim:12,dir:-1,time:2.5})
  const {at,src}=finish()
  assert.equal(src.post(123,0).actionInstance,222)
  assert.equal(at(-3).actionFrame,-1);assert.equal(at(-3).animation,sentinel)
  assert.equal(at(-3).poseFrame,10);assert.equal(at(-3).poseAnimation,238)
  assert.equal(at(-1).poseFrame,1)
  for(const f of [5,4,0,1,3,2,5]){
    const p=at(f)
    assert.equal(p.frame,f)
    assert.equal(p.facing,f<3?1:-1)
    assert.equal(p.renderFacing,1)
    assert.equal(p.partner.facing,f<2?-1:1)
    assert.equal(p.partner.renderFacing,-1)
    assert.equal(p.opponent.renderFacing,-1)
    assert.equal(at(f,1).renderFacing,-1)
    assert.equal(at(f,1).opponent.renderFacing,1)
  }
  assert.equal(at(6).renderFacing,-1)
  assert.equal(at(7).renderFacing,-1)
  assert.equal(at(7).transition,undefined)
}
// A forward roll can change gameplay direction while the model is already
// rotating. Old replays that use the state-to-motion fallback do this too.
for(const size of [34,38,81,85]){
  const {add,finish}=fixture(size)
  const roll=(time,dir)=>({state:233,anim:42,time,dir})
  for(let f=0;f<31;f++){
    const dir=f<19?1:-1
    add(f,roll(f+1,dir),null,roll(f+1,-dir))
  }
  add(31,{dir:-1,time:0})
  // Interrupted history: never reach back across a missing post-frame.
  add(32,roll(1,1));add(33,null);add(34,roll(3,-1));add(35,roll(4,1))
  add(36,roll(1,1))
  const {at}=finish()
  for(const f of [30,19,18,0,15,20,19]){
    const p=at(f)
    assert.equal(p.facing,f<19?1:-1)
    assert.equal(p.renderFacing,1)
    assert.equal(p.opponent.facing,-p.facing)
    assert.equal(at(f,1).renderFacing,-1)
  }
  assert.equal(at(31).renderFacing,-1)
  assert.equal(at(31).transition,undefined,'do not blend a roll into a reversed base')
  assert.equal(at(35).renderFacing,-1)
  if(size>=38)assert.equal(at(36).renderFacing,1,'reset clock starts a new roll')
}
{
  const {add,finish}=fixture()
  const move=(time,instance=3,anim=71,lag=0)=>({state:68,anim,time,instance,lag})
  add(-1,{time:3.75},{time:2.5})
  const times=[1,2.25,2.25,2.25,4,5,9,0,1]
  for(let f=0;f<times.length;f++){
    const p=move(times[f],3,71,[0,3,2,1][f])
    add(f,p,p)
  }
  add(9,move(6.5,4));add(10,move(-1,4,sentinel));add(11,move(7.5,4))
  add(12,move(-1,4,sentinel));add(13,move(8.5,5))
  add(14,move(9,5,sentinel));add(15,move(9.5,5,72))
  add(16,move(-1,5,sentinel));add(17,move(-1,5,sentinel));add(18,move(11,5,72))
  add(19,{id:7,time:0});add(20,{id:19,time:0,anim:7})
  add(21,{time:0,anim:2,stocks:3});add(22,{time:0,anim:7,stocks:2})
  add(23,{time:0,anim:2,x:51,stocks:2})
  const {at}=finish()
  for(const f of [3,0,1,2,3,4]){
    const p=at(f)
    assert.equal(p.poseFrame,times[f])
    assert.deepEqual(p.transition,{animation:2,frame:3.75,age:times[f]-1})
    assert.deepEqual(p.partner.transition,{animation:2,frame:2.5,age:times[f]-1})
  }
  for(const f of [6,7,8,9,19,20,21,22,23])assert.equal(at(f).transition,undefined)
  assert.equal(at(10).poseAnimation,71);assert.equal(at(10).poseFrame,7)
  assert.equal(at(10).animation,sentinel);assert.equal(at(10).actionFrame,-1)
  assert.equal(at(12).poseAnimation,sentinel,'different action instance')
  assert.equal(at(14).poseAnimation,sentinel,'different animations')
  assert.equal(at(16).poseAnimation,72);assert.equal(at(16).poseFrame,10)
  assert.equal(at(17).poseAnimation,72);assert.equal(at(17).poseFrame,10.5)
}
{
  const {add,finish}=fixture()
  add(-1,{},null,{},18);add(0,{x:99},{x:19},{},42)
  add(0,{x:1});add(1,{x:9},{x:17},{},45);add(2,{x:11},{x:33},{},55)
  add(1,{x:2});add(2,{x:3},null,null);add(3,{x:4})
  const {at,src}=finish()
  for(const f of [1,0,3,1]){
    assert.equal(at(f).partner,undefined);assert.equal(at(f).x,f+1)
    assert.equal(at(f).platforms.right,18)
  }
  assert.equal(src.post(125,0,true),null)
  assert.equal(src.post(125,1),null,'discarded opponent must not survive partial rollback')
  assert.equal(at(2),null)
}
for(const size of [34,38,52,77,81]){
  const {add,finish}=fixture(size)
  for(let f=0;f<=4;f++)add(f,{state:178,anim:sentinel,time:-1,flag:f>=1&&f<=3})
  const {at}=finish()
  assert.equal(at(4).poseFrame,size>=40?2:4)
  assert.equal(at(4).transition,undefined)
}
// A long hold only needs the two current poses. Limit lookback to 120
// ticks and one check for the previous action, even on a cold seek.
{
  const {add,finish}=fixture()
  for(let f=0;f<=150;f++)add(f,{id:1,time:f})
  const {at,src}=finish(),post=src.post
  let earliest=Infinity
  src.post=(i,...args)=>{earliest=Math.min(earliest,i-123);return post(i,...args)}
  const p=at(150)
  assert.equal(p.stateAge,120);assert.equal(p.opponent.stateAge,120)
  assert.equal(p.cameraTrail.length,30);assert.equal(p.history.length,60)
  assert(earliest>=150-121,'unnecessary pose outside the visible history window')
}
console.log('PASS turn and roll entry, held poses, clip seeks, legacy frames, motion gaps, transitions and rollback cleanup')
