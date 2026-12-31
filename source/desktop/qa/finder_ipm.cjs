'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const raw=fs.readFileSync(process.argv[2]||'app.html','utf8');
const script=name=>raw.split('<script id="desktop-'+name+'">')[1].split('</script>')[0];
const win={addEventListener(){}};
const ctx=vm.createContext({window:win,AbortController,DOMException,document:{querySelector:()=>null},setTimeout,clearTimeout});
vm.runInContext(script('speed_stats'),ctx);
vm.runInContext(script('combos')
  .replace('mount,highlights,selectHighlights','mount,highlights,defaultFilters,serialize,selectHighlights')
  .replace('badge,pick,useRules',`badge,pick,useRules,simulate(a,p){api=a;configure(p)},list:()=>ranked`),ctx);
const finder=ctx.DesktopClips=win.DesktopClips;
const {highlights,defaultFilters,serialize,parseRules,selectHighlights}=finder;
const c=(i,n,damage=35,killed=false,frames=120)=>({startFrame:100+700*i,endFrame:99+700*i+frames,
  damage,killed,speedInputs:n,moves:['Down Air','Forward Air']});
const g=(id,character,combos)=>({id:String(id).padStart(64,'0'),stage:'Dream Land',duration:250,
  me:{character,port:1,combos},opp:{character:'Peach',tag:'Test'}});
const games=[g(1,'Kirby',[c(0,0),c(1,20,39),c(2,20,40,true),c(3,50),c(4,null),c(5,6,90,true,1)]),
  g(2,'Luigi',[c(0,24,45,true,180)])];
const api={games,accountGroups:[]};
const rows=highlights(games);
const rules=o=>parseRules(serialize({...defaultFilters(),...o}));
const ranks=f=>Array.from(selectHighlights(rows,rules(f),api),h=>h.rank);
assert.equal(finder.sorters[0][0],'date');
assert.deepEqual(ranks({sort:'ipmHigh'}),[3,2,1,6,0]);
assert.deepEqual(ranks({sort:'ipmLow'}),[0,6,2,1,3]);
assert.deepEqual(ranks({sort:'ipmHigh',minIPM:'480',maxIPM:'600'}),[2,1,6]);
assert.deepEqual(ranks({type:'ko',mine:'Kirby',minIPM:'600',maxIPM:'600'}),[2]);
assert.deepEqual(ranks({maxIPM:'0'}),[0]);
assert.deepEqual(ranks({minIPM:'1200'}),[3]);
assert.equal(ranks({}).length,7);
for(const f of [{minIPM:'-1'},{maxIPM:'4.5'},{minIPM:'100',maxIPM:'99'}])assert.deepEqual(ranks(f),[]);
const {minIPM,maxIPM,...old}=defaultFilters();
assert.equal(parseRules(JSON.stringify(old)).minIPM,'');
assert.equal(parseRules(JSON.stringify(old)).maxIPM,'');
assert.equal(rules({sort:'ipmBad'}),null);
assert.match(finder.matchName(rules({minIPM:'500'}),api),/IPM ≥ 500/);
async function run(){
  const calls=[];
  const pending=[g(3,'Marth',[c(0),c(1)]),g(4,'Marth',[c(0)]),g(5,'Yoshi',[c(0)])];
  const requests=new Set();
  const active=highlights(pending);
  const select=()=>selectHighlights(active,rules({mine:'Marth',sort:'ipmHigh'}),api,h=>requests.add(h.game));
  assert.equal(select().length,0);
  win.SpeedStats.ensure=async game=>{
    calls.push(game);
    if(game===pending[1])throw Error('Source offline');
    game.me.combos.forEach((combo,i)=>combo.speedInputs=i*11);
    return true;
  };
  await finder.readIPM(requests,api,new AbortController().signal);
  assert.deepEqual(calls,pending.slice(0,2));
  assert.deepEqual(Array.from(select(),h=>h.rank),[1,0]);
  const ac=new AbortController();
  await finder.readIPM(pending,api,ac.signal,()=>ac.abort());
  assert.equal(calls.length,3);

  // Enabled saved IPM rules must wait for input data on a cold start.
  const deferred=g(6,'Marth',[c(0),c(1)]);
  let release;
  win.SpeedStats.ensure=game=>new Promise(resolve=>{
    release=()=>{game.me.combos[0].speedInputs=8;game.me.combos[1].speedInputs=20;resolve(true)};
  });
  const q=win.FinderQueue;
  ctx.setTimeout=()=>{}; // The real queue schedules a poll for the next job.
  const opts={enabled:true,limit:1,minimum:100,rules:serialize(rules({sort:'ipmHigh'}))};
  q.simulate({...api,games:[games[1],deferred]},opts);
  assert.equal(q.list()[0].game,games[1]);
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(q.list()[0].game,deferred); // The newly measured clip outranks 480 IPM.
  assert.equal(q.list()[0].c.speedInputs,20);
  q.simulate({...api,games:[games[1],deferred]},{...opts,rules:serialize(rules({sort:'ipmLow'}))});
  assert.equal(q.list()[0].game,deferred);
  assert.equal(q.list()[0].c.speedInputs,8);
  console.log('PASS combo IPM ordering, inclusive ranges, saved filters, missing data, cancellation and queue ranking');
}
run().catch(e=>{console.error(e);process.exitCode=1});
