'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader'))
eval(script('arcade-awards').replace('window.Awards={mount};',
  'window.Awards={achievementTrigger};'))
eval(script('desktop-watch').replace('window.MatchWatch={attach,open,palette,syncPalette};',
  'window.MatchWatch={open,replayShortcut};'))

// A minimal element tree covers hits on nested SVGs and on the controls
// that stay independent of the rest of a badge.
function element(parent,...selectors){
  return {
    matches:q=>q.split(',').some(s=>selectors.includes(s)),
    closest(q){return this.matches(q)?this:parent?.closest(q)??null}
  }
}
const trigger=Awards.achievementTrigger
const card=element(null,'.aw-award.aw-earned')
const count=element(card,'button','[data-aw-count]')
card.querySelector=q=>{assert.equal(q,'[data-aw-count]');return count}
for(const hit of [card,element(card,'h3'),element(element(card,'.aw-icon'),'path'),
    element(card,'p'),count,element(count,'svg')])assert.equal(trigger(hit),count)
for(const ctl of ['button','input','select','a','.aw-history']){
  assert.equal(trigger(element(element(card,ctl),'span')),null)
}
assert(!trigger(element(element(null,'.aw-award'),'h3')))

const game={id:'abc',duration:100,me:{port:2,combos:[{startFrame:472,endFrame:622}]}}
const last=100*60-124
const view={battleView:'dots',battleCamera:'follow'}
for(const [frame,start,end] of [[-123,-123,56],[0,-123,179],[472,352,742],
    [500,352,742],[622,352,742],[1200,900,1379],[last,last-300,last]]){
  const result=MatchWatch.replayShortcut(game,frame,view)
  assert.equal(result.id,game.id)
  assert.equal(result.frame,frame)
  assert.equal(result.battleCamera,view.battleCamera)
  assert.equal(result.battleView,view.battleView)
  assert.deepEqual(result.range,{id:game.id,port:2,playhead:frame,name:'',startFrame:start,endFrame:end})
}
let notice
MatchWatch.open('gone',0,{games:[]},{toast:text=>{notice=text}})
assert.match(notice,/unavailable/i)
console.log('PASS earned card targets, independent controls, locked badges and precise replay handoff')
