// Profiles are views over the original library. A player's actual code,
// controller port and match data are never replaced by the profile name.
const codeText=x=>String(x||'').normalize('NFKC').trim().toUpperCase();
const tagKey=name=>'tag:'+name.trim().toLowerCase();
const identity=p=>p.code?'code:'+codeText(p.code):p.tag&&p.tag!=='Port '+p.port?tagKey(p.tag):'port:'+p.port;
const groupKey=g=>'alts:'+g.id;
const groupMembers=g=>[...g.codes.map(c=>'code:'+codeText(c)),...g.tags.map(tagKey)];
let profiles={groups:[],selected:'',revision:0},accountRows=[],writingProfile=false;
const activeGroup=()=>!demo&&profiles.groups.find(g=>groupKey(g)===player);
const playerTitle=()=>activeGroup()?.name||api.games[0]?.me.tag||'Player';
const profileMenu=()=>demo?[]:profiles.groups;
function clipAccount(row){
 const game=real.get(row.replay?.key?.replace(/^replay-/,''))?.raw;
 const side=game?.players.find(p=>p.port===row.port);
 return side?identity(side):row.playerKey||'';
}
// Player selections and preferred editor ports change more often than the
// library. Keep one order and counts for the exact sequence of summaries.
// Checking references also detects replacements that preserve the row count.
let profileIndex;
function indexedProfiles(){
 if(profileIndex?.pool===pool&&profileIndex.items.length===pool.size){
   let i=0;
   for(const {raw} of pool.values()){
     if(raw!==profileIndex.items[i].raw){i=-1;break}
     i++;
   }
   if(i===pool.size)return profileIndex;
 }
 profileIndex=null;
 const counts=new Map(),items=[];
 for(const {raw} of pool.values()){
   const a=identity(raw.players[0]),b=identity(raw.players[1]);
   items.push({raw,a,b,view:null});
   for(let i=0;i<2;i++){
     const key=i?b:a,p=raw.players[i];
     let row=counts.get(key);
     if(!row){
       const code=codeText(p.code);
       row={name:p.tag+(code&&code!==p.tag?' · '+code:''),tag:p.tag,code,n:0,key,names:new Set()};
       counts.set(key,row);
     }
     row.names.add(p.tag);
     if(!i||a!==b)row.n++;
   }
 }
 const sorted=[...counts.values()].sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name));
 accountRows=sorted.filter(r=>!r.key.startsWith('port:'));
 const ordered=items.slice().sort((a,b)=>b.raw.date.localeCompare(a.raw.date));
 return profileIndex={pool,counts,items,sorted,ordered};
}
function refresh(){
 const {counts,sorted,ordered}=indexedProfiles();
 const groupCounts=new Map(),byMember=new Map();
 for(const group of profileMenu()){
   groupCounts.set(groupKey(group),0);
   for(const key of groupMembers(group)){
     if(!byMember.has(key))byMember.set(key,new Set());
     byMember.get(key).add(groupKey(group));
   }
 }
 if(groupCounts.size)for(const {a,b} of ordered){
   const left=byMember.get(a),right=byMember.get(b);
   if(left)for(const id of left)groupCounts.set(id,groupCounts.get(id)+1);
   if(right)for(const id of right)if(!left?.has(id))groupCounts.set(id,groupCounts.get(id)+1);
 }
 const known=k=>counts.has(k)||groupCounts.has(k);
 if(!known(player))player=(!demo&&known(savedPlayer)?savedPlayer:sorted[0]?.key)||'';
 const sel=$('#player');
 const opt=(key,name,n)=>'<option value="'+esc(key)+'">'+esc(name)+' ('+n+')</option>';
 const singles=individualOptions(sorted,counts.get(player),opt);
 sel.innerHTML=groupCounts.size?'<optgroup label="Linked accounts">'+profileMenu().map(g=>opt(groupKey(g),g.name,groupCounts.get(groupKey(g)))).join('')+'</optgroup>'+(singles?'<optgroup label="Individual accounts">'+singles+'</optgroup>':''):singles;
 sel.value=player;$('#who').hidden=!player;
 sel.title=sel.selectedOptions[0]?.textContent||'Choose a player';
 const group=activeGroup();
 const link=$('[data-alts]');link.hidden=demo;link.disabled=restoring||writingProfile;
 link.textContent=group?'Edit group':'Link accounts';
 const ranked=new Map((group?groupMembers(group):[player]).map((k,i)=>[k,i]));
 api.games=[];api.editorGames=[];lookup.clear();editorLookup.clear();
 for(const row of ordered){
   // A linked match counts once, with the first selected account taking
   // priority. Per-replay port choices apply to editor views only.
   const r=row.raw,a=ranked.get(row.a),b=ranked.get(row.b);
   const found=a==null?(b==null?-1:1):(b<a?1:0);
   const port=editorPorts.get(r.id);
   const preferred=port==null?-1:r.players.findIndex(p=>p.port===port);
   const k=preferred>=0?preferred:Math.max(0,found);
   if(row.view?.me!==r.players[k])row.view=profileGame(r,k);
   const game=row.view;
   editorLookup.set(r.id,game);
   api.editorGames.push(game);
   if(found<0)continue;
   const filtered=found===k?game:profileGame(r,found);
   api.games.push(filtered);lookup.set(r.id,filtered);
 }
 const badge=$('#navCount');
 badge.textContent=restoring&&!demo?'…':pool.size.toLocaleString();
 badge.title=restoring&&!demo?'Opening replay library':pool.size.toLocaleString()+' total · '+api.games.length.toLocaleString()+' for this player';
 $('#status').hidden=!demo;
}
function profileGame(raw,i){
 // Copy the summary once, leaving the parser-owned data untouched.
 return Object.assign({},raw,{me:raw.players[i],opp:raw.players[1-i],win:raw.winner===-1?null:raw.winner===i,hasFrames:true});
}
function usePerspective(key){
 if(!demo){savedPlayer=key}
 player=key;
 // A deliberate perspective change supersedes older per-game choices
 // on matching replays. Unrelated clips keep their own input source.
 const selected=activeGroup();
 const keys=new Set(selected?groupMembers(selected):[key]);
 for(const id of editorPorts.keys()){
   const game=pool.get(id)?.raw;
   if(!game||game.players.some(p=>keys.has(identity(p))))editorPorts.delete(id);
 }
 refresh();
 if(!demo&&remember)setPlayerPreference();
 if(isEditor(mode))api.focus={playerChanged:true};
 render();
}
function profileBusy(value){
 writingProfile=value;
 $('#player').disabled=value;
 $('[data-alts]').disabled=value||restoring;
}
async function readProfiles(initial=false){
 if(writingProfile||demo)return;
 try{
   const next=await Desktop.profiles();
   if(writingProfile||demo||next.revision<profiles.revision)return;
   if(initial){
     profiles=next;
     if(next.revision)savedPlayer=next.selected;
   }else if(next.revision!==profiles.revision&&!pop.open&&!processing&&!document.querySelector('dialog[open]')){
     profiles=next;
     usePerspective(next.selected);
   }
 }catch(err){toast('Could not load linked accounts. '+err.message)}
}
async function changePerspective(key){
 if(demo){usePerspective(key);return}
 if(writingProfile)return;
 profileBusy(true);
 usePerspective(key);
 try{
   profiles=await Desktop.profiles(JSON.stringify({...profiles,selected:key}));
 }catch(err){
   profileBusy(false);
   await readProfiles();
   toast('Could not save this selection. '+err.message);
 }finally{profileBusy(false)}
}
