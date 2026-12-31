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
assert.equal(Themes.active().id,'bare')
assert.equal(Themes.list()[0].name,'HUD Only')
assert.equal(Themes.list().filter(x=>x.art==='none').length,13)
assert.equal(new Set(Themes.list().map(t=>t.id)).size,Themes.list().length)
assert.equal(Pixel8.read('ghost'),'off')
assert.equal(Object.keys(Pixel8.labels)[0],'off')
for(const t of Themes.list()){
 assert.equal(t.artOn,false)
 assert.equal(Pixel8.opacity(Themes.get(t.id)),0)
}
const scene=Themes.get('relay')
assert.equal(scene.art,'city')
StudioPrefs.setItem('studio.v9.theme.showArt','1')
assert.equal(Pixel8.read('ghost'),'theme')
assert.equal(Themes.get('relay').artOn,true)
assert.equal(Themes.get('hud-frost').artOn,false)
assert.equal(scene.artOn,false,'changes cannot affect a frozen export')
Pixel8.remember('ghost','off')
assert.equal(Pixel8.read('ghost'),'off')
assert.equal(Pixel8.apply(Themes.active(),'off').artOn,false)
StudioPrefs.setItem('studio.v9.theme.showArt','0')
assert.equal(Themes.get('relay').artOn,false)
assert.equal(Themes.get('relay').art,'city')
const editorChoices=eval('('+source.slice(source.indexOf('function editorChoices('),source.indexOf('  const optSelect = '))+')')
global.StudioFormat={first:eval('('+source.slice(source.indexOf('function first(list,key)'),source.indexOf(' const forTool=tool=>'))+')')}
for(const m of ['ghost','clipper','montage','cinema','rhythm','vertical','broadcast','anatomy']){
 global.mode=m
 const choices=[['','Theme Studio'],...Themes.list().map(t=>[t.id,t.name])]
 assert.equal(editorChoices('themeId',choices)[0][0],'bare')
 assert.equal(choices[0][0],'')
 assert.equal(editorChoices('actionSteps',['2','3','4','5','6'])[0],'4')
 assert.equal(editorChoices('transition',['cut','fade','flash'])[0],'cut')
}
console.log('PASS 13 HUD presets, sticky Show art, default menu order and frozen exports')
