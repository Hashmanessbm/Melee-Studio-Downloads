// Listening volume belongs after the recording tap. Mute affects speakers only.
(()=>{
  const key='studio-preview-audio-v4',listeners=new Set();
  let setting={level:5,muted:false};
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(Number.isFinite(saved?.level))setting={level:Math.round(Math.min(100,Math.max(0,saved.level))),muted:!!saved.muted};
  }catch{}
  function read(){return setting.muted?0:(setting.level/100)**2}
  function apply(){
    try{localStorage.setItem(key,JSON.stringify(setting))}catch{}
    listeners.forEach(f=>f(read()));
  }
  function follow(f){listeners.add(f);f(read());return ()=>listeners.delete(f)}
  function bind(v){return follow(g=>{v.volume=g;v.muted=g===0})}
  function mount(host){
    const node=document.createElement('div');node.className='gs-listen';
    node.innerHTML='<button type="button" data-gs-mute><svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3Z"/><path class="gs-on" d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/><path class="gs-off" d="m16 9 6 6m0-6-6 6"/></svg></button><input type="range" data-gs-level min="0" max="100" step="1" aria-label="Preview volume"><output></output>';
    node.title='Preview volume · Extra precision at low levels · Export audio is independent';
    host.appendChild(node);
    const b=node.querySelector('button'),r=node.querySelector('input'),out=node.querySelector('output');
    b.onclick=()=>{if(!setting.level){setting.level=5;setting.muted=false}else setting.muted=!setting.muted;apply()};
    r.oninput=()=>{setting.level=Number(r.value);setting.muted=false;apply()};
    const off=follow(level=>{
      const pct=setting.muted?0:setting.level;
      b.title=level?'Mute preview':'Unmute preview';b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-pressed',String(!level));
      r.value=pct;r.setAttribute('aria-valuetext',pct+'%');
      out.textContent=pct+'%';node.classList.toggle('gs-muted',!level);
    });
    return ()=>{off();node.remove()};
  }
  window.GameSound={mount,bind,follow,read};
})();
