 // The queue is rebuilt from the current player's filtered rows. Persist only
 // marked events, keyed by immutable replay, player port, issue and frame.
 const practiceKey='studio.v9.practice.'+(games.some(g=>g.demo)?'demo.':'live.')+encodeURIComponent(api.playerKey||api.group?.id||'');
 let marks=new Map(),practiceSource=null,practiceEvents=[],practiceVisible=[],practiceRivals=[];
 const practiceKinds={lc:'Missed L-cancel',tech:'Missed tech',open:'Non-KO punish'};
 function readMarks(){
   try{
     const saved=JSON.parse(localStorage.getItem(practiceKey)||'[]');
     if(Array.isArray(saved))marks=new Map(saved.filter(x=>Array.isArray(x)&&x.length===2&&Number.isInteger(x[1])));
   }catch{}
 }
 if(id==='dna')readMarks();
 function practiceScan(){
   if(practiceSource===gs)return;
   practiceSource=gs;practiceEvents=[];
   const opponents=new Map();
   for(let i=gs.length-1;i>=0;i--){
     const g=gs[i],rival=identity(g.opp);
     const events=[];
     const add=(kind,frame,end,note)=>{
       if(!Number.isFinite(frame)||frame<0||frame>=Math.round(g.duration*60)-123)return;
       const key=[g.id,g.me.port,kind,frame].join('/');
       events.push({g,key,kind,frame,end:Math.max(frame,end||frame),note,rival});
     };
     for(const a of g.me.techniques||[]){
       if(a.name==='Missed L-cancel')add('lc',a.frame,a.frame,'Check your trigger input before landing.');
       if(a.name==='Missed tech')add('tech',a.frame,a.frame,'Check shield timing before impact.');
     }
     for(const c of g.me.combos||[]){
       if(!c.killed&&c.hits>=3)add('open',c.startFrame,c.endFrame,
         count(c.hits)+' hits · '+damage(c.damage)+' · '+(c.moves?.at(-1)||'Unknown finish'));
     }
     if(events.length&&rival)opponents.set(rival,named(g.opp)+(g.opp.code&&named(g.opp)!==rival?' · '+rival:''));
     events.sort((a,b)=>a.frame-b.frame);
     for(const ev of events)practiceEvents.push(ev);
   }
   practiceRivals=[...opponents.entries()].sort((a,b)=>a[1].localeCompare(b[1]));
   if(!opponents.has(s.practiceRival))s.practiceRival='';
   const context=JSON.stringify([s.character,s.vs,s.stage,s.outcome,s.period,s.rivalGroup]);
   if(s.practiceContext!==context)s.practicePage=0;
   s.practiceContext=context;
 }
 function practiceMenu(field,title,options){
   return '<label class="sa-field"><span class="sa-label">'+title+'</span><select data-pr-field="'+field+'">'+
     options.map(([value,label])=>'<option value="'+e(value)+'"'+((s[field]||'')===value?' selected':'')+'>'+e(label)+'</option>').join('')+
     '</select></label>';
 }
 function practiceContent(){
   const open=!!s.practiceOpen;
   if(open)practiceScan();
   const buckets={lc:0,tech:0,open:0};
   let reviewed=0,saved=0;
   practiceVisible=[];
   // Avoid allocating a review row per event until the queue is opened.
   if(!open)for(const g of gs){
     const last=Math.round(g.duration*60)-123;
     for(const a of g.me.techniques||[])if(a.frame>=0&&a.frame<last){
       if(a.name==='Missed L-cancel')buckets.lc++;
       if(a.name==='Missed tech')buckets.tech++;
     }
     for(const c of g.me.combos||[])if(!c.killed&&c.hits>=3&&c.startFrame>=0&&c.startFrame<last)buckets.open++;
   }
   if(open)for(const x of practiceEvents){
     const flags=marks.get(x.key)||0;
     buckets[x.kind]++;
     if(flags&2)reviewed++;
     if(flags&1)saved++;
     if(s.practiceRival&&s.practiceRival!==x.rival||s.practiceKind&&s.practiceKind!==x.kind)continue;
     if(s.practiceStatus==='pending'&&(flags&2)||s.practiceStatus==='reviewed'&&!(flags&2)||s.practiceStatus==='marked'&&!(flags&1))continue;
     practiceVisible.push(x);
   }
   const button='<button class="btn" type="button" data-pr-action="expand" aria-expanded="'+open+'" aria-controls="practice9-list">'+(open?'Hide queue':'Review moments')+'</button>';
   let content=head('Practice queue',plural(buckets.lc,'missed L-cancel')+' · '+plural(buckets.tech,'missed tech')+' · '+count(buckets.open)+(buckets.open===1?' non-KO punish':' non-KO punishes'),button);
   if(!open)return content+'<div id="practice9-list" hidden></div>';
   const pageSize=5,total=practiceVisible.length,pages=Math.ceil(total/pageSize);
   const page=s.practicePage=Math.max(0,Math.min(pages-1,s.practicePage||0));
   const from=page*pageSize;
   content+='<div id="practice9-list"><div class="pr9-filters">'+
      practiceMenu('practiceKind','Moment',[['','All moments'],['lc','Missed L-cancel'],['tech','Missed tech'],['open','Non-KO · 3+ hits']])+
      practiceMenu('practiceStatus','Review status',[['','All'],['pending','To review'],['marked','Bookmarked'],['reviewed','Reviewed']])+
      practiceMenu('practiceRival','Opponent',[['','All opponents'],...practiceRivals])+
      '<div class="pr9-tallies">'+count(saved)+' bookmarked · '+count(reviewed)+' reviewed</div></div>';
   if(!total){
     content+='<p class="sa-note">'+(practiceEvents.length?'No moments match these choices. <button type="button" class="sa-link" data-pr-action="clear">Reset queue filters</button>':'No missed techs, missed L-cancels or non-KO punishes of three or more hits in these games.')+'</p>';
   }else{
     for(let j=from;j<Math.min(total,from+pageSize);j++){
       const x=practiceVisible[j],g=x.g,flags=marks.get(x.key)||0;
       // Align the replay player's media clock, including its starting countdown.
       const sec=(x.frame+123)/60;
       const timeline=Math.floor(sec/60)+':'+(sec%60).toFixed(3).padStart(6,'0')+' · F'+x.frame;
       const action=(k,text,pushed,title)=>'<button type="button" class="btn" data-pr-action="'+k+'" data-pr-index="'+j+'"'+(pushed==null?'':' aria-pressed="'+!!pushed+'"')+' title="'+e(title)+'">'+e(text)+'</button>';
       content+='<div class="pr9-event"><div class="pr9-summary"><strong>'+e(practiceKinds[x.kind])+'</strong> <span>'+timeline+'</span><small>'+e(x.note)+'</small><small>'+e(g.me.character+' vs '+named(g.opp)+' · '+g.stage+' · '+datum(g))+'</small></div>'+
            '<div class="pr9-buttons">'+action('save',flags&1?'★ Saved':'☆ Save',flags&1,'Toggle bookmark')+
            action('review',flags&2?'✓ Reviewed':'Mark reviewed',flags&2,'Toggle review status')+
            action('watch','Replay',null,'Open the match on this frame')+
            action('loop','Loop in Ghost',null,'Loop with two seconds before and after in Ghost Inputs')+'</div></div>';
     }
     content+='<div class="pr9-footer"><span>'+count(from+1)+'–'+count(Math.min(total,from+pageSize))+' of '+plural(total,'moment')+'</span>'+
       (pages>1?'<button type="button" class="btn" data-pr-action="prev" '+(page?'':'disabled')+'>Previous</button><button type="button" class="btn" data-pr-action="next" '+(page+1<pages?'':'disabled')+'>Next</button>':'')+'</div>';
     content+='<p class="sa-note">Loop in Ghost opens a quick position preview with live inputs. Choose Dolphin there for game footage. Non-KO punishes include intentional resets.</p>';
   }
   return content+'</div>';
 }
 function redrawPractice(selector){
   const host=box.querySelector('.practice9');
   if(!host)return;
   host.innerHTML=practiceContent();
   (host.querySelector(selector)||host.querySelector('[data-pr-action="expand"]'))?.focus({preventScroll:true});
 }
 if(id==='dna'){
   box.addEventListener('change',ev=>{
     const field=ev.target.dataset.prField;
     if(!['practiceKind','practiceStatus','practiceRival'].includes(field))return;
     s[field]=ev.target.value;s.practicePage=0;
     redrawPractice('[data-pr-field="'+field+'"]');
   });
   box.addEventListener('click',ev=>{
     const button=ev.target.closest('[data-pr-action]');
     if(!button)return;
     const {prAction:action,prIndex:index}=button.dataset,x=practiceVisible[Number(index)];
     if(action==='expand')s.practiceOpen=!s.practiceOpen;
     else if(action==='next'||action==='prev')s.practicePage+=(action==='next'?1:-1);
     else if(action==='clear'){s.practiceStatus=s.practiceKind=s.practiceRival='';s.practicePage=0}
     else if(!x)return;
     else if(action==='watch')return api.openGame(x.g.id,x.frame);
     else if(action==='loop'){
       const {g,frame,end,kind}=x;
       const range={startFrame:Math.max(-123,frame-120),endFrame:Math.min(Math.round(g.duration*60)-124,end+120),name:practiceKinds[kind]+' vs '+named(g.opp)+' · F'+frame};
       api.selectEditorPlayer?.(g.id,g.me.port);
       return api.go('ghost',{id:g.id,frame,range,practiceLoop:true,battleView:window.Solid.preferred(g)});
     }else if(action==='save'||action==='review'){
       if(!s.practiceOffline)readMarks();
       const next=(marks.get(x.key)||0)^(action==='save'?1:2);
       if(next)marks.set(x.key,next);else marks.delete(x.key);
       try{localStorage.setItem(practiceKey,JSON.stringify([...marks]));s.practiceOffline=false}
       catch{s.practiceOffline=true;api.toast('Could not save your practice marks. They will last only until you leave this page.')}
     }
     redrawPractice('[data-pr-action="'+action+'"]'+(index==null?'':'[data-pr-index="'+index+'"]'));
   });
 }
