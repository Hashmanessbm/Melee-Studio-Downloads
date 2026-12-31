// One output format shared by the live editor, snapshot encoder, and direct
// exports. Resolution always means the short edge. Both sizes remain even.
window.StudioFormat=(()=>{
 'use strict';
 const entries=Object.freeze([
   ['16:9','Computer'],['9:16','Mobile'],['4:5','Portrait'],['1:1','Square'],['4:3','Classic']
 ].map(Object.freeze));
 const choices=entries.map(([id,label])=>[id,label+' · '+id]);
 const has=k=>entries.some(([id])=>id===k);
 const key=tool=>'studio-format-v8:'+tool;
 function read(tool,fallback=tool==='vertical'?'9:16':'16:9'){
   try{const saved=localStorage.getItem(key(tool));if(has(saved))return saved}catch{}
   return fallback;
 }
 function remember(tool,value){
   if(has(value))try{localStorage.setItem(key(tool),value)}catch{}
 }
 function size(format,base=1080){
   const [x,y]=(has(format)?format:'16:9').split(':').map(Number);
   const unit=(Number(base)===720?720:1080)/Math.min(x,y);
   return {w:x*unit,h:y*unit,tall:y>x};
 }
 function reportSelect(tool,fallback='16:9'){
   const current=read(tool,fallback);
   return '<select data-report-format="'+tool+'" aria-label="MP4 aspect ratio" title="MP4 aspect ratio">'+
     choices.map(([id,label])=>'<option value="'+id+'"'+(current===id?' selected':'')+'>'+label+'</option>').join('')+'</select>';
 }
 document.addEventListener('change',e=>{
   const el=e.target;
   if(el?.dataset?.reportFormat)remember(el.dataset.reportFormat,el.value);
 },true);
 // Queued report sizes are frozen at click time. Keep all the text and
 // original proportions of an infographic, even in a different orientation.
 function fit(width,height,draw){
   const target=document.querySelector('[data-report-format]')?.value;
   if(!has(target))return {width,height,draw};
   const {w,h}=size(target);
   if(w===width&&h===height)return {width,height,draw};
   const s=Math.min(w/width,h/height),x=(w-s*width)/2,y=(h-s*height)/2;
   return {width:w,height:h,async draw(ctx,t,seconds){
     ctx.save();
     try{
       const fill=ctx.createLinearGradient(0,0,w,h);
       fill.addColorStop(0,'#202a38');fill.addColorStop(.55,'#0c0f19');fill.addColorStop(1,'#152324');
       ctx.fillStyle=fill;ctx.fillRect(0,0,w,h);
       ctx.translate(x,y);ctx.scale(s,s);ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
       await draw(ctx,t,seconds);
     }finally{ctx.restore()}
   }};
 }
 return Object.freeze({choices,has,read,remember,size,reportSelect,fit});
})();
