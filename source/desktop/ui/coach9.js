 // All comparison state is scoped to this player's analysis mount. Keep only
 // stable game, port and opening IDs in snapshots during library refreshes.
 const key9=x=>x.g.id+'|'+x.g.me.port+'|'+x.start;
 const signed9=(v,n=1)=>Number.isFinite(v)?(v>0?'+':'')+fixed(v,n):'—';
 const duration9=x=>x.c.endFrame-x.c.startFrame;
 const event9=(x,ev)=>ev.frame-x.c.startFrame;
 const frame9=v=>(v>0?'+':'')+v+'f';
 let currentPair9=null;
 function pausePair9(){currentPair9?.stop();currentPair9?.release();currentPair9=null}
 function clipPlay9(x){
   if(!x)return;
   const {g,c}=x;
   const range={id:g.id,startFrame:Math.max(-123,c.startFrame-120),
     endFrame:Math.min(Math.round(g.duration*60)-124,c.endFrame+120),
     name:[g.me.character,firstMove(c),c.killed?'KO':'vs '+named(g.opp),'F'+c.startFrame].join(' · ')};
   api.go('ghost',{id:g.id,frame:c.startFrame,range});
 }
 function contactDiff9(a,b){
   const ae=a.c.events||[],be=b.c.events||[];
   const desc=(x,h)=>h?e(h.move)+' '+frame9(event9(x,h)):'no further hit';
   for(let i=0;i<Math.max(ae.length,be.length);i++){
     const ah=ae[i],bh=be[i];
     const label=!ah||!bh?'Follow-up':ah.move!==bh.move?'Move':event9(a,ah)!==event9(b,bh)?'Timing':'';
     if(label)return {frame:Math.min(ah?event9(a,ah):Infinity,bh?event9(b,bh):Infinity),
       html:'<b>'+label+' differs at hit '+(i+1)+'.</b> A · '+desc(a,ah)+' &nbsp; B · '+desc(b,bh)};
   }
   return {frame:null,html:'Same hit sequence and timing. Compare starting position, percent and damage.'};
 }
 function comparison9(group){
   const list=group.list;
   if(list.length<2){
     return card(head('Compare attempts')+'<p class="sa-note">A pair needs the same matchup, opener and 20-point starting band. Try the groups with two or more attempts.</p><div class="co9-actions"><button type="button" data-pair-more>Find groups with 2+ attempts</button></div>');
   }
   if(s.pairGroup!==group.key){s.pairGroup=group.key;s.pairA=s.pairB='';s.pairFrame=0}
   const a=s.pairA&&list.find(x=>key9(x)===s.pairA)||list[0];
   const alternative=first=>list.findLast(x=>x!==first&&!x.killed)||list.findLast(x=>x!==first);
   const b=s.pairB&&list.find(x=>x!==a&&key9(x)===s.pairB)||alternative(a);
   s.pairA=key9(a);s.pairB=key9(b);
   const top=`<div class="co9-title"><h3>Compare attempts</h3><button type="button" class="btn ${s.showPair?'':'primary'}" data-pair-toggle aria-expanded="${!!s.showPair}">${s.showPair?'Close comparison':'Compare side by side'}</button></div>`;
   const headline=`<div class="co9-choice"><b>A · ${damage(a.c.damage)}${a.c.killed?' KO':''}</b> &nbsp; vs &nbsp; <b>B · ${damage(b.c.damage)}${b.c.killed?' KO':''}</b> &nbsp; · &nbsp; ${fixed(Math.abs(a.c.damage-b.c.damage))} points apart</div>`;
   const diff=contactDiff9(a,b);
   const note=`<div class="co9-callout">${diff.html}${diff.frame!==null&&s.showPair?'<button type="button" class="sa-link" data-pair-to="'+diff.frame+'">Jump here</button>':''}</div>`;
   if(!s.showPair)return card(top+headline+note,'co9-compare');
   function column(x,other,side){
     // Large sample groups keep the initial chooser small. Set A/B on any
     // paginated row also brings that attempt into the chooser.
     const suggested=side==='A'?list[0]:alternative(list[0]);
     const subset=list.length>100?[...list.slice(0,40),...list.slice(-40),x,other]:list;
     const options=[...new Set([suggested,...subset])];
     const select=`<label class="sa-field"><span class="sa-small">Attempt ${side} · ${count(list.indexOf(x)+1)} of ${count(list.length)}</span><select data-pair-choose="${side}" aria-label="Attempt ${side}">${options.map(z=>`<option value="${list.indexOf(z)}"${z===x?' selected':''}>${damage(z.c.damage)}${z.c.killed?' KO':''} · F${z.c.startFrame} · ${e(named(z.g.opp))} · ${e(datum(z.g))}</option>`).join('')}</select></label>`;
     const hits=(x.c.events||[]).map(h=>`<button type="button" data-contact data-pair-to="${event9(x,h)}" title="${e(h.move)} · ${damage(h.damage)} damage">${e(h.move)} ${frame9(event9(x,h))}</button>`).join('');
     return `<div class="co9-side" data-pair-side="${side}">
      ${select}<div class="sa-small">${e(named(x.g.opp))} · ${e(x.g.stage)} · ${e(datum(x.g))}</div>
      <div class="co9-score"><span>Start ${damage(x.c.startPercent)}</span><strong>${damage(x.c.damage)} dmg${x.c.killed?' · KO':''}</strong></div>
      <canvas width="576" height="324" role="img" aria-label="Attempt ${side} replay positions"></canvas>
      <div class="co9-score"><strong data-pair-abs></strong><span data-pair-current></span></div>
      <div class="co9-input" data-pair-input>Reading inputs…</div><div class="co9-press" data-pair-press hidden></div>
      <div class="co9-contacts">${hits}</div>
      <div class="co9-foot">${jump(x.g,'View replay',x.c.startFrame)}<button type="button" data-pair-clip="${side}">Clip ${side}</button></div>
     </div>`;
   }
   const hint=list.length>100?' Menus show the top and bottom 40 plus your selections. Use Set A or Set B below to include another attempt.':'';
   return card(top+headline+note+`<div data-pair-box>
    <div class="sa-small">${a.g.demo||b.g.demo?'Demo data. ':''}Frame 0 is the opening hit in both attempts. Each dot follows a recorded position. Cyan is your player. Pink is your opponent.</div>
    <div class="co9-actions">
      <button type="button" data-pair-play>Play</button>
      <button type="button" data-pair-step="-1" aria-label="Previous frame">−1f</button>
      <button type="button" data-pair-step="1" aria-label="Next frame">+1f</button>
      <button type="button" data-pair-to="0">First hit</button>
      <button type="button" data-pair-next>Next hit</button>
      <select data-pair-speed aria-label="Comparison playback speed">${[.5,.25,1].map(n=>'<option value="'+n+'"'+(n===(s.pairSpeed||.5)?' selected':'')+'>'+n+'×</option>').join('')}</select>
    </div>
    <div class="co9-position"><input type="range" data-pair-seek min="-30" max="${Math.max(duration9(a),duration9(b))+30}" step="1" value="${s.pairFrame||0}" aria-label="Frames from first hit"><output></output></div>
    <div class="co9-sides">${column(a,b,'A')}${column(b,a,'B')}</div>
    <p class="sa-small" data-pair-note>Click a contact to line up both attempts. Each view stops 30 frames after the punish.${hint}</p>
   </div>`,'co9-compare');
 }
 function selectPair9(side,x){
   if(!x)return;
   const key='pair'+side,other=side==='A'?'pairB':'pairA',id=key9(x);
   if(s[other]===id)s[other]=s[key];
   s[key]=id;s.pairFrame=0;s.showPair=true;
   render();
   box.querySelector('.co9-compare')?.scrollIntoView({block:'nearest'});
 }
 function inputText9(v){
   if(!v)return 'No recorded inputs';
   const axis=(x,y,threshold)=>Math.hypot(x,y)<threshold?'·':['→','↗','↑','↖','←','↙','↓','↘'][((Math.round(Math.atan2(y,x)*4/Math.PI)%8)+8)%8];
   const held=[[256,'A'],[512,'B'],[1024,'X'],[2048,'Y'],[16,'Z'],[64,'L'],[32,'R'],[4096,'Start'],[1,'D←'],[2,'D→'],[4,'D↓'],[8,'D↑']].filter(([mask])=>v.buttons&mask).map(([,name])=>name);
   if(v.l>=.3&&!(v.buttons&64))held.push('L '+pct(v.l));
   if(v.r>=.3&&!(v.buttons&32))held.push('R '+pct(v.r));
   return 'Stick '+axis(v.x,v.y,.36)+'   C '+axis(v.cx,v.cy,.55)+'   '+(held.join('+')||'—');
 }
 function setupComparison9(){
   const panel=box.querySelector('[data-pair-box]');if(!panel)return;
   const group=cohorts.find(x=>x.key===s.cohort),q=sel=>panel.querySelector(sel);
   if(!group)return;
   const pair=['A','B'].map(side=>group.list.find(x=>key9(x)===s['pair'+side]));
   if(pair.some(x=>!x))return;
   const play=q('[data-pair-play]'),seek=q('[data-pair-seek]'),min=Number(seek.min),max=Number(seek.max),next=q('[data-pair-next]');
   const sides=[...panel.querySelectorAll('[data-pair-side]')].map((el,i)=>{
     const x=pair[i],{g,c}=x,ctx=el.querySelector('canvas').getContext('2d');
     const last=Math.min(duration9(x)+30,Math.round(g.duration*60)-124-c.startFrame);
     return {x,g,c,ctx,last,frame:el.querySelector('[data-pair-abs]'),current:el.querySelector('[data-pair-current]'),input:el.querySelector('[data-pair-input]'),hits:[...el.querySelectorAll('[data-contact]')]};
   });
   const hitFrames=[...new Set(pair.flatMap(x=>(x.c.events||[]).map(ev=>event9(x,ev))))].sort((a,b)=>a-b);
   let raf=0,started=0,origin=0,playing=false,position=Number(seek.value);
   const stale=()=>!panel.isConnected||currentPair9!==cursor;
   function stop(){cancelAnimationFrame(raf);playing=false;play.textContent='Play'}
   function paint(frame,force=false){
     const target=Math.min(max,Math.max(min,Math.round(frame)));
     if(!force&&target===position)return;
     s.pairFrame=position=target;seek.value=String(position);
     q('output').textContent=frame9(position);
     next.disabled=!hitFrames.some(h=>h>position);
     for(const side of sides){
       const {x,g,c,ctx,last}=side,rel=Math.min(last,position),absolute=c.startFrame+rel;
       const i=api.info(g.id,(absolute+123)/60);
       const contacts=(c.events||[]).filter(ev=>ev.frame<=absolute);
       side.frame.textContent='F'+absolute+(position>last?' · held':'');
       side.current.textContent=contacts.length?(c.killed&&rel>=duration9(x)?'KO · ':'')+damage(sum(contacts,h=>h.damage))+' dealt':'Lead-in';
       side.hits.forEach((btn,idx)=>btn.setAttribute('aria-current',idx===contacts.length-1?'true':'false'));
       ctx.clearRect(0,0,576,324);
       if(i&&window.ReplayStage){
         ReplayStage.draw(ctx,{x:0,y:0,w:576,h:324},i,{},{battleView:window.Solid.ready(g)?'silhouette':'dots',battleCamera:'follow'});
         side.input.textContent=inputText9(i.input);
       }else{
         ctx.fillStyle='#b4c1d2';ctx.font='22px sans-serif';ctx.textAlign='center';ctx.fillText(side.failed?'Source unavailable':side.ready?'Missing replay frame':'Loading replay…',288,168);
         side.input.textContent=side.failed?'Check the replay library.':side.ready?'Inputs unavailable':'Loading inputs…';
       }
     }
   }
   function tick(now){
     if(stale()||!playing||document.hidden||document.querySelector('dialog[open]')){stop();return}
     paint(Math.max(position,origin+Math.floor((now-started)*.06*(s.pairSpeed||.5)+.005)));
     if(position>=max)stop();else raf=requestAnimationFrame(tick);
   }
   function go(frame){stop();paint(frame)}
   function toggle(){
     if(playing){stop();return}
     if(position>=max)paint(min);
     origin=position;started=performance.now();playing=true;play.textContent='Pause';raf=requestAnimationFrame(tick);
   }
   // Ghost Inputs and this panel use the same button-edge detector. The
   // comparison includes the first half second after each punish ends.
   function showPress(side) {
     const events=api.info(side.g.id,(side.c.startFrame+123)/60)?.eventIndex9?.()?.button;
     if(!events)return;
     let lo=0,hi=events.length;
     while(lo<hi){const i=(lo+hi)>>1;if(events[i].frame<=side.c.startFrame)lo=i+1;else hi=i}
     const press=events[lo],offset=press?.frame-side.c.startFrame;
     const host=side.input.parentElement.querySelector('[data-pair-press]');
     host.hidden=false;
     host.innerHTML=offset<=side.last?'Next press after first hit · <button type="button" class="sa-link" data-pair-to="'+offset+'">'+e(press.name)+' '+frame9(offset)+'</button>':'No further button press in this window.';
   }
   const cursor={stop,go,toggle,release:window.Solid.retain(),next:()=>go(hitFrames.find(h=>h>position)??max),step:d=>go(position+d),pair};
   currentPair9=cursor;
   seek.oninput=()=>go(Number(seek.value));
   play.disabled=true;paint(position,true);
   Promise.all([...new Set(pair.map(x=>x.g.id))].map(async id=>{
     let failed=false;
     try{await api.loadGame(id)}catch{failed=true}
     const game=api.editorGame(id);
     if(!failed&&!stale()&&window.Solid.preferred(game)==='silhouette'){
       try{await window.Solid.prepare(game)}catch{/* Keep the dots available. */}
     }
     if(stale())return;
     for(const side of sides.filter(a=>a.g.id===id)){side.ready=true;side.failed=failed}
   })).then(()=>{
     if(stale())return;
     play.disabled=false;paint(position,true);
     for(const side of sides)if(!side.failed)showPress(side);
   });
 }
 box.addEventListener('click',ev=>{
   const btn=ev.target.closest('button');if(!btn||id!=='punish')return;
   const d=btn.dataset;
   if('pairToggle' in d){s.showPair=!s.showPair;render();box.querySelector('.co9-compare')?.scrollIntoView({block:'nearest'});return}
   if('pairMore' in d){s.min='2';s.move=s.tier='';s.page=s.attemptPage=0;s.cohort='';render();return}
   if('pairPick' in d)return selectPair9(d.pairPick.toUpperCase(),attempts[+d.index]);
   if('punishClip' in d)return clipPlay9(attempts[+d.punishClip]);
   const v=currentPair9;if(!v)return;
   if('pairStep' in d)return v.step(+d.pairStep);
   if('pairNext' in d)return v.next();
   if('pairTo' in d)return v.go(+d.pairTo);
   if('pairPlay' in d)return v.toggle();
   if('pairClip' in d){v.stop();return clipPlay9(v.pair[d.pairClip==='A'?0:1])}
 });
 box.addEventListener('change',ev=>{
   const t=ev.target;
   if(t.hasAttribute('data-pair-speed')){currentPair9?.stop();s.pairSpeed=+t.value}
   if(t.hasAttribute('data-pair-choose')){
     selectPair9(t.dataset.pairChoose,cohorts.find(x=>x.key===s.cohort)?.list[+t.value]);
   }
   if(t.hasAttribute('data-rival-window')){s.adaptWindow=t.value;render();box.querySelector('[data-rival-window]')?.focus({preventScroll:true})}
 });
 // Compare non-overlapping periods. A single game gets a chronological split,
 // otherwise exclude undated games from longitudinal metrics.
 function adaptation9(list){
   const dated=list.filter(g=>dateMS(g)>0),half=Math.floor(dated.length/2);
   const choices=[['auto','Earlier vs recent'],...[3,5,10].filter(n=>n<=half).map(n=>[String(n),'First and last '+n]),['game','Within last game']];
   const selected=!half?'game':choices.some(([key])=>key===s.adaptWindow)?s.adaptWindow:'auto';
   const single=selected==='game',n=selected==='auto'?half:+selected;
   const latest=list.at(-1),mid=Math.max(1,Math.floor((Math.round(latest.duration*60)-123)/2));
   const windows=single?[[latest],[latest]]:[dated.slice(0,n),dated.slice(-n)];
   const covered=single?[latest]:[...windows[0],...windows[1]];
   const picker=half?`<select data-rival-window aria-label="Rival adaptation period">${choices.map(([k,label])=>`<option value="${k}"${selected===k?' selected':''}>${label}</option>`).join('')}</select>`:'';
   const title=`<div class="co9-title"><h3>Rival adaptation</h3>${picker}</div>`;
   const subtitle=single?(dateMS(latest)?'Last game · '+datum(latest):'Most recently imported game · date unavailable')+' · '+e(latest.stage)+' · split at frame '+mid
    :'First and last '+plural(n,'dated game')+' · '+datum(dated[0])+' to '+datum(dated.at(-1))+
       (list.length>dated.length?' · '+(list.length-dated.length)+' undated omitted':'')+(dated.length>2*n?' · '+plural(dated.length-2*n,'middle game')+' skipped':'');
   const openingSummary=(games,i,side)=>{
     const moves=new Map();
     let total=0,amount=0,kos=0;
     for(const g of games)for(const c of g[side].combos||[]){
       if(single&&((i===0)!==(c.startFrame<mid)))continue;
       total++;amount+=num(c.damage);if(c.killed)kos++;
       const name=firstMove(c);
       let record=moves.get(name);
       if(!record){record={name,n:0,g,c,damage:0};moves.set(name,record)}
       record.n++;record.damage+=num(c.damage);if(c.damage>record.c.damage){record.c=c;record.g=g}
     }
     return {total,avg:div(amount,total),ko:div(kos,total),moves};
   };
   const your=windows.map((games,i)=>openingSummary(games,i,'me'));
   const their=windows.map((games,i)=>openingSummary(games,i,'opp'));
   const pctDelta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?signed9((b-a)*100,0)+' pp':'—';
   const row=(name,left,right,diff,cls='')=>`<div class="co9-stat ${cls}"><span>${name}</span><span>${left}</span><span>${right}</span><span>${diff}</span></div>`;
   const measure=(label,values,fmt=fixed)=>row(label,...values.map(v=>fmt(v)),fmt===pct?pctDelta(...values):values.every(Number.isFinite)?signed9(values[1]-values[0],fmt===count?0:1):'—');
   const header=row('Opening stats',single?'First half':'Earlier',single?'Second half':'Recent','Change','co9-label');
   const stats=measure('Their openings',their.map(p=>p.total),count)+
     measure('Their share',their.map((p,i)=>div(p.total,p.total+your[i].total)),pct)+
     measure('Their dmg / opening',their.map(p=>p.avg),damage)+
     measure('Your dmg / opening',your.map(p=>p.avg),damage)+
     measure('Your KO / opening',your.map(p=>p.ko),pct);
   const varied=new Set(covered.map(g=>g.me.character+' vs '+g.opp.character)).size>1;
   const small=their.some(p=>p.total<5)||your.some(p=>p.total<5)||!single&&n<3;
   const caution=(small?'Small sample. Check more games before drawing conclusions. ':'')+
      (varied?'Mixed matchups. Filter Playing as and Against to compare the same fighters.':'');
   function changes(periods,label){
     const names=[...new Set(periods.flatMap(p=>[...p.moves.keys()]))];
     if(periods.some(p=>!p.total))return '';
     const ranks=names.filter(m=>!/^unknown|^move [0-9]|^miscellaneous$/i.test(m)).map(name=>{
       const samples=periods.map(p=>p.moves.get(name)),rates=samples.map((m,i)=>(m?.n||0)/periods[i].total);
       return {name,samples,rates,change:rates[1]-rates[0],seen:sum(samples,r=>r?.n)};
     }).filter(x=>Math.abs(x.change)>=.005).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)||b.seen-a.seen);
     const up=ranks.find(x=>x.change>0),down=ranks.find(x=>x.change<0);
     return [up,down].filter(Boolean).map(({name,samples,rates,change})=>{
       const cells=samples.map((sample,i)=>{
         const value=pct(rates[i])+'<small>'+count(sample?.n||0)+' / '+count(periods[i].total)+'</small>';
         return sample?jump(sample.g,value,sample.c.startFrame):value;
       });
       return row(e(name)+'<small>'+label+' · '+(change>0?'more often':'less often')+'</small>',...cells,pctDelta(...rates));
     }).join('');
   }
   const theirShifts=changes(their,'Rival'),yourShifts=changes(your,'You');
   const shiftRows=theirShifts+yourShifts;
   // Compare repetitions of one opener rather than attributing a new
   // mix of starters to a change in defensive decision-making.
   const returns=[...your[0].moves.values()].map(old=>{
     const recent=your[1].moves.get(old.name);
     if(old.n<2||!recent||recent.n<2||/^(unknown|miscellaneous|move [0-9])/i.test(old.name))return null;
     const before=old.damage/old.n,after=recent.damage/recent.n;
     return {old,recent,before,after,diff:after-before};
   }).filter(r=>r&&Math.abs(r.diff)>=.05).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
   const resultShift=returns.length?(()=>{
     const {old,recent,before,after,diff}=returns[0];
     const example=(x,v)=>jump(x.g,damage(v)+'<small>'+plural(x.n,'attempt')+'</small>',x.c.startFrame);
     return '<div class="co9-callout"><b>Your repeat opener</b><br>Largest shift in average damage with at least two attempts per period. Compare their response and check starting percent.</div>'+
       row('Average damage',single?'First half':'Earlier',single?'Second half':'Recent','Change','co9-label')+
       row(e(old.name),example(old,before),example(recent,after),signed9(diff));
   })():'';
   const movement=single?'':`<details><summary>Rival habits per minute</summary>${row('Action','Earlier','Recent','Change','co9-label')}${[['Rolls','roll'],['Spot dodges','dodge'],['Shields','shield'],['Grabs','grab'],['Jumps','jump']].map(([name,key])=>measure(name,windows.map(games=>div(sum(games,g=>g.opp.actions?.[key])*60,sum(games,g=>g.duration))))).join('')}</details>`;
   const lead=`<p class="sa-small">${subtitle}</p>`;
   const rows=shiftRows?`<div class="co9-callout"><b>Biggest changes in starters</b><br>Choose a rate to review its highest-damage example.</div>${row('Starter',single?'First half':'Earlier',single?'Second half':'Recent','Change','co9-label')}${shiftRows}`:'<div class="co9-callout">No measurable change in recorded starters. Each side needs openings in both periods.</div>';
   return card(title+lead+rows+resultShift+header+stats+`<p class="sa-small">${caution} Starter rates use each player’s openings. Changes marked pp are percentage points. Timing alone cannot show intent.</p>`+movement,'co9-adapt');
 }
