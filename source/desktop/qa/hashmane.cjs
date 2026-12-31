'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const source=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>source.split('<script id="'+id+'">')[1].split('</script>')[0]
global.window=globalThis
global.Image=class {async decode(){}}
const data=new Map()
global.localStorage=global.StudioPrefs={
 getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v))
}
eval(script('pixel8'))
eval(script('hud-frames'))
eval(script('arcade-themes'))
const vm=require('node:vm')
const doc=new EventTarget(),win=new EventTarget(),toasts=[]
doc.querySelector=()=>null
doc.querySelectorAll=()=>[]
global.dispatchEvent=win.dispatchEvent.bind(win)
const core=script('arcade-core')
const start=core.indexOf('// Match the code locally.')
assert.ok(start>=0)
const context={window:win,document:doc,HudFrames,tools:{home:true},mode:'montage',
 toast:text=>toasts.push(text),performance}
vm.runInNewContext(core.slice(start,core.indexOf('function help(){',start)),context)
function type(keys){
 const consumed=[]
 for(const key of keys){
   const event=Object.assign(new Event('keydown',{cancelable:true}),{key})
   if(!doc.dispatchEvent(event))consumed.push(key)
 }
 return consumed
}
const unlocked=()=>Themes.list().filter(t=>t.id==='hud-hashmane').length
assert.equal(unlocked(),0)
assert.equal(Themes.get('hud-hashmane').id,'bare')
doc.closest=()=>true
type('hashmane')
doc.closest=()=>false
type('hash')
win.dispatchEvent(new Event('blur'))
type('mane')
assert.equal(unlocked(),0)
assert.deepEqual(type('sm'),[])
assert.deepEqual(type('HaShMaNe'),['S','M'])
assert.equal(unlocked(),1)
const secret=Themes.get('hud-hashmane')
assert.equal(secret.hudFrame,secret.id)
assert.equal(secret.art,'none')
assert.equal(Themes.active().id,'bare')
assert.equal(Themes.list()[0].id,'bare')
type('hashmane')
assert.equal(toasts.length,1)
doc.closest=s=>s==='.brand'
const clicks=n=>{for(let i=0;i<n;i++)doc.dispatchEvent(new Event('click'))}
clicks(9)
doc.closest=()=>false
clicks(1)
doc.closest=s=>s==='.brand'
clicks(9)
assert.equal(toasts.length,1)
clicks(1)
assert.equal(toasts[1],'made with love by Hashmane <3')
assert.match(core,/<span class="guide-signature">Hashmane :\)<\/span>/)
console.log('PASS hidden HUD, one-time unlock, editing shortcuts, logo clicks and guide')
