// Barrel Arcade's local pixel icon renderer and directional thresholds.
// Row index and layout adapt the original HUD for full replays, both
// players, random seeks, and the shared preview and export canvas.
window.Barrel8=(()=>{
'use strict';
const icons={};
// Controller pictograms. The octagonal gate uses positive Y upward, as on a GameCube.
(function(scope){
const {createCanvas,ImageData}={ImageData:window.ImageData,createCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}};
const N=64, cache=new Map(), MIN=0, MAX=63;
const clamp=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v));
const rgb=(s,d)=>{
  if(Array.isArray(s))return s;
  const m=String(s||d).replace(/^#/,'');
  const n=parseInt(m.length===3?m.replace(/./g,'$&$&'):m.slice(0,6),16);
  return [n>>16,(n>>8)&255,n&255];
};
const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
const snow=[255,255,255],night=[5,5,20];
function mask(fn){
  const points=[];
  for(let y=0;y<N;y++)for(let x=0;x<N;x++)if(fn(x,y))points.push(x,y);
  return points;
}
function circle(cx,cy,r){return mask((x,y)=>(x-cx)**2+(y-cy)**2<=r*r)}
function octagon(r){
  return mask((x,y)=>{
    let u=Math.abs(x-31.5),v=Math.abs(y-31.5);
    return Math.max(u,v)+0.41421*Math.min(u,v)<=r;
  });
}
// Curved silhouettes around the large center button.
function kidney(path,r){
  return mask((x,y)=>path.slice(1).some(([x1,y1],i)=>{
    const [x0,y0]=path[i],dx=x1-x0,dy=y1-y0;
    const t=clamp(((x-x0)*dx+(y-y0)*dy)/(dx*dx+dy*dy));
    return (x-x0-dx*t)**2+(y-y0-dy*t)**2<=r*r;
  }));
}
function poly(coords){
  return mask((x,y)=>{
    let v=false;
    for(let i=0,j=coords.length-1;i<coords.length;j=i++){
      const [a,b]=coords[i],[c,d]=coords[j];
      if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)v=!v;
    }
    return v;
  });
}
function shape(body){
  const filled=new Set();
  for(let i=0;i<body.length;i+=2)filled.add(body[i]+N*body[i+1]);
  const edge=[],low=[],high=[];
  for(let i=0;i<body.length;i+=2){
    const x=body[i],y=body[i+1],k=x+N*y;
    if(!filled.has(k+1)||!filled.has(k-1)||!filled.has(k+N)||!filled.has(k-N))edge.push(x,y);
    if(!filled.has(k-1)||!filled.has(k-2*N))high.push(x,y);
    else if(!filled.has(k+2)||!filled.has(k+2*N))low.push(x,y);
  }
  return {body,edge,low,high};
}
const sockets=[31,29,26,24,23].map(octagon);
const button={
  A:shape(circle(29,32,13.8)),
  B:shape(circle(10,49,8.2)),
  X:shape(kidney([[48,18],[51,22],[54,29],[54,36]],6.2)),
  Y:shape(kidney([[14,15],[19,11],[26,9],[33,9]],6.2))
};
const buttonColor={A:[45,232,165],B:[255,79,95],X:[223,233,255],Y:[223,233,255],L:[222,235,255],R:[222,235,255],Z:[178,107,255]};
const housing=shape(poly([[2,35],[6,28],[13,24],[23,24],[28,29],[36,29],[41,24],[51,24],[58,28],[62,35],[62,43],[59,46],[55,46],[49,40],[15,40],[9,46],[5,46],[2,43]]));
const trigger=[[4,29],[5,20],[8,15],[13,13],[22,13],[25,16],[25,27],[22,31],[8,31]];
const shoulders={
  L:shape(poly(trigger)),
  R:shape(poly(trigger.map(([x,y])=>[64-x,y]))),
  Z:shape(poly([[36,34],[40,31],[57,31],[61,34],[61,39],[55,39],[50,37],[38,37]]))
};
// Single-button glyphs. Lettering and silhouettes stay sharp at preview size.
const letters={
 A:[14,17,17,31,17,17,17], B:[30,17,17,30,17,17,30],
 X:[17,17,10,4,10,17,17], Y:[17,17,10,4,4,4,4], Z:[31,1,2,4,8,16,31],
 L:[16,16,16,16,16,16,31], R:[30,17,17,30,20,18,17]
};
const leftCap=[[4,45],[5,30],[9,21],[17,13],[26,10],[51,10],[57,16],[57,47],[52,52],[11,52]];
const letterCaps={
 A:shape(circle(31.5,30,25.5)),B:shape(circle(31.5,30,20.5)),
 Y:shape(kidney([[18,37],[21,32],[27,28],[33,25],[40,24],[46,24]],14.5)),
 X:shape(kidney([[25,16],[31,20],[35,26],[38,33],[38,44]],14.5)),
 Z:shape(poly([[4,25],[12,17],[53,14],[60,20],[60,41],[55,46],[46,46],[39,43],[9,46],[4,41]])),
 L:shape(poly(leftCap)),R:shape(poly(leftCap.map(([x,y])=>[64-x,y])))
};
function paintLetter(key,a,baseInk,ink,muted,outline,paint,rect){
 const cap=letterCaps[key],shade=buttonColor[key];
 const color=mix(muted,shade,.69+.31*a);
 const depth=mix(ink,color,.55),light=mix(color,snow,.44);
 outline(cap.body,night,0,4,2);outline(cap.body,night,0,0,2);
 paint(cap.body,depth,0,4);paint(cap.body,depth,0,2);
 paint(cap.body,color);paint(cap.high,light);paint(cap.low,mix(color,ink,.28));
 const [cx,cy,k]=({A:[32,30,4],B:[32,30,3],X:[34,30,3],Y:[32,29,3],Z:[32,30,3],L:[34,31,4],R:[30,31,4]})[key];
 const bits=letters[key],x=Math.round(cx-2.5*k),y=Math.round(cy-3.5*k);
 for(let j=0;j<7;j++)for(let i=0;i<5;i++)if(bits[j]&(16>>i))rect(x+k*i,y+k*j,k,k,night);
}

const discs=Array.from({length:17},(_,r)=>circle(31.5,31.5,r));
function render(kind,buttonName,dx,dy,primary,secondary,base,shade,a,overlay){
  const canvas=createCanvas(N,N),g=canvas.getContext('2d');
  const pixels=new Uint8ClampedArray(N*N*4);
  const paint=(points,c,ox=0,oy=0)=>{
    for(let i=0;i<points.length;i+=2){
      const x=points[i]+ox,y=points[i+1]+oy;
      if(x<MIN||x>MAX||y<MIN||y>MAX)continue;
      let k=4*(x+y*N);
      pixels[k++]=c[0];pixels[k++]=c[1];pixels[k++]=c[2];pixels[k]=255;
    }
  };
  const rect=(x,y,w,h,c)=>{
    for(let i=y;i<y+h;i++)for(let j=x;j<x+w;j++){
      if(i<0||i>N-1||j<0||j>N-1)continue;
      let k=4*(i*N+j);
      pixels[k++]=c[0];pixels[k++]=c[1];pixels[k++]=c[2];pixels[k]=255;
    }
  };
  const outline=(p,c,ox=0,oy=0,pad=1)=>{
    for(const [x,y] of [[-pad,0],[pad,0],[0,-pad],[0,pad]])paint(p,c,ox+x,oy+y);
  };
  const baseInk=mix(night,shade,.46),ink=mix(baseInk,base,.31),rim=mix(ink,primary,.38+.43*a),muted=mix(ink,[114,126,169],.63);
  if(['stick','c','arrow','gold'].includes(kind)){
    const isC=kind==='c'||kind==='gold',gold=[255,197,37],ice=[198,216,236];
    const accent=isC?gold:primary;
    const cap=mix(muted,isC?gold:ice,.74+.26*a);
    const lit=mix(cap,snow,isC?.52:.85);
    paint(sockets[0],baseInk,0,1);
    paint(sockets[1],rim,0,0);
    if(overlay){
      // The gate has a colored rim, but no dark well over the video.
      const inside=sockets[2];
      for(let i=0;i<inside.length;i+=2)pixels[4*(inside[i+1]*N+inside[i])+3]=0;
    }else{
      paint(sockets[2],mix(ink,primary,.2),0,0);
      paint(sockets[3],night);
      paint(sockets[4],mix(ink,primary,.075+.055*a),0,1);
    }
    for(const [u,v] of [[31,6],[49,13],[56,31],[49,49],[31,56],[13,49],[6,31],[13,13]]){
      rect(u,v,2,2,mix(rim,snow,.47));
    }
    if((kind==='arrow'||kind==='gold')&&(dx||dy)){
      const angle=Math.PI/4*Math.round(Math.atan2(dy,dx)*4/Math.PI);
      const ca=Math.cos(angle),sa=Math.sin(angle);
      const arrow=shape(mask((x,y)=>{
        const X=(x-31.5)*ca+(y-31.5)*sa,Y=Math.abs((y-31.5)*ca-(x-31.5)*sa);
        return X>-16.1&&X<18&&((X<=9&&Y<4.4)||(Y<=15.5&&X+Y<=18.3&&X+Y>=6.6))
      }));
      outline(arrow.body,night,0,2,2);paint(arrow.body,mix(ink,cap,.52),0,2);
      paint(arrow.body,mix(cap,snow,isC?.04:.34));paint(arrow.high,lit);paint(arrow.low,mix(cap,night,.19));
    }else{
    const q=Math.max(Math.abs(dx),Math.abs(dy));
    if(q>=6){
      paint(discs[8],mix(ink,primary,.4));
      paint(discs[6],night);
      for(let t=0;t<=q;t++)paint(discs[4],mix(ink,accent,.5),Math.round(t*dx/q),Math.round(t*dy/q));
    }
    const r=isC?10:12;
    outline(discs[r],night,dx,dy+1,2);
    paint(discs[r],mix(night,cap,.53),dx,dy+2);
    paint(discs[r],lit,dx,dy-1);
    paint(discs[r-1],mix(cap,night,.1),dx,dy);
    paint(discs[r-2],cap,dx,dy-1);
    paint(discs[r-4],mix(cap,night,.38),dx,dy-1);
    paint(discs[r-5],lit,dx,dy);
    paint(discs[r-6],mix(cap,snow,.09),dx,dy);
    if(!isC){
      paint(discs[r-8],mix(cap,night,.35),dx,dy);
      paint(discs[r-9],cap,dx,dy);
    }
    rect(28+dx,dy+32-r,5,1,snow);
    }
  }else if(kind==='dpad'){
    // The current-frame view can include a diagonal as two lit directions.
    rect(19,3,26,58,night);rect(3,19,58,26,night);
    rect(22,6,20,52,muted);rect(6,22,52,20,muted);
    rect(22,22,20,20,ink);
    const [x,y]=({'D-LEFT':[-1,0],'D-RIGHT':[1,0],'D-UP':[0,-1],'D-DOWN':[0,1]})[buttonName];
    rect(23+17*x,23+17*y,18,18,primary);
    for(let i=0;i<6;i++)rect(31+(22-i)*x-i*Math.abs(y),31+(22-i)*y-i*Math.abs(x),2+2*i*Math.abs(y),2+2*i*Math.abs(x),night);
  }else if(buttonName==='START'){
    rect(5,18,54,28,night);rect(2,21,60,22,night);
    rect(8,21,48,22,primary);rect(5,24,54,16,primary);
    for(let i=0;i<6;i++)rect(27+2*i,25+i,2,14-2*i,night);
  }else if(scope.useLetters && Object.hasOwn(letterCaps,buttonName)){
    paintLetter(buttonName,a,baseInk,ink,muted,outline,paint,rect);
  }else{
    const mount=(s,c,active,oy=0,matte=false)=>{
      const hi=active?mix(c,snow,.65):mix(c,primary,matte?.12:.2);
      const mid=active?mix(c,night,.4):mix(c,night,.38);
      const surface=active?mix(c,night,.17):c;
      outline(s.body,night,0,oy,2);outline(s.body,night,0,oy+2,2);
      paint(s.body,mid,0,oy+2);
      paint(s.body,surface,0,oy);paint(s.high,hi,0,oy);paint(s.low,mid,0,oy);
      if(active){
        paint(s.body,c,0,oy);paint(s.high,hi,0,oy);paint(s.low,mix(c,night,.18),0,oy);
      }
    };
    const shadeOff=mix(ink,muted,.37);
    const face=Object.prototype.hasOwnProperty.call(button,buttonName);
    if(!face){
      mount(housing,mix(ink,muted,.52),false,6,true);
      rect(27,39,10,2,baseInk);rect(29,42,6,1,baseInk);
    }
    const parts=face?button:shoulders;
    for(let i=0;i<2;i++)for(const [name,s] of Object.entries(parts)){
      const on=name===buttonName;
      if(on!==!!i)continue;
      const c=on?mix(muted,buttonColor[name],.66+a*.34):shadeOff;
      const oy=(face?0:5)+(on?Math.round(a):0);
      mount(s,c,on,oy);
      if((name==='L'||name==='R')&&on){
        const left=name==='L'?10:44;
        for(let j=0;j<3;j++)rect(left,oy+19+j*3,10,1,mix(c,night,.35));
      }
    }
  }
  g.putImageData(new ImageData(pixels,N,N),0,0);
  return canvas;
}
function draw(g,x,y,size,token={},palette={},active=1){
  if(!g||!(size>0)||!token)return;
  const kind=String(token.kind||'button').toLowerCase();
  const buttonName=String(token.button||'').toUpperCase();
  const a=Math.round(clamp(+active||0)*8)/8;
  const u=clamp(+token.x||0,-1,1),v=clamp(+token.y||0,-1,1);
  const reach=Math.max(1,Math.max(Math.abs(u),Math.abs(v))+.41421356*Math.min(Math.abs(u),Math.abs(v)));
  const range=kind==='c'?18:16;
  const dx=Math.round(range*u/reach),dy=-Math.round(range*v/reach);
  const {primary='#70edff',secondary='#ff769d',base='#202447',shade='#0c0b20'}=palette||{};
  const id=[!!scope.useLetters,!!palette.overlay,kind,buttonName,dx,dy,primary,secondary,base,shade,a].join('/');
  let icon=cache.get(id);
  if(!icon){
    icon=render(kind,buttonName,dx,dy,rgb(primary),rgb(secondary),rgb(base),rgb(shade),a,!!palette.overlay);
    if(cache.size>=384)cache.delete(cache.keys().next().value);
    cache.set(id,icon);
  }
  const w=Math.max(1,Math.round(size));
  g.save();g.imageSmoothingEnabled=false;
  g.drawImage(icon,Math.round(x-w/2),Math.round(y-w/2),w,w);g.restore();
}
scope.draw=draw;
})(icons);

const buttons=[[16,'Z'],[512,'B'],[256,'A'],[2048,'Y'],[1024,'X'],[64,'L'],[32,'R']];
const directions=[[1,'D-left'],[2,'D-right'],[4,'D-down'],[8,'D-up']];
const direction=(x,y,dead)=>Math.hypot(x,y)<dead?-1:(Math.round(Math.atan2(y,x)*4/Math.PI)+8)%8;
const memo=new WeakMap();
const orderFor=o=>o.actionOrder==='history'||o.actionOrder==='sequence'?o.actionOrder:'current';
function prefs(o={}){
 return {
   actionSticks:o.actionSticks===true,
   actionStyle:o.actionStyle==='line'?'line':'cards',
   actionIcons:o.actionIcons==='controller'?'controller':'letters',
   actionOrder:orderFor(o),
   actionSteps:['2','3','4','5','6'].includes(String(o.actionSteps))?String(o.actionSteps):'4',
   actionIPM:o.actionIPM===true,
   actionFrames:o.actionFrames===true
 };
}
// Index once per replay and port, lazily, never during folder import.
// Stick and button changes share a single timestamp. Physical buttons
// and analog trigger crossings are merged to avoid counting a press twice.
function index(src,k){
 let pair=memo.get(src);
 if(!pair)memo.set(src,pair=[]);
 if(pair[k])return pair[k];
 const events=[],totals=new Uint32Array(src.last+2);
 let prev=0,oldD=-1,oldC=-1,lastStick=-100,run=0;
 for(let at=0;at<=src.last;at++){
   const {x,y,cx,cy,buttons:bits,l,r}=src.input(at,k);
   const held=bits|(l>=.30?64:0)|(r>=.30?32:0),pressed=held&~prev;
   const d=direction(x,y,.36),c=direction(cx,cy,.55);
   const moved=d>=0&&d!==oldD;
   const keys=[];
   if(c>=0&&c!==oldC)keys.push({kind:'c',x:cx,y:cy});
   if(pressed)for(const [mask,button] of buttons)if(pressed&mask)keys.push({kind:'button',button});
   totals[at+1]=totals[at]+keys.length+Number(moved);
   // Barrel's four-frame filter reduces stick-only flicker. A new button
   // always gets the exact stick angle, including on a multi-button chord.
   if(d>=0&&((moved&&at-lastStick>=4)||keys.length)){
     keys.unshift({kind:'stick',x,y});lastStick=at;
   }
   if(keys.length){
     if(!events.length||at-events.at(-1).at>=26)run=events.length;
     events.push({at,keys,run});
   }
   prev=held;oldD=d;oldC=c;
 }
 return pair[k]={events,totals};
}
// Read the physical state at the requested frame, even when seeking into
// the middle of a long hold. Never apply event smoothing or idle decay.
function currentRow(input,f,live){
 const {x,y,cx,cy,buttons:bits,l,r}=input;
 const held=bits|(l>=.30?64:0)|(r>=.30?32:0);
 const keys=[];
 if(!live){
   if(direction(x,y,.36)>=0)keys.push({kind:'stick',x,y});
   if(direction(cx,cy,.55)>=0)keys.push({kind:'c',x:cx,y:cy});
 }
 for(const [mask,button] of buttons)if(held&mask)keys.push({kind:'button',button});
 for(const [mask,button] of directions)if(held&mask)keys.push({kind:'dpad',button});
 if(held&4096)keys.push({kind:'button',button:'Start'});
 return {steps:keys.length?[{at:f,keys}]:[],active:keys.length?0:-1,ipm:null};
}
function row(src,k,f,o={}){
 if(orderFor(o)==='current')return currentRow(src.input(f,k),f,o.actionSticks===true);
 const {events,totals}=index(src,k);
 // Prefix sum over the preceding ten seconds. Show a dash during the
 // first second instead of extrapolating a partial first frame.
 const end=f+1,begin=Math.max(0,end-600);
 const ipm=end<60?null:Math.round((totals[end]-totals[begin])*3600/(end-begin));
 let lo=0,hi=events.length;
 while(lo<hi){const m=(lo+hi)>>>1;if(events[m].at<=f)lo=m+1;else hi=m;}
 if(!lo)return {steps:[],active:-1,ipm};
 const last=lo-1,current=events[last],n=+o.actionSteps||4;
 const history=o.actionOrder==='history';
 const first=history?Math.max(0,lo-n):last-(last-current.run)%n;
 let stop=lo;
 if(!history)while(stop<events.length&&stop<first+n&&events[stop].run===current.run)stop++;
 // Do not leave a released button glowing through long idle periods.
 return {steps:events.slice(first,stop),active:f-current.at>=26?-1:last-first,ipm};
}
function box(c,x,y,w,h,color){
 const r=Math.min(w*.09,h*.06);
 c.fillStyle=color;
 c.fillRect(x+r,y,w-2*r,h);
 c.fillRect(x,y+r,r,h-2*r);c.fillRect(x+w-r,y+r,r,h-2*r);
 c.fillRect(x+r*.5,y+r*.5,w-r,h-r);
}
function label(c,str,x,y,size,ink,max){
 c.font='bold '+size+'px "Consolas",monospace';c.textBaseline='middle';c.textAlign='center';
 c.fillStyle=ink;c.fillText(str,x,y,max);
}
// Keep the two live stick caps at fixed positions, independent of the
// changing width of the action group. These use unfiltered pre-frame
// values so even tiny tilts and a return to center remain visible.
function liveStick(c,pal,t,x,y,size,input,main,caption){
 const token=main?{kind:'stick',x:input.x,y:input.y}:{kind:'c',x:input.cx,y:input.cy};
 const cap=caption?size*.23:0;
 const wh=size*1.10;
 box(c,x-wh*.5,y-(wh+cap)*.5,wh,wh+cap,t.bg+'d9');
 icons.draw(c,x,y-cap*.5,size,token,pal,1);
 if(caption)label(c,main?'MAIN':'C-STICK',x,y+size*.467,size*.164,main?'#dae8fa':'#ffca44',size*.94);
}
function strip(c,w,h,state,o,t){
 const {steps,active,ipm,input}=state;
 const quiet=o.actionStyle==='line',meter=o.actionIPM;
 const pal={primary:t.accent,secondary:t.accent2,base:t.panel,shade:t.bg,overlay:t.floatingHUD};
 const live=o.actionSticks&&!!input;
 const tall=live&&w/h<3.45;
 const stack=meter&&(live||w/h<5);
 const top=tall?h*.405:stack?Math.min(h*.248,w*.073):0;
 const size=live?(tall?top*.795:Math.min(h*.666,w*.126)):0;
 const side=live&&!tall?size*1.31:0;
 if(live){
   const left=tall?w*.22:side*.5;
   const y=tall?top*.53:h*.50;
   liveStick(c,pal,t,left,y,size,input,true,!tall);
   liveStick(c,pal,t,w-left,y,size,input,false,!tall);
 }
 const right=meter&&!stack?Math.min(w*.20,h*1.55):0;
 const space=w-right-2*side,usable=h-top;
 const cy=top+usable*.48;
 const capH=Math.min(usable*.79,w*.212);
 const font=o.actionFrames?Math.min(capH*.18,w*.032):0;
 if(meter){
   const mw=stack?Math.min(w*.28,top*4.35):right*.85;
   const mh=stack?Math.min(top*.86,mw*.39):Math.min(h*.42,mw*.37);
   const mx=stack?w/2:w-right*.55,my=stack?top*.54:h*.5;
   if(!t.floatingHUD)box(c,mx-mw/2,my-mh/2,mw,mh,t.bg+'ee');
   const value=ipm===null?'—':String(ipm);
   label(c,value,mx-mw*.18,my+mh*.023,Math.min(mh*.66,mw*.187),t.accent,mw*.53);
   label(c,'IPM',mx+mw*.253,my+mh*.02,Math.min(mh*.47,mw*.126),t.ink,mw*.34);
 }
 if(!steps.length)return;
 const pads=quiet?0:Math.min(.125*capH,space*.023);
 const gap=Math.min((quiet?.21:.105)*capH,space*(quiet?.036:.022));
 const units=steps.reduce((n,step)=>n+step.keys.length,0);
 const cell=Math.min((capH-font)*(quiet?.80:.88),
   (space*.943-steps.length*pads-(steps.length-1)*gap)/units);
 const content=cell*units+steps.length*pads+(steps.length-1)*gap;
 let x=side+(space-content)*.5;
 const panelH=Math.min(capH,cell*1.34+font);
 const y=cy-panelH/2,thick=Math.max(w*.002,panelH*.023);
 icons.useLetters=o.actionIcons==='letters';
 for(let j=0;j<steps.length;j++){
   const step=steps[j],hot=j===active,width=cell*step.keys.length+pads;
   const ink=hot?t.accent:t.accent2;
   if(!quiet){
     box(c,x,y,width,panelH,ink+(hot?'ff':'92'));
     box(c,x+thick,y+thick,width-2*thick,panelH-2*thick,hot?t.panel:t.bg);
   }else if(j){
     c.fillStyle=t.ink+'65';
     c.fillRect(x-gap*.5-thick*.45,cy-panelH*.2,thick*.9,panelH*.4);
   }
   c.save();
   c.globalAlpha*=hot ? 1 : (active<0||j<active ? .75 : .51);
   for(let i=0;i<step.keys.length;i++){
     icons.draw(c,x+pads*.5+(i+.5)*cell,cy-font*.42,cell*(hot?.99:.90),step.keys[i],pal,hot?1:.28);
   }
   if(font)label(c,String(step.at-123)+'f',x+width/2,y+panelH-font*.75,Math.min(font*.9,width*.32),hot?ink:t.ink,width*.89);
   c.restore();
   if(hot){
     c.fillStyle=t.accent;
     c.fillRect(x+width*.18,y+panelH+thick*1.65,width*.64,thick*1.5);
   }
   x+=width+gap;
 }
}
// During the countdown and long gaps, show the actual stick and held
// controls at reduced emphasis. This rest pose is never counted as a press.
function resting(i,live){
 const {x,y,cx,cy,buttons:bits,l,r}=i.input;
 const held=bits|(l>=.30?64:0)|(r>=.30?32:0);
 const keys=live?[]:[{kind:'stick',x,y}];
 if(!live&&direction(cx,cy,.55)>=0)keys.push({kind:'c',x:cx,y:cy});
 for(const [mask,button] of buttons)if(held&mask)keys.push({kind:'button',button});
 return keys.length?[{at:i.frame+123,keys}]:[];
}
function draw(c,b,i,o,t){
 c.save();
 try{
   c.translate(b.x,b.y);
   if(!t.floatingHUD){c.fillStyle='#03091136';c.fillRect(0,0,b.w,b.h)}
   const display=prefs(o);
   const current=display.actionOrder==='current';
   if(i.input&&(current||i.barrelAt)){
     const state=current?currentRow(i.input,i.frame+123,display.actionSticks):i.barrelAt(display);
     state.input=i.input;
     if(current){
       // Do not leave a floating art strip on screen while idle.
       if(t.floatingHUD&&!display.actionSticks&&!state.steps.length)return false;
       display.actionIPM=false;
       display.actionGaps=false;
     }else if(state.active<0){
       state.steps=resting(i,display.actionSticks);
       display.actionFrames=false;
       display.actionStyle='line';
     }
     strip(c,b.w,b.h,state,display,t);
   }else if(i.preview&&!i.finalResult){
     label(c,'Link and sync a replay for inputs',b.w/2,b.h/2,Math.min(b.h*.16,b.w*.036),t.ink,b.w*.87);
   }
 }finally{c.restore();}
}
// Only the appearance selector uses pictograms detached from a replay.
function swatch(canvas,o,t){
 const steps=[{keys:[{kind:'stick',x:.9,y:.4}]},{keys:[{kind:'stick',x:1,y:0},{kind:'button',button:'A'}]},{keys:[{kind:'c',x:-.45,y:.88}]}];
 const input={x:1,y:0,cx:0,cy:0,buttons:256,l:0,r:0};
 const row=orderFor(o)==='current'?currentRow(input,0,o.actionSticks===true):
   {steps:o.actionOrder==='history'?steps.slice(0,2):steps,active:1,ipm:null};
 const c=canvas.getContext('2d');
 c.fillStyle=t.bg;c.fillRect(0,0,canvas.width,canvas.height);
 strip(c,canvas.width,canvas.height,{...row,input},{...prefs(o),actionFrames:false,actionIPM:false},t);
}
return Object.freeze({prefs,draw,row,swatch});
})();
