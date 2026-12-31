// Barrel Arcade terrain. Draw once at native pixel resolution for tall clips.
const terrain=new Map();
function floorTile(name,bg){
  const key=name+bg;
  if(!terrain.has(key)){
    if(terrain.size>=18)terrain.delete(terrain.keys().next().value);
    const c=document.createElement('canvas');c.width=135;c.height=75;
    base(c.getContext('2d'),{id:name.replace('arc-','').toUpperCase(),ink:bg});
    terrain.set(key,c);
  }
  return terrain.get(key);
}
 function base(g,t){
  const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
  function floor(y,c1,c2){
    rect(0,y,135,75-y,c2);rect(0,y,135,3,c1);
    for(let i=0;i<135;i+=7)rect(i,y+3,4,1,c1);
  }
  function hills(y,c,off=0){
    for(let x=0;x<135;x+=3){
     const h=Math.floor((2+Math.sin((x+off)*.12)+Math.sin((x+off)*.21))*2);
     rect(x,y-h,3,14+h,c)
    }
  }
  function crystal(x,h,c,light){
   for(let i=0;i<8;i++){
    const y=71-h+Math.abs(i-4);
    rect(x+i,y,1,71-y,i>=4?c:light)
   }
  }
  function sea(y,c,hi){
    rect(0,y,135,75-y,c);
    for(let i=0;i<135;i+=18)rect(i,y-1,8,1,c);
    for(const [x,k,w] of [[73,2,13],[31,6,18],[6,3,12],[101,6,19],[115,2,8],[56,8,9]])rect(x,y+k,w,1,hi)
  }
  function tree(x,y,c){
   rect(x,y,3,74-y,c);
   for(const sign of [-1,1]){
    for(let i=0;i<8;i++){
     const k=i===0?1:i<=5?0:i-5;
     rect(x+1+sign*i,y+k,2,2,c);
     if(i<5)rect(x+1+sign*i,y+2+Math.floor(i*.7),2,2,c)
    }
   }
  }
  rect(0,0,135,75,t.ink);
  switch(t.id){
   case 'B1':
    hills(68,'#0c3a30',24);hills(71,'#115639');
    floor(67,'#59c33e','#76401a');
    for(let i=2;i<135;i+=12)rect(i,73,4,1,'#a26232');
    break;
   case 'B2':
    for(let x=0;x<135;x+=12){
     const h=6+((x*17)%7);
     rect(x,71-h,9,h,'#182d69');
     for(let n=0;n<2;n++)for(let j=0;j<2;j++)rect(x+2+n*4,73-h+j*3,2,1,'#4267b2')
    }
    rect(0,68,135,3,'#e83435');
    for(let x=0;x<135;x+=12){
      rect(x,70,2,6,'#98172c');
      for(let i=0;i<5;i++)rect(x+2*i,74-i,3,1,'#ae2232')
    }
    break;
   case 'B3':
    hills(68,'#311860');hills(72,'#432174',80);
    for(const x of [1,113]){
     crystal(x,7,'#137793','#2bbae3');crystal(x+7,13,'#159abb','#35eeff');crystal(x+14,8,'#107caa','#25b6d3')
    }
    rect(0,70,135,2,'#8e91a9');
    for(let x=2;x<135;x+=11)rect(x,72,5,3,'#754524');
    break;
   case 'B4':
    rect(0,62,135,3,'#7d2948');rect(0,65,135,2,'#e66043');rect(0,67,135,1,'#ffae5e');
    rect(0,68,135,8,'#401862');
    for(const [x,w,y] of [[51,33,68],[60,17,69],[54,25,70],[62,13,72],[65,6,74]])rect(x,y,w,1,'#ffbc49');
    break;
   case 'B5':
    for(let k=0;k<3;k++){
     rect(47-k*9,60+k*3,41+k*18,3,'#4a5a51');
     rect(47-k*9,60+k*3,41+k*18,1,'#899173');
     rect(62,60+k*3,11,3,'#29382f');
     rect(62,60+k*3,11,1,'#ccb365');
    }
    floor(69,'#4ca442','#5e361e');
    break;
   case 'S1':
    hills(74,'#10302e',16);sea(71,'#114342','#206764');break;
   case 'S2':
    tree(114,60,'#172d55');sea(71,'#152656','#243d71');break;
   case 'S3':
    for(const x of [10,117]){
     rect(x,62,2,11,'#553549');rect(x-4,66,5,2,'#553549');rect(x-4,63,2,4,'#553549');
     rect(x+1,68,5,2,'#553549');rect(x+4,65,2,5,'#553549');
    }
    hills(78,'#574732',32);rect(0,73,135,2,'#574732');break;
   case 'S4':
    hills(72,'#462435');hills(75,'#62323b',20);break;
   case 'S5':
    tree(13,61,'#3f284b');tree(117,64,'#3f284b');hills(75,'#31213e',10);break;
  }
 }
