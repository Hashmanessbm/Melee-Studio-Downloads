const assert=require('node:assert/strict'),fs=require('node:fs')
global.window=globalThis
global.addEventListener=()=>{}
const src=fs.readFileSync(process.argv[2],'utf8')
const block = id=>src.split('<script id="'+id+'">')[1].split('</script>')[0]
eval(block('arcade-reader').replace('g.Replays={index','g.Replays={chars,index'))
eval(block('arcade-awards').replace('window.Awards={mount};','window.Awards={mount,boardSummary,summarize,wrapSummary,wrapChapter,renderWrapped};'))
eval(block('desktop-combos').replace('window.DesktopClips={mount,highlights','window.DesktopClips={defaultFilters,suggestions,mount,highlights'))
const {chars}=Replays
assert.equal(chars.length,26)
const {summarize,wrapSummary,wrapChapter,renderWrapped}=Awards
const {highlights,selectHighlights,suggestions,defaultFilters}=DesktopClips
const api={accountGroups:[]}
const games=[]
for(const [idx,ch] of chars.entries()){
 const p={...Replays.newStats(),character:ch,tag:'Test',code:'ONE#1',port:1,startStocks:4,stocks:1,inputs:200}
 const o={...Replays.newStats(),character:chars[(idx+1)%26],port:2,startStocks:4,stocks:0,tag:'Other'}
 for(let i=0;i<4;i++){
  const moves=i<3?['Down Throw','Up Air','Down Special']:['Up Air','Neutral Air','Forward Air']
  const f=i*2400
  p.kos.push({frame:f+210,myPercent:102,myStocks:1,move:moves.at(-1)})
  p.combos.push({startFrame:f,endFrame:f+210,moves,events:moves.map((move,k)=>({move,frame:f+k*40,damage:20})),hits:3,damage:60,startPercent:0,killed:true})
 }
 p.stockHistory=[{frame:2040,stocks:1,opponentStocks:2},{frame:5010,stocks:1,opponentStocks:1},{frame:7410,stocks:1,opponentStocks:0}]
 const g={me:p,opp:o,players:[p,o],id:('000'+idx).padEnd(64,'a'),duration:140,stage:'Battlefield',date:'2026-07-21T09:00:00Z',name:'test',win:true}
 const rows=[{g,t:Date.parse(g.date)}],s=summarize(rows)
 const badges=s.bag.filter(b=>['punch','double','falcon3'].includes(b.id))
 assert.equal(badges.length,4);assert(badges.every(b=>!b.earned))
 assert.equal(s.bag.length,258)
 const universal=Awards.boardSummary(s,'base',new Set(chars));
 assert.equal(universal.bag.length,45)
 assert.equal(universal.bag.filter(b=>b.tier==='Master').length,15)
 assert.equal(summarize(rows,false).bag.length,45)
 assert(universal.bag.every(b=>!b.fighter&&!/falcon|knee/i.test(b.title+b.desc)))
 assert.equal(universal.badges,universal.bag.filter(b=>b.earned).length)
 const own=Awards.boardSummary(s,'fighters',new Set([ch]))
 assert.equal(own.bag.length,ch==='Captain Falcon'?13:8)
 assert(own.bag.every(b=>b.fighter===ch))
 assert.equal(Awards.boardSummary(s,'fighters',new Set(chars)).bag.length,213)
 s.chapters=wrapSummary(rows)
 for(const name of ['overview','pressure','movement','punish','habits']){
  s.story=wrapChapter(s,name);assert(!/NaN|Infinity|undefined/.test(renderWrapped(s,'2026')))
 }
 const choices=suggestions(highlights([g]),ch)
 assert(choices.some(v=>v[1].route==='Down Throw > Up Air'))
 games.push(g)
}
const clips=highlights(games)
for(const ch of chars){
 const filt={...defaultFilters(),mine:ch,route:'dthrow > uair',distinct:'3',type:'ko'}
 const got=selectHighlights(clips,filt,api);assert.equal(got.length,3);assert(got.every(c=>c.game.me.character===ch))
}
console.log('PASS 26 roster fixtures, character matches, action sequences, distinct moves, 130 Wrapped pages and achievement criteria')

for(const g of games){
 const z=JSON.parse(JSON.stringify(g));
 z.me.combos=[{moves:Array(100).fill('Forward Air'),startFrame:109,endFrame:300,startPercent:0,killed:true}];
 z.me.kos=[0,1,2].map(i=>({frame:300+i*80,move:'Neutral Special'}));
 const t=summarize([{g:z,t:0}])
 const old=t.bag.filter(b=>['punch','air','double','falcon3'].includes(b.id))
 assert.equal(old.length,5);assert(old.every(b=>b.earned===(g.me.character==='Captain Falcon')))
 assert.deepEqual(Awards.boardSummary(t,'base',new Set()).bag.map(b=>b.earned),summarize([{g:z,t:0}],false).bag.map(b=>b.earned))
}
const z=games.find(g=>g.me.character==='Zelda');
const seq=['Down Throw','Forward Tilt','Forward Air']
z.me.combos=[{moves:seq,events:seq.map((move,i)=>({move,frame:10+i,fighter:'Sheik'})),startFrame:10,killed:true}];
const form=()=>summarize([{g:z,t:0}]).bag.find(b=>b.title==='Ninja Finisher').earned;
assert(form());z.me.combos[0].events[1].fighter='Zelda';assert(!form());
console.log('PASS all 5 exclusive Falcon badges, base invariant, and active Sheik vs Zelda')
