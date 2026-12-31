// The replay index is immutable. A small cache per source avoids decoding the
// same history hundreds of times per second. A seek always uses absolute
// replay frames, never the last displayed pose or the playback direction.
const poseWindows=new WeakMap();
function posePost(src,f,k,follower=false){
 if(f<0||f>src.last)return null;
 let window=poseWindows.get(src);
 if(!window){window=[];poseWindows.set(src,window)}
 const slot=(f%128)*4+k+(follower?2:0);
 const hit=window[slot];
 if(hit?.f===f)return hit.post;
 const post=src.post(f,k,follower);
 window[slot]={f,post};
 return post;
}
const hasMotion=p=>p&&Number.isInteger(p.animation)&&p.animation>=0&&p.animation<4096;
const hasClock=p=>p&&Number.isFinite(p.actionFrame)&&p.actionFrame>=0;
const frozen=p=>p.inHitlag||p.hitlag>0;
// Turn, TurnRun and EscapeF rotate in the motion itself. Reapplying the
// gameplay direction mid-motion would mirror the model a second time.
const usesEntryFacing=p=>p.state===18||p.state===19||p.state===233;
function sameAction(a,b){
 if(!a||!b||a.internal!==b.internal||a.stocks!==b.stocks||a.state!==b.state)return false;
 if(a.actionInstance!==b.actionInstance)return false;
 if(hasMotion(a)&&hasMotion(b)&&a.animation!==b.animation)return false;
 // On older files, consecutive actions can have the same state and
 // motion. A reset clock is a new orientation reference.
 return !(usesEntryFacing(b)&&hasClock(a)&&hasClock(b)&&a.actionFrame>b.actionFrame);
}
function actorPose(src,f,k,p,follower=false){
 if(!p)return {};
 const at=t=>posePost(src,t,k,follower);
 const prior=at(f-1);
 let age=0,ticks=0,first=p,before=prior,continuous=hasClock(p)&&hasMotion(p);
 while(age<120&&sameAction(before,first)){
   if(continuous&&(!hasClock(before)||!hasMotion(before)||before.actionFrame>first.actionFrame))continuous=false;
   // Slippi counts down hitlag on identical animation frames. Only use
   // elapsed ticks when the actual (often fractional) clock is missing.
   if(!(frozen(first)&&frozen(before)))ticks++;
   first=before;
   age++;
   before=at(f-age-1);
 }
 const delta=axis=>prior&&Math.abs(p[axis]-prior[axis])<35?p[axis]-prior[axis]:0;
 // A truncated action uses the earliest contiguous direction available.
 const renderFacing=usesEntryFacing(p)?first.dir:p.dir;
 const pose={internal:p.internal,facing:p.dir,renderFacing,vx:delta('x'),vy:delta('y'),state:p.state,
   stateAge:age,actionFrame:p.actionFrame??age,air:p.air,stun:p.stun,shield:p.shield,jumps:p.jumps,
   ground:p.ground,animation:p.animation,hitlag:p.hitlag,
   poseAnimation:p.animation,poseFrame:hasClock(p)?p.actionFrame:ticks};
 // Repair at most two missing samples, and only inside a single action
 // bounded by matching recorded motions. Never extrapolate across a move,
 // character, or stock change. Keep all raw fields untouched.
 if(p.animation!=null&&(!hasMotion(p)||!hasClock(p))){
   const anchor=step=>{
     let q=p;
     for(let n=1;n<=2;n++){
       const next=at(f+n*step);
       if(!(step<0?sameAction(next,q):sameAction(q,next)))break;
       if(hasMotion(next)&&hasClock(next))return {p:next,n};
       q=next;
     }
   };
   const a=anchor(-1),b=anchor(1);
   if(a&&b&&a.n+b.n<=3&&a.p.animation===b.p.animation&&(!hasMotion(p)||a.p.animation===p.animation)){
     pose.poseAnimation=a.p.animation;
     if(!hasClock(p)&&a.p.actionFrame<=b.p.actionFrame){
       const diff=b.p.actionFrame-a.p.actionFrame;
       pose.poseFrame=frozen(p)&&frozen(a.p)?a.p.actionFrame:frozen(p)&&frozen(b.p)?b.p.actionFrame:
         a.p.actionFrame+diff*a.n/(a.n+b.n);
     }
   }
 }
 const adjacent=before&&age<120&&before.internal===p.internal&&before.stocks===p.stocks&&
   before.dir===first.dir&&Math.abs(first.x-before.x)<35&&Math.abs(first.y-before.y)<35;
 // EntryEnd frequently carries no motion or time. Hold the completed
 // entry instead of replaying the arrival from its first frame.
 if(p.state===324&&!hasMotion(p)&&adjacent&&before.state===323&&hasMotion(before)&&hasClock(before)){
   pose.poseAnimation=before.animation;
   pose.poseFrame=before.actionFrame;
 }
 // Reconstruct the outgoing pose from the actual last tick of the previous
 // action. The renderer decides the blend length. A held hitlag frame must
 // also hold this age. Never blend world positions or seek across a cut.
 if(adjacent&&continuous&&hasMotion(before)&&before.animation!==p.animation&&
    hasClock(before)&&(first.actionFrame===0||first.actionFrame===1)&&
    first.state>=14&&before.state>=14&&!usesEntryFacing(before)){
   const elapsed=p.actionFrame-first.actionFrame;
   if(elapsed>=0&&elapsed<8)pose.transition={animation:before.animation,frame:before.actionFrame,age:elapsed};
 }
 if(!follower&&p.internal===10){
   const partner=posePost(src,f,k,true);
   if(partner&&partner.internal===11)pose.partner={...actorPose(src,f,k,partner,true),x:partner.x,y:partner.y};
 }
 return pose;
}
function cameraSeries(src,i,k){
 const positions=[];
 for(let j=Math.max(0,i-29);j<=i;j++){
  const a=posePost(src,j,k),b=posePost(src,j,1-k);
  if(a&&b)positions.push({x:a.x,y:a.y,ox:b.x,oy:b.y});
 }
 return positions;
}
