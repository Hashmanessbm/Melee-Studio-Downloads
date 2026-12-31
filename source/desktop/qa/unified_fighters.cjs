'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(script('arcade-reader'))
eval(script('arcade-awards').replace('window.Awards={mount};',
  'window.Awards={fighterSelection,boardSummary,summarize,allFighters};'))
const {fighterSelection,boardSummary,summarize,allFighters}=Awards
const data=new Map(),profile='alts:player'
const store={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
const mount=(name=profile,demo=false)=>fighterSelection(store,demo,name)
const played=new Set(['Marth','Yoshi']),full=summarize([])
function check(view,selected,auto=false){
  const main=boardSummary(full,'main',view.forBoard('main',played)).bag
  const combos=boardSummary(full,'fighters',view.forBoard('fighters',played)).bag
  const base=boardSummary(full,'base',view.forBoard('base',played)).bag
  assert.equal(view.auto,auto)
  assert.equal(base.length,45)
  assert.deepEqual(main.filter(b=>!b.fighter),base)
  assert.deepEqual([...new Set(combos.map(b=>b.fighter))].sort(),[...selected].sort())
  assert.deepEqual(main.filter(b=>b.fighter),auto?[]:combos)
}
let view=mount()
check(view,played,true)
assert.deepEqual([...view.forBoard('fighters',new Set(['Fox']))],['Fox'])
assert.equal(data.size,0)
for(const names of [['Fox'],['Fox','Peach'],['Peach'],[],allFighters]){
  view.save(new Set(names))
  check(view,names)
  view=mount()
  check(view,names)
}
check(mount('code:PLAYER#1'),played,true)
check(mount(profile,true),played,true)
check(mount('alts:other'),played,true)

data.clear()
const legacy='studio.fighters.8.'+JSON.stringify([false,profile])
data.set(legacy,'["Zelda"]')
check(mount(),['Zelda'])
data.set(legacy+'.main','["Fox","Fox","missing","Falco"]')
check(mount(),['Fox','Falco'])
data.set(legacy+'.main','[]')
check(mount(),[])
data.set(legacy+'.main','broken')
check(mount(),['Zelda'])
data.set(legacy+'.main','["Peach"]')
assert.equal(data.size,2)
mount().save(new Set())
check(mount(),[])
mount().save(null)
check(mount(),played,true)
assert.equal(data.get(legacy+'.main'),'["Peach"]')
console.log('PASS shared fighter picks, 26 fighters, Base, Clear, Auto, profiles and legacy settings')
