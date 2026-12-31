 // The four previews share one timestamp and one input sample.
 const comparison9=document.createElement('details');
 comparison9.className='ts-card compare9';
 comparison9.innerHTML='<summary>Compare four layouts</summary><div class="ts-row"><span class="ts-small" data-compare-info></span><button type="button" class="btn" data-compare-now>Freeze current sample</button></div><div class="themes9-grid"></div>';
 $('.ts-first').after(comparison9);
 const sample9=window.Themes.lastInput9;
 let freeze9=time;
 const options9=[{id:'draft',name:'Current edit'},{id:'none9',name:'Current edit · Art off'},...all()];
 const choices9=['draft','none9','arc-s2','arc-s3'];
 function compare9(){
  if(stop||!comparison9.open)return;
  const label=sample9?'Last replay frame · '+sample9.tag+' · F'+sample9.frame:'Simulated inputs · same moment';
  $('[data-compare-info]').textContent=label;
  $('[data-compare-now]').hidden=!!sample9;
  const target=$('.themes9-grid');target.replaceChildren();
  choices9.forEach((key,n)=>{
    const card=document.createElement('div');
    card.innerHTML='<select aria-label="Design '+(n+1)+'"></select><canvas aria-label="Input preview '+(n+1)+'"></canvas><button type="button" class="btn">Use this design</button>';
    const field=card.querySelector('select'),cv=card.querySelector('canvas');
    for(const t of options9)field.add(new Option(t.name,t.id));
    field.value=key;field.onchange=()=>{choices9[n]=field.value;compare9()};
    const theme=key==='draft'||key==='none9'?copy(draft):get(key);
    if(key==='none9'){theme.artOn=false;theme.artLevel='off'}
    const {w,h}=previewSize(theme,themeFormat);cv.width=w;cv.height=h;
    target.append(card);
    ready(theme).catch(()=>{}).then(()=>{
      if(!cv.isConnected||stop)return;
      const painter=cv.getContext('2d'),rect={x:0,y:0,w,h};
      if(!sample9)drawPreview(painter,rect,theme,tag,freeze9);
      else{
       const opts={theme,inputLayout:theme.inputLayout,padSticks:theme.padSticks,trail:32,ghost:theme.inputLayout!=='solo'};
       if(theme.inputLayout==='classic')draw(painter,rect,sample9,theme);
       else Effects.drawInputs(painter,rect,sample9,opts,theme);
      }
    });
    card.querySelector('button').onclick=()=>{
     chooseDesign(theme,key==='none9'||key==='draft'&&dirty);
     comparison9.open=false;preview.scrollIntoView({block:'nearest'});
    };
  });
 }
 comparison9.ontoggle=compare9;
 $('[data-compare-now]').onclick=()=>{freeze9=time;compare9()};
