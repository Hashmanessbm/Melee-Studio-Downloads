// Match the code locally. Keep only a prefix length, never typed text.
(()=>{
 const word='hashmane';
 let prefix=0,last=0,clicks=0;
 const reset=()=>{prefix=0;clicks=0};
 document.addEventListener('focusin',()=>{prefix=0});
 window.addEventListener('blur',reset);
 document.addEventListener('keydown',e=>{
   clicks=0;
   if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
      document.querySelector('dialog[open]')||e.target?.isContentEditable||
      e.target?.closest?.('input,textarea,select,[contenteditable],[role="textbox"],[role="searchbox"],[role="combobox"]')){
     prefix=0;
     return;
   }
   if(e.key==='Shift'||e.key==='CapsLock')return;
   const key=e.key.toLowerCase(),now=performance.now();
   if(now-last>4000)prefix=0;
   // Protect Combo Studio's timeline while entering the code, including
   // a second attempt after unlocking. Ordinary S and M still work.
   if(mode==='montage'&&((key==='s'&&prefix===2)||(key==='m'&&prefix===4))){
     e.preventDefault();
   }
   if(e.repeat)return;
   last=now;
   prefix=key===word[prefix]?prefix+1:key===word[0]?1:0;
   if(prefix===word.length){
     prefix=0;
     if(HudFrames.unlock())toast('Hashmane HUD unlocked :) · Find it in Theme Studio');
   }
 },true);
 document.addEventListener('click',e=>{
   prefix=0;
   if(!Object.hasOwn(tools,'home')||!e.target.closest?.('.brand'))clicks=0;
   else if(++clicks===10){
     clicks=0;
     toast('made with love by Hashmane <3');
   }
 });
 // Existing editors must keep their active theme and any unsaved changes.
 window.addEventListener('studio-preferences-loaded',()=>{
   if(!HudFrames.unlocked())return;
   for(const menu of document.querySelectorAll('select[data-opt="themeId"],.ds-dialog select[name="theme"]')){
     if(!menu.querySelector('option[value="hud-hashmane"]')){
       menu.add(new Option('Hashmane',HudFrames.secret),menu.querySelector('option[value="relay"]'));
     }
   }
 });
})();
