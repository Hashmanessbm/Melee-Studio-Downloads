'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const game={id:'e'.repeat(64),me:{port:2}},h={game,start:235,end:360,last:539}
const row={id:'ac06'+'0'.repeat(36),revision:1,name:'My combo',player:'P2',opponent:'P1',
 autoKey:[game.id,2,h.start,h.end].join(':'),autoFrames:360,port:2,segment:true,offset:5,
 from:58,to:183,speed:1,view:'dolphin',video:{key:'video-'+'a'.repeat(64),name:'combo.mp4'},
 replay:{key:'replay-'+game.id,name:'Game.slp'}}
const other={...row,id:'other',port:1,autoKey:[game.id,1,h.start,h.end].join(':')}
const records=[row,other,...[
 {autoKey:''},{video:null},{replay:null},{deleted:true},{port:1},{from:-1},{to:360},
 {replay:{key:'replay-'+'f'.repeat(64)}}
].map((change,i)=>({...row,id:'bad'+i,autoKey:row.autoKey+i,...change}))]
let rows=records,offline=false,imports=0,opened=0,changed=0,loaded=false,selected=1,quickChecks=0
const project={items:[]},timeline={},notices=[],noop=()=>{}
const api={getReplayFile:()=>loaded,editorGame:()=>loaded&&{id:game.id,me:{port:selected}},
 async importFiles([file]){assert.equal(file.name,'Game.slp');loaded=true;imports++;return [game.id]},
 selectEditorPlayer(id,port){assert.equal(id,game.id);selected=port},
 loadGame:id=>assert.equal(id,game.id),toast:m=>notices.push(m)}
const env={api,project,timeline,performance,File,Event,
 document:{createElement:()=>({setAttribute:noop}),querySelector:s=>s==='.ed-root'},
 location:{hash:'#ghost'},addEventListener:noop,dispatchEvent:e=>{if(e.type==='clips-changed')changed++},
 Desktop:{
  async vault(op){
   if(offline)throw Error('Storage offline')
   if(op.startsWith('list')){
    const version=rows===records?'first':'edited'
    if(op.endsWith('since='+version)){quickChecks++;return {version}}
    return {rows,version}
   }
   if(op==='asset?key='+row.replay.key)return new Blob(['slp'])
   throw Error('Unexpected request '+op)
  },
  refreshPerformance:()=>({profile:'balanced'}),
  streamFile:source=>{assert.equal(source.key,row.video.key);return source}
 },
 live:1,root:{},record:null,gi:{},job:null,mode:'ghost',giCancel:noop,applySavedLook:noop,
 busy:async(_,fn)=>{try{await fn()}catch(e){notices.push(e.message)}},
 loadVideo:file=>({file,video:true,id:++opened,duration:6.5}),index:x=>project.items.indexOf(x),
 rememberTitle:(x,r)=>{x.savedClip=r},giState:x=>x.state={},dispose:noop,
 cutFrames:x=>({from:Math.round(x.from*60),to:Math.round(x.to*60)-1}),
 rebuild:()=>{timeline.clips=project.items.map(()=>({start:0}))}}
env.window=env
vm.createContext(env)
vm.runInContext(script('desktop-shelf').replace('let api,editions','let api=window.api,editions'),env)
vm.runInContext(script('desktop-combos'),env)
const editor=script('arcade-editor')
vm.runInContext(editor.slice(editor.indexOf('  async function openShared(row)'),editor.indexOf('  function clipperTools()'))+';window.Editor={openShared}',env)
const {ClipShelf:s,FinderQueue:q}=env
async function run(){
 assert(await s.refresh())
 assert.equal(changed,1)
 assert.deepEqual([...s.readyCombos()],[row,other])
 assert.equal(q.row(h),row)
 assert.equal(q.row({...h,start:h.start-1}),undefined)
 assert.equal(q.row({...h,game:{...game,me:{port:1}}}),other)
 const exact=q.source(h,{start:227,end:400})
 assert.deepEqual([exact.from,exact.to],[50,223])
 assert.equal(q.source(h,{start:176,end:230}),undefined)
 assert.equal(q.source(h,{start:235,end:537}),undefined)
 assert.equal(q.source(h,{start:235,end:539}).to,359)
 assert.equal(q.source(h,{start:537,end:539}),undefined)
 assert.equal(await s.openReady(exact),true)
 assert.equal(selected,2)
 assert.equal(imports,1)
 assert.equal(quickChecks,1)
 const item=project.items[0]
 assert.deepEqual([item.duration,item.offset,item.state.frame,item.state.status],[6,5,50,'ready'])
 assert.deepEqual(env.cutFrames(item),{from:50,to:223})
 assert.equal(await s.openReady(other),true)
 assert.equal(selected,1)
 assert.equal(imports,1)
 assert.equal(await s.openReady({...row,to:360}),false)
 rows=[{...row,revision:2,name:'Renamed'}]
 assert.equal(await s.openReady(row),false)
 assert.equal(s.readyCombos()[0].name,'Renamed')
 assert.equal(await s.openReady(other),false)
 offline=true
 assert.equal(await s.openReady(rows[0]),false)
 assert.equal(s.error,'Storage offline')
 assert.equal(opened,2)
 console.log('PASS auto-rendered combo lists, player and frame matching, saved footage, replay restore and stale picks')
}
run().catch(e=>{console.error(e);process.exitCode=1})
