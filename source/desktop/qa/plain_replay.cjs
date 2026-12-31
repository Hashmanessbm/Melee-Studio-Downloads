'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
assert(!/GhostFigure|<option value="models"|\bTraining models\b|data-solid-models/.test(html))
assert(html.indexOf('value="silhouette"')<html.indexOf('value="dots"'))
const env={calls:0,Pixel8:{frame(){assert.fail('Unexpected stage art')}},Solid:{
  color:p=>p===2?'#ff839e':'#66f2ff',draw(){env.calls++;return true}
}}
env.window=env
for(const name of ['desktop-replay_surfaces','desktop-stage','arcade-effects'])
  vm.runInNewContext(script(name),env)
const {ReplayStage,Effects}=env
const info={frame:100,gameId:'one',stageId:31,port:1,x:-42,y:27.2,opponent:{port:2,x:42,y:27.2},impact:1,beat:1,stun:3,hitlag:5}
const noop=()=>{}
for(const [width,height] of [[1920,1080],[1080,1920],[720,720]]){
  for(const camera of ['fixed','follow']){
    const arcs=[],fills=[],lines=[]
    const ctx={canvas:{width,height},moveTo:noop,save:noop,restore:noop,translate:noop,beginPath:noop,fill:noop,stroke:noop,rect:noop,clip:noop,fillText:noop,
      arc(...a){arcs.push([this.fillStyle,...a])},fillRect(...a){fills.push([this.fillStyle,...a])},lineTo(...a){lines.push(a)}}
    const opts={battleView:'dots',battleCamera:camera,artLevel:'full',cinema:true,rhythm:true,theme:{artOn:true,art:'arc-b2'}}
    const box=Effects.draw(ctx,null,info,opts)
    const cam=ReplayStage.camera(box,info,opts)
    assert.equal(arcs.length,2)
    assert.equal(arcs[0][1],cam.X(42))
    assert.equal(arcs[1][1],cam.X(-42))
    assert.equal(arcs[0][2],cam.Y(27.2))
    assert(lines.length>=6)
    assert(fills.every(x=>x[0]===ReplayStage.background))
    assert.deepEqual(fills[0].slice(1),[0,0,width,height])
    assert.equal(opts.artLevel,'full')
    assert.equal(opts.theme.artOn,true)
    arcs.length=0
    Effects.draw(ctx,null,info,{...opts,battleView:'silhouette'})
    assert.equal(arcs.length,0)
    Effects.draw(ctx,null,{...info,opponent:null},opts)
    assert.equal(arcs.length,1)
    Effects.draw(ctx,null,{frame:42,stageId:31},opts)
    assert.equal(arcs.length,1)
    Effects.draw(ctx,null,info,{...opts,battleView:'models'})
    assert.equal(arcs.length,3)
  }
}
assert.equal(env.calls,12)
console.log('PASS plain replay surfaces, solid circles, ISO draw path, partial frames and saved view compatibility')
