// The replay view has one world-to-screen transform for both contact
// surfaces and actor coordinates. All backdrops and effects belong to video.
((root)=>{
  'use strict';
  const geometry=root.replaySurfaces, num=Number.isFinite;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const colors=['#66f2ff','#ff839e'];
  const background='#0c1016';
  function camera(box,info,opts,geo=geometry(info)){
    const {w,h}=box,aspect=w/h;
    const fixedHeight=Math.max(geo.span,(geo.edge*2+58)/aspect);
    let cx=0,cy=geo.cy,height=fixedHeight;
    if(opts?.battleCamera==='follow'){
      // cameraTrail already ends at the current frame. Count only real
      // history, especially during the first half second of playback.
      const tail=info.cameraTrail||[],n=Math.min(29,Math.max(0,tail.length-1));
      let weight=0,sx=0,sy=0,sh=0;
      const other=info.opponent||info;
      for(let i=n;i>=0;i--){
        const state=i?tail[tail.length-1-i]:null;
        const {x,y,ox,oy}=state||{x:info.x,y:info.y,ox:other.x,oy:other.y};
        if(![x,y,ox,oy].every(num))continue;
        const a=clamp(x,-geo.edge-83,geo.edge+83),b=clamp(ox,-geo.edge-83,geo.edge+83);
        const u=clamp(y,-73,126),v=clamp(oy,-73,126);
        const f=(1-i/30)**2;
        const desired=Math.max(68,Math.abs(v-u)+54,(Math.abs(a-b)+65)/aspect);
        const H=Math.min(Math.max(190,330/aspect),desired);
        sx+=clamp(.49*(a+b),-geo.edge-34,geo.edge+34)*f;
        sy+=clamp(.49*(u+v)+12,-40,89)*f;
        sh+=H*f;weight+=f;
      }
      if(weight){cx=sx/weight;cy=sy/weight;height=sh/weight}
    }
    const scale=h/height;
    return {cx,cy,height,scale,X:x=>w*.5+(x-cx)*scale,Y:y=>h*.5-(y-cy)*scale};
  }
  function draw(c,box,info={},theme,opts={}){
    const {w,h}=box;
    if(!(w>0&&h>0))return;
    const geo=geometry(info),cam=camera(box,info,opts,geo);
    const solid=opts.battleView==='silhouette'&&!!root.Solid;
    const players=[info,info.opponent];
    const unit=Math.min(h/480,w/840),radius=Math.max(2.5,7*unit);
    const valid=p=>p&&num(p.x)&&num(p.y);
    // If the two points coincide, draw the rear dot slightly larger. Both
    // marks remain solid circles centered on their recorded coordinates.
    const crowded=players.every(valid)&&Math.hypot(info.x-info.opponent.x,info.y-info.opponent.y)*cam.scale<radius*.65;
    function path(points){
      if(!points.length)return;
      c.moveTo(cam.X(points[0][0]),cam.Y(points[0][1]));
      for(let k=1;k<points.length;k++)c.lineTo(cam.X(points[k][0]),cam.Y(points[k][1]));
    }
    function marker(p,i,partner=false){
      if(!valid(p))return;
      const x=cam.X(p.x),y=cam.Y(p.y);
      if(solid){
        c.save();
        try{if(root.Solid.draw(c,p,info,x,y,cam.scale))return}
        finally{c.restore()}
      }
      c.fillStyle=solid?root.Solid.color(p.port):colors[i];
      c.beginPath();c.arc(x,y,partner?radius*.74:crowded&&i===1?radius*1.48:radius,0,2*Math.PI);c.fill();
    }
    c.save();
    try{
      c.translate(box.x||0,box.y||0);
      c.beginPath();c.rect(0,0,w,h);c.clip();
      c.fillStyle=background;c.fillRect(0,0,w,h);
      c.strokeStyle='#d4dbe4';c.lineWidth=Math.max(1.25,2*unit);
      c.lineCap='butt';c.lineJoin='round';c.beginPath();
      path(geo.floor);
      for(const wall of geo.walls)path(wall);
      for(const [a,b,y] of geo.platforms){
        c.moveTo(cam.X(a),cam.Y(y));c.lineTo(cam.X(b),cam.Y(y));
      }
      c.stroke();
      for(const i of [1,0]){
        const p=players[i];
        if(valid(p?.partner))marker({...p.partner,port:p.port},i,true);
        marker(p,i);
      }
      // Keep the match readout separate from the stage. No cards, shadows,
      // particle effects, winds, or labels attached to the measured points.
      if(h<155||w<270)return;
      const size=Math.max(10,15*unit),pad=Math.max(6,14*unit);
      c.font='600 '+size+'px "Segoe UI",sans-serif';c.textBaseline='top';
      for(let i=0;i<2;i++){
        const p=players[i];
        if(!valid(p))continue;
        const x=cam.X(p.x),y=cam.Y(p.y);
        const off=x<0||y<0||x>w||y>h;
        if(players.some(q=>valid(q)&&cam.Y(q.y)>=0&&cam.Y(q.y)<pad+size*2+(solid?cam.scale*22:0)&&
          (i?w-cam.X(q.x):cam.X(q.x))<w*.47))continue;
        const name=p.tag||p.code||p.character||'P'+(p.port||i+1);
        const fields=[name];
        if(num(p.percent))fields.push(Math.floor(p.percent)+'%');
        if(num(p.stocks))fields.push(p.stocks+(p.stocks===1?' stock':' stocks'));
        if(off)fields.push('offscreen');
        c.fillStyle=solid?root.Solid.color(p.port):colors[i];c.textAlign=i?'right':'left';
        c.fillText(fields.join('  ·  '),i?w-pad:pad,pad,w*.45);
      }
      if(geo.note&&info.preview){
        c.textAlign='center';c.fillStyle='#b5becb';
        c.fillText(geo.note,w/2,h-size-pad,w-2*pad);
      }
    }finally{c.restore()}
  }
  root.ReplayStage=Object.freeze({draw,geometry,camera,background});
})(window);
