from pathlib import Path
ROOT=Path(__file__).parent
def apply(s):
    def p(a,b):
        nonlocal s
        assert s.count(a)==1,(a[:100],s.count(a))
        s=s.replace(a,b,1)
    js=(ROOT/'pixel8.js').read_text().replace('__ARCADE_TILES__',(ROOT/'arcade8.json').read_text())
    js=js.replace('__TERRAIN__',(ROOT/'terrain8.js').read_text())
    p('<script id="arcade-themes">','<script id="pixel8">'+js+'</script>\n<script id="arcade-themes">')
    p("const colors=['bg','panel','accent','accent2','ink'];","BUILTINS.push(...Pixel8.builtins);\nconst colors=['bg','panel','accent','accent2','ink'];")
    p("grid:'Circuit board',image:'My artwork'", "grid:'Circuit board',...Pixel8.scenes,image:'My artwork'")
    p("shift:0,artOn:true,artwork:", "shift:0,artOn:true,artLevel:'full',artwork:")
    p("x.pixel=src.pixel!==false;", "x.artLevel=choose(src.artLevel,['low','mid','full'],'full');x.pixel=src.pixel!==false;")
    p("async function ready(t=active()){", """async function ready(t=active()){
 if(Pixel8.images.has(t.art))await Pixel8.images.get(t.art).decode();""")
    p(" if(art==='none')return;"," if(art==='none'||!Pixel8.opacity(t))return;")
    p(" if(art==='image'&&t.artwork){", """ if(Pixel8.images.has(art)){
   Pixel8.tile(c,w,h,t,time);
 }else if(art==='image'&&t.artwork){""")
    p(" c.restore();\n}\nfunction metrics(t,w,h){", """ c.restore();
 const mix=Pixel8.opacity(t);
 if(mix<1){c.save();c.globalAlpha*=1-mix;c.fillStyle=t.bg;c.fillRect(0,0,w,h);c.restore()}
}
function metrics(t,w,h){""")
    p("   else paintArt(g,208,55,t,0);","""   else if(Pixel8.images.has(t.art))ready(t).then(()=>paintArt(g,208,55,t,0)).catch(()=>{});
   else paintArt(g,208,55,t,0);""")
    p("   range('speed','Speed',.25,2,.25)+","""   sel('artLevel','Pixel art strength',{low:'Subtle · 25%',mid:'Balanced · 60%',full:'Full · 100%'})+
   range('speed','Speed',.25,2,.25)+""")
    p("   control('speed').disabled=draft.motion==='still';","""   control('artLevel').disabled=!draft.artOn||draft.art==='none';
   control('speed').disabled=draft.motion==='still';""")
    p("Theme applied to the clip editor.","Theme saved. Select Theme Studio in the editor’s Theme menu.")
    p("const t=theme||opts.theme||window.Themes?.active?.()||fallback;","const t=Pixel8.apply(theme||opts.theme||window.Themes?.active?.()||fallback,opts.artLevel);")
    p("      if(hud)drawInputs(c,bar,i,opts,t);","""      if(hud){
        const frameBar=Pixel8.frame(c,bar,game,header,footer,t,opts,i);
        drawInputs(c,frameBar,i,frameBar===bar?opts:{...opts,skipBackground:true},t);
      }""")
    p("const defaults = id => ({","const defaults = id => ({\n    artLevel:Pixel8.read(id),")
    p("      optCheck('Show inputs','hud')+","""      optSelect('Pixel art','artLevel',Object.entries(Pixel8.labels))+
      optCheck('Show inputs','hud')+""")
    p("...(window.Themes?.list() || []).map(t=>[t.id,t.name])]))+","""...(window.Themes?.list() || []).map(t=>[t.id,t.name])])+
      optSelect('Pixel art','artLevel',Object.entries(Pixel8.labels)))+""")
    p("      if(d.opt==='inputLayout'){","""      if(d.opt==='artLevel'){
        Pixel8.remember(mode,v);
        if(v!=='off'&&v!=='theme'){
          if(currentTheme?.art==='none')opts().themeId='arc-b2';
          opts().hud=true;
        }
      }
      if(d.opt==='themeId'&&v==='bare'){opts().artLevel='theme';Pixel8.remember(mode,'theme')}
      if(d.opt==='inputLayout'){""")
    p("      await api.ready();\n      rebuild();currentTheme=snap.theme;", """      await api.ready();
      const artwork=Pixel8.apply(snap.theme,snap.options.artLevel);
      if(artwork?.artOn)await window.Themes.ready(artwork);
      rebuild();currentTheme=snap.theme;""")
    p(" c.fillStyle=t.bg;c.fillRect(0,0,canvas.width,canvas.height);\n strip(c,", """ t=Pixel8.apply(t,o.artLevel);
 window.Themes.draw(c,{x:0,y:0,w:canvas.width,h:canvas.height},{time:0},t,true);
 strip(c,""")
    p("const lower=hud&&opts.inputLayout==='actions';", "const lower=hud&&inputLayout(opts,t)==='actions';")
    p("x.inputLayout=choose(src.inputLayout,['classic','pad','split','solo']", "x.inputLayout=choose(src.inputLayout,['classic','pad','split','solo','actions']")
    p("const layout={classic:'Classic',pad:'Controller right'", "const layout={actions:'Buttons + sticks',classic:'Classic',pad:'Controller right'")
    p("  ['classic','Classic','Arrange individual inputs'", """  ['actions','Buttons + sticks','Live sticks and grouped button presses',trail(7)+'<rect x="17" y="5" width="11" height="14" rx="2"/><rect x="30" y="5" width="11" height="14" rx="2"/>'+trail(51)],
  ['classic','Classic','Arrange individual inputs'""")
    p(".ts-layouts{display:grid;gap:6px;grid-template-columns:repeat(4,", ".ts-layouts{display:grid;gap:6px;grid-template-columns:repeat(5,")
    p("   $('.ts-diagram').hidden=!diagram;", "   $('.ts-diagram').hidden=!diagram||draft.inputLayout==='actions';")
    p("   if(draft.inputLayout==='classic')return;", "   if(draft.inputLayout==='classic'||draft.inputLayout==='actions')return;")
    p("$('.ts-hint').textContent=diagram?", "$('.ts-hint').textContent=draft.inputLayout==='actions'?'Action sequence with live analog sticks':diagram?")
    p("$('.ts-explain').textContent=diagram?", "$('.ts-explain').textContent=draft.inputLayout==='actions'?'In Ghost Inputs, select this theme and choose Buttons + sticks. Use the editor to change steps and icons.':diagram?")
    p(" const info=demo(time,tag);", """ const info=demo(time,tag);
 // This sample is scoped to the simulated Theme Studio showcase. Editor
 // controls always derive real inputs from a linked Slippi port.
 if(theme.inputLayout==='actions'){
   const sample=[[{kind:'stick',x:.9,y:.2}],[{kind:'button',button:'X'}],
     [{kind:'stick',x:.8,y:.6},{kind:'button',button:'A'}],[{kind:'c',x:-.75,y:.45}]];
   info.barrelAt=()=>({active:Math.floor(time*3)%4,steps:sample.map(keys=>({keys})),ipm:null});
 }""")
    return s
