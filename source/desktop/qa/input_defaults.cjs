'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
global.window=globalThis
global.ImageData=class {}
global.document={createElement:()=>({getContext:()=>({putImageData(){}})})}
eval(script('barrel-actions'))
const editor=script('arcade-editor')
const values=new Map()
const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
const giStyles=[['pastel'],['original'],['minimal']]
const overlayPrefs=s=>({overlayInputs:!!s.overlayInputs})
const Themes={list:()=>[{id:'bare'}]}
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
let selected
const opts=()=>selected
const api=eval('(()=>{'+editor.slice(editor.indexOf('  function giPreferences(){'),editor.indexOf('  function giState(item){'))+
  'return {read:giPreferences,write:giRemember}})()')
const shape=o=>[o.inputLayout,o.actionOrder,o.actionSticks]
const factory=['classic','current',false]
const old={inputLayout:'actions',actionOrder:'sequence',actionSticks:true,overlayInputs:true,trail:47}
const key='ghost-display-v3'
assert.deepEqual(shape(api.read()),factory)
values.set(key,JSON.stringify(old))
selected=api.read()
assert.deepEqual(shape(selected),factory)
assert.equal(selected.ghost,true)
assert.equal(selected.trail,47)
assert.equal(selected.overlayInputs,true)
// Selecting the prior defaults deliberately must survive subsequent launches.
Object.assign(selected,old)
api.write()
assert.deepEqual(shape(api.read()),shape(old))
for(const custom of [{actionOrder:'history'},{actionOrder:'current'},{actionSticks:false},
  {actionStyle:'line'},{actionIcons:'controller'},{actionSteps:'5'},{actionIPM:true}]){
  const adjusted={...old,...custom}
  values.set(key,JSON.stringify(adjusted))
  assert.deepEqual(shape(api.read()),shape(adjusted))
}
for(const inputLayout of ['classic','solo','split','pad','']){
  values.set(key,JSON.stringify({...old,inputLayout}))
  assert.equal(api.read().inputLayout,inputLayout)
}
assert(!html.includes('Buttons + sticks')&&!html.includes('Classic buttons'))
assert(editor.includes("optSelect('Layout','inputLayout',[['classic','Input display'],['actions','Buttons']"))
assert(editor.includes("optSelect('Order','actionOrder',[['current','Current inputs only']"))
console.log('PASS input layout names, order, Ghost factory migration, stick defaults and saved choices')
