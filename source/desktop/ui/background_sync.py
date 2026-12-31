# Synchronization belongs to the app session. Replacing a tool's DOM must
# neither stop the reader nor send the user back when the last file arrives.
patch('<aside id="sidebar">','<style>'+source('sync.css')+'</style>\n<aside id="sidebar">')
splice('async function importFiles(files,report=null){','function switchDemo(value){',source('sync101.js')+'\n'+source('sync.js')+'\n')
patch(" await importFiles(files);if(mode==='home'||mode==='clips')", """ const origin=$('#module'),ids=await importFiles(files);
 if(!ids.length||mode==='themes'||origin!==$('#module')||document.querySelector('dialog[open]'))return;
 if(mode==='home'&&api.games.length>5000)return go('library');
 if(mode==='home'||mode==='clips')""")
patch("processing=false,stopped=false,alertLog=[]","processing=false,alertLog=[]")
patch("$('#busy button').onclick=()=>{stopped=true};", "")
patch(" if('clear' in d&&!processing){", """ if('clear' in d&&processing)return toast('Wait for the replay sync to finish before clearing your library.');
 if('clear' in d){""")
# Keep the current analysis filters when replacing a page's old catalog.
patch(' let s=defaults(),gs=[]',' let s=api.focus?.syncAnalysis||defaults(),gs=[]')
patch(' const pick=(key,label,opt,title)=>fields(key,label,opt,s[key],title);', ''' root.captureAnalysis=()=>({...s});
 const pick=(key,label,opt,title)=>fields(key,label,opt,s[key],title);''')
# A saved clip pointing at an already indexed replay does not need a
# second import. In particular this can be opened during a large scan.
splice('        const file=await ClipShelf.load(row.replay);check();',
       '        check();api.selectEditorPlayer(id,row.port);', '''        id=row.replay.key.slice('replay-'.length);
        if(!api.editorGame(id)||!api.getReplayFile(id)){
          const file=await ClipShelf.load(row.replay);check();
          const report={links:[]};
          [id]=await api.importFiles([file],report);
          if(!id)throw Error(report.firstError||'The saved replay could not be opened.');
        }
''')

# Keep one-time folder selection separate from the configured Slippi folder.
patch("data-folder>'+ic('folder',16)+'Scan folder</button>",
      "data-folder>'+ic('folder',16)+'Choose folder</button>")
# Monitor the folder only after explicit opt-in in the shared Replay library.
patch(" window.Desktop={"," window.Desktop={watchReplay101,pollReplay101,")
patch("box.querySelector('[data-replay-refresh]').onclick=refreshCatalog;",
      "box.querySelector('[data-replay-refresh]').onclick=refreshCatalog;\n   mountReplayWatch101(box);")
patch("render();startup=setup();","render();startup=setup();startReplayWatch101();")
# Direct file selection has no native scan key. Let each reader recognize
# existing current summaries after hashing and before any frame analysis.
patch("self.onmessage=async({data:file})=>{try{const b=await file.arrayBuffer();",
      "const known101=new Set();self.onmessage=async({data:file})=>{"
      # Initial saved IDs arrive as a list. A string acknowledges a new
      # summary already available to all readers in this import.
      "if(Array.isArray(file)){for(const id of file)known101.add(id);return}"
      "if(typeof file===\"string\"){known101.add(file);return}"
      "try{const b=await file.arrayBuffer();")
patch("self.postMessage({raw:Replays.summarize(b,file.name,key)})",
      "self.postMessage({raw:known101.has(key)?{id:key,reuse101:true}:Replays.summarize(b,file.name,key)})")
