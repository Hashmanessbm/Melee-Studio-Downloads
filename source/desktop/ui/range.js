 if(!window.VideoDecoder||!file||!video||!file.name.match(/\.(mp4|m4v|mov)$/i))return;
 const classic=Desktop.tuning.profile==='classic';
 if(classic&&file.size>384*1024*1024)return;
 let info,bytes,offset=0;
 const m=ClipBoxes.createFile();
 m.onReady=i=>{info=i};
 const read=(a,b)=>file.read?file.read(a,b):file.slice(a,b).arrayBuffer();
 if(classic){
   bytes=await file.arrayBuffer();check();
   bytes.fileStart=0;m.appendBuffer(bytes);m.flush();
 }else{
   // Feed MP4Box just the index. Its return value can skip a large mdat
   // before the moov atom. Unsupported files use normal browser seeking.
   let next=0;
   for(let n=0;n<16&&!info&&Number.isSafeInteger(next)&&next>=0&&next<file.size;n++){
     const data=await read(next,Math.min(file.size,next+524288));check();
     data.fileStart=next;
     const pos=m.appendBuffer(data);
     if(pos===next)break;
     next=pos;
   }
   if(!info)return;
 }
 async function sampleBytes(s){
   const end=s.offset+s.size;
   if(!bytes||s.offset<offset||end>offset+bytes.byteLength){
     if(s.size>33554432)throw Error('Use browser seeking for this frame.');
     offset=s.offset;
     bytes=await read(offset,Math.min(file.size,Math.max(end,offset+2097152)));
     check();
   }
   return new Uint8Array(bytes,s.offset-offset,s.size);
 }
