// This raw event index is independent of the HUD's four-frame stick
// smoothing. Both timestamps and chord membership come from Slippi inputs.
// Keep it lazy and weakly tied to one loaded replay and controller port.
const precise9=new WeakMap();
function eventIndex9(src,k){
 let byPort=precise9.get(src);
 if(!byPort)precise9.set(src,byPort=[]);
 if(byPort[k])return byPort[k];
 const input=[],button=[],stick=[],grab=[];
 const directions=['→','↗','↑','↖','←','↙','↓','↘'];
 let prev=0,d0=-1,c0=-1,a0;
 for(let t=0;t<=src.last;t++){
   const {x,y,cx,cy,buttons:bits,l,r}=src.input(t,k);
   const held=bits|(l>=.30?64:0)|(r>=.30?32:0),pressed=held&~prev;
   const d=direction(x,y,.36),c=direction(cx,cy,.55);
   const moved=d!==d0&&d>=0,pushed=c!==c0&&c>=0;
   const frame=t-123;
   if(moved||pushed||(pressed&4080)){
     const keys=[];
     if(moved)keys.push('Main '+directions[d]);
     if(pushed)keys.push('C '+directions[c]);
     const split=keys.length;
     if(pressed)for(const [mask,name] of buttons)if(pressed&mask)keys.push(name);
     if(keys.length){
       const event={frame,name:keys.join(' + ')};
       input.push(event);
       if(keys.length>split)button.push(event);
       if(split)stick.push(event);
     }
   }
   const a=src.post(t,k)?.state;
   if(a!==a0&&(a===212||a===214))grab.push({frame,name:a===212?'Grab start':'Dash grab start'});
   a0=a;prev=held;d0=d;c0=c;
 }
 return byPort[k]={input,button,stick,grab,read9:frame=>src.input(frame+123,k)};
}
