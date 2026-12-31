 // The worker and preview share these exact eligibility and ordering rules.
 let priority='',priorityPlayer='';
 function prepare(items,limit,minimum,preserveOrder=false,details=false){
   const skipped=details?new Map():null;
   const reject=(h,why)=>skipped?.set(h.key,why);
   const args=[];
   for(const h of items){
     if(h.game.demo){reject(h,'Sample match');continue}
     if(!/^[0-9a-f]{64}$/.test(h.game.id)){reject(h,'Unsupported replay ID');continue}
     if(!(h.score>=minimum)){reject(h,'Below '+minimum+' Style points');continue}
     if(h.end-h.start+1>1800){reject(h,'Over 30 seconds');continue}
     if(h.start< -62&&h.last-h.end<64){reject(h,'Almost the whole match');continue}
     args.push(h);
   }
   if(!preserveOrder)args.sort((a,b)=>b.score-a.score||a.rank-b.rank);
   const out=[];
   for(const h of args){
     if(out.length>=limit){if(!details)break;reject(h,'Outside the top '+limit);continue}
     if(out.some(t=>t.game.id===h.game.id&&t.start-120<=h.end+120&&t.end+120>=h.start-120)){
       reject(h,'Overlapping footage');continue;
     }
     out.push(h);
   }
   return {out,skipped};
 }
 function pick(items,limit,minimum,preserveOrder=false){
   return prepare(items,limit,minimum,preserveOrder).out;
 }
 function plan(items,details=false){
   const r=DesktopClips.parseRules(prefs.rules);
   const source=r?DesktopClips.selectHighlights(items,r,api):prefs.rules?[]:items;
   const p=prepare(source,prefs.limit,r?0:prefs.minimum,!!r,details);
   if(details&&prefs.rules){
     const included=new Set(source);
     for(const h of items)if(!included.has(h))p.skipped.set(h.key,r?'Outside saved filters':'Update saved filters');
   }
   return p;
 }
 function orderPriority(list){
   if(priorityPlayer!==api.playerKey||seen.has(priority)||failed.has(priority))priority='';
   if(!priority)return list;
   const i=list.findIndex(h=>key(h)===priority);
   if(i>0)list.unshift(...list.splice(i,1));
   return list;
 }
 function rank(){
   if(pool===api.games)return;
   pool=api.games;
   ranked=prefs.enabled?orderPriority(plan(DesktopClips.highlights(pool)).out):[];
   for(const k of failed.keys())if(!ranked.some(c=>key(c)===k))failed.delete(k);
   message='';waiting=false;emit();
 }
