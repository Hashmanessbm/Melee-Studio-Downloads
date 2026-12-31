// Regression checks on generated editor code, including detached export views.
'use strict'
const fs=require('fs'),assert=require('assert/strict'),vm=require('vm')
const page=fs.readFileSync(process.argv[2]||'app.html','utf8')
const editor=page.split('<script id="arcade-editor">')[1].split('</script>')[0]
function code(text,a,b){
 const i=text.indexOf(a),j=text.indexOf(b,i+1)
 assert(i>=0&&j>i,a)
 return text.slice(i,j)
}
const p1={port:1},p2={port:2},game={players:[p1,p2],winner:0,me:p2,opp:p1,id:'match',duration:120,name:'Game.slp'}
const project={items:[]},lookup=new Map([[game.id,game]])
const ctx=vm.createContext({
 project,api:{editorGame:id=>lookup.get(id),loadGame:async()=>{}},uid:()=>project.items.length+1,
 chosen:()=>project.items.find(c=>c.id===project.selected),clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),
 editorLookup:lookup,cache:new Map(),pool:new Map([[game.id,{raw:game,src:{}}]]),
 toast(){},Replays:{info:(_,g)=>g.me.port}
})
vm.runInContext(code(editor,'  const cardViews=', '  const showError =')+
 code(editor,'  async function link(id,target=', '  function musicFile(')+
 code(page,'function exportView(ids,','function selectEditorPlayer('),ctx)
;(async()=>{
 const clip=await ctx.link('match',null,600)
 assert.equal(await ctx.link('match',null,600),clip)
 clip.from+=1/60
 clip.clipName='A named cut'
 clip.typedName=true
 const later=await ctx.link('match',null,1510)
 assert.notEqual(clip,later)
 assert.equal(clip.clipName,'A named cut')
 assert.equal(Math.round(clip.from*60),424)
 later.replayPort=1
 assert.equal(ctx.gameOf(clip).me.port,2)
 assert.equal(ctx.gameOf(later).me.port,1)
 assert.equal(ctx.gameOf(later).win,true)
 const view=ctx.exportView(['match','match'])
 ctx.api=view
 lookup.clear()
 assert.equal(view.info('match',0,ctx.gameOf(clip)),2)
 assert.equal(view.info('match',0,ctx.gameOf(later)),1)
 assert.equal(view.editorGame('match',1).me,p1)
 assert.equal(view.editorGame('match',2).me,p2)
 assert.match(editor,/api\.info\(game\.id,replayTime,game\)/)
 assert.match(editor,/if\(cuts\.length>1\)return reviewCuts/)
 console.log('PASS Full Match draft isolation, per-card perspectives and frozen exports')
})().catch(e=>{console.error(e);process.exitCode=1})
