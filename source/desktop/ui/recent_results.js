// A short history of views only. Preserve player isolation and avoid
// retaining replay objects, media, decoded frames or old DOM trees.
const resultTrail=new Map();
const trailOwner=()=>JSON.stringify([demo,player]);
function rememberSpot(root,view){
 if(!player||!root||restoring||root.dataset.scene9!==sceneKey9(mode))return;
 const owner=trailOwner(),trail=resultTrail.get(owner)||[];
 const library=mode==='library'?libraryViews.get(owner):null;
 const finder=root.finderPosition?.();
 const focus=view.focus;
 const selected=root.querySelector('[data-resumed]');
 const node=selected?.dataset.match||'';
 const desc=finder?.description||
  (library?[library.search,library.result==='true'?'Wins':library.result==='false'?'Losses':'', 'Page '+(library.page+1)].filter(Boolean).join(' · '):
  [focus?.character,focus?.stage,focus?.query,focus?.move,focus?.rival,view.extra?.title,view.chapter,view.filter].filter(Boolean).join(' · '));
 const snap={mode,owner,view,library:library?{...library}:null,finder,node,desc};
 const key=JSON.stringify([mode,library,finder?.key,finder?.filter,node,focus,view.extra,view.chapter,view.tab,view.filter]);
 // Do not duplicate an unchanged location in history after a round trip.
 snap.key=key;
 resultTrail.delete(owner);
 resultTrail.set(owner,[snap,...trail.filter(r=>r.key!==key)].slice(0,8));
 if(resultTrail.size>24)resultTrail.delete(resultTrail.keys().next().value);
}
function reopenSpot(spot){
 if(spot.owner!==trailOwner())return toast('Choose the original player to revisit this result.');
 go(spot.mode,{resumeSpot:spot});
}
function resultsNavigation(){
 const trail=resultTrail.get(trailOwner())||[];
 const crumb=$('#crumb'),nav=$('#nav');
 let recent=nav.querySelector('[data-recent-results]');
 if(!recent){
   recent=document.createElement('button');recent.className='nav-btn';
   recent.type='button';recent.dataset.recentResults='';
   recent.innerHTML=ic('search',16)+'Recent results';
   nav.querySelector('[data-go=library]')?.after(recent);
 }
 recent.hidden=!trail.length;
 recent.onclick=()=>{
   const list=resultTrail.get(trailOwner())||[];
   modal('Recent results','<div class="return-list">'+list.map((r,i)=>
    '<button type="button" data-spot="'+i+'"><b>'+esc(tools[r.mode][0])+'</b><small>'+esc(r.desc||'Return to your last view')+'</small></button>').join('')+'</div>');
   pop.querySelectorAll('[data-spot]').forEach(b=>b.onclick=()=>reopenSpot(list[Number(b.dataset.spot)]));
 };
 if(!isEditor(mode)||!trail.length)return;
 const previous=trail[0],back=document.createElement('button');
 back.className='resume-spot';back.type='button';back.dataset.resultBack='';
 back.textContent='← '+tools[previous.mode][0];back.title='Return to '+tools[previous.mode][0]+' · '+previous.desc;
 back.onclick=()=>reopenSpot(previous);
 crumb.append(back);
}
function markMatch(root,id){
 for(const el of root.querySelectorAll('[data-match]'))el.toggleAttribute('data-resumed',el.dataset.match===id);
}
