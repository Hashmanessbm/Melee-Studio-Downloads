'use strict'
// Drive the packaged import, preview and fixed export with a local in-memory
// replay. Each decoded image has an independent frame number and each port
// writes its own stick and button sequence in the pre-frame command.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const editor=script('arcade-editor')
function part(start,end){
  const a=editor.indexOf(start),b=editor.indexOf(end,a+1)
  assert(a>=0&&b>a,start)
  return editor.slice(a,b)
}
const noop=()=>{},clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const reader={TextDecoder}
vm.runInNewContext(script('arcade-reader'),reader)
const frames=7949
function fixture(){
  const sizes=[[54,245],[55,59],[56,34]]
  const start=17+sizes.length*3
  const file=Buffer.alloc(start+245+frames*2*(59+34))
  file[0]=123;file[15]=53;file[16]=1+sizes.length*3
  for(const [i,[cmd,size]] of sizes.entries()){
    file[17+i*3]=cmd;file.writeUInt16BE(size-1,18+i*3)
  }
  file[start]=54
  file[start+102+36]=file[start+102+72]=3
  let p=start+245
  for(let i=0;i<frames;i++)for(const k of [0,3]){
    file[p]=55;file.writeInt32BE(i-123,p+1);file[p+5]=k
    file.writeFloatBE((i%16)/16,p+25);file.writeUInt16BE((i*5+k)%11<4?(k?512:256):0,p+49)
    p+=59
    file[p]=56;file.writeInt32BE(i-123,p+1);file[p+5]=k;file[p+9]=14+(i%2);p+=34
  }
  return reader.Replays.index(file.buffer,'match.slp')
}
const src=fixture()
const game={id:'a',name:'match.slp',duration:src.duration,players:src.players,me:src.players[0],opp:src.players[1]}
const display={transition:'cut',hud:true},pictures=[]
const project={items:[]},selected=()=>project.items.find(x=>x.id===project.selected)
// Exercise the real floating overlay and inspect lit labels, including neutral
// frames. The only simulated operations here are the browser's canvas calls.
const pressed=[]
const context=()=>new Proxy({canvas:{width:1280,height:720},globalAlpha:1,
  fillText(name){if(this.fillStyle==='#07131a'&&['A','B'].includes(name))pressed.push(name)}
},{get:(o,k)=>k in o?o[k]:noop})
const painter=context(),effects={window:{},Pixel8:{apply:t=>t},document:{createElement:()=>({getContext:context})}}
vm.runInNewContext(script('arcade-effects'),effects)
const sim={
  giCancel:noop,applySavedLook:noop,uid:()=> 'test',project,mode:'ghost',clamp,opts:()=>display,ctx:{canvas:{}},currentTheme:null,
  gi:{},giUpdate:noop,releaseReplay:noop,currentSource:x=>x?.from||0,showError:e=>{throw e},live:1,job:null,root:{},record:null,active:null,
  byId:id=>project.items.find(x=>x.id===id),chosen:selected,index:x=>project.items.indexOf(x),
  note:noop,refresh:noop,loadingCards:new Set(),stop:noop,$:noop,
  api:{toast:noop,getReplayFile:()=>true,editorGame:()=>game,loadGame:noop,selectEditorPlayer:noop,
    info:(_,t,g)=>reader.Replays.info(src,g,t)},
  loadVideo:async file=>({file,id:'video',name:file.name,video:{},duration:file.size/60,
    from:0,to:file.size/60,speed:1,gameId:'',offset:0}),
  battleKind:()=>'video',rebuild(){sim.timeline=sim.compose(project.items,display)},
  window:{Effects:{draw(_,image,info,o){
    if(display.overlayInputs){
      effects.window.Effects.draw(painter,{width:1280,height:720},info,o)
      assert.deepEqual(pressed.splice(0),info.input.buttons?[info.port===1?'A':'B']:[])
    }
    pictures.push([image.local,info.frame,info.port,info.input?.buttons,info.input?.x])}}},
  workerJob:{check:noop},seekToken:0,performance,document:{fonts:{}},
  Desktop:{tuning:{},recordExport:noop},ClipShelf:{load:f=>f,matches:()=>[],clean:t=>t},
  ClipDecoder:async()=>({close:noop,get:t=>({local:Math.floor(t*60+1e-6)})}),
  ClipMP4:{async encode({frames,paint}){for(let i=0;i<frames;i++)await paint(i,i/60);return {}}},
  saveBlob:()=>true
}
vm.runInNewContext(
  part('function compose(items,','const defaults =')+
  part('const cardViews=','const showError')+
  part('function clipHits(item)','const loadingCards=')+
  part('function draw(t,sample=','async function seekVideo')+
  part('async function fixedRender(','const fileBase=')+
  part('async function link(id,','function selectClip(')+
  part('function giReplayRange(','const giStyles=')+
  part('function giState(','let gi=null;')+
  part('async function openShared(row)','function clipperTools(')+
  part('function rememberTitle(','async function saveCut(')+
  part('const takeFields=','async function battleChoose(')+
  part('function giGoFrame(','function giSeek('),sim)
function select(...items){
  project.items=items
  project.selected=items.at(-1).id
  sim.rebuild()
}
let checked=0
async function verify(item,origin,port){
  select(item)
  sim.gi={item,state:{}}
  const a=Math.round(item.from*60),b=Math.round(item.to*60)-1
  const expected=local=>{
    const i=origin+local
    return [local,i-123,port,(i*5+port-1)%11<4?(port===4?512:256):0,(i%16)/16]
  }
  // Include both directions, source context outside a trim and both endpoints.
  for(const frame of [b,a,0,b-1,a+1,a]){
    item.video.local=frame
    sim.giGoFrame(frame)
    assert.deepEqual(pictures.pop(),expected(frame),'preview at source F'+frame)
    checked++
  }
  assert(await sim.fixedRender([item],'fixture'))
  assert.equal(pictures.length,b-a+1)
  for(let i=a;i<=b;i++){
    assert.deepEqual(pictures[i-a],expected(i),'MP4 paint at source F'+i)
    checked++
  }
  pictures.length=0
}
const replay=(port,first)=>({id:'selected',gameId:game.id,replayPort:port,from:first/60,to:(first+131)/60,
  offset:0,speed:1,duration:game.duration})
const movie=size=>({name:'match.mp4',type:'video/mp4',size,lastModified:1})
;(async()=>{
  for(const port of [1,4]){
    // A generated whole replay and a Finder trim with two seconds of context.
    const whole={...replay(port,0),to:game.duration,video:{},giGenerated:true}
    await verify(whole,0,port)
    const combo={...replay(port,3600),finderKey:'combo'}
    const state={frame:3600},cut=sim.giFinderCut(combo,game)
    sim.giInstallCut(combo,state,cut,cut.last-cut.first+1)
    combo.video={}
    assert.equal(state.frame,120)
    await verify(combo,3480,port)

    // A long Finder highlight ending on the last frame gets only the
    // leading context. Its first replay frame is not the clip's first frame.
    project.items=[]
    const range={id:game.id,startFrame:frames-124-501,endFrame:frames-124,port}
    const finder=await sim.giFinderItem({id:game.id,range})
    sim.giApplySelection(finder,range)
    const selection=sim.giFinderCut(finder,game)
    const st=sim.giState(finder)
    st.frame=range.startFrame+123
    sim.giInstallCut(finder,st,selection,selection.last-selection.first+1)
    finder.video={}
    assert.equal(st.frame,120)
    assert.equal(Math.round(finder.duration*60),622)
    display.overlayInputs=true
    display.ghost=true
    await verify(finder,frames-622,port)
    // Reopen the same bounds from Shared clips. Its origin, trim, and
    // explicit player are authoritative even if another player is active.
    project.items=[]
    const saved={id:'saved',name:'Combo',replay:{key:'replay-'+game.id},video:movie(622),
      segment:true,from:120,to:621,port,speed:1,view:'dolphin',offset:(frames-622)/60}
    assert(await sim.openShared(saved))
    const reopened=selected()
    assert.equal(sim.giState(reopened).frame,120)
    await verify(reopened,frames-622,port)
    display.overlayInputs=false
    display.ghost=false
    // Reimport a clean Studio source with two extra seconds of gameplay.
    // Preserve those pictures and relocate the selection inside the file.
    const capture={...movie(622),name:'Capture_20260101_120000_abc123_F7204-F7825.mp4'}
    select({...replay(port,frames-502),to:game.duration})
    await sim.addFiles([capture])
    const source=selected()
    assert.deepEqual([source.from,source.to],[2,622/60])
    await verify(source,frames-622,port)
    // Also handle the Link a replay picker, where there is no prior card.
    const linked=await sim.loadVideo(capture)
    await sim.link(game.id,linked)
    assert.equal(linked.offset,(frames-622)/60)
    linked.offset=5
    await sim.link(game.id,linked)
    assert.equal(linked.offset,5)
    for(const ambiguous of [{...capture,size:621},{...capture,name:'other_F7204-F7825.mp4'},
        {...capture,name:'Capture_20260101_120000_abc123_F7205-F7826.mp4'}]){
      const imported=await sim.loadVideo(ambiguous)
      await sim.link(game.id,imported)
      assert.equal(imported.offset,0)
    }
    // Pair a complete recording with a selection one minute into the replay.
    select(replay(port,3600))
    await sim.addFiles([movie(frames)])
    const attached=selected()
    assert.equal(attached.offset,0,'full recording must not start at the green handle')
    assert.deepEqual([attached.from,attached.to],[3600/60,3731/60])
    await verify(attached,0,port)

    // A short matching recording still begins at the selected replay frame.
    // If multiple cards share the same match, use the selected one.
    const other={...replay(port===1?4:1,700),id:'other'}
    select(other,replay(port,3600))
    await sim.addFiles([movie(131)])
    assert(project.items.includes(other))
    const short=selected()
    await verify(short,3600,port)
    // Re-dropping an already linked file cannot replace a manual adjustment
    // with the trim or port of a different open card of the same replay.
    short.offset=3597/60
    select(other,short)
    await sim.addFiles([short.file])
    assert(project.items.includes(other))
    await verify(short,3597,port)
    // Comparing the linked source to a full Dolphin take and back keeps
    // the same replay selection as well as the user's sync adjustment.
    sim.switchTake(short,{video:{},duration:game.duration,giGenerated:true,offset:0})
    await verify(short,0,port)
    sim.switchTake(short,short.otherTake)
    await verify(short,3597,port)
  }
  console.log('PASS Ghost replay origins and player sync on preview seeks and fixed MP4 paints:',checked,'samples')
})().catch(e=>{console.error(e);process.exitCode=1})
