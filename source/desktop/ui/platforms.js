 // Slippi v3.18+ stage events are sparse. Rollbacks replace old values for
 // the replayed frame and every following frame before reading the new branch.
 const stageChanges={left:[],right:[],wind:[],stadium:[]};
 let latestFrame=-1e9;
 function stageData(cmd,p,size){
  if(size<5)return;
  const frame=i32(p+1);
  if(cmd===0x3a||cmd===0x37){
    // A repeated Frame Start also replaces a single frame. Otherwise an
    // absent Nana or a canceled platform update survives on a new branch.
    if(frame<latestFrame||(cmd===0x3a&&frame===latestFrame)){
      noteRollback(frame);
      for(const values of Object.values(stageChanges))while(values.length&&values.at(-1).frame>=frame)values.pop();
      const from=Math.max(0,frame+123),to=Math.min(latestFrame+123,idx.length/4-1);
      if(from<=to){
        idx.fill(0,from*4,(to+1)*4);
        if(followerRecords.size)for(let i=from*2;i<(to+1)*2;i++)followerRecords.delete(i);
        last=Math.min(last,Math.max(0,from-1));
      }
    }
    latestFrame=frame;return;
  }
  let field,val;
  if(cmd===0x3f&&size>=10&&b[p+5]<2){field=b[p+5]?'left':'right';val=float(p+6)}
  else if(cmd===0x40&&size>=6){field='wind';val=b[p+5]}
  else if(cmd===0x41&&size>=9&&[0,4,5,6].includes(u(p+5))){field='stadium';val=u(p+7)}
  if(!field||!Number.isFinite(val))return;
  const seq=stageChanges[field];
  while(seq.length&&seq.at(-1).frame>=frame)seq.pop();
  // Announcements (2,3) leave the current layout intact. During the
  // receding and rising phases (4,5), the active heights are unknown.
  seq.push(field==='stadium'?{frame,val,phase:u(p+5)}:{frame,val});
 }
 function platformsAt(frame){
   const values={fodRecorded:!!sizes[0x3f]};
   for(const [name,seq] of Object.entries(stageChanges)){
     const event=lastBefore(seq,frame);
     if(event)values[name]=event.val;
     if(event&&name==='stadium')values.stadiumEvent=event.phase;
   }
   return values;
 }
