// Season movies go through the same short-range Dolphin capture and editable
// clip pipeline as Combo Finder. Never replace a missing recording with art.
const seasonLast=g=>Math.round(g.duration*60)-124;
function seasonCandidates(rows){
  if(rows.some(r=>r.badgeTitle)){
    // Badge events link to a specific hit, KO or game. Include the whole
    // matching punish where possible, including its final hit.
    return rows.map(({g,t,frame,badgeTitle})=>{
      const at=Number.isFinite(frame)?frame:0;
      const c=(g.me.combos||[]).find(x=>x.startFrame<=at&&x.endFrame>=at);
      return {g,t,start:c?.startFrame??at,end:c?.endFrame??at,reason:badgeTitle||'Achievement',c};
    });
  }
  const leaders=new Map(),pool=[],signature=seasonStrings(rows)[0]?.best;
  const best=(reason,n,r)=>{
    if(!leaders.has(reason)||leaders.get(reason).n<n)leaders.set(reason,{...r,n,reason});
  };
  for(const {g,t} of rows){
    const p=g.me,close=g.win&&(p.stockHistory||[]).some(s=>s.stocks===1&&s.opponentStocks>1);
    for(const c of p.combos||[]){
      if(!Number.isFinite(c.startFrame)||!Number.isFinite(c.endFrame)||c.startFrame>c.endFrame)continue;
      const hits=seasonHits(c),damage=seasonDamage(c);
      if(!hits)continue;
      const variety=new Set((c.moves||[]).map(moveName).filter(Boolean)).size;
      const r={g,t,damage,start:c.startFrame,end:c.endFrame,
        reason:c.killed?'Stock taken':'Punish',score:damage+hits*4+variety*8+(c.killed?25:0)};
      if(c.killed&&close&&c.endFrame===p.kos?.at(-1)?.frame)best('Comeback finish',damage,r);
      if(c.killed&&c.startPercent===0)best('Fastest zero-to-death',c.startFrame-c.endFrame,r);
      // Packed replay bodies may have left the bounded event cache
      // since the signature pass, so compare the game and range.
      if(g===signature?.g&&c.startFrame===signature.c.startFrame&&c.endFrame===signature.c.endFrame)best('Signature combo',1,r);
      if(hits>=2)best('Most hits',hits,r);
      best('Biggest punish',damage,r);
      if(variety>=3)best('Most variety',variety,r);
      if(c.killed)best('Fastest KO',-c.endFrame,r);
      if(c.killed||hits>=3||damage>=30)pool.push(r);
    }
  }
  const order=['Biggest punish','Comeback finish','Signature combo','Fastest zero-to-death','Most hits','Most variety','Fastest KO'];
  return order.map(name=>leaders.get(name)).filter(Boolean).concat(pool.sort((a,b)=>b.score-a.score||a.start-b.start));
}
function seasonPicks(candidates,pre,post,max=20){
  const out=[];
  for(const x of candidates){
    const {g,start,end}=x,last=seasonLast(g);
    if(!Number.isInteger(last)||last<0||!Number.isInteger(start)||!Number.isInteger(end)||end<start||start< -123||end>last)continue;
    const first=Math.max(-123,start-pre),final=Math.min(last,end+post);
    if(out.some(r=>r.g.id===g.id&&first<=r.endFrame&&final>=r.startFrame))continue;
    const amount=x.c?seasonDamage(x.c):x.damage;
    const desc=Number.isFinite(amount)?' · '+Math.round(amount)+'%':'';
    const label=(x.reason+desc+' vs '+who(g.opp)).slice(0,88);
    out.push({...x,startFrame:first,endFrame:final,name:label,last});
    if(out.length===max)break;
  }
  return out;
}
function seasonReady(r){
  const saved=window.ClipShelf?.rows?.find(s=>{
    if(!s.autoKey||!s.autoFrames||!s.video||s.port!==r.g.me.port||s.replay?.key!=='replay-'+r.g.id)return false;
    const first=Math.round(s.offset*60)-123;
    return r.startFrame>=first&&r.endFrame<first+s.autoFrames;
  });
  if(!saved)return;
  const origin=Math.round(saved.offset*60)-123;
  return {...saved,from:r.startFrame-origin,to:r.endFrame-origin};
}
function seasonMovie(api,input,title){
  const source=input.filter(r=>r.g?.me&&!r.g.demo&&api.getReplayFile(r.g.id));
  if(!source.length){api.toast('Choose real singles replays from your library to make a movie.');return}
  if(document.querySelector('dialog.w9-dialog[open]'))return;
  const badge=source.some(x=>x.badgeTitle);
  const candidates=seasonCandidates(source.length===input.length?input:source);
  if(!candidates.length){api.toast('No recorded highlights in this selection. Try another period or fighter.');return}
  const dialog=document.createElement('dialog');
  dialog.className='w9-dialog';dialog.setAttribute('aria-labelledby','w9-title');
  const q=sel=>dialog.querySelector(sel);
  const defaults=(title||(badge?'Achievement highlights':'Season highlights')).slice(0,96);
  const pad='<option value="120" selected>2s</option><option value="30">0.5s</option><option value="60">1s</option><option value="180">3s</option><option value="300">5s</option>';
  dialog.innerHTML='<header><div><span class="w9-tag">MELEE STUDIO · 60 FPS</span><h2 id="w9-title">'+(badge?'Achievement highlights':'Season highlight movie')+'</h2></div><button type="button" class="btn" data-w9-close>Close</button></header>'+
   '<p>We picked non-overlapping moments from your replays. Keep the ones you want. Changing the padding or clip limit rebuilds this list.</p>'+
   '<div class="w9-fields"><label>Movie name<input type="text" maxlength="96" value="'+esc(defaults)+'" data-w9-title></label>'+
   '<label>Up to<select data-w9-limit><option selected>6</option><option>3</option><option>10</option><option>20</option></select></label>'+
   '<label>Before<select data-w9-pre>'+pad+'</select></label><label>After<select data-w9-post>'+pad+'</select></label></div>'+
   '<div class="w9-status"><strong data-w9-total aria-live="polite"></strong><button class="btn" data-w9-order>Chronological order</button></div>'+
   '<div class="w9-cuts"></div><footer><p role="status" data-w9-note></p><div class="w9-status"><button class="btn" data-w9-save>Save editable cuts</button><button class="btn primary" data-w9-movie>Make movie</button></div></footer>';
  document.body.appendChild(dialog);
  let list=[],saving=false;
  function snapshot(){
    const title=ClipShelf.clean(q('[data-w9-title]').value)||defaults;
    const selected=list.filter(r=>r.enabled);
    const ranges=selected.map((r,i)=>({id:r.g.id,port:r.g.me.port,startFrame:r.startFrame,endFrame:r.endFrame,
      name:ClipShelf.clean(r.name)||('Highlight '+(i+1)),seasonMovie:title,prepared:seasonReady(r)}));
    const valid=!!ranges.length&&selected.every(r=>Number.isInteger(r.startFrame)&&Number.isInteger(r.endFrame)&&
      r.startFrame>=-123&&r.startFrame<=r.endFrame&&r.endFrame<=r.last);
    const conflict=valid&&selected.some((r,i)=>selected.some((o,j)=>j<i&&o.g.id===r.g.id&&r.startFrame<=o.endFrame&&r.endFrame>=o.startFrame));
    return {ranges,selected,valid:valid&&!conflict,conflict};
  }
  function status(){
    const {ranges,valid,conflict}=snapshot(),ready=ranges.filter(x=>x.prepared).length;
    const duration=ranges.reduce((n,r)=>n+r.endFrame-r.startFrame+1,0)/60;
    q('[data-w9-total]').textContent=wrapCount(ranges.length,'clip')+(valid?' · '+duration.toFixed(1)+'s · '+ready+' ready':'');
    const setup=ready!==ranges.length&&!Desktop.captureReady();
    q('[data-w9-note]').textContent=!valid?(conflict?'Two selections overlap. Adjust their frames or uncheck a clip.':!ranges.length?'Choose at least one clip.':'Use whole frames inside the replay, with the start before or at the end.'):
       setup?'Set up Slippi Playback Dolphin and your game image for gameplay. You can save cuts now.':
       'Next, export one combined MP4 or choose Open in editor for Montage Factory. '+(ready===ranges.length?'All footage is already prepared.':'Only the selected ranges will be recorded.');
    q('[data-w9-movie]').textContent=setup&&valid?'Capture setup':'Make movie';
    q('[data-w9-movie]').disabled=q('[data-w9-save]').disabled=!valid||saving;
  }
  function show(){
    q('.w9-cuts').innerHTML=list.map((r,i)=>'<article data-w9-index="'+i+'"><label class="w9-caption"><input type="checkbox" data-w9-keep '+(r.enabled?'checked':'')+'><span>'+esc(r.reason)+' · '+esc(r.g.me.character)+' · '+esc(nameOfGame(r.g))+'</span></label>'+
     '<div class="w9-fields"><label>Clip '+(i+1)+'<input type="text" data-w9-name maxlength="96" value="'+esc(r.name)+'"></label>'+
     '<label>In frame<input type="number" data-w9-in min="-123" max="'+r.last+'" value="'+r.startFrame+'"></label><label>Out frame<input type="number" data-w9-out min="-123" max="'+r.last+'" value="'+r.endFrame+'"></label>'+
     '<div class="w9-move"><button class="btn" aria-label="Move clip '+(i+1)+' earlier" data-w9-move="-1" '+(!i?'disabled':'')+'>↑</button><button class="btn" aria-label="Move clip '+(i+1)+' later" data-w9-move="1" '+(i===list.length-1?'disabled':'')+'>↓</button></div></div></article>').join('');
    status();
  }
  function populate(){
    list=seasonPicks(candidates,+q('[data-w9-pre]').value,+q('[data-w9-post]').value,+q('[data-w9-limit]').value);
    list.forEach(r=>{r.enabled=true});show();
  }
  dialog.addEventListener('input',e=>{
    const el=e.target,index=el.closest('[data-w9-index]')?.dataset.w9Index,r=list[index];
    if(!r)return;
    if(el.matches('[data-w9-keep]'))r.enabled=el.checked;
    if(el.matches('[data-w9-name]'))r.name=el.value;
    if(el.matches('[data-w9-in]'))r.startFrame=el.valueAsNumber;
    if(el.matches('[data-w9-out]'))r.endFrame=el.valueAsNumber;
    status();
  });
  dialog.addEventListener('change',e=>{if(e.target.matches('select'))populate()});
  dialog.addEventListener('click',async e=>{
    const button=e.target.closest('button');
    if(!button||saving)return;
    const d=button.dataset;
    if('w9Close' in d)return dialog.close();
    if('w9Order' in d){
      list.sort((a,b)=>(Number.isFinite(a.t)?a.t:Infinity)-(Number.isFinite(b.t)?b.t:Infinity)||a.startFrame-b.startFrame);
      return show();
    }
    if('w9Move' in d){
      const i=+button.closest('article').dataset.w9Index,j=i+Number(d.w9Move);
      if(list[j]){[list[i],list[j]]=[list[j],list[i]];show();q('[data-w9-index="'+j+'"] [data-w9-name]').focus()}
      return;
    }
    const {ranges,selected,valid}=snapshot();
    if(!valid)return;
    const note=q('[data-w9-note]');
    if('w9Movie' in d){
      if(Desktop.working){note.textContent='Dolphin is busy. Wait for the current job in Activity.';return}
      if(!ranges.every(r=>r.prepared)&&!Desktop.captureReady()){
        await Desktop.setup();
        return;
      }
      dialog.close();return Desktop.capture(ranges,'montage');
    }
    if(!('w9Save' in d))return;
    saving=true;
    const controls=[...dialog.querySelectorAll('input,button,select')].filter(el=>!el.disabled);
    for(const el of controls)el.disabled=true;
    let saved=0;
    try{
      for(const [i,r] of ranges.entries()){
        note.textContent='Saving cut '+(i+1)+' of '+ranges.length+'…';
        const g=selected[i].g,p=r.prepared;
        const item=p?{name:p.name,file:await ClipShelf.load(p.video),dolphinSegment:true,offset:p.offset}:{name:g.name};
        await ClipShelf.save({game:g,item,from:p?p.from:r.startFrame+123,to:p?p.to:r.endFrame+123,
          view:'dolphin',app:badge?'Achievement Arcade':'Melee Wrapped',name:r.name});
        saved++;
      }
      note.textContent=wrapCount(saved,'cut')+' available in Shared clips.';
    }catch(err){note.textContent=saved+' saved. '+(err.message||'Could not save the remaining cuts.')}
    finally{saving=false;for(const el of controls)el.disabled=false}
  });
  dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('focusin',e=>{if(e.target.matches('[data-w9-movie]')&&!saving)status()});
  populate();dialog.showModal();
}
window.Season9=Object.freeze({movie:seasonMovie});
