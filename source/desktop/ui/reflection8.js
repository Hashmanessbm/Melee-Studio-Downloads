// Keep offsets into the Slippi buffer, never a copy of the projectile stream.
// Only collect these for a Dr. Mario game during summary generation.
 const trackSheet=forAwards&&sizes[0x3b]>=43&&sizes[56]>=39&&players.some(p=>p.character==='Dr. Mario');
 const itemOffsets=[];
 function noteRollback(frame){
   if(!trackSheet)return;
   while(itemOffsets.length&&i32(itemOffsets.at(-1)+1)>=frame)itemOffsets.pop();
 }
 function sheetChecks(){
   if(!trackSheet)return;
   const owners=new Map();
   for(const item of itemOffsets){
     const frame=i32(item+1),f=frame+123;
     if(frame<0||f>last)continue;
     const spawn=v.getUint32(item+0x22),owner=v.getInt8(item+0x2a),type=u(item+5);
     const before=owners.get(spawn);
     owners.set(spawn,{frame,owner,type});
     if(!before||before.type!==type||before.owner===owner||before.frame>=frame||frame-before.frame>2)continue;
     const k=ports[owner],doc=players[k];
     if(doc?.character!=='Dr. Mario'||doc.sheetFrame!=null||before.owner!==players[1-k].port-1)continue;
     // Post-frame updates and item updates can straddle the frame of impact.
     // The same projectile must transfer from the opponent during Super Sheet.
     for(const n of [f,f-1]){
       const t=idx[n*4+k*2+1];
       if(!t||b[t+7]!==21||!(b[t+0x26]&0x10))continue;
       const state=u(t+8);
       if(state===345||state===346){doc.sheetFrame=frame;break}
     }
   }
 }
