// An attempt retains only sortable fields. Reading the detail property
// unpacks one game on demand via the replay library's bounded cache.
class Attempt {
  constructor(g,index,c){
    this.g=g;this.index=index;this.start=c.startFrame;
    this.damage=c.damage;this.killed=!!c.killed;
  }
  get c(){return this.g.me.combos[this.index]}
}
let punishScope,groupScope,groupOptions,attemptGroup,attemptOrder;
function buildPunishes(){
  const scope=JSON.stringify([s.character,s.vs,s.stage,s.period,s.outcome,s.rivalGroup]);
  if(scope!==punishScope){
    const groups=new Map(),moves=new Set(),ranges=new Set();
    for(const g of gs){
      const combos=g.me.combos;
      for(let i=0;i<combos.length;i++){
        const c=combos[i],move=firstMove(c),range=tier(c);
        const key=JSON.stringify([g.me.character,g.opp.character,move,range]);
        let group=groups.get(key);
        if(!group){
          moves.add(move);ranges.add(range);
          group={key,move,range,versus:g.me.character+' vs '+g.opp.character,
            n:0,ko:0,multi:0,damage:0,list:[],next:new Map()};
          groups.set(key,group);
        }
        const x=new Attempt(g,i,c);
        group.n++;group.damage+=x.damage;group.ko+=+x.killed;
        group.multi+=+follow(c);group.list.push(x);
        const name=c.moves?.[1]||(c.killed?'Direct KO':'No second move');
        let after=group.next.get(name);
        if(!after){after={name,n:0,damage:0,best:0,ko:0};group.next.set(name,after)}
        after.n++;after.damage+=x.damage;after.best=Math.max(after.best,x.damage);after.ko+=+x.killed;
      }
    }
    for(const group of groups.values()){
      const {list,n}=group;
      list.sort((a,b)=>b.damage-a.damage);
      group.best=list[0].damage;group.avg=group.damage/n;
      group.median=(list[Math.floor(n/2)].damage+list[Math.floor((n-1)/2)].damage)/2;
      group.paths=[...group.next.values()].sort((a,b)=>b.n-a.n);
      delete group.next;
    }
    groupOptions={all:[...groups.values()],moves:[...moves].sort((a,b)=>a.localeCompare(b)),
      ranges:[...ranges].sort((a,b)=>a-b).map(t=>[t,band(t)])};
    punishScope=scope;groupScope=undefined;
  }
  const key=JSON.stringify([s.move,s.tier,s.min,s.sort]);
  if(groupScope!==key){
    cohorts=groupOptions.all.filter(r=>(!s.move||s.move===r.move)&&(!s.tier||+s.tier===r.range)&&r.n>=+s.min)
      .sort(sortByNum(x=>s.sort==='spread'?x.best-x.median:s.sort==='ko'?x.ko/x.n:x.n));
    rows=cohorts.flatMap(c=>c.list);
    s.page=Math.max(0,Math.min(s.page,Math.ceil(cohorts.length/perPage)-1));
    groupScope=key;attemptGroup=null;attempts=[];
  }
}
