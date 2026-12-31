   let inspect=null,inspected=null,lastQueue='',tally=new Map(),historyNote='',historyRead=0;
   const queueBox=el('.f9-plan'),queueButton=el('[data-fq-queue]');
   const esc=t=>String(t??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
   const field=el('[data-fq-changes]');
   function preview(){
     const live=getLive?.(),rule=DesktopClips.parseRules(prefs.rules);
     const differs=!!(live&&rule&&live.serial!==JSON.stringify(rule));
     field.hidden=!differs;
     if(differs){
       el('[data-fq-saved]').textContent='Queue uses '+(DesktopClips.matchName(rule,api)||'all highlights')+' · '+DesktopClips.sorters.find(([k])=>k===rule.sort)[1];
       el('[data-fq-apply]').disabled=writing||!live.canSave;
       el('[data-fq-apply]').title=live.canSave?'Replace the saved filters and sort.':'Resolve invalid filters and leave Ready or Selected first.';
       el('[data-fq-revert]').disabled=writing;
     }
     queueButton.disabled=!known||!items.length;
     if(queueBox.hidden||!known)return;
     if(inspected!==prefs){
       inspected=prefs;inspect=plan(items,true);
       tally=new Map();
       for(const reason of inspect.skipped.values())tally.set(reason,(tally.get(reason)||0)+1);
     }
     const sorted=orderPriority(inspect.out.slice());
     const active=current?.key;
     // Preserve the worker's priority among unfinished picks but put the
     // clip already being rendered first, even after a priority change.
     const bucket=h=>active===key(h)?0:!seen.has(key(h))&&!failed.has(key(h))?1:2;
     sorted.sort((a,b)=>bucket(a)-bucket(b));
     const upcoming=sorted.filter(h=>bucket(h)===1);
     const statusOf=h=>row(h)?'Ready':seen.has(key(h))?'Removed':failed.has(key(h))?'Failed':
       key(h)===active&&prefs.enabled?'Rendering':key(h)===priority?'Pinned':prefs.enabled?'Queued':'Planned';
     const selected=live?.h,skipReason=inspect.skipped.get(selected?.key);
     const signature=JSON.stringify([prefs,priority,active,historyNote,skipReason,sorted.map(statusOf)]);
     if(signature===lastQueue)return;
     lastQueue=signature;
     const criteria=rule?((DesktopClips.matchName(rule,api)||'All highlights')+' · '+DesktopClips.sorters.find(([k])=>k===rule.sort)[1]):
       prefs.rules?'Saved filters unavailable':'Style ≥ '+prefs.minimum;
     const rows=sorted.map((h,index)=>{
       const keyNow=key(h),status=statusOf(h),pinned=priority===keyNow;
       const label=h.game.me.character+' vs '+(h.game.opp.tag||h.game.opp.character);
       const seq=h.moves.length>4?[...h.moves.slice(0,2),'…',h.moves.at(-1)]:h.moves;
       const text=(seq.join(' → ')||'Damage event')+' · '+Number(h.damage.toFixed(1))+'%'+(h.c.killed?' KO':'');
       const at=Math.floor((h.c.startFrame+123)/60);
       const meta=h.game.stage+' · '+Math.floor(at/60)+':'+String(at%60).padStart(2,'0')+' · '+((h.end-h.start+1)/60).toFixed(1)+'s';
       const control=bucket(h)===1&&(upcoming.length>1||pinned)?
         '<button type="button" data-fq-pin="'+h.rank+'" aria-pressed="'+pinned+'" title="One priority for this player in this window. The current render keeps running.">'+(pinned?'Unpin':'Pin next')+'</button>':'';
       return '<li><span class="f9-number">'+(index+1)+'</span><button type="button" class="f9-open" data-dc="reveal" data-index="'+h.rank+'" title="'+esc(label+' · '+text+' · '+meta)+'"><b>'+esc(label)+'</b><span>'+esc(text)+'</span><small>'+esc(meta)+'</small></button>'+
         '<div class="f9-state"><span>'+status+'</span>'+control+'</div></li>';
     }).join('');
     const oldScroll=queueBox.querySelector('ol')?.scrollTop||0;
     const undoFocus=queueBox.contains(document.activeElement)?document.activeElement.dataset.fqPin:null;
     queueBox.innerHTML='<div class="f9-queue-head"><b>'+(prefs.enabled?'Render queue':'Preview · Auto-render is off')+'</b><span>'+esc(criteria)+' · Top '+prefs.limit+'</span></div>'+
       '<p>'+esc(historyNote)+'Default trims with up to 2s extra per side. Finished and removed picks count toward the limit. Pinning applies in this window.</p>'+
       (rows?'<ol>'+rows+'</ol>':'<p>No eligible highlights. Check the rules or load real replays.</p>')+
       (skipReason?'<p class="f9-skip">Current highlight skipped · '+esc(skipReason)+'</p>':'')+
       (tally.size?'<div class="f9-exclude"><b>Skipped</b>'+[...tally].map(([k,n])=>'<span>'+esc(k)+' · '+n.toLocaleString()+'</span>').join('')+'</div>':'');
     if(rows)queueBox.querySelector('ol').scrollTop=oldScroll;
     if(undoFocus!=null)queueBox.querySelector('[data-fq-pin="'+undoFocus+'"]')?.focus({preventScroll:true});
   }
   queueButton.onclick=()=>{
     queueBox.hidden=!queueBox.hidden;
     queueButton.setAttribute('aria-expanded',String(!queueBox.hidden));
     preview();
     // The worker normally fetches history on enable. Read tombstones here
     // too, so disabled previews don't promise previously removed picks.
     if(!queueBox.hidden&&!prefs.enabled&&Date.now()>historyRead){
       historyRead=Date.now()+5000;
       call('history').then(keys=>{
         for(const k of keys)seen.add(k);
         historyNote='';preview();
       }).catch(()=>{historyNote='Unable to verify removed picks. ';preview()});
     }
   };
   queueBox.onclick=e=>{
     const b=e.target.closest('[data-fq-pin]');
     if(!b)return;
     const h=items[+b.dataset.fqPin];
     if(!h||!inspect?.out.includes(h)||seen.has(key(h))||failed.has(key(h)))return;
     priority=priority===key(h)?'':key(h);priorityPlayer=api.playerKey;
     // Invalidate the worker's cached ranking. A currently running pick
     // stays in the same capped set, so it will not be interrupted.
     pool=null;rank();later(50);
   };
   el('[data-fq-apply]').onclick=()=>{const state=getLive?.();if(state?.canSave)useRules(state.serial)};
   el('[data-fq-revert]').onclick=()=>el('[data-fq-review]').click();
