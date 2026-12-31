"""Pin factory choices without changing saved selections or clip recipes."""
def apply(s):
    def patch(old, new, count=1):
        nonlocal s
        assert s.count(old)==count,(old[:112],s.count(old))
        s=s.replace(old,new)
    patch(" const choices=entries.map(([id,label])=>[id,label+' · '+id]);", """ const choices=entries.map(([id,label])=>[id,label+' · '+id]);
 // Pin by stable value, never by translated label or selected index.
 function first(list,key){
   const index=list.findIndex(option=>String(Array.isArray(option)?option[0]:option)===String(key));
   return index<1?list:[list[index],...list.slice(0,index),...list.slice(index+1)];
 }
 const forTool=tool=>first(choices,tool==='vertical'?'9:16':'16:9');""")
    patch("return Object.freeze({choices,has,read,remember,size,reportSelect,fit});",
          "return Object.freeze({choices,first,forTool,has,read,remember,size,reportSelect,fit});")
    patch("     choices.map(([id,label])=>'<option", "     first(choices,fallback).map(([id,label])=>'<option")
    patch("selection(opts().frameFormat,StudioFormat.choices)", "selection(opts().frameFormat,StudioFormat.forTool(mode))")
    patch("field('frameFormat','Aspect ratio',StudioFormat.choices,", "field('frameFormat','Aspect ratio',StudioFormat.forTool(mode),")
    patch("field('mode','Editor',editors,mode||'ghost')", "field('mode','Editor',StudioFormat.first(editors,mode||'ghost'),mode||'ghost')")
    patch("       f('action').value=ranges.length>1?'combine':'each';", """       const choice=ranges.length>1?'combine':'each';
       f('action').prepend(f('action').querySelector('[value="'+choice+'"]'));
       f('action').value=choice;""")
    patch("         if(!customFrame)f('frameFormat').value=StudioFormat.read(field.value);", """         const selected=f('frameFormat').value;
         f('frameFormat').replaceChildren(...StudioFormat.forTool(field.value).map(([id,label])=>new Option(label,id)));
         f('frameFormat').value=customFrame?selected:StudioFormat.read(field.value);""")
    patch("const labels={theme:'Theme default',off:'Off · no art',", "const labels={off:'Off · no art',theme:'Theme default',")
    patch("""    try{return valid(localStorage.getItem('pixel-art8-'+id))}catch{return 'theme'}""",
          """    let saved;
    try{saved=localStorage.getItem('pixel-art8-'+id)}catch{}
    return saved?valid(saved):window.Themes?.showArt()?'theme':'off';""")
    patch("window.Themes={mount,draw,get,active,ready,", "window.Themes={mount,draw,get,active,ready,showArt,")
    patch("if(Array.from(f('artLevel').options).some(o=>o.value===pref.artLevel))f('artLevel').value=pref.artLevel;",
          """if(Array.from(f('artLevel').options).some(o=>o.value===pref.artLevel))f('artLevel').value=pref.artLevel;
     else if(Themes.showArt())f('artLevel').value='theme';""")
    # Do not implicitly re-enable art when a HUD preset is selected, and
    # don't change a player's chosen colors when explicitly enabling art.
    patch("          if(currentTheme?.art==='none')opts().themeId='arc-b2';\n","")
    patch("      if(d.opt==='themeId'&&v==='bare'){opts().artLevel='theme';Pixel8.remember(mode,'theme')}",
          """      if(d.opt==='themeId'&&v&&Themes.get(v).art==='none'&&opts().artLevel!=='off'){
        opts().artLevel='off';
      }""")
    patch("     let customFrame=false;", """     f('theme').addEventListener('change',()=>{
       if(Themes.get(f('theme').value).art==='none')f('artLevel').value='off';
     });
     let customFrame=false;""")
    patch("backdrop:'gradient', themeId:'', inputLayout:'',", "backdrop:'gradient', themeId:window.Themes.active().id==='bare'?'bare':'', inputLayout:'',")
    patch("  const optSelect = (label,key,values) =>", """  function editorChoices(key,values){
    // Theme Studio follows the user's active design. HUD Only is always
    // the first concrete theme, even on an installation with custom looks.
    const primary={
      themeId:'bare',artLevel:'off',actionSteps:'4',replay9:'1.2',
      broadcast:mode==='broadcast'?'1999':'off',
      transition:mode==='montage'?'fade':'cut',
      inputLayout:mode==='ghost'?'actions':mode==='clipper'?'pad':'',
      controllerStyle:mode==='clipper'?'pastel':''
    };
    return Object.hasOwn(primary,key)?StudioFormat.first(values,primary[key]):values;
  }
  const optSelect = (label,key,values) =>""")
    patch("selection(opts()[key], values)", "selection(opts()[key], editorChoices(key,values))")
    patch("selection(item.speed,[.25,.5,.75,1,1.25,1.5,2]", "selection(item.speed,[1,.25,.5,.75,1.25,1.5,2]",2)
    patch("sel('motion','Animation',{still:'Still',drift:'Drift',pulse:'Pulse'})", "sel('motion','Animation',{drift:'Drift',still:'Still',pulse:'Pulse'})")
    patch("sel('controllerStyle','Controller style',{pastel:'Pastel Pop',minimal:'Minimal',original:'Classic'})", "sel('controllerStyle','Controller style',{original:'Classic',pastel:'Pastel Pop',minimal:'Minimal'})")
    patch("sel('artLevel','Pixel art strength',{low:'Subtle · 25%',mid:'Balanced · 60%',full:'Full · 100%'})", "sel('artLevel','Pixel art strength',{full:'Full · 100%',low:'Subtle · 25%',mid:'Balanced · 60%'})")
    return s
