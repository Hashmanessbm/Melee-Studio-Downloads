// Exercise the generated overview with delayed native prefs and no library.
'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const src=fs.readFileSync(process.argv[2]||'app.html','utf8')
const start=src.indexOf('function home(root){'),end=src.indexOf('function go(id,focus=null){',start)
assert.ok(start>0&&end>start)
assert.doesNotMatch(src,/Rooftop arcade sign|rect\(421,45,45,74|rect\(435-o,54\+i/)
const prefs=new Map([['studio.v9.theme.showArt','1']])
let calls=0
const env={
 window:new EventTarget(),StudioPrefs:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},
 pool:new Map(),groups:[],demo:false,art:null,cleanup:null,ic:()=>'',
 panorama:()=>{calls++;return 'skyline'}
}
vm.runInNewContext(src.slice(start,end),env)
let plain=false
const toggle={},hero={style:{},classList:{toggle:(name,v)=>{assert.equal(name,'home-plain');plain=v}},
 querySelector:selector=>selector==='[data-home-art]'?toggle:null}
const root={querySelector:selector=>selector==='.hero'?hero:null}
function check(on){
 assert.equal(toggle.checked,on)
 assert.equal(plain,!on)
 assert.equal(hero.style.backgroundImage,on?'url(skyline)':'')
}
function received(value){
 prefs.set('studio.v9.home.art',value)
 env.window.dispatchEvent(new Event('studio-preferences-loaded'))
}
env.home(root)
assert.match(root.innerHTML,/type="checkbox"[^>]*data-home-art>Show art/)
assert.equal(calls,0)
check(false)
received('1')
check(true)
toggle.checked=false
toggle.onchange()
assert.equal(prefs.get('studio.v9.home.art'),'0')
assert.equal(prefs.get('studio.v9.theme.showArt'),'1')
check(false)
env.cleanup()
received('1')
check(false)
env.home(root)
check(true)
assert.equal(calls,1)
console.log('Home starts plain, restores its own setting and removes the old sign.')
