"""A local greeting for a new replay featuring Hashmane."""


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('hash_replay', html.count(old), old[:90]))
        html = html.replace(old, new)

    # Keep sync progress, errors and any editor notices in the regular toast.
    anchor = '<div id="toast" role="status" aria-live="polite"></div>'
    patch(anchor, anchor + """
<div id="hash-replay" role="status" aria-live="polite"></div>""")
    patch('</head>', """<style>
#hash-replay:not(:empty){position:fixed;z-index:60;top:76px;right:clamp(12px,3vw,48px);
 pointer-events:none;padding:10px 16px;border:1px solid #91be5480;border-radius:16px 16px 4px 16px;
 background:#202631;color:var(--accent);box-shadow:0 5px 18px #0004;font:700 15px/1.4 var(--display)}
</style></head>""")

    anchor = 'function openReplayLibrary(){go(\'library\')}'
    patch(anchor, """// Compare the code recorded in the match, independent of tag or perspective.
function hasHashmane(raw){
 return !raw.demo&&raw.players.some(p=>codeText(p.code)==='HASH#410');
}
let greetingTimer;
function greetHashmane(){
 // A background sync may complete behind a dialog or in another tab.
 if(document.hidden||document.querySelector('dialog[open]')){
   document.addEventListener('visibilitychange',greetHashmane);
   document.addEventListener('close',greetHashmane,true);
   return;
 }
 document.removeEventListener('visibilitychange',greetHashmane);
 document.removeEventListener('close',greetHashmane,true);
 const note=$('#hash-replay');
 note.textContent="hey that's me!! :D";
 clearTimeout(greetingTimer);
 greetingTimer=setTimeout(()=>{note.textContent=''},4100);
}
""" + anchor)
    # Both the worker pipeline and the serial importer commit new games here.
    # A catalog restore, a duplicate or a metadata refresh isn't a new import.
    patch(' const control={cancelChoice:null},workers=[];',
          ' const control={cancelChoice:null},workers=[];\n let metHashmane=false;')
    patch('         if(!existing){real.set(raw.id,entry);added++}', """         if(!existing){
           real.set(raw.id,entry);added++;
           if(!metHashmane&&!meta.studioCheck8&&hasHashmane(raw))metHashmane=true;
         }""")
    patch(' else task.done(summary);', """ else{
   task.done(summary);
   if(metHashmane)greetHashmane();
 }""")
    return html
