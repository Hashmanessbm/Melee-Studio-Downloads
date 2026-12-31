'use strict'
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict')
const raw=fs.readFileSync(process.argv[2]||'app.html','utf8')
const combos=raw.split('<script id="desktop-combos">')[1].split('</script>')[0]
const win={addEventListener(){}}
const ctx={document:{querySelector:()=>null},window:win,Date,Desktop:{},ClipShelf:{refresh:async()=>{}}}
vm.runInNewContext(combos.replace('badge,pick,useRules','badge,pick,useRules,handle,check:()=>({seen,waiting,recheck9,message})'),ctx)
const queue=win.FinderQueue
async function run(){
 await queue.handle({state:'storage',message:'Limit',key:'alpha'})
 let s=queue.check()
 assert(s.waiting && s.recheck9>Date.now() && s.message==='Limit')
 assert(!s.seen.has('alpha'))
 await queue.handle({state:'done',key:'alpha'})
 assert(queue.check().seen.has('alpha'))
 await queue.handle({state:'skipped',key:'beta'})
 assert(queue.check().seen.has('beta'))
 const a={code:'PLAYER'},b={code:'RIVAL'}
 const first={id:1,me:a,opp:b,win:true}
 const second={id:2,me:b,opp:a,win:true}
 const items=[first,first,second,first,{...first,id:3}].map(g=>({g}))
 items[2].set9={tag:'Rival'}
 const script=raw.slice(raw.indexOf('function suggestSet9()'),raw.indexOf('function modeSettings()'))
 vm.runInNewContext(script+'\nsuggestSet9()', {project:{items},api:{toast(){}},gameOf:x=>x.g})
 assert.deepEqual(items.map(x=>[x.set9.wins,x.set9.losses]),[[0,0],[0,0],[0,1],[0,0],[1,1]])
 assert.equal(items[2].set9.tag,'Rival')
 console.log('PASS storage hold, completed picks, repeated games and reversed perspectives')
}
run().catch(e=>{console.error(e);process.exitCode=1})
