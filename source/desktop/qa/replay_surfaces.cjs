'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
eval(html.split('<script id="desktop-replay_surfaces">')[1].split('</script>')[0])
const geo=replaySurfaces
const view=(stageId,platforms={},frame=0)=>geo({stageId,platforms,frame})
for(const [id,name,edge,count] of [
  [2,'Fountain of Dreams',63.34755,3],[3,'Pokémon Stadium',87.75,2],
  [8,'Yoshi’s Story',56,4],[28,'Dream Land N64',77.2713,3],
  [31,'Battlefield',68.4,3],[32,'Final Destination',85.5657,0]
]){
  const d=view(id,{fodRecorded:true})
  assert.equal(geo({stage:name}).id,id)
  assert.equal(d.floor[0][0],-edge)
  assert.equal(d.floor.at(-1)[0],edge)
  assert.equal(d.platforms.length,count)
  assert(d.walls.length)
  for(const wall of d.walls)assert(d.floor.some(([x,y])=>x===wall[0][0]&&y===wall[0][1]))
  for(const line of [d.floor,...d.walls])for(const point of line)assert(point.every(Number.isFinite))
  for(const [x1,x2,y] of d.platforms)assert(x1<x2&&Number.isFinite(y))
  for(const key of ['sky','rock','rim','extra'])assert(!(key in d))
}
assert.deepEqual(view(31).walls[0][1],[64.98,-6])
assert.deepEqual(view(8).floor,[[-56,-3.5],[-39.2,0],[39.2,0],[56,-3.5]])
assert.deepEqual(view(32).walls[0][1],[85.5657,-10.5])
assert.deepEqual(view(32).walls[0][6],[47.456,-55.3882])
assert.deepEqual(view(8).walls.map(side=>side.at(-1)),[[53.725,-136.5],[-54.6,-136.5]])
assert.deepEqual(view(2).walls[0][8],[30.5579,-45.1609])
for(let frame=0;frame<1200;frame++){
  const p=view(8,{},frame).platforms.at(-1)
  assert.deepEqual(view(8,{},frame+1200).platforms.at(-1),p)
  assert(Math.abs(p[1]-p[0]-11.9)<.00001)
}
const s=view(2,{fodRecorded:true})
assert.deepEqual(s.platforms.map(p=>p[2]),[42.75,16.125,22.125])
const partial=view(2,{left:24,right:-10})
assert.deepEqual(partial.platforms.map(p=>p[2]),[42.75,19.125])
assert.deepEqual(view(2,{fodRecorded:true}),s)
assert.equal(view(2).platforms.length,1)
assert.equal(geo({stage:'FoD',x:-32,y:18,air:true}).platforms.length,1)
assert.equal(geo({stage:'FoD',opponent:{x:-32,y:18,air:false}}).platforms.at(-1)[2],18)
for(const [stadium,top] of [[3,50],[4,53],[6,75],[9,35]]){
  const d=view(3,{stadium,stadiumEvent:0})
  assert.equal(Math.max(...d.walls.flat().map(p=>p[1]),...d.platforms.map(p=>p[2])),top)
  assert.equal(!!d.note,stadium===9)
  for(const stadiumEvent of [4,5]){
    const change=view(3,{stadium,stadiumEvent})
    assert.equal(change.platforms.length,0)
    assert.equal(change.walls.length,2)
    assert(change.note)
  }
}
assert.deepEqual(view(3,{stadium:5}),view(3))
for(const d of [view(999),geo({stage:'unknown'}),geo({stage:'constructor'})]){
  assert.equal(d.id,0)
  assert.equal(d.floor.length+d.platforms.length+d.walls.length,0)
  assert(d.note)
}
console.log('PASS six stage profiles, ledges, walls, mobile platforms, seeks and missing geometry')
