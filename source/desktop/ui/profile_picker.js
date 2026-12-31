function editAccounts(id=activeGroup()?.id||''){
 if(demo||writingProfile)return;
 if(processing||restoring||loadingCatalog)return toast('Wait for the replay library to finish loading.');
 const group=profiles.groups.find(g=>g.id===id);
 const rows=new Map(accountRows.map(r=>[r.key,r]));
 const selected=new Map();
 if(group){
   for(const c of group.codes)selected.set('code:'+codeText(c),c);
   for(const name of group.tags)selected.set(tagKey(name),name);
 }else if(rows.has(player)){
   const r=rows.get(player);selected.set(r.key,r.code||r.tag);
 }
 const caption=group?'Edit linked accounts':'Link accounts';
 modal(caption,`<div class="alt-body">
   <p>Choose the tags you play under. Wrapped and Combo finder will count each match once.</p>
   <div class="alt-fields">
    ${profiles.groups.length?`<label>Saved groups<select id="altGroups"><option value="">+ New group</option>${profiles.groups.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>').join('')}</select></label>`:''}
    <label>Group name<input id="altName" maxlength="64" placeholder="Name shown on Wrapped" autocomplete="off"></label>
   </div>
   <div class="alt-tally"><b id="altTotal"></b><button type="button" id="altClear" class="link">Clear selection</button><span id="altGames"></span></div>
   <div id="altChips"></div>
   <label for="altSearch">Find tags or paste codes separated by commas</label>
   <div class="alt-find"><input id="altSearch" aria-label="Search tags or enter connect codes" type="search" placeholder="Search or paste MAIN#123, ALT#456" autocomplete="off" spellcheck="false"><button type="button" class="btn" data-alt-add>Add</button></div>
   <div id="altChoices" aria-label="Accounts from your replay library"></div>
   <small id="altNote">Connect codes distinguish players who use the same name.</small>
   <div role="alert" id="altError"></div>
   <div class="alt-foot">${group?'<button class="link" data-alt-delete>Delete group</button>':''}<button class="btn" data-close>Cancel</button><button class="btn primary" data-alt-save>Save group</button></div>
 </div>`);
 const name=$('#altName'),search=$('#altSearch'),box=$('#altChoices'),error=$('#altError');
 name.value=group?.name||'';
 if($('#altGroups')){
   $('#altGroups').value=id;
   $('#altGroups').onchange=e=>editAccounts(e.target.value);
 }
 const validCode=c=>/^[\p{L}\p{N}_.-]{1,16}#[A-Z0-9]{1,10}$/u.test(c);
 const options=accountRows.map(r=>({...r,terms:[...r.names,r.code].join(' ').toLowerCase()}));
 // A tag can change, and two codes can share it. Resolve only unique
 // exact names to codes. Ambiguous picks always require a click.
 const byName=new Map();
 for(const r of accountRows)for(const label of r.names){
   const key=label.normalize('NFKC').toLowerCase();
   if(!byName.has(key))byName.set(key,new Map());
   byName.get(key).set(r.key,r);
 }
 function pending(){
   const entries=new Map();
   for(const piece of search.value.normalize('NFKC').split(/[,;]+/)){
     const value=piece.trim();
     if(!value)continue;
     const codes=codeText(value).split(/\s+/);
     if(codes.every(validCode)){
       for(const c of codes)entries.set('code:'+c,c);
       continue;
     }
     const found=byName.get(value.toLowerCase());
     if(!found?.size)return {issue:'Pick a tag below or enter a full code like MAIN#123.'};
     if(found.size>1)return {issue:'More than one player uses “'+value+'”. Pick the correct account or use its code.'};
     const row=found.values().next().value;
     entries.set(row.key,row.code||row.tag);
   }
   return {entries};
 }
 function showChoices(){
   const query=search.value.trim().normalize('NFKC').toLowerCase();
   const matches=options.filter(r=>!query||r.terms.includes(query));
   const addable=!!pending().entries?.size;
   $('[data-alt-add]').disabled=!addable;
   box.innerHTML=matches.slice(0,60).map(r=>{
     const checked=selected.has(r.key);
     return `<button type="button" data-alt-key="${esc(r.key)}" aria-pressed="${checked}">
        <i aria-hidden="true">${checked?'✓':'+'}</i><span>${esc(r.tag)} <small>${esc(r.code||'No code')}</small></span>
        <small>${r.n} ${r.n===1?'match':'matches'}</small></button>`;
   }).join('')||'<div class="alt-empty">'+(addable?'Click Add to include these accounts.':query?'No matching tag. Try the full connect code.':'Add replays to see tags here, or enter connect codes above.')+'</div>';
   if(matches.length>60)box.insertAdjacentHTML('beforeend','<div class="alt-empty">Search to find more accounts.</div>');
 }
 function show(){
   error.textContent='';
   let n=0,both=0;
   for(const {raw} of real.values()){
     const count=raw.players.filter(p=>selected.has(identity(p))).length;
     if(count)n++;if(count>1)both++;
   }
   $('#altClear').hidden=!selected.size;
   $('#altTotal').textContent=selected.size+(selected.size===1?' account':' accounts');
   $('#altGames').textContent=n.toLocaleString()+(n===1?' match':' matches');
   const keys=[...selected.keys()].sort((a,b)=>Number(a.startsWith('tag:'))-Number(b.startsWith('tag:')));
   $('#altChips').innerHTML=keys.map(key=>'<button type="button" title="Remove account" aria-label="Remove '+esc(selected.get(key))+'" data-alt-remove="'+esc(key)+'">'+esc(selected.get(key))+' <span aria-hidden="true">×</span></button>').join('')||'<small>Select accounts below.</small>';
   $('#altNote').textContent=both?'Both sides match in '+both+(both===1?' game.':' games.')+' The first account listed takes priority.':keys.some(k=>k.startsWith('tag:'))?'Tags without codes match only players with no code. Names can be shared.':'Connect codes distinguish players who use the same name.';
   name.placeholder=(rows.get(keys[0])?.tag||selected.get(keys[0])||'Name shown on Wrapped');
   showChoices();
 }
 $('#altClear').onclick=()=>{selected.clear();show();search.focus()};
 function addCodes(){
   const {entries,issue}=pending();
   if(!entries?.size){error.textContent=issue||'Pick a tag or enter a connect code.';return false}
   if(new Set([...selected.keys(),...entries.keys()]).size>64){error.textContent='Choose up to 64 accounts.';return false}
   for(const [key,label] of entries)selected.set(key,label);
   search.value='';show();search.focus();return true;
 }
 search.onpaste=e=>{
   const text=e.clipboardData?.getData('text/plain')||'';
   if(!/[\r\n]/.test(text))return;
   e.preventDefault();
   const sep=codeText(text).split(/[\s,;]+/).filter(Boolean).every(validCode)?' ':', ';
   search.setRangeText(text.replace(/[\r\n]+/g,sep),search.selectionStart,search.selectionEnd,'end');
   search.oninput();
 };
 search.oninput=()=>{showChoices();box.scrollTop=0;error.textContent=''};
 search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.isComposing)addCodes()}};
 $('[data-alt-add]').onclick=addCodes;
 box.onclick=e=>{
   const btn=e.target.closest('[data-alt-key]');if(!btn)return;
   const row=rows.get(btn.dataset.altKey);
   if(selected.has(row.key))selected.delete(row.key);
   else if(selected.size===64){error.textContent='Choose up to 64 accounts.';return}
   else selected.set(row.key,row.code||row.tag);
   const top=box.scrollTop;
   if(search.value)search.value='';
   show();box.scrollTop=top;
 };
 $('#altChips').onclick=e=>{
   const btn=e.target.closest('[data-alt-remove]');if(!btn)return;
   selected.delete(btn.dataset.altRemove);show();
 };
 async function save(remove){
   if(writingProfile)return;
   const next={...profiles,groups:profiles.groups.slice()};
   if(remove){
     if(!confirm('Delete this group? Your replays and clips will stay saved.'))return;
     next.groups=next.groups.filter(g=>g.id!==id);
     next.selected=player===groupKey(group)?groupMembers(group).find(k=>rows.has(k))||'':player;
   }else{
     if(search.value.trim()&&!addCodes())return;
     if(!selected.size){error.textContent='Select an account first.';return}
     const entry={id:id||crypto.randomUUID(),name:name.value.trim()||name.placeholder,codes:[],tags:[]};
     if(profiles.groups.some(g=>g.id!==id&&g.name.toLowerCase()===entry.name.toLowerCase())){
       error.textContent='Give this group a different name.';name.focus();return;
     }
     for(const [key,value] of selected)(key.startsWith('code:')?entry.codes:entry.tags).push(value);
     if(group)next.groups[next.groups.indexOf(group)]=entry;else next.groups.push(entry);
     next.selected=groupKey(entry);
   }
   profileBusy(true);
   const controls=[...pop.querySelectorAll('button,input,select')].filter(t=>!t.disabled);
   for(const t of controls)t.disabled=true;
   try{
     profiles=await Desktop.profiles(JSON.stringify(next));
     closeModal();usePerspective(profiles.selected);
     toast(remove?'Group deleted. Your matches and clips are unchanged.':'Group saved. '+api.games.length+' matching '+(api.games.length===1?'game.':'games.'));
   }catch(err){
     for(const t of controls)t.disabled=false;
     if(err.message.includes('another window')){
       closeModal();profileBusy(false);await readProfiles();toast('Another app updated your groups. Reopen Link accounts to try again.');
     }else error.textContent=err.message;
   }finally{profileBusy(false)}
 }
 $('[data-alt-save]').onclick=()=>save(false);
 if(group)$('[data-alt-delete]').onclick=()=>save(true);
 show();search.focus();
}
