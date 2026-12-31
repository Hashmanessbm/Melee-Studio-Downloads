'use strict'
const fs=require('node:fs'), assert=require('node:assert/strict'), vm=require('node:vm')
const page=fs.readFileSync(process.argv[2]||'app.html','utf8')
const browser=page.split('<script id="ghost-combos">')[1].split('</script>')[0]
const win={}
vm.runInNewContext(browser.replace('return {attach};','return {attach,ordered};'),{window:win})
const {ordered}=win.GhostCombos
const rows=[
  {name:'A vs B • Dream Land • Up Tilt',speed:null,hits:1,damage:8,c:{killed:true}},
  {name:'B vs C • Battlefield • Shine',speed:0,hits:4,damage:19,c:{killed:false}},
  {name:'A vs C • Dream Land • Up Air',speed:387,hits:2,damage:32,c:{killed:false}}
]
const results=(sort,query='')=>ordered(rows,query,sort,h=>h.name,h=>h.speed).map(h=>h.hits)
assert.deepEqual(results('ipm'),[2,4,1])
assert.deepEqual(results('low'),[4,2,1])
assert.deepEqual(results('hits','DREAM up'),[2,1])
assert.deepEqual(results('ko'),[1,2,4])
assert.deepEqual(results('name','up-air'),[2])
assert.deepEqual(results('finder','side b'),[])
assert.deepEqual(results('finder'),[1,4,2])
assert(!browser.includes('prepareGame('))
console.log('PASS Ghost combo picker search, unknown IPM, filtering and stable order')
