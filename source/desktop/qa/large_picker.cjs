'use strict'
// Use the packaged menu and perspective code with synthetic, distinct players.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const core=html.split('<script id="arcade-core">')[1].split('</script>')[0]
const start=core.indexOf('// Profiles are views'),end=core.indexOf('function editAccounts(',start)
assert.ok(start>0&&end>start)
const controls=new Map(),pool=new Map(),api={}
const $=s=>{
 if(!controls.has(s))controls.set(s,{selectedOptions:[]})
 return controls.get(s)
}
const editorPorts=new Map(),lookup=new Map(),editorLookup=new Map()
const ctx=vm.createContext({pool,api,$,document:{addEventListener(){}},editorPorts,lookup,editorLookup,
 demo:false,restoring:false,player:'',savedPlayer:'',esc:String})
vm.runInContext(core.slice(start,end),ctx)
function make(i){
 const tag='Rival'+String(i).padStart(5,'0')
 return {id:'id'+i,name:tag,date:String(i).padStart(5,'0'),stage:'Dream Land',winner:0,players:[
  {port:1,code:'R#'+i,tag},{port:2,code:'P#1',tag:'Main'}
 ]}
}
for(let i=1;i<=2000;i++)pool.set('id'+i,{raw:make(i)})
ctx.refresh()
assert.equal(ctx.player,'code:P#1')
assert.equal(api.matchChoices(api.games,null,'open').length,2000)
pool.set('id2001',{raw:make(2001)})
ctx.refresh()
const full=api.games
assert.equal(full.length,2001)
assert.equal(full[0].id,'id2001')
assert.equal(full.at(-1).id,'id1')
for(const kind of ['open','editor','link']){
 const rows=api.matchChoices(full,full.at(-1),kind)
 assert.ok(rows.length<100)
 assert.match(rows[0][1],/Search all/)
 assert.equal(rows.filter(([k])=>k==='id1').length,1)
}
const menu=api.opponentMenu(full,'Rival02000')
assert.ok(menu.choices.length<100)
assert.ok(menu.choices.some(([key])=>key==='Rival02000'))
assert.equal(menu.open({value:'Rival02000'},''),false)
ctx.player='code:R#2000'
ctx.refresh()
assert.equal(api.games.length,1)
assert.equal(api.games[0].win,true)
assert.ok($('#player').innerHTML.match(/<option /g).length<100)
assert.ok($('#player').innerHTML.includes('code:R#2000'))
assert.equal($('#navCount').textContent,(2001).toLocaleString())
assert.match($('#navCount').title,/1 for this player$/)
// A group can have no visible matches while the library is populated.
// Browse the entire catalog, preview an entry and preserve the selection.
vm.runInContext("profiles.groups=[{id:'absent',name:'Absent',codes:['NA#42'],tags:[]}];player='alts:absent';refresh()",ctx)
assert.equal(api.games.length,0)
assert.equal($('#navCount').textContent,(2001).toLocaleString())
let previewed,closed=false
const elements={input:{focus(){}},'[data-lp-prev]':{},'[data-lp-next]':{},'.lp-list':{},'[role=status]':{}}
ctx.pop={querySelector:()=>({querySelector:key=>elements[key]})}
ctx.modal=title=>assert.equal(title,'All replays')
ctx.closeModal=()=>{closed=true}
ctx.openGame=id=>{previewed=id}
api.editorGame=id=>editorLookup.get(id)
ctx.searchChoices({isConnected:true},'library')
const results=elements['.lp-list']
assert.equal(results.innerHTML.match(/data-lp-row/g).length,36)
assert.equal(elements['[role=status]'].textContent,'1–36 of '+(2001).toLocaleString())
elements['[data-lp-next]'].onclick()
assert.match(results.innerHTML,/data-lp-row="36"/)
results.onclick({target:{closest:()=>({dataset:{lpRow:'36'}})}})
assert.equal(previewed,api.editorGames[36].id)
assert.equal(closed,true)
assert.equal(ctx.player,'alts:absent')
assert.equal(api.games.length,0)
// A linked match counts once. A preferred port affects only the editor.
editorPorts.set('id2000',2)
vm.runInContext("profiles.groups=[{id:'pair',name:'Pair',codes:['R#2000','P#1'],tags:[]}];player='alts:pair';refresh()",ctx)
assert.equal(api.games.length,2001)
assert.equal(lookup.get('id2000').me.port,1)
assert.equal(editorLookup.get('id2000').me.port,2)
assert.match($('#player').innerHTML,/Pair \(2001\)/)
assert.strictEqual(editorLookup.get('id1').me,pool.get('id1').raw.players[1])
// New summaries with unchanged library size must invalidate cached rows.
pool.get('id1').raw={...make(1),name:'Repaired',date:'99999'}
ctx.refresh()
assert.equal(api.editorGames[0].name,'Repaired')
assert.equal(api.games[0].name,'Repaired')
const games=[{...full[0],duration:5,date:'2026-08-22',win:true},
             {...full[1],duration:2,date:'2026-08-01',win:false},
             {...full[2],duration:7,date:'',win:null}]
const matches=(q='',result='',order='new')=>ctx.libraryMatches(games,q,result,order)
assert.strictEqual(matches(),games)
assert.deepEqual(matches('NO SUcH GAME, R#2000'),[games[1]])
assert.deepEqual(matches('２０２６-０８','true'),[games[0]])
assert.deepEqual(matches('','null'),[games[2]])
assert.deepEqual(matches('','','old').map(g=>g.duration),[2,5,7])
assert.deepEqual(matches('','','long').map(g=>g.duration),[7,5,2])
assert.deepEqual(games.map(g=>g.duration),[5,2,7])
console.log('PASS bounded replay, player and opponent menus, linked perspectives, ordering and replacement')
