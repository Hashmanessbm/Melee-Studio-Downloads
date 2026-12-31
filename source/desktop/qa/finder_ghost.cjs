// Exercise the production Finder bridge without mounting Finder or opening replays.
'use strict'
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=name=>html.split('<script id="desktop-'+name+'">')[1].split('</script>')[0]
const win={addEventListener(){}},ctx=vm.createContext({window:win})
vm.runInContext(script('speed_stats'),ctx)
vm.runInContext(script('combos').replace('window.DesktopClips={mount,highlights',
  'window.DesktopClips={history,mount,highlights'),ctx)
const {ghostResults,history}=win.DesktopClips
const ready=new Map()
ctx.FinderQueue={
  row:h=>ready.get(h.key),
  source(h,range){
    const row=ready.get(h.key)
    if(!row)return
    const first=Math.round(row.offset*60)-123
    if(range.start>=first&&range.end<first+row.autoFrames)
      return {...row,from:range.start-first,to:range.end-first}
  }
}
const combo=(startFrame,damage,killed,speedInputs)=>({
  startFrame,endFrame:startFrame+119,moves:['Up Tilt','Up Air'],damage,killed,speedInputs
})
const game=(id,date,port,combos)=>({id,date,stage:'Dream Land',duration:90,
  me:{tag:'Alpha',port,character:'Marth',combos},opp:{tag:'Beta',character:'Peach'}})
const a=game('old','2026-02-02',1,[combo(10,20,true,0)])
const b=game('new','2026-02-03',2,[combo(1000,45,true,10),combo(100,13,false)])
const api={playerKey:'group-1',accountGroups:[],games:[a,b]}
const snapshot=()=>ghostResults(api)
const frames=rows=>Array.from(rows,h=>h.c.startFrame)
const first=snapshot()
assert.equal(first.active,false)
assert.deepEqual(frames(first.rows),[100,1000,10])
const [early,late,other]=first.rows
assert.equal(first.ipm(early),null)
assert.equal(first.ipm(late),300)
assert.equal(first.ipm(other),0)
assert.equal(first.describe(other).startFrame,-80)
assert.equal(first.describe(late).port,2)
assert.equal(history.size,0)
const saved={key:late.key,selected:[other.key,late.key],titles:[[late.key,'My cut']],
  edits:[[late.key,{start:990,end:1140}]],filter:{type:'ko',sort:'ipmLow'}}
history.set('0/group-1',saved)
const current=snapshot()
assert.equal(current.active,true)
assert.equal(current.currentKey,late.key)
assert.deepEqual(frames(current.filtered),[10,1000])
assert.equal(current.sortLabel,'Lowest IPM')
assert.equal(current.filterLabel,'KOs')
const range=current.describe(late)
assert.deepEqual([range.id,range.port,range.startFrame,range.endFrame,range.name],['new',2,990,1140,'My cut'])
assert.equal(range.prepared,undefined)
// A render finishing after the picker opens should become available immediately.
ready.set(late.key,{autoKey:'new:2:910:1179',name:'Ready',offset:15,from:133,to:402,autoFrames:550})
const prepared=current.describe(late)
assert.deepEqual([prepared.prepared.from,prepared.prepared.to,prepared.name],[213,363,'My cut'])
const previous=saved.edits
saved.edits=[[late.key,{start:400,end:1140}]]
const extended=snapshot().describe(late)
assert.equal(extended.startFrame,400)
assert.equal(extended.prepared,undefined)
saved.edits=previous
saved.queue={ready:true}
assert.deepEqual(frames(snapshot().filtered),[1000])
saved.filter.only=true
assert.deepEqual(frames(snapshot().filtered),[10,1000])
assert.deepEqual(frames(snapshot().selected),[10,1000])
api.playerKey='single-2'
const fresh=snapshot()
assert(!fresh.active)
assert.equal(fresh.describe(late).name,'Ready')
assert.equal(fresh.describe(late).startFrame,910)
history.set('0/single-2',{filter:{sort:'damage'}})
assert(snapshot().active)
assert.deepEqual(frames(snapshot().filtered),[1000,10,100])
api.playerKey='group-1'
api.games=[{...b,demo:true}]
assert(!snapshot().active)
api.games=[a]
assert.equal(snapshot().currentKey,'')
assert.deepEqual(frames(snapshot().selected),[10])
api.games=[]
assert.equal(snapshot().rows.length,0)
assert.equal(snapshot().filtered.length,0)
assert.equal(saved.edits[0][1].start,990)
console.log('PASS Ghost Finder results, sort and player context, selections, exact trims, names and late renders')
