"""Keep Show art independent of palette selection, including saved and imported designs."""
def apply(s):
    def patch(a,b):
        nonlocal s
        assert s.count(a)==1, (a[:96],s.count(a))
        s=s.replace(a,b,1)

    # Order the menu before building the gallery. Keep the original theme IDs
    # and selection keys so existing clip recipes still resolve by name.
    patch("const presets=BUILTINS.map", """const hudRank=t=>t[0]==='bare'?0:t[2]==='none'?1:2;
BUILTINS.sort((a,b)=>hudRank(a)-hudRank(b));
const presets=BUILTINS.map""")
    patch("const all=()=>[...presets,...saved],get=id=>copy(all().find(t=>t.id===id)||presets[0]),active=()=>get(current);", """const all=()=>[...presets,...saved];
// The switch belongs to the user. Never mutate a built-in, discard an
// imported image, or change a scene's intensity just because it is hidden.
const artKey='studio.v9.theme.showArt';
const showArt=()=>StudioPrefs.getItem(artKey)==='1';
function setArt(on){
 StudioPrefs.setItem(artKey,on?'1':'0');
}
function visibleDesign(t){
 const result=copy(t);
 result.artOn=showArt()&&result.art!=='none';
 return result;
}
const get=id=>visibleDesign(all().find(t=>t.id===id)||presets[0]),active=()=>get(current);
""")
    patch("list:()=>all().map(copy)", "list:()=>all().map(visibleDesign)")
    patch("if(!draft)draft=active();", "if(!draft)draft=active();\n let visibleArt=showArt();")
    patch("draft=copy(t);dirty=changed;", "draft=visibleDesign(t);dirty=changed;")
    # Keep the switch in the preview row so the user can switch art on
    # without scrolling past the entire gallery.
    patch('''<h3>Artwork & color</h3>'+check('artOn','Show art')+'</div>''',
          '''<h3>Artwork & color</h3><span class="ts-small" data-scene-state></span></div>''')
    patch('''<span class="ts-small ts-name"></span><span class="ts-small ts-hint">''',
          '''<span class="ts-small ts-name"></span>'+check('artOn','Show art')+'<span class="ts-small ts-hint">''')
    start=s.index('''<div class="ts-tiles">'+presets.map(t=>''')
    end=s.index('</div></section>',start)
    row=s[start:end]
    patch(row,'''<h3 class="ts-presets-title">HUD only</h3>'''+row.replace('presets.map','presets.filter(t=>t.art==="none").map')+
              '''</div><h3 class="ts-presets-title">Scene palettes</h3>'''+row.replace('presets.map','presets.filter(t=>t.art!=="none").map'))
    patch('.ts-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}', '''.ts-tiles{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
@media(min-width:1250px){.ts-tiles{grid-template-columns:repeat(7,minmax(0,1fr))}}
.ts-ui .ts-presets-title{font-size:13px;margin:3px 0 0}
.ts-first .ts-check{cursor:pointer}
.ts-first .ts-check input{accent-color:var(--ts-ac)}''')
    patch(" for(const t of presets){\n   const canvas=", """ function gallery(){
 for(const preset of presets){
   const t=visibleDesign(preset);
   const canvas=""")
    patch("   else if(Pixel8.images.has(t.art))ready(t).then(()=>paintArt(g,208,55,t,0)).catch(()=>{});", """   else if(!t.artOn)draw(g,{x:0,y:0,w:208,h:55},demo(1,tag),{...t,show:['stick','c','face']});
   else if(Pixel8.images.has(t.art))ready(t).then(()=>{
     if(!stop&&showArt())paintArt(g,208,55,t,0);
   }).catch(()=>{});""")
    patch("   else paintArt(g,208,55,t,0);\n }","   else paintArt(g,208,55,t,0);\n }\n }\n gallery();")
    patch("   control('artLevel').disabled=!draft.artOn||draft.art==='none';", """   control('artOn').checked=visibleArt;
   $('[data-scene-state]').textContent=!visibleArt?'Art off for all themes':draft.art==='none'?'No scene in this theme':'Art on';
   control('artLevel').disabled=!draft.artOn||draft.art==='none';""")
    patch("""   if(k==='art')control('artOn').checked=draft.artOn=draft.art!=='none';
   if(k==='artOn'&&draft.artOn&&draft.art==='none')control('art').value=draft.art='city';
   mark();""", """   if(k==='artOn'){
     setArt(el.checked);
     visibleArt=el.checked;
     gallery();
     if(visibleArt&&draft.art==='none'){
       control('art').value=draft.art='city';
       mark();
     }else status();
     if(comparison9.open)compare9();
     return;
   }
   if(k==='art'){
     if(draft.art==='none'&&visibleArt){setArt(false);visibleArt=false;gallery()}
     draft.artOn=visibleArt&&draft.art!=='none';
   }
   mark();
   if(comparison9.open)compare9();""")
    # Migrate an active session when the shared Windows settings arrive
    # after initial UI mount, including a standalone edition on another port.
    patch("    revision=p.revision;seen=true;", """    revision=p.revision;seen=true;
    if(changed)window.dispatchEvent(new Event('studio-preferences-loaded'));""")
    patch(" chooseDesign(draft,dirty);raf=requestAnimationFrame(tick);", """ function refreshArt(){
   if(stop||visibleArt===showArt())return;
   visibleArt=showArt();
   draft.artOn=visibleArt&&draft.art!=='none';
   gallery();status();
   if(comparison9.open)compare9();
 }
 window.addEventListener('studio-preferences-loaded',refreshArt);
 chooseDesign(draft,dirty);raf=requestAnimationFrame(tick);""")
    patch(" return ()=>{stop=true;cancelAnimationFrame(raf);};\n}\nwindow.Themes=", """ return ()=>{stop=true;window.removeEventListener('studio-preferences-loaded',refreshArt);cancelAnimationFrame(raf);};
}
window.Themes=""")
    patch("const t={...draft,art:'image',artOn:true,artwork:url};",
          "const t={...draft,art:'image',artOn:showArt(),artwork:url};")
    patch("if(key==='none9'){theme.artOn=false;theme.artLevel='off'}","if(key==='none9')theme.artOn=false;")
    patch("     chooseDesign(theme,key==='none9'||key==='draft'&&dirty);", """     if(key==='none9'){setArt(false);refreshArt()}
     chooseDesign(theme,(key==='none9'||key==='draft')&&dirty);""")
    patch("const choices9=['draft','none9','arc-s2','arc-s3'];", """const choices9=['draft',presets[1].id,presets[2].id,presets[3].id];""")
    patch("    for(const t of options9)field.add(new Option(t.name,t.id));", """    const first=options9.find(t=>t.id===choicesAtStart9[n]);
    for(const t of [first,...options9.filter(t=>t!==first)])field.add(new Option(t.name,t.id));""")
    patch(' function compare9(){',' const choicesAtStart9=choices9.slice();\n function compare9(){')
    # Scene palettes can be browsed without showing their artwork. Keep
    # Show art global, but retain a scene-less preset's underlying scene ID.
    return s
