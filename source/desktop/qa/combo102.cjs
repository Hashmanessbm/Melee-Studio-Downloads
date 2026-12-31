'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const source=html.split('<script id="arcade-editor">')[1].split('</script>')[0]
function extract(start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length)
  assert(a>=0&&b>a,start)
  return source.slice(a,b)
}
const context=vm.createContext({
  window:{Themes:{active:()=>({id:'other'})}}, StudioFormat:{read:()=>'16:9'},
  Barrel8:{prefs:()=>({})},Pixel8:{read:()=>'theme'},workerJob:null,
  clipHits:()=>{throw Error('Manual cuts should never inspect replay hits')},
  project:{},timeline:{length:5}
})
vm.runInContext([
  extract('  const clamp =','  const esc ='),
  extract('  function compose(items','  const project ='),
  extract('  const comboFXBuffers','  function comboFXTitle('),
  extract('  function comboLevel(','  function comboEnvelope('),
  "const o=defaults('montage'), opts=()=>o",
  'this.api={compose,defaults,at,comboFXCamera,comboFXSplit,comboAudioSplit,comboMusicBounds,comboClipSound,o}'
].join('\n'),context)
const {compose,at,defaults,comboFXCamera,comboFXSplit,comboAudioSplit,comboMusicBounds,comboClipSound,o}=context.api
for(const [key,value] of Object.entries({hud:false,artLevel:'off',themeId:'bare',inputLayout:'actions',
    manualCombo:true,snap:'off',transition:'cut',cinema:false,rhythm:false,sfx:false,actionSticks:true})){
  assert.equal(o[key],value,key)
}
assert.equal(defaults('rhythm').snap,'impact')
assert.equal(defaults('cinema').cinema,true)
const track=context.project.track={get bpm(){throw Error('Unexpected BPM analysis')},buffer:{duration:12}}
const first={from:1,to:2,speed:.5,mark:1.25},second={from:4,to:7,speed:1}
const sequence=compose([first,second],{...o,snap:'impact',cinema:true},track)
assert.equal(sequence.beat,0)
assert.equal(sequence.length,5)
assert.equal(sequence.clips[0].impact,null)
assert.equal(sequence.segments.length,2)
assert.equal(at(sequence,1.5).source,1.75)
assert.equal(at(sequence,2).source,4)
const left={from:0,to:1,speed:1,comboClipFadeIn:.3,comboClipFadeOut:.2,comboFX:{
  fadeIn:4,fadeOut:6,keys:[{frame:10,zoom:100},{frame:110,zoom:200}],titles:[{text:'My cut',start:60}]}}
const right={...left,from:1,to:2}
comboFXSplit(left,right)
comboAudioSplit(left,right)
assert.equal(comboFXCamera(right.comboFX,60).zoom,150)
assert.equal(left.comboFX.fadeOut,0)
assert.equal(right.comboFX.fadeIn,0)
assert.equal(left.comboFX.fadeIn,4)
assert.equal(right.comboFX.fadeOut,6)
assert.equal(right.comboFX.titles[0].start,60)
right.comboFX.titles[0].text='Changed'
assert.equal(left.comboFX.titles[0].text,'My cut')
assert.equal(comboClipSound({item:right,start:1,end:2}).fadeOut,.2)
assert.equal(left.comboClipFadeOut,0)
assert.equal(right.comboClipFadeIn,0)
Object.assign(o,{comboMusicStart:4,comboMusicEnd:6,comboMusicOffset:1})
assert.equal(comboMusicBounds().stop,3)
o.comboMusicLoop=true
assert.equal(comboMusicBounds().stop,5)
console.log('PASS manual timing, isolated defaults, cut boundaries, camera, title, audio fades and music position')
