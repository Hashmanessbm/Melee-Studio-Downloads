// Native menu rows are expensive even when their panel is closed. Large
// collections get a shortlist and one search action in the same control.
const nativeListLimit=2000,shortlistSize=80;
const pickerAction='@studio-search-';
const lastChoice=new WeakMap();
function individualOptions(rows,current,option){
 const large=rows.length>nativeListLimit;
 const shown=large?rows.slice(0,shortlistSize):rows;
 if(large&&current&&!shown.includes(current))shown.unshift(current);
 return (large?'<option value="'+pickerAction+'player">Search all '+rows.length.toLocaleString()+' players…</option>':'')+
   shown.map(r=>option(r.key,r.name,r.n)).join('');
}
const localReplayDates=new WeakMap();
const displayDate=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'numeric',day:'numeric'});
function replayDate(g){
 if(!g.date)return '';
 if(localReplayDates.has(g))return localReplayDates.get(g);
 const d=new Date(g.date);
 if(!Number.isFinite(+d))return g.date;
 const pad=n=>String(n).padStart(2,'0');
 const text=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());
 localReplayDates.set(g,text);
 return text;
}
function dateTerms(g){
 const iso=replayDate(g);
 if(!iso)return '';
 const d=new Date(g.date);
 return Number.isFinite(+d)?iso+' '+displayDate.format(d):iso;
}
function replayOption(g,kind){
 if(kind==='link')return g.name;
 if(kind==='open')return g.name+' · '+g.stage+' · '+g.me.tag+' vs '+g.opp.tag;
 return g.name+' · '+g.me.tag+' vs '+g.opp.tag+' · '+g.stage+' · '+replayDate(g);
}
api.matchChoices=(library,game,kind)=>{
 const large=library.length>nativeListLimit;
 const shown=large?library.slice(0,shortlistSize):library;
 if(large&&game&&!shown.some(x=>x.id===game.id)){
   const current=(library===api.games?lookup:editorLookup).get(game.id);
   if(current)shown.unshift(current);
 }
 const choices=shown.map(g=>[g.id,replayOption(g,kind)]);
 if(large)choices.unshift([pickerAction+kind,'Search all '+library.length.toLocaleString()+' matches…']);
 return choices;
};

// Existing saved filters still accept literal names. New choices bind to
// connect codes, keeping same-tag accounts distinct and aliases searchable.
api.opponentMenu=(games,current)=>{
 const names=new Map();
 let legacy=0;
 for(const game of games){
   const opp=game.opp,tag=opp.tag||opp.code;
   if(!tag)continue;
   if(current&&tag===current)legacy++;
   const key=opp.code?'code:'+codeText(opp.code):tag;
   let row=names.get(key);
   if(!row){
     const code=opp.code?codeText(opp.code):'';
     row={key,name:tag+(code&&tag!==code?' · '+code:''),code,n:0,tags:new Set()};
     names.set(key,row);
   }
   row.n++;row.tags.add(tag);
 }
 const sorted=Array.from(names.values()).sort((a,b)=>a.name.localeCompare(b.name));
 const large=sorted.length>nativeListLimit;
 const shown=large?sorted.slice(0,shortlistSize):sorted;
 let action=pickerAction+'opponent';
 while(names.has(action))action+='.';
 const choices=[['','All players']];
 if(large){
   choices.push([action,'Search all '+names.size.toLocaleString()+' opponents…']);
   if(names.has(current)&&!shown.includes(names.get(current)))shown.unshift(names.get(current));
 }
 if(legacy&&!names.has(current))choices.push([current,current+' · saved tag']);
 for(const row of shown)choices.push([row.key,row.name]);
 return {choices,open(select,previous){
   if(!large||select.value!==action)return false;
   select.value=previous;
   searchChoices(select,'opponent',sorted);
   return true;
 }};
};

function searchChoices(select,kind,opponents){
 const accounts=kind==='player'||kind==='opponent',browse=kind==='library';
 const rows=opponents||(accounts?profileIndex.sorted:browse||kind==='editor'||!activeGroup()?api.editorGames:api.games);
 const size=36;
 let shown=rows,page=0,timer;
 modal(browse?'All replays':opponents?'Find an opponent':accounts?'Find a player':'Find a match',`<div class="large-picker">
   <input type="search" aria-label="${accounts?'Player name or connect code':'Match search'}" autocomplete="off"
     placeholder="${accounts?'Tag or connect code':'Player, character, stage, date or file'}">
   <div class="lp-nav">
     <span role="status"></span><button type="button" data-lp-prev>Previous</button><button type="button" data-lp-next>Next</button>
   </div>
   <div class="lp-list"></div>
 </div>`,()=>{clearTimeout(timer);box.remove()});
 const box=pop.querySelector('.large-picker'),input=box.querySelector('input');
 const prev=box.querySelector('[data-lp-prev]'),next=box.querySelector('[data-lp-next]');
 const list=box.querySelector('.lp-list'),status=box.querySelector('[role=status]');
 function renderPage(){
   const start=page*size,end=Math.min(start+size,shown.length);
   prev.disabled=!page;next.disabled=end===shown.length;
   status.textContent=shown.length?(start+1).toLocaleString()+'–'+end.toLocaleString()+' of '+shown.length.toLocaleString():'No results';
   list.innerHTML=shown.slice(start,end).map((r,i)=>{
     const title=accounts?r.name:r.me.tag+' vs '+r.opp.tag;
     const detail=accounts?r.n.toLocaleString()+(r.n===1?' match':' matches'):
       [replayDate(r),r.stage,r.me.character+' vs '+r.opp.character,r.name].filter(Boolean).join(' · ');
     const current=(accounts?r.key:r.id)===select.value?' aria-current="true"':'';
     return '<button type="button" data-lp-row="'+(start+i)+'"'+current+'><b>'+esc(title)+'</b><small>'+esc(detail)+'</small></button>';
   }).join('');
   list.scrollTop=0;
 }
 function matches(r,terms){
   const text=(opponents?[r.name,r.code,...r.tags]:accounts?[r.code,...r.names]:
     [r.name,r.stage,r.date,terms.some(v=>/[0-9][/.\-][0-9]/.test(v))?dateTerms(r):'',r.me.tag,r.me.code,r.me.character,r.opp.tag,r.opp.code,r.opp.character])
     .join(' ').normalize('NFKC').toLowerCase();
   return terms.every(term=>text.includes(term));
 }
 input.oninput=()=>{
   clearTimeout(timer);page=0;
   const terms=input.value.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
   if(!terms.length){shown=rows;renderPage();return}
   shown=[];list.replaceChildren();prev.disabled=next.disabled=true;status.textContent='Searching…';
   let index=0;
   // Let another keystroke or Escape cancel a scan before it reaches the
   // end of a six-figure library. Retain references only to matching rows.
   function scan(){
     const deadline=performance.now()+8;
     do{
       const stop=Math.min(rows.length,index+128);
       while(index<stop){const r=rows[index++];if(matches(r,terms))shown.push(r)}
     }while(index<rows.length&&performance.now()<deadline);
     if(index<rows.length)timer=setTimeout(scan,0);
     else renderPage();
   }
   timer=setTimeout(scan,110);
 };
 prev.onclick=()=>{page--;renderPage()};
 next.onclick=()=>{page++;renderPage()};
 list.onclick=e=>{
   const button=e.target.closest('[data-lp-row]');
   if(!button)return;
   const row=shown[+button.dataset.lpRow];
   closeModal();
   if(!select.isConnected)return toast('The library changed. Open the list again.');
   // A direct library preview can be outside the active perspective.
   // Never save the chosen replay as a player or change an editor port.
   if(browse){
     if(!api.editorGame(row.id))return toast('This replay is no longer in the library.');
     return openGame(row.id);
   }
   const id=accounts?row.key:row.id;
   if(!Array.from(select.options).some(o=>o.value===id)){
     select.querySelector('option[data-lp-extra]')?.remove();
     const text=opponents?row.name:accounts?row.name+' ('+row.n+')':replayOption(row,kind);
     const option=new Option(text,id);
     option.dataset.lpExtra='';
     select.add(option);
   }
   select.value=id;
   select.dispatchEvent(new Event('change',{bubbles:true}));
 };
 renderPage();input.focus();
}
document.addEventListener('change',event=>{
 const select=event.target;
 if(!select.matches('select#player,select[data-gi-library],select[data-replay]'))return;
 if(!select.value.startsWith(pickerAction)){
   lastChoice.set(select,select.selectedOptions[0]);
   return;
 }
 event.stopImmediatePropagation();
 const kind=select.value.slice(pickerAction.length),last=lastChoice.get(select);
 // A choice may already be opening when Search is opened again. Restore it
 // on cancel until the editor replaces its menu with the new selection.
 select.value=kind==='player'?player:last&&select.contains(last)?last.value:select.querySelector('option[selected]')?.value||'';
 searchChoices(select,kind);
},true);

// Cache only the current view's rows. Pagination never re-runs a search or
// sorts the shared game array, which other tools expect in newest-first order.
function libraryMatches(games,search,result,order){
 const terms=search.normalize('NFKC').toLowerCase().split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
 const byDate=terms.some(v=>/[0-9][/.\-][0-9]/.test(v));
 let rows=games;
 if(result||terms.length)rows=games.filter(g=>{
   if(result&&String(g.win)!==result)return false;
   if(!terms.length)return true;
   const label=[g.name,g.me.tag,g.me.code,g.me.character,g.stage,g.opp.tag,g.opp.character,g.opp.code,g.date,byDate?dateTerms(g):'']
     .join(' ').normalize('NFKC').toLowerCase();
   return terms.some(term=>label.includes(term));
 });
 if(order==='new')return rows;
 if(rows===games)rows=games.slice();
 if(order==='old')rows.sort((a,b)=>Number(!a.date)-Number(!b.date)||(a.date||'').localeCompare(b.date||''));
 if(order==='long')rows.sort((a,b)=>b.duration-a.duration);
 if(order==='short')rows.sort((a,b)=>a.duration-b.duration);
 return rows;
}
