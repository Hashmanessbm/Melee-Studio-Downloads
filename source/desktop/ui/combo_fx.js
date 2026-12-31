  // Combo Studio • creative choices belong to the cut. Times for titles and
  // camera keys use source frames, so trimming never slides them over a hit.
  // Fade lengths use output frames and stay attached to the outer cut edges.
  const comboFXBuffers = new WeakMap();
  const comboFXPanels = {titles:true,camera:false,picture:false,fades:false};
  const comboFXLayer = new WeakMap();
  const comboFXMaxKeys = 240, comboFXMaxTitles = 12;
  const comboFXFrame = t => Math.round(t * 60);
  const comboFXFirst = item => comboFXFrame(item.from);
  const comboFXLast = item => Math.max(comboFXFirst(item),comboFXFrame(item.to)-1);
  const comboFXHere = item => clamp(comboFXFrame(currentSource(item)),comboFXFirst(item),comboFXLast(item));
  const comboFXVisible = (title,frame) => (title.start==null||title.start<=frame) && (title.end==null||title.end>=frame);

  function comboFXClean(value) {
    const raw = value && typeof value==='object' ? value : {};
    const num = (v,min,max,fallback) => Number.isFinite(v) ? clamp(Math.round(v),min,max) : fallback;
    const frame = v => num(v,0,60*60*60*24,null);
    const pick = (v,choices) => choices.includes(v)?v:choices[0];
    const color = (v,d) => typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v)?v:d;
    const camera = v => ({zoom:num(v?.zoom,100,400,100),x:num(v?.x,-100,100,0),y:num(v?.y,-100,100,0)});
    const keys = new Map();
    if(Array.isArray(raw.keys))for(const k of raw.keys.slice(0,comboFXMaxKeys)){
      const f=frame(k?.frame);
      if(f!=null)keys.set(f,{frame:f,...camera(k)});
    }
    const titles = Array.isArray(raw.titles)?raw.titles.slice(0,comboFXMaxTitles).map(t=>{
      const start=frame(t?.start),end=frame(t?.end);
      return {
        text:typeof t?.text==='string'?t.text.slice(0,180):'',
        start,end:start!=null && end!=null?Math.max(start,end):end,
        font:pick(t?.font,['bold','heavy','plain','mono','serif']),
        align:pick(t?.align,['center','left','right']),
        style:pick(t?.style,['outline','plain','box','card']),
        color:color(t?.color,'#ffffff'),back:color(t?.back,'#10141e'),
        size:num(t?.size,3,20,8),position:num(t?.position,5,95,50)
      };
    }):[];
    return {
      ...camera(raw),keys:[...keys.values()].sort((a,b)=>a.frame-b.frame),
      motion:pick(raw.motion,['linear','smooth','hold']),titles,
      brightness:num(raw.brightness,0,200,100),contrast:num(raw.contrast,0,200,100),
      saturation:num(raw.saturation,0,200,100),
      fadeIn:num(raw.fadeIn,0,180,0),fadeOut:num(raw.fadeOut,0,180,0),
      inColor:pick(raw.inColor,['black','white']),outColor:pick(raw.outColor,['black','white'])
    };
  }

  function comboFXActive(item){
    if(!item?.comboFX)return false;
    const fx=comboFXClean(item.comboFX);
    return !!(fx.keys.length || fx.zoom!==100 || fx.brightness!==100 ||
      fx.contrast!==100 || fx.saturation!==100 || fx.fadeIn || fx.fadeOut ||
      fx.titles.some(t=>t.text.trim() && (t.start??0)<=comboFXLast(item) && (t.end??Infinity)>=comboFXFirst(item)));
  }

  function comboFXSplit(left,right){
    if(!left?.comboFX || !right)return;
    // Keep off-trim keys as interpolation anchors, including on the right half.
    left.comboFX=comboFXClean(left.comboFX);
    right.comboFX=comboFXClean(left.comboFX);
    left.comboFX.fadeOut=0;
    right.comboFX.fadeIn=0;
  }

  function comboFXCamera(fx,frame){
    const keys=fx.keys;
    if(!keys.length)return {zoom:fx.zoom,x:fx.x,y:fx.y};
    const i=keys.findIndex(k=>k.frame>=frame);
    if(i<=0 || keys[i].frame===frame){
      const {zoom,x,y}=keys[i<0?keys.length-1:i];
      return {zoom,x,y};
    }
    const a=keys[i-1], b=keys[i];
    let p=(frame-a.frame)/(b.frame-a.frame);
    if(fx.motion==='smooth')p=p*p*(3-2*p);
    if(fx.motion==='hold')p=0;
    const lerp=k=>a[k]+(b[k]-a[k])*p;
    return {zoom:lerp('zoom'),x:lerp('x'),y:lerp('y')};
  }

  function comboFXTitle(c,t,w,h) {
    if(!t.text.trim())return;
    const font={
      bold:'bold Arial, sans-serif',heavy:'900 Impact, "Arial Black", sans-serif',
      plain:'normal Arial, sans-serif',mono:'bold Consolas, monospace',serif:'bold Georgia, serif'
    }[t.font];
    const maxWidth=.86*w, family=font.indexOf(' ');
    let size=Math.min(w,h)*t.size/100;
    const setFont=()=>{c.font=font.slice(0,family)+' '+size+'px'+font.slice(family)};
    setFont();
    // Honour hard returns, wrap words and fit even unbroken player tags.
    const lines=[];
    for(const part of t.text.split(/\r?\n/)){
      let line='';
      for(const word of part.trim().split(/\s+/)){
        const next=line?line+' '+word:word;
        if(line && c.measureText(next).width>maxWidth){lines.push(line);line=word}
        else line=next;
      }
      lines.push(line);
    }
    size*=Math.min(1,.84*h/(size*1.2*lines.length));
    setFont();
    const height=lines.length*size*1.2;
    const cy=clamp(t.position*h/100,height/2+.05*h,h-height/2-.05*h);
    const x=t.align==='left'?.07*w:t.align==='right'?.93*w:w/2;
    if(t.style==='box'||t.style==='card'){
      c.fillStyle=t.back;
      if(t.style==='card')c.fillRect(0,0,w,h);
      else {
        c.globalAlpha=.89;
        c.fillRect(0,cy-height/2-size*.23,w,height+size*.46);
        c.globalAlpha=1;
      }
    }
    c.fillStyle=t.color;c.strokeStyle=t.back;
    c.lineWidth=size*.11;c.lineJoin='round';c.textAlign=t.align;c.textBaseline='middle';
    lines.forEach((line,i)=>{
      const y=cy+(i-(lines.length-1)/2)*size*1.2;
      if(t.style==='outline')c.strokeText(line,x,y,maxWidth);
      c.fillText(line,x,y,maxWidth);
    });
  }

  function comboFXDraw(c,clip,t,source) {
    if(!clip.item.comboFX)return;
    const fx=comboFXClean(clip.item.comboFX);
    const {width:w,height:h}=c.canvas;
    // Fractional frames keep camera motion smooth in retimed footage.
    const f=clamp(source*60,comboFXFirst(clip.item),comboFXLast(clip.item));
    const pose=comboFXCamera(fx,Math.abs(Math.round(f)-f)<1e-6?Math.round(f):f);
    const grade=fx.brightness!==100 || fx.contrast!==100 || fx.saturation!==100;
    c.save();
    try{
      c.resetTransform();
      c.globalAlpha=1;c.globalCompositeOperation='source-over';c.filter='none';
      if(pose.zoom>100||grade){
        let copy=comboFXBuffers.get(c);
        if(!copy){
          copy=document.createElement('canvas');
          comboFXBuffers.set(c,copy);
        }
        if(copy.width!==w)copy.width=w;
        if(copy.height!==h)copy.height=h;
        copy.getContext('2d',{alpha:false}).drawImage(c.canvas,0,0);
        const sw=w*100/pose.zoom, sh=h*100/pose.zoom;
        if(grade)c.filter='brightness('+fx.brightness+'%) contrast('+fx.contrast+'%) saturate('+fx.saturation+'%)';
        c.drawImage(copy,(w-sw)*(100+pose.x)/200,(h-sh)*(100+pose.y)/200,sw,sh,0,0,w,h);
        c.filter='none';
      }
      for(const title of fx.titles){
        if(comboFXVisible(title,Math.round(f)))comboFXTitle(c,title,w,h);
      }
      const fade=(n,elapsed,color)=>{
        if(!n||elapsed>=n)return;
        c.globalAlpha=clamp(1-elapsed/n,0,1);
        c.fillStyle=color;c.fillRect(0,0,w,h);
      };
      fade(fx.fadeIn,(t-clip.start)*60,fx.inColor);
      fade(fx.fadeOut,(clip.end-t)*60-1,fx.outColor);
    }finally{c.restore()}
  }

  function comboFXSettings(){
    const item=chosen();
    if(!item)return '<div class="combo-fx"><p>Select a clip to add titles, motion, color and fades.</p></div>';
    const fx=comboFXClean(item.comboFX);
    const layer=clamp(comboFXLayer.get(item)||0,0,Math.max(0,fx.titles.length-1));
    const title=fx.titles[layer]||comboFXClean({titles:[{}]}).titles[0];
    const camera=comboFXCamera(fx,comboFXHere(item));
    const fields={...fx,...camera,...title};
    const button=(action,label,other='')=>`<button type="button" data-cfx-act="${action}" ${other}>${label}</button>`;
    const select=(key,label,values,value=fields[key])=>`<label>${label}<select data-cfx="${key}">${values.map(([k,name])=>`<option value="${k}"${value===k?' selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
    const colors=[['black','Black'],['white','White']];
    const color=(key,label)=>`<label class="cfx-color">${label}<input type="color" data-cfx="${key}" value="${fields[key]}"></label>`;
    const range=(key,label,lo,hi,unit='%')=>`<label class="cfx-range"><span>${label}</span><input type="range" min="${lo}" max="${hi}" value="${Math.round(fields[key])}" data-cfx="${key}" data-cfx-unit="${unit}" aria-label="${label}"><output>${Math.round(fields[key])}${unit}</output></label>`;
    const group=(id,name,content)=>`<details data-cfx-group="${id}" ${comboFXPanels[id]?'open':''}><summary>${name}<small data-cfx-status="${id}"></small></summary><div class="cfx-body">${content}</div></details>`;
    const side=(id,name)=>`<div class="cfx-fade">${range('fade'+id,name,0,180,'f')}${select(id.toLowerCase()+'Color','',colors)}</div>`;
    return `<div class="combo-fx" data-cfx-layer="${layer}">
      <div class="cfx-head"><b title="${esc(item.name)}">${esc(item.name)}</b><output data-cfx-frame></output></div>
      ${group('titles','Titles & captions',`
        <div class="cfx-title-list">
          ${select('layer','Layer',fx.titles.length?fx.titles.map((t,i)=>[i,(i+1)+' · '+(t.text.trim().slice(0,24)||'Untitled')]):[[0,'New title']],layer)}
          ${button('new','+ Layer',fx.titles.length>=comboFXMaxTitles?'disabled':'')}
          ${button('remove','Remove',!fx.titles.length?'disabled':'')}
        </div>
        <textarea data-cfx="text" rows="2" maxlength="180" aria-label="Title text" placeholder="Type a name or caption…" spellcheck="false">${esc(title.text)}</textarea>
        <div class="cfx-pair">
          ${select('font','Type',[['bold','Bold'],['heavy','Heavy'],['plain','Regular'],['mono','Mono'],['serif','Serif']])}
          ${select('align','Align',[['center','Center'],['left','Left'],['right','Right']])}
        </div>
        <div class="cfx-styling">
          ${select('style','Background',[['outline','Outline'],['plain','None'],['box','Band'],['card','Solid card']])}
          ${color('color','Text')}${color('back','Accent')}
        </div>
        ${range('size','Size',3,20)}${range('position','Height',5,95)}
        <div class="cfx-clock"><b>Timing</b><output data-cfx-timing></output></div>
        <div class="cfx-three">
          ${button('start','Start here')}${button('end','End here')}${button('full','Full clip')}
        </div>
        <p>Choose Solid card for a full-screen title. Set its first and last frames with the playhead.</p>
      `)}
      ${group('camera','Zoom & pan',`
        ${range('zoom','Zoom',100,400)}${range('x','Pan X',-100,100)}${range('y','Pan Y',-100,100)}
        <div class="cfx-pair">
          ${button('key','+ Key here','class="cfx-primary"')}${button('reset-camera','Reset camera')}
        </div>
        <div data-cfx-keys class="cfx-keys" role="group" aria-label="Go to camera key"></div>
        ${select('motion','Between keys',[['linear','Linear'],['smooth','Ease in and out'],['hold','Hold until next key']])}
        <p>Zoom in to pan. Add a key, move the playhead and adjust the sliders to create the next key. Select a key to revisit it.</p>
      `)}
      ${group('picture','Picture',`
        ${range('brightness','Brightness',0,200)}
        ${range('contrast','Contrast',0,200)}
        ${range('saturation','Saturation',0,200)}
        ${button('reset-picture','Reset picture')}
      `)}
      ${group('fades','Cut fades',`
        ${side('In','Fade in')}${side('Out','Fade out')}
        <p>60 frames = 1 second. Set both to zero for a hard cut.</p>
        ${button('reset-fades','Clear fades')}
      `)}
    </div>`;
  }

  function comboFXTick(){
    const el=$('.combo-fx'), item=chosen();
    if(!el || !item || !el.hasAttribute('data-cfx-layer'))return;
    const frame=comboFXHere(item), first=comboFXFirst(item), last=comboFXLast(item);
    if(el.cfxItem===item && el.cfxFrame===frame && el.cfxSeen===item.comboFX)return;
    const changed=el.cfxItem!==item || el.cfxSeen!==item.comboFX;
    el.cfxItem=item;el.cfxFrame=frame;el.cfxSeen=item.comboFX;
    const fx=comboFXClean(item.comboFX);
    const title=fx.titles[+el.dataset.cfxLayer];
    const set=(sel,text)=>{
      const node=el.querySelector(sel);
      if(node && node.textContent!==text)node.textContent=text;
    };
    const status=(id,text)=>{
      const node=el.querySelector('[data-cfx-status="'+id+'"]');
      node.textContent=text||'Off';
      node.classList.toggle('is-used',!!text);
    };
    set('[data-cfx-frame]','F'+(frame-first)+' / '+(last-first));
    const start=Math.max(title?.start??first,first), end=Math.min(title?.end??last,last);
    const visible=title?.text.trim() && comboFXVisible(title,frame);
    const timing=el.querySelector('[data-cfx-timing]');
    timing.classList.toggle('is-used',!!visible);
    set('[data-cfx-timing]',end<start?'Outside trim':start===first && end===last?'Full clip':'F'+(start-first)+' – F'+(end-first));
    const pose=comboFXCamera(fx,frame);
    const keyHere=fx.keys.some(k=>k.frame===frame);
    const full=fx.keys.length>=comboFXMaxKeys && !keyHere;
    for(const k of ['zoom','x','y']){
      const input=el.querySelector('[data-cfx="'+k+'"]');
      if(input!==el.cfxLive)input.value=Math.round(pose[k]);
      input.nextElementSibling.textContent=input.value+'%';
      input.disabled=full || (k!=='zoom' && pose.zoom<=100);
    }
    const keyBtn=el.querySelector('[data-cfx-act=key]');
    keyBtn.disabled=full;
    keyBtn.textContent=keyHere?'Remove key':full?'Key limit':'+ Key here';
    const list=el.querySelector('[data-cfx-keys]');
    if(changed){
      const count=fx.titles.filter(t=>t.text.trim()).length;
      status('titles',count?count+(count===1?' layer':' layers'):'');
      status('camera',fx.keys.length?fx.keys.length+(fx.keys.length===1?' key':' keys'):fx.zoom>100?fx.zoom+'%':'');
      status('picture',fx.contrast!==100 || fx.brightness!==100 || fx.saturation!==100?'Adjusted':'');
      status('fades',fx.fadeIn||fx.fadeOut?fx.fadeIn+'f / '+fx.fadeOut+'f':'');
      const chips=fx.keys.filter(k=>k.frame>=first && k.frame<=last);
      const ids=chips.map(k=>k.frame).join(',');
      if(list.dataset.frames!==ids || list.dataset.first!==String(first) || list.dataset.total!==String(fx.keys.length)){
        list.dataset.frames=ids;list.dataset.first=first;list.dataset.total=fx.keys.length;
        list.innerHTML=chips.map(k=>`<button type="button" data-cfx-goto="${k.frame}">F${k.frame-first}</button>`).join('')+
          (chips.length<fx.keys.length?`<p>${fx.keys.length-chips.length} outside trim</p>`:'');
      }
      el.querySelector('[data-cfx-act=remove]').disabled=!title;
      if(title)el.querySelector('[data-cfx=layer]').selectedOptions[0].textContent=(+el.dataset.cfxLayer+1)+' · '+(title.text.trim().slice(0,24)||'Untitled');
    }
    list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    list.querySelector('[data-cfx-goto="'+frame+'"]')?.setAttribute('aria-pressed','true');
  }

  function comboFXBind(){
    const el=$('.combo-fx'), item=chosen();
    if(!el || !item || !el.hasAttribute('data-cfx-layer') || el.cfxBound)return;
    el.cfxBound=true;
    const idx=+el.dataset.cfxLayer;
    const allowed=()=>!record && !job && el.isConnected && item===chosen();
    const titleOf=fx=>fx.titles[idx]??(fx.titles[idx]=comboFXClean({titles:[{}]}).titles[0]);
    const putKey=(fx,frame,pose)=>{
      const existing=fx.keys.findIndex(k=>k.frame===frame);
      const key={frame,...pose};
      if(existing>=0)fx.keys[existing]=key;
      else if(fx.keys.length<comboFXMaxKeys)fx.keys.push(key);
    };
    const assign=(control)=>{
      const key=control.dataset.cfx;
      const value=control.type==='range'?+control.value:control.value;
      const fx=comboFXClean(item.comboFX);
      if(['zoom','x','y'].includes(key) && fx.keys.length){
        const frame=comboFXHere(item);
        putKey(fx,frame,{...comboFXCamera(fx,frame),[key]:value});
      }else if(Object.hasOwn(fx,key))fx[key]=value;
      else titleOf(fx)[key]=value;
      item.comboFX=comboFXClean(fx);
      if(control.type==='range')control.nextElementSibling.textContent=value+control.dataset.cfxUnit;
    };
    el.querySelectorAll('details').forEach(panel=>{
      panel.addEventListener('toggle',()=>{if(el.isConnected)comboFXPanels[panel.dataset.cfxGroup]=panel.open});
    });
    el.querySelector('[data-cfx=inColor]').setAttribute('aria-label','Fade in color');
    el.querySelector('[data-cfx=outColor]').setAttribute('aria-label','Fade out color');
    el.addEventListener('input',e=>{
      const control=e.target;
      if(!allowed() || !control.dataset.cfx || control.tagName==='SELECT')return;
      if(el.cfxLive!==control){
        comboCheckpoint();
        el.cfxLive=control;
      }
      assign(control);
      comboRefresh(false);
      comboFXTick();
    });
    el.addEventListener('change',e=>{
      const control=e.target;
      if(!allowed() || !control.dataset.cfx)return;
      if(control.dataset.cfx==='layer'){
        comboFXLayer.set(item,+control.value);
        comboRefresh();
        return;
      }
      // A text blur may be the first half of a click on another control.
      // Preserve that element and the focus of keyboard-driven ranges.
      if(el.cfxLive===control){
        el.cfxLive=null;
        comboFXTick();
      }else comboEdit(()=>assign(control),false);
      comboFXTick();
    });
    el.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn||!allowed())return;
      if(btn.hasAttribute('data-cfx-goto')){
        comboCommand('seek',{id:item.id,source:+btn.dataset.cfxGoto/60});
        return;
      }
      const action=btn.dataset.cfxAct;
      if(!action)return;
      const frame=comboFXHere(item);
      comboEdit(()=>{
        const fx=comboFXClean(item.comboFX);
        if(action==='new'){
          if(fx.titles.length<comboFXMaxTitles){
            comboFXLayer.set(item,fx.titles.length);
            fx.titles.push({});
          }
        }else if(action==='remove'){
          fx.titles.splice(idx,1);
          comboFXLayer.set(item,Math.max(0,idx-1));
        }else if(['start','end','full'].includes(action)){
          const title=titleOf(fx);
          if(action==='full')title.start=title.end=null;
          else {
            title[action]=frame;
            if(title.start!=null && title.end!=null && title.start>title.end)
              title[action==='start'?'end':'start']=frame;
          }
        }else if(action==='key'){
          const i=fx.keys.findIndex(k=>k.frame===frame);
          if(i>=0){
            if(fx.keys.length===1)Object.assign(fx,comboFXCamera(fx,frame));
            fx.keys.splice(i,1);
          }else putKey(fx,frame,comboFXCamera(fx,frame));
        }else if(action==='reset-camera')Object.assign(fx,{zoom:100,x:0,y:0,keys:[],motion:'linear'});
        else if(action==='reset-picture')fx.brightness=fx.contrast=fx.saturation=100;
        else if(action==='reset-fades')Object.assign(fx,{fadeIn:0,fadeOut:0,inColor:'black',outColor:'black'});
        item.comboFX=comboFXClean(fx);
      });
      if(action==='new')$('.combo-fx textarea')?.focus();
    });
    comboFXTick();
  }
