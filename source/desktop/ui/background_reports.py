# Report draws hold immutable summaries, histories and selection values
# from the button click. Never read a newly mounted page during rendering.
splice(" let working=false;\n async function render({title='Video'",' return {encode,render,liveTypes,live,supportsFixed};',source('reports.js')+'\n')
patch(" // Build a frozen snapshot before the export dialog opens so later filter changes have no effect.",
      " // Snapshot current filters and values before enqueueing a report.")
# Theme Studio used to wait for the image in its page handler, so leaving
# while it decoded could silently discard the export. Queue the copy first.
patch(""" btn('mp4').onclick=async()=>{
   const theme=copy(draft),tall=portrait,offset=time;
   try{await ready(theme)}
   catch{api.toast('The design’s artwork could not be loaded. Try importing it again.');return}
   if(!stop)return themeReel(theme,tall,tag,offset);
 };""", """ btn('mp4').onclick=()=>themeReel(copy(draft),portrait,tag,time);""")
patch("preview',filename:file,width:w,height,seconds:6,", """preview',filename:file,width:w,height,seconds:6,
   async prepare(){
     if(theme.art==='image'&&theme.artwork&&theme.artOn){
       theme.reportImage=artwork(theme.artwork);
       try{await theme.reportImage.decode()}
       catch{throw Error('The artwork could not be loaded. Import the image again.')}
     }
   },""")
patch("   const img=artwork(t.artwork);","   const img=t.reportImage||artwork(t.artwork);")
