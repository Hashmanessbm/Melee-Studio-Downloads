'use strict'
// Run the generated shelf and project writers against an in-memory vault.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const nop=()=>{},operations=[],notices=[],sources=new Map(),files=new Map()
const privateGame={id:'a'.repeat(64),me:{port:1}},sharedGame={id:'b'.repeat(64),me:{port:1}}
const item=(game)=>({gameId:game?.id,name:'test',file:new File(['vid'],'input.mp4'),giAudio:new File(['wav'],'input.wav'),speed:1,offset:0})
const project={items:[],track:null},statusNode={}
const env={project,File,Event,structuredClone,performance,root:{},mode:'montage',live:1,job:null,record:null,battleSession:null,
  document:{createElement:()=>({setAttribute:nop}),querySelector:()=>null},dispatchEvent:nop,
  api:{getReplayFile:id=>sources.get(id),replayFile:async id=>files.get(id),toast:t=>notices.push(t)},
  opts:()=>({}),index:()=>0,chosen:()=>project.items[0],$:()=>null,timeline:{length:1},
  gameOf:x=>[privateGame,sharedGame].find(g=>g.id===x.gameId),busy:async (_,fn)=>fn(),
  Desktop:{shared:true,async vault(op,body){
    operations.push(op)
    if(op.startsWith('upload?kind='))return {key:op.slice(12)+'-'+operations.length}
    if(op==='put')return {...JSON.parse(body),id:'example',revision:1}
    if(op==='projects')return {name:JSON.parse(body).name}
    throw Error('Unexpected vault operation')
  }}}
env.window=env
vm.createContext(env)
vm.runInContext(script('desktop-shelf').replace('let api,editions','let api=window.api,editions'),env)
const editor=script('arcade-editor'),at=editor.indexOf('const comboProjects=(()=>{')
const end=editor.indexOf('return {mount,save,reset,close};',at)
assert(at>=0&&end>at)
vm.runInContext(editor.slice(at,end)+'return {write,setup(d){dialog=d}}})();window.combo=comboProjects;',env)
env.combo.setup({open:true,setAttribute:nop,removeAttribute:nop,close:nop,querySelector:()=>statusNode})
async function run(){
  const privateSource={key:'replay-'+privateGame.id,name:'private.slp'}
  const sharedSource={key:'replay-'+sharedGame.id,name:'shared.slp',shared:true}
  sources.set(privateGame.id,privateSource);sources.set(sharedGame.id,sharedSource)
  files.set(privateGame.id,new File(['local'],'private.slp'))
  env.Desktop.sharedReplay=async source=>{
    assert.strictEqual(source,sharedSource)
    return new Blob(['installed'])
  }
  const shelf=env.ClipShelf
  const leased=await shelf.load(sharedSource)
  files.set(sharedGame.id,leased)
  await assert.rejects(shelf.asset('replay',leased),/private|read.only/i)
  const save=(game,clip=item(game))=>shelf.save({item:clip,game,name:'test',from:0,to:1})
  await assert.rejects(save(sharedGame),/private|read.only/i)
  assert.deepEqual(operations,[],'a rejected replay staged other clip media')
  project.items=[item(privateGame),item(sharedGame)]
  await env.combo.write('mixed',false)
  assert.match(statusNode.textContent,/private|read.only/i)
  assert.deepEqual(operations,[],'a late shared replay orphaned earlier project media')
  // A catalog can change while a read is pending. Loaded bytes retain
  // their provenance even after the metadata is no longer present.
  sources.delete(sharedGame.id)
  await assert.rejects(save(sharedGame),/private|read.only/i)
  project.items=[item(sharedGame)]
  await env.combo.write('stale source',false)
  assert.match(statusNode.textContent,/private|read.only/i)
  assert.deepEqual(operations,[])
  await save(null)
  assert(operations.includes('put'),'standalone private media could not be saved')
  operations.length=0
  project.items=[item(privateGame)]
  await env.combo.write('private',false)
  assert.equal(operations.at(-1),'projects','a private project could not be saved')
  console.log('PASS shared replay safeguards before clip and project uploads, private saves preserved')
}
run().catch(error=>{console.error(error);process.exitCode=1})
