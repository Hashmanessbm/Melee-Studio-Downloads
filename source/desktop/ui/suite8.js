// Keyboard and pointer-friendly tool switcher. Only list tools that ship
// in this particular executable. Navigation uses the same lifecycle as #nav.
const quickSwitch=(()=>{
  let order=[];
  const key='studio-switcher-v8';
  try{const a=JSON.parse(localStorage.getItem(key));if(Array.isArray(a))order=a.filter(v=>typeof v==='string'&&Object.hasOwn(tools,v)).slice(0,5)}catch{}
  const keywords={home:'studio start',library:'slippi import synchronise sync match games',ghost:'barrel arcade buttons actions controller input display clip mp4',clipper:'trim cut mp4 video',clips:'highlight combos auto render search filters moves aerials throws',wrapped:'slippi year season recap statistics stats',themes:'art 8 bit design pixel barrel',achievements:'badges master goals',broadcast:'retro tv',rhythm:'beat music',vertical:'mobile phone',dna:'stats habits',punish:'openings improvement',montage:'compilation clips'};
  const dialog=document.createElement('dialog');
  dialog.className='quick8';
  dialog.setAttribute('aria-labelledby','jumpTitle8');
  dialog.innerHTML='<form method="dialog"><div><strong id="jumpTitle8">Find a tool</strong><button type="button" aria-label="Close tool search">Esc</button></div><input type="search" placeholder="Search by name or task" aria-label="Find a tool" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="jumpList8" autofocus><section id="jumpList8" role="listbox" aria-label="Tools"></section></form>';
  document.body.append(dialog);
  const list=dialog.querySelector('section'),q=dialog.querySelector('input');
  let rows=[],selected=0;
  function mark(idx){
    if(!rows.length)return;
    selected=(idx+rows.length)%rows.length;
    for(const [i,option] of [...list.children].entries())option.setAttribute('aria-selected',String(i===selected));
    q.setAttribute('aria-activedescendant','jumpOption'+selected);
    list.children[selected].scrollIntoView({block:'nearest'});
  }
  function draw(){
    const search=q.value.toLowerCase().trim().split(/\s+/);
    rows=[...new Set([...order,...Object.keys(tools)])].filter(id=>{
      const hay=[...tools[id].slice(0,2),keywords[id]||''].join(' ').toLowerCase();
      return search.every(w=>hay.includes(w));
    });
    list.innerHTML=rows.map((id,i)=>'<button type="button" role="option" id="jumpOption'+i+'" data-toolidx="'+i+'" tabindex="-1">'+
      '<span>'+esc(tools[id][0])+'</span><small>'+(mode===id?'Open':order.includes(id)?'Recent':'')+'</small></button>').join('');
    q.removeAttribute('aria-activedescendant');
    if(!rows.length){list.textContent='No matching tools. Try a shorter search.';return}
    mark(0);
  }
  function choose(i){
    if(!rows[i])return;
    dialog.close();
    if(mode!==rows[i])go(rows[i]);
  }
  function show(){
    if(document.querySelector('dialog[open]'))return;
    q.value='';dialog.showModal();draw();q.focus();
  }
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();choose(selected)};
  list.onclick=e=>{const el=e.target.closest('[data-toolidx]');if(el)choose(+el.dataset.toolidx)};
  q.oninput=draw;
  q.onkeydown=e=>{
    if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();mark(selected+(e.key==='ArrowUp'?-1:1))}
    if(e.key==='Enter'){e.preventDefault();choose(selected)}
  };
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.altKey&&!e.shiftKey){
      e.preventDefault();if(dialog.open)dialog.close();else show();
    }
  });
  document.querySelector('#quick8').onclick=show;
  return id=>{
    if(!Object.hasOwn(tools,id)||id==='home'||order[0]===id)return;
    order=[id,...order.filter(x=>x!==id)].slice(0,5);
    try{localStorage.setItem(key,JSON.stringify(order))}catch{}
  };
})();
