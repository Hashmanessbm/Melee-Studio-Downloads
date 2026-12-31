'use strict'
const fs=require('fs'),assert=require('node:assert/strict')
global.window=globalThis
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const body=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(body('arcade-reader'))
eval(body('arcade-awards').replace('window.Awards={mount};','window.Awards={mount,summarize,boardSummary,signatureBadges};'))
const {summarize,boardSummary,signatureBadges}=Awards
const all=summarize([]).bag
assert.equal(new Set(all.map(b=>b.title)).size,258,'duplicate title')
assert.equal(signatureBadges.size,26)
assert(!body('arcade-awards').includes('Signature moves'))
for(const [who,b] of signatureBadges){
 const p={...Replays.newStats(),character:who,port:1,startStocks:4,stocks:4}
 const o={...Replays.newStats(),character:'Ice Climbers',port:2,startStocks:4,stocks:3}
 const g={me:p,opp:o,id:'one',duration:110,win:false,stage:'Dream Land'}
 const result=()=>summarize([{g,t:100}])
 const earned=()=>result().bag.find(x=>x.id===b.id).earned
 const ev={frame:67,move:b.move,damage:20,attackState:b.kind==='thunder'?361:372}
 const c={events:[ev],moves:[b.move],startFrame:67,endFrame:88,killed:true,damage:20,hits:1}
 if(b.kind!=='cape')p.combos.push(c)
 if(b.kind==='three'){assert(!earned());p.combos.push({...c},{...c})}
 if(b.kind==='cape'){assert(!earned());p.sheetFrame=67}
 assert(earned(),who+' fails '+b.kind)
 assert(!boardSummary(result(),'base',new Set([who])).bag.some(x=>x.id===b.id))
 assert(boardSummary(result(),'main',new Set([who])).bag.some(x=>x.id===b.id))
 assert(!boardSummary(result(),'main',new Set()).bag.some(x=>x.id===b.id))
 p.character=who==='Fox'?'Samus':'Fox';assert(!earned());p.character=who
 if(b.kind==='nine'||b.kind==='thunder'){ev.attackState=14;assert(!earned())}
 if(b.kind==='kick'||b.kind==='heavy'){ev.damage=6;assert(!earned())}
 if(b.kind==='ko'){c.killed=false;assert(!earned())}
}
// Synthetic binary frame fixtures cover post-frame flags, port numbers,
// item identity, missing owner fields, and revisions of earlier frames.
function sheet({state=345,flag=16,owner=2,before=0,id=29,rollback=false,size=45,doc=2}={}){
 const sizes={54:761,55:67,56:85,57:7,58:13,59:size,60:9}
 const table=Buffer.alloc(17+Object.keys(sizes).length*3)
 table[0]=123;table[15]=53;table[16]=table.length-16
 let at=17
 for(const [key,n] of Object.entries(sizes)){table[at]=+key;table.writeUInt16BE(n-1,at+1);at+=3}
 const packets=[table]
 function make(cmd,f=0){
  const b=Buffer.alloc(sizes[cmd]);b[0]=cmd;b.writeInt32BE(f,1);packets.push(b);return b
 }
 const header=make(54)
 header[1]=3;header[2]=18;header.writeUInt16BE(31,19)
 for(let i=0;i<4;i++){
  const base=101+i*36
  header[base]=i===doc?22:2;header[base+1]=(i===0||i===doc)?0:3;header[base+2]=4
 }
 function frame(f,transfer){
  make(58,f)
  for(const port of [0,doc])make(55,f)[5]=port
  if(f===1||f===2){
   const item=make(59,f);item.writeUInt16BE(54,5)
   item.writeUInt32BE(f===1?29:id,34)
   if(size>=43)item.writeInt8(f===1?before:transfer,42)
  }
  for(const port of [0,doc]){
   const r=make(56,f);r[5]=port;r[7]=port===doc?21:1
   r.writeUInt16BE(port===doc&&f===2?state:14,8);r[33]=4;r[38]=port===doc&&f===2?flag:0
  }
  make(60,f)
 }
 for(let i=-123;i<4;i++)frame(i,owner)
 if(rollback)for(let i=1;i<4;i++)frame(i,0)
 make(57)
 const data=Buffer.concat(packets);data.writeUInt32BE(data.length-15,11)
 return data
}
function frame(options){
 const b=sheet(options)
 const p=Replays.summarize(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'test.slp','test').players[1]
 assert.equal(p.character,'Dr. Mario')
 return p.sheetFrame
}
assert.equal(frame({}),2);assert.equal(frame({state:346}),2)
assert.equal(frame({doc:3,owner:3}),2)
for(const option of [{owner:0},{before:-1},{state:178},{owner:-1},{id:30},{rollback:true},{flag:0},{size:42}])assert.equal(frame(option),undefined,JSON.stringify(option))
if(process.argv[3])fs.writeFileSync(process.argv[3],sheet())
console.log('PASS 26 signature badges, 258 unique titles, ground and air Super Sheet and negative cases')
