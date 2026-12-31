/* Extra faceplates for the same canvas used by the live player and the encoder.
   Values come directly from the current replay frame. No animation state is
   carried between frames, so scrubbing and offline exports are deterministic. */
(function(g){
  'use strict';
  const original=g.Controller.draw;
  const pi=Math.PI,ink='#47365f',mint='#80fada',sun='#ffda65';
  const limit=(v,lo=0)=>Math.min(1,Math.max(lo,Number(v)||0));
  const path=s=>new Path2D(s);
  function ellipse(x,y,rx,ry=rx){
    const p=new Path2D();p.ellipse(x,y,rx,ry,0,0,2*pi);p.closePath();return p;
  }
  function pill(x,y,w,h,r=h/2){
    const p=new Path2D();p.roundRect(x-w/2,y-h/2,w,h,r);return p;
  }
  function shape(c,p,fill,line,size=4){
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(line){c.strokeStyle=line;c.lineWidth=size;c.stroke(p)}
  }
  function label(c,key,x,y,px,color){
    c.font='900 '+px+'px Arial,Helvetica,sans-serif';
    c.fillStyle=color;c.textBaseline='middle';c.textAlign='center';c.fillText(key,x,y+.045*px);
  }
  function oct(r){
    const p=new Path2D();
    for(let k=0;k<8;k++){
      const a=k*pi/4;
      p.lineTo(r*Math.cos(a),r*Math.sin(a));
    }
    p.closePath();return p;
  }
  const flatShell=path('M300 62 C223 62 178 40 124 40 C66 40 48 81 30 150 C10 227 4 317 39 338 C91 369 116 259 153 237 C176 275 191 283 220 283 Q239 283 261 270 Q300 246 339 270 Q361 283 380 283 C409 283 424 275 447 237 C484 259 509 369 561 338 C596 317 590 227 570 150 C552 81 534 40 476 40 C422 40 377 62 300 62 Z');
  const cross=path('M-12-44H12Q18-44 18-38V-18H38Q44-18 44-12V12Q44 18 38 18H18V38Q18 44 12 44H-12Q-18 44-18 38V18H-38Q-44 18-44 12V-12Q-44-18-38-18H-18V-38Q-18-44-12-44Z');
  const sparkle=path('M0-16Q2-2 15 0Q2 2 0 16Q-2 2-15 0Q-2-2 0-16Z');
  const heart=path('M0-6C-13-23-29-3 0 14C29-3 13-23 0-6Z');
  const smile=path('M286 131 C288 142 297 142 300 136 C303 142 312 142 314 131');
  function stamp(c,p,x,y,s,color){
    c.save();c.translate(x,y);c.scale(s,s);shape(c,p,color);c.restore();
  }
  // The Minimal plate retains its own geometry and direct canvas path.
  let flatPanel;
  function plate(c){
    shape(c,flatShell,'#1b2230','#e6edf8',6);
    shape(c,pill(300,120,48,6),'#485666');
  }
  function base(c){
    if(!flatPanel&&typeof document!=='undefined'){
      const cv=document.createElement('canvas');cv.width=1200;cv.height=720;
      const b=cv.getContext('2d');b.scale(2,2);b.lineJoin=b.lineCap='round';plate(b);flatPanel=cv;
    }
    if(flatPanel)c.drawImage(flatPanel,0,0,600,360);
    else plate(c);
  }
  function trigger(c,name,x,travel,click){
    const amount=click?1:limit(travel);
    const bg='#354155';
    const slot=pill(x,26,108,44,15);
    const accent=mint;
    shape(c,slot,bg,amount>.035?accent:'#a7b7ca',4);
    if(amount>.035){
      c.save();c.clip(slot);
      c.fillStyle=accent;c.fillRect(x-54,4,108*amount,44);
      {
        c.beginPath();c.rect(x-54,4,108*amount,44);c.clip();
        label(c,name,x,21,24,'#101925');
      }
      c.restore();
    }
    {
      c.save();c.beginPath();c.rect(x-54+108*(amount>.035?amount:0),4,108,44);c.clip();
      label(c,name,x,21,24,'#f3f7ff');c.restore();
    }
  }
  const keys=[
    ['Y',450,83,pill(0,0,74,39),25,.14,2048,'#fffaf6','#aad8ff'],
    ['X',533,134,pill(0,0,39,72),25,-.15,1024,'#fffaf6','#aad8ff'],
    ['Z',375,40,pill(0,0,75,31),21,-.10,16,'#e9b5ff','#cea7ff'],
    ['A',461,152,ellipse(0,0,37),39,0,256,'#8bf1cd',mint],
    ['B',387,152,ellipse(0,0,23),26,0,512,'#ffa5bd','#ff8c95']
  ];
  function keycap(c,name,x,y,p,px,angle,lit,color){
    c.save();c.translate(x,y);c.rotate(angle);
    if(lit)shape(c,p,null,color,13);
    shape(c,p,lit?color:'#293547',lit?'#101925':color,4);
    c.rotate(-angle);label(c,name,0,0,px,lit?'#121a26':color);
    c.restore();
  }
  const arrow=path('M-9-24L0-35L9-24Z');
  const dpress=pill(0,-27,33,33,6);
  function dpad(c,bits){
    c.save();c.translate(219,227);
    shape(c,cross,'#354256','#9caabc',3);
    for(const flag of [8,2,4,1]){
      const on=Boolean(bits&flag);
      if(on)shape(c,dpress,mint,'#fff',3);
      shape(c,arrow,on?'#191c35':'#d8e0eb');
      c.rotate(pi/2);
    }
    c.restore();
  }
  function stick(c,x,y,r,a,b,yellow,show){
    c.save();c.translate(x,y);
    const u=limit(a,-1),v=-limit(b,-1),deflection=Math.hypot(u,v);
    const travel=r*.485/Math.max(1,deflection);
    const dx=travel*u,dy=travel*v;
    const track=yellow?sun:mint;
    const r1=yellow?23:34;
    shape(c,oct(r),'#101721','#8b9bb2',3.8);
    if(!show){c.restore();return}
    if(deflection>.11){
      const target=Math.atan2(v,u);
      const arc=new Path2D();
      arc.arc(0,0,r+2,target-.58,target+.58);
      shape(c,arc,null,track,5.5);
    }
    c.translate(dx,dy);
    shape(c,ellipse(0,0,r1),yellow?sun:'#ecf2fa','#101823',4);
    if(!yellow)shape(c,ellipse(0,0,20),null,'#8494aa',3);
    if(yellow)label(c,'C',0,0,25,'#19242d');
    c.restore();
  }
  function blend(g,colors){
    colors.forEach((s,n)=>g.addColorStop(n/(colors.length-1),s));return g;
  }
  const ray=(c,x1,y1,x2,y2,...colors)=>blend(c.createLinearGradient(x1,y1,x2,y2),colors);
  const haze=(c,x,y,r,...colors)=>blend(c.createRadialGradient(x,y,0,x,y,r),colors);
  // The two sculpted shells share one height field, including the circular
  // shoulder lobes, low central bridge, recessed sockets and tapered handles.
  // Compute soft surface normals once. There is no readback during playback.
  const contour=path('M316 65 C274 65 247 78 219 58 C198 43 179 35 148 35 C89 35 48 69 30 122 C13 174 2 236 2 306 C2 395 22 460 55 460 C86 460 98 400 116 354 C140 293 151 287 167 306 C183 324 204 334 230 334 C271 334 292 292 308 285 Q316 282 324 285 C340 292 361 334 402 334 C428 334 449 324 465 306 C481 287 492 293 516 354 C534 400 546 460 577 460 C610 460 630 395 630 306 C630 236 619 174 602 122 C584 69 543 35 484 35 C453 35 434 43 413 58 C385 78 358 65 316 65Z');
  const xBean=path('M-16-40 C-6-46 8-42 15-28 Q27-7 21 26 C18 41 7 47-5 44 C-16 41-20 30-18 20 C-15 6-18-5-24-15 Q-32-31-16-40Z');
  const yBean=path('M-40 14 C-47 1-42-12-28-19 C-8-29 17-32 31-24 C43-18 46-7 40 4 C35 13 28 16 18 15 C3 14-5 18-14 24 Q-31 33-40 14Z');
  const zBean=path('M427 55 Q439 28 469 25 Q526 17 556 33 Q583 47 586 82 L568 79 Q507 26 434 57 Z');
  const shoulderKey=path('M-47 44 L-45 16 C-44 5-41 3-29 2 H29 C41 3 44 5 45 16 L47 44Z');
  const crossClassic=path('M-9-39H9Q14-39 14-34V-17Q14-14 17-14H34Q39-14 39-9V9Q39 14 34 14H17Q14 14 14 17V34Q14 39 9 39H-9Q-14 39-14 34V17Q-14 14-17 14H-34Q-39 14-39 9V-9Q-39-14-34-14H-17Q-14-14-14-17V-34Q-14-39-9-39Z');
  function gatePath(radius){
    const p=new Path2D(),pts=[];
    for(let j=0;j<8;j++){const a=j*pi/4;pts.push([Math.cos(a)*radius,Math.sin(a)*radius])}
    p.moveTo((pts[7][0]+pts[0][0])/2,(pts[7][1]+pts[0][1])/2);
    for(let j=0;j<8;j++)p.arcTo(...pts[j],...pts[(j+1)%8],radius*.132);
    p.closePath();return p;
  }
  function raster(w,h){
    const b=typeof document!=='undefined'?document.createElement('canvas'):new OffscreenCanvas(w,h);
    b.width=w;b.height=h;return b;
  }
  function setupContext(c,s){
    c.setTransform(s,0,0,s,8*s,7*s);
    c.lineJoin=c.lineCap='round';c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  }
  const moulds=[];
  const sat=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>{x=sat(x);return x*x*(3-2*x)};
  const sq=x=>x*x;
  function castShell(){
    const res=2,w=648*res,h=480*res,n=w*h;
    const base=raster(w,h),g=base.getContext('2d',{willReadFrequently:true});setupContext(g,res);
    shape(g,contour,'#fff');
    const matte=g.getImageData(0,0,w,h).data,relief=new Float32Array(n),tmp=new Float32Array(n);
    // Rounded-over rim based on the distance from the mould edge.
    for(let i=w+1;i<n-w-1;i++)if(matte[4*i+3]){
      if(matte[4*i+3]<255){relief[i]=matte[4*i+3]/255;continue}
      relief[i]=Math.min(50,1+Math.min(relief[i-1],relief[i-w]),1.4142+Math.min(relief[i-w-1],relief[i-w+1]));
    }
    for(let i=n-w-2;i>w;i--)if(relief[i]){
      relief[i]=Math.min(relief[i],1+Math.min(relief[i+1],relief[i+w]),1.4142+Math.min(relief[i+w-1],relief[i+w+1]));
    }
    for(let row=0;row<h;row++){
      const y=row/res-7;
      for(let col=0;col<w;col++){
        const j=row*w+col,d=relief[j]/res;if(!d)continue;
        const x=316-Math.abs(col/res-324),dy=y-164;
        const top=126-Math.sqrt(sq(x-148)+sq(dy));
        const low=78-Math.sqrt(sq(x-230)+sq(y-256));
        const foundation=Math.max(0,1-sq((x-68+(y-294)*.081)/84)-sq((y-306)/175));
        const handle=34*Math.sqrt(foundation)*smooth((150-x)/48)*smooth((y-127)/134);
        const tab=smooth((top+10)/23),pad=smooth((low+8)/17);
        const surface=8*tab+5*smooth(top/110)+12*pad+5*smooth(low/66);
        const bridge=8*smooth((y-65)/46)*(1-smooth((y-217)/71));
        relief[j]=16*Math.sqrt(Math.max(0,1-sq(1-d/25)))+surface+handle*(1-.78*tab)+bridge*(1-tab)*(1-pad);
      }
    }
    // Smooth voxel steps before differentiating the surface.
    for(let pass=0;pass<3;pass++){
      for(let i=3;i<n-3;i++)tmp[i]=(relief[i-3]+relief[i-2]*2+relief[i-1]*3+relief[i]*4+relief[i+1]*3+relief[i+2]*2+relief[i+3])/16;
      for(let i=w*3;i<n-w*3;i++)relief[i]=(tmp[i-w*3]+tmp[i-w*2]*2+tmp[i-w]*3+tmp[i]*4+tmp[i+w]*3+tmp[i+w*2]*2+tmp[i+w*3])/16;
    }
    const a=g.createImageData(w,h),b=g.createImageData(w,h);
    for(let i=2*w;i<n-2*w;i++){
      const m=4*i,alpha=matte[m+3];if(!alpha)continue;
      const gx=(relief[i-2]-relief[i+2])*.5,gy=(relief[i-w*2]-relief[i+w*2])*.5;
      const nz=1/Math.sqrt(1+gx*gx+gy*gy),nx=gx*nz,ny=gy*nz;
      const light=sat(.765*nz-.59*ny-.248*nx);
      const sheen=sat(-.249*nx-.348*ny+.904*nz),rim=sq(1-nz);
      const fall=smooth((i/(w*res)-198)/245);
      const strip=sat(.825*nz+.495*nx-.271*ny);
      const spec=.51*Math.pow(sheen,28)+.15*Math.pow(strip,19)+.11*rim;
      const amp=.26+.86*light-.1*fall;
      a.data[m]=89*amp+143*spec;
      a.data[m+1]=86*amp+161*spec;
      a.data[m+2]=165*amp+119*spec+9;
      b.data[m]=132+92*amp+48*spec;
      b.data[m+1]=113+99*amp+47*spec;
      b.data[m+2]=183+66*amp+34*spec;
      a.data[m+3]=b.data[m+3]=alpha;
    }
    for(const pop of [false,true]){
      const cv=raster(w,h),c=cv.getContext('2d');c.putImageData(pop?b:a,0,0);setupContext(c,res);
      shape(c,contour,null,pop?'#73599b':'#171734',pop?4.7:2.5);
      c.save();c.clip(contour);
      shape(c,contour,null,ray(c,0,35,0,443,pop?'#fffaffc4':'#eaf0ff65','#fff0',pop?'#6c4a9654':'#15152e68'),pop?9:4.5);
      // Edge lighting across the convex grips.
      for(const mirror of [false,true]){
        c.save();if(mirror){c.translate(632,0);c.scale(-1,1)}
        c.translate(mirror?42:36,326);c.scale(.32,1);
        shape(c,ellipse(0,0,122),haze(c,0,0,120,pop?'#fffdfb4a':'#c2caff38','#eff3ff00'));
        c.restore();
      }
      // Recesses are integrated into the shell before caps are applied.
      for(const [x,y,r] of [[148,164,79],[402,258,54]]){
        c.save();c.translate(x,y);
        shape(c,ellipse(0,0,r*1.28),haze(c,0,3,r*1.28,'#0000','#0000',pop?'#8561ab55':'#15103658','#0000'));
        shape(c,gatePath(r+4),ray(c,0,-r,0,r,...(pop?['#9877c6','#caafe8','#fff8ff']:['#31295c','#57528b','#a6acde'])));
        shape(c,gatePath(r),ray(c,0,-r,0,r,...(pop?['#594276','#73548f','#a987bf']:['#101031','#2d2e50','#837bbb'])),pop?'#6b4d8d':'#39355b',2.5);
        shape(c,gatePath(r-6),haze(c,-r*.12,-r*.4,r*1.25,...(pop?['#b89bd2','#9879b5','#624779']:['#71748b','#4c506d','#202038'])),pop?'#c1a7d8':'#35365b',1.5);
        c.restore();
      }
      if(pop){
        for(const side of [-1,1]){
          const eye=316+27*side;
          shape(c,ellipse(eye,120,8.8,12.4),'#4c3566');
          shape(c,ellipse(eye-2.5,115,3.4),'#fff');
          shape(c,ellipse(316+41*side,138,12.7,7),'#fd95b5');
          stamp(c,sparkle,316+side*257,325,1.18,'#fffbfa');
          stamp(c,sparkle,316+side*274,350,.65,'#fff');
          stamp(c,heart,316+side*248,370,.59,'#fff5fd');
        }
        c.save();c.translate(16,4);shape(c,smile,null,'#543c69',5);c.restore();
        stamp(c,heart,316,241,.78,'#d887ae');
      }else{
        label(c,'START/PAUSE',316,162,16.2,'#282550');
        label(c,'START/PAUSE',316,161,16.2,'#eeedfd');
      }
      c.restore();moulds[+pop]=cv;
    }
  }
  function shoulder(c,x,key,amt,click,pop){
    const v=click?1:limit(amt);
    c.save();c.translate(x,6*v);
    shape(c,shoulderKey,ray(c,-46,0,46,0,...(pop?['#b499d3','#fff8fe','#fffaf7','#f7edfe','#ab8fc8']:['#676b82','#d2d3de','#c8cbd6','#b9bdc8','#73728c'])),pop?'#73599b':'#22233f',3.5);
    if(v>.03){
      c.save();c.clip(shoulderKey);c.fillStyle=pop?'#62efd2':'#4df5ff';c.fillRect(-48,0,v*96,45);c.restore();
      shape(c,shoulderKey,null,click?'#fff':'#6feef7',3);
    }
    shape(c,path('M-42 16 Q-41 6-31 6 H32'),null,'#ffffffc9',2.5);
    label(c,key,0,key==='R'?14-v*3:19,key==='R'?18:21,pop?ink:'#2a2c43');
    c.restore();
  }
  const moldKeys=[
    ['A',484,164,ellipse(0,0,39),39,37,256,'#60edc4','#009b70','#005440','#45ffbb','#d0ffe8','#75ebbd','#2ea888'],
    ['B',403,181,ellipse(0,0,24.5),24.5,27,512,'#ff8f76','#e52927','#8f1322','#ff6659','#ffdeea','#ff9fba','#d3658b'],
    ['X',556,146,xBean,44,26,1024,'#f0f0f1','#c1c3ca','#818390','#60fcff','#fff','#fff8fc','#c1acdd'],
    ['Y',466,93,yBean,27,26,2048,'#f0f0f1','#c1c3ca','#818390','#60fcff','#fff','#fff8fc','#c1acdd'],
    ['',316,198,ellipse(0,0,15.3),15.3,0,4096,'#ffffff','#b9bfcb','#6e7186','#fff582','#fff','#ffebfa','#ad95c1']
  ];
  function moldedKey(c,bits,button,pop){
    const [k,x,y,p,r,px,flag]=button,pressed=!!(bits&flag);
    const [top,center,edge]=button.slice(pop?11:7),on=pop?'#fff16d':button[10];
    const circular=k!=='X'&&k!=='Y';
    c.save();c.translate(x,y);
    const dark=pop?'#624879':'#0e0c29';
    c.save();c.translate(0,3);
    shape(c,p,dark,ray(c,0,-r,0,r,pop?'#976abd':'#191736',pop?'#cfa9de':'#414278',pop?'#fffbff':'#acaedc'),12);
    shape(c,p,dark,dark,pop?8:7);c.restore();
    if(pressed){
      shape(c,ellipse(0,1,r*2.15),haze(c,0,1,r*2.15,on+'cb',on+'68',on+'00'));
      shape(c,p,null,on,13);c.translate(0,3);
      shape(c,p,ray(c,0,-r,0,r,'#fff',on,on),'#fff',4.7);
    }else{
      c.save();c.translate(0,4.6);shape(c,p,edge,dark,2.5);c.restore();
      const face=circular?haze(c,-r*.25,-r*.47,r*1.64,top,center,center,edge):
          ray(c,-r*.24,-r,r*.65,r,top,center,center,edge);
      shape(c,p,face,dark,pop?2.9:1.75);
      c.save();c.clip(p);
      shape(c,p,null,ray(c,0,-r,0,r,'#fffffff2','#ffffff23','#33254517','#17113457'),6);
      shape(c,p,null,ray(c,0,-r,0,r,'#ffffff93','#ffffff04','#20153642'),10);
      c.restore();
      if(circular){
        const flash=new Path2D();flash.arc(0,0,r*.78,3.68,4.57);
        shape(c,flash,null,pop?'#fffeffb5':'#fffdf94a',Math.max(1.8,r*.087));
      }
    }
    if(k){
      const pale=pressed||!circular||pop;
      label(c,k,0,1.1,px,pale?'#ffffffcd':'#071c418c');
      label(c,k,0,-.2,px,pop?ink:pale?'#202038':'#ffffff');
    }
    c.restore();
  }
  function padWell(c,bits,pop){
    c.save();c.translate(232,258);
    shape(c,ellipse(0,0,49),ray(c,0,-49,0,49,...(pop?['#ad8bca','#d5bbed','#f3e9ff']:['#37346e','#545096','#7779ba'])));
    c.save();c.translate(0,3.8);shape(c,crossClassic,pop?'#77508d':'#11102d',pop?'#664f80':'#141437',7.5);c.restore();
    shape(c,crossClassic,ray(c,-11,-39,19,39,...(pop?['#fff','#fdf3ff','#d3c2eb']:['#d9dce2','#adb0bb','#9296a4'])),pop?'#694f85':'#2a2943',pop?4:2);
    c.save();c.clip(crossClassic);shape(c,crossClassic,null,ray(c,0,-39,0,39,'#ffffffad','#ffffff22','#30255077'),7);c.restore();
    for(const flag of [8,2,4,1]){
      if(bits&flag)shape(c,pill(0,-25,28,31,5),pop?'#fff16d':'#55ffff','#fff',3.4);
      shape(c,path('M-7-23L0-33L7-23Z'),bits&flag?'#142034':pop?'#765783':'#505569');
      c.rotate(pi/2);
    }
    shape(c,ellipse(0,0,8.2),ray(c,0,-7,0,9,pop?'#c3a9da':'#818695',pop?'#f3e5ff':'#c4c7cf'),'#ffffff67',1.65);
    c.restore();
  }
  function thumb(c,x,y,r,inputX,inputY,yellow,pop){
    c.save();c.translate(x,y);
    const u=limit(inputX,-1),v=-limit(inputY,-1),amount=Math.hypot(u,v);
    const factor=r*(yellow ? .41 : .49)/Math.max(1,amount);
    const dx=factor*u,dy=factor*v,cap=yellow?30:46;
    const color=yellow?'#ffdf47':'#65ffff';
    if(amount>.11){
      shape(c,gatePath(r-3),null,color,4.4);
      const arc=new Path2D(),toward=Math.atan2(v,u);arc.arc(0,0,r+3,toward-.46,toward+.46);
      shape(c,arc,null,color,5.4);
    }
    c.save();c.clip(gatePath(r-6));
    shape(c,ellipse(dx*.34,dy*.34,r*.87),haze(c,-r*.14+dx*.31,-r*.27+dy*.34,r*1.14,...(pop?
      ['#ede6fb','#c8b2e0','#a086bb','#654876']:['#b9bbcd','#737885','#37384e','#0d0d22'])));
    shape(c,ellipse(dx*.63,dy*.63,r*.66),haze(c,dx*.44,dy*.45,r*.68,...(pop?
      ['#654476','#8a679f','#a58eb6']:['#121228','#16182a','#46475c'])));
    const shaft=path('M0 0');shaft.lineTo(dx,dy);
    shape(c,shaft,null,ray(c,-24,-16,22,7,'#77768f','#e4e3eb','#696b84'),cap*.98);
    c.restore();
    c.translate(dx,dy);
    // A slight tilt along the throw keeps the moving cap visibly attached.
    const a=Math.atan2(v,u);
    c.rotate(a);c.scale(1-limit(amount)*.092,1);c.rotate(-a);
    shape(c,ellipse(1,7,cap+3),pop?'#674278a9':'#0d0d278e');
    shape(c,ellipse(0,4,cap),yellow?'#ab6b19':pop?'#9477b3':'#595f75',pop?'#675084':'#141731',2.2);
    if(yellow){
      shape(c,ellipse(0,0,cap),haze(c,-11,-14,54,...(pop?['#fff9cf','#ffe788','#ffcf64','#e6a134']:['#fff27e','#ffe231','#ffc216','#c6720f'])),pop?'#81557a':'#ffe456',2.4);
      label(c,'C',0,1.8,33,'#fff4af');label(c,'C',0,-.25,33,pop?ink:'#976314');
    }else{
      shape(c,ellipse(0,0,cap),haze(c,-12,-17,73,...(pop?['#fff','#fff9fe','#faedff','#d4bde4']:['#e9ebec','#c4c9ce','#a1a9b7','#767e93'])),pop?'#755789':'#eceef2',2.4);
      for(const n of pop?[29,38]:[17,25,33,40]){
        shape(c,ellipse(0,.95,n),null,'#f9fbffb0',2.7);
        shape(c,ellipse(0,-.65,n),null,pop?'#a275bc9b':'#50546695',2.6);
      }
      if(pop)stamp(c,heart,0,1,1.18,'#e584ad');
    }
    c.restore();
  }
  // Rasterise each shell at the working scale once so the per-frame pass
  // only composites the moving parts and the matching-size shell.
  const scaledMoulds=new Map();
  function shellAt(pop,ss){
    if(!moulds[+pop])castShell();
    if(ss===2)return moulds[+pop];
    const id=ss*2+4*(+pop);
    if(!scaledMoulds.has(id)){
      const cv=raster(648*ss,480*ss),c=cv.getContext('2d');
      c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
      c.drawImage(moulds[+pop],0,0,cv.width,cv.height);
      scaledMoulds.set(id,cv);
    }
    return scaledMoulds.get(id);
  }
  function plateWithInputs(c,input,show,pop,ss){
    const bits=input.buttons|0;
    shoulder(c,148,'L',input.l,!!(bits&64),pop);
    shoulder(c,484,'R',input.r,!!(bits&32),pop);
    shape(c,zBean,bits&16?(pop?'#fff16d':'#e09bff'):ray(c,0,22,0,55,...(pop?['#fff4ff','#da9bf4','#a46abb']:['#b597ff','#7a59c7','#3f2f75'])),bits&16?'#fff':pop?'#704789':'#261948',4);
    c.save();c.translate(544,41);c.rotate(.35);
    label(c,'Z',0,0,16,pop||bits&16?'#39204f':'#fff');c.restore();
    c.drawImage(shellAt(pop,ss),-8,-7,648,480);
    if(show)thumb(c,148,164,79,input.x,input.y,false,pop);
    padWell(c,bits,pop);
    if(show)thumb(c,402,258,54,input.cx,input.cy,true,pop);
    for(const button of moldKeys)moldedKey(c,bits,button,pop);
  }
  // Render control detail at twice the final pixel density, then downsample
  // once. The preview, style thumbnails and MP4 use exactly the same draw.
  const buffers=new Map();
  function smoothPad(c,rect,info,opts,pop){
    const {x=0,y=0,w,h}=rect;
    if(!(w>0&&h>0))return;
    const show=(opts.padSticks??opts.theme?.padSticks??true)!==false;
    const factor=Math.min(w/648,h/480),xf=c.getTransform();
    const density=factor*Math.max(Math.hypot(xf.a,xf.b),Math.hypot(xf.c,xf.d));
    const ss=density<.53?1:density<.78?1.5:2;
    if(!buffers.has(ss))buffers.set(ss,raster(648*ss,480*ss));
    const cv=buffers.get(ss),b=cv.getContext('2d');
    b.resetTransform();b.clearRect(0,0,cv.width,cv.height);
    setupContext(b,ss);plateWithInputs(b,info?.input||{},show,pop,ss);
    c.save();c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(cv,x+(w-648*factor)/2,y+(h-480*factor)/2,648*factor,480*factor);
    c.restore();
  }
  function draw(c,rect,info={},opts={}){
    const style=opts.controllerStyle||opts.theme?.controllerStyle;
    if(style==='original'||style==='pastel')return smoothPad(c,rect,info,opts,style==='pastel');
    if(style!=='minimal')return original(c,rect,info,opts);
    const {x=0,y=0,w,h}=rect;if(!(w>0&&h>0))return;
    const show=(opts.padSticks??opts.theme?.padSticks??true)!==false;
    const input=info?.input||{},bits=input.buttons|0;
    const factor=Math.min(w/600,h/360);
    c.save();
    try{
      c.translate(x+w/2-300*factor,y+h/2-180*factor);
      c.scale(factor,factor);c.lineCap=c.lineJoin='round';c.imageSmoothingEnabled=true;
      trigger(c,'L',124,input.l,!!(bits&64));
      trigger(c,'R',476,input.r,!!(bits&32));
      base(c);
      stick(c,128,130,68,input.x,input.y,false,show);
      dpad(c,bits);
      stick(c,381,229,47,input.cx,input.cy,true,show);
      keycap(c,'START',300,158,pill(0,0,78,31),17,0,bits&4096,'#d2deef');
      for(const [key,kx,ky,s,sz,a,flag,bg,color] of keys){
        keycap(c,key,kx,ky,s,sz,a,bits&flag,color);
      }
    }finally{c.restore()}
  }
  g.Controller=Object.freeze({draw});
})(window);
