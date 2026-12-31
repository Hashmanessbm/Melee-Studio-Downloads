'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=html.split('<script id="arcade-effects">')[1].split('</script>')[0]
// Use the same canvas entry point as the preview and the MP4 encoder. Check
// both the returned rectangle and the actual image crop sent to the canvas.
const noop=()=>{}
const context={
  Controller:{draw:noop},
  Barrel8:{draw:noop},
  Pixel8:{frame:(_,bar)=>bar,apply:t=>t},
  document:{createElement:()=>({getContext:()=>canvas()})}
}
context.window=context
vm.runInNewContext(script,context)
function canvas(width,height,video,calls){
  const stack=[],gradient=()=>({addColorStop:noop})
  return new Proxy({canvas:{width,height},globalAlpha:1,globalCompositeOperation:"source-over",
    save(){stack.push([this.globalAlpha,this.globalCompositeOperation])},
    restore(){[this.globalAlpha,this.globalCompositeOperation]=stack.pop()},
    createLinearGradient:gradient,createRadialGradient:gradient,
    measureText:()=>({width:20}),
    drawImage(image,...args){if(image===video)calls.push(args)
      else if(calls)calls.layers.push({x:args[0],y:args[1],w:image.width,h:image.height,a:this.globalAlpha})}
  },{get:(c,k)=>c[k]??noop})
}
function frame(size,source,options,hasInput=true,preview=false){
  const video={videoWidth:source[0],videoHeight:source[1],readyState:4}
  const calls=[];calls.layers=[]
  const rect=context.Effects.draw(canvas(...size,video,calls),video,{
    frame:12,preview,input:hasInput&&{x:.7,y:0,cx:0,cy:-.9,buttons:256,l:0,r:0}
  },options)
  assert.equal(calls.length,1)
  const actual=calls[0]
  assert.deepEqual(actual,[0,0,...source,rect.x,rect.y,rect.w,rect.h])
  if(options.overlayInputs&&options.hud&&hasInput){
    assert.equal(calls.layers.length,1)
    const {x,y,w,h,a}=calls.layers[0]
    assert(w>0 && h>0 && x>=rect.x && y>=rect.y)
    assert(x+w<=rect.x+rect.w && y+h<=rect.y+rect.h)
    assert.equal(a,1,'control surface must be composed at full opacity')
    const dx=x+w/2-(rect.x+rect.w/2),dy=y+h/2-(rect.y+rect.h/2)
    const pos=options.overlayPosition
    assert(pos.startsWith('top')?dy<0:dy>0)
    assert(pos.endsWith('-left')?dx<0:pos.endsWith('-right')?dx>0:Math.abs(dx)<=1)
  }else assert.equal(calls.layers.length,0)
  return actual
}
const hd=[1920,1080],source=[640,360]
for(const size of [hd,[1080,1920],[1080,1080],[1440,1080],[1080,1350],[640,360]]){
  for(const footage of [source,[640,480],[720,1280]]){
    const plain=frame(size,footage,{hud:false})
    if(size[0]*footage[1]===size[1]*footage[0])assert.deepEqual(plain,[0,0,...footage,0,0,...size])
    for(const inputLayout of ['actions','classic','pad','split','solo']){
      for(const overlayPosition of ['top-left','top','top-right','bottom-left','bottom','bottom-right']){
        for(const overlayScale of [60,100,160]){
          const o={inputLayout,hud:true,ghost:true,overlayInputs:true,overlayPosition,overlayScale,overlayOpacity:65}
          assert.deepEqual(frame(size,footage,o),plain)
        }
      }
    }
  }
}
// Existing users keep the separate input panel until they opt in.
assert.deepEqual(frame(hd,source,{hud:true,overlayInputs:true},false),frame(hd,source,{hud:false}))
const classic=frame(hd,source,{hud:true,inputLayout:'actions'})
assert(classic[7]<hd[1])
assert.deepEqual(classic,frame(hd,source,{hud:true,inputLayout:'actions',overlayInputs:false}))
console.log('PASS Ghost Inputs source crop and placement across 6 sizes, 3 source shapes, 5 input layouts, 6 anchors and 3 scales')

// Observe the backing pass and the actual alpha when each layout paints
// controls. Run both the preview and export branches with frozen palettes.
const events=[]
function foreground(c,kind){
  assert.equal(c.globalAlpha,1,'faded '+kind)
  assert.equal(c.globalCompositeOperation,'source-over')
  events.push(kind)
}
context.Themes={draw(c,b,i,t,skip){
  if(t.floatingHUD)foreground(c,skip?'labels':'face')
  else{
    assert.equal(skip,true,'backing must not include controls')
    events.push('art')
  }
}}
context.Controller.draw=(c,b,i,o)=>{
  assert.equal(o.controllerStyle,'original')
  foreground(c,'pad')
}
context.Barrel8.draw=(c,b,i,o,t)=>{
  assert.equal(t.floatingHUD,true)
  foreground(c,'buttons')
}
let allocations=0
context.document.createElement=()=>({getContext(){
  allocations++
  const c=canvas()
  c.fillRect=(x,y,w,h)=>{
    if(!x&&!y&&w===c.canvas.width&&h===c.canvas.height){
      events.push([c.globalCompositeOperation,c.fillStyle,c.globalAlpha])
    }
  }
  c.drawImage=image=>{
    assert.notEqual(image,c.canvas)
    events.push([c.globalCompositeOperation,'art',c.globalAlpha])
  }
  c.fillText=txt=>{if(txt==='A')foreground(c,'glyph')}
  return c
}})
for(const [id,art,artOn] of [['bare','none',false],['hud-frost','none',false],['relay','city',true],['relay','city',false]]){
  const theme=Object.freeze({id,art,artOn,bg:'#061421',hudFrame:id==='hud-frost'?id:undefined})
  const opts={theme,hud:true,overlayInputs:true,overlayPosition:'bottom-right',controllerStyle:'original'}
  for(const inputLayout of ['classic','pad','split','solo','actions']){
    for(const ghost of [true,false])for(const preview of [false,true]){
      for(const overlayOpacity of [100,65,1,0]){
        const expected=[inputLayout==='classic'&&!ghost?'face':'labels']
        if(inputLayout==='classic'){if(ghost)expected.push('glyph')}
        else expected.push(inputLayout==='actions'?'buttons':'pad')
        if(overlayOpacity){
          if(artOn)expected.push('art',['source-over',theme.bg,.6])
          expected.push(['destination-over',artOn?'art':theme.bg,overlayOpacity/100])
        }
        events.length=0
        frame(hd,source,{...opts,inputLayout,ghost,overlayOpacity},true,preview)
        assert.deepEqual(events,expected,inputLayout+' background at '+overlayOpacity+'%')
      }
    }
  }
}
// Reuse the same canvas for seeks, changing opacity, and artwork. A flat
// panel needs only one scratch surface. Neither pass may leak its state.
const video={videoWidth:640,videoHeight:360,readyState:4}
const calls=[];calls.layers=[]
const screen=canvas(...hd,video,calls)
const paint=(artOn,opacity,layout='classic')=>{
  const opts={theme:{bg:'#061421',art:artOn?'city':'none',artOn},inputLayout:layout,
    hud:true,overlayInputs:true,overlayOpacity:opacity}
  const input={x:0,y:0,cx:0,cy:0,buttons:0,l:0,r:0}
  context.Effects.draw(screen,video,{frame:0,input},opts)
}
const startCount=allocations
for(const alpha of [0,50,100,0])paint(false,alpha)
assert.equal(allocations-startCount,1)
paint(true,0)
assert.equal(allocations-startCount,1)
for(const alpha of [100,50,0,50])paint(true,alpha)
assert.equal(allocations-startCount,2)
assert(calls.layers.every(layer=>layer.a===1))
// Current-only Buttons with no held keys must not leave an empty backing.
vm.runInNewContext(html.split('<script id="barrel-actions">')[1].split('</script>')[0],context)
const count=calls.layers.length
paint(true,100,'actions')
assert.equal(calls.layers.length,count)
// A zero value must survive preferences, reopened saved looks and queue snapshots.
const editor=html.split('<script id="arcade-editor">')[1].split('</script>')[0]
const settings={clamp:(v,a,b)=>Math.max(a,Math.min(v,b))}
vm.runInNewContext(editor.slice(editor.indexOf('  const overlayPositions='),editor.indexOf('  function sourceDimensions(')),settings)
assert.equal(settings.overlayPrefs().overlayInputs,false)
assert.equal(settings.overlayPrefs().overlayOpacity,100)
for(const overlayOpacity of [100,65,1,0])assert.equal(settings.overlayPrefs({overlayOpacity}).overlayOpacity,overlayOpacity)
assert.match(editor,/optRange\('Background opacity [^']+','overlayOpacity',0,100,1\)/)
assert.match(editor,/const lookKeys9=\[[^\]]*'overlayOpacity'/)
console.log('PASS theme backing fades independently across all five layouts, preview, MP4 paints and preferences')
