// Keep per-player lists and practice bookmarks consistent across local app
// windows. Queue writes by key, and leave a local fallback if offline.
window.StudioPrefs=(()=>{
 let revision='',writes=Promise.resolve(),seen=false;
 const cached=new Map(),dirty=new Map();
 const permitted=k=>k.startsWith('studio.fighters.8.')||k.startsWith('studio.v9.');
 const call=x=>Desktop.vault('workspace',JSON.stringify(x));
 function read(k){if(cached.has(k))return cached.get(k);try{return localStorage.getItem(k)}catch{return null}}
 function save(k,v){
   if(!permitted(k))return;
   const old=read(k);
   if(seen&&!dirty.has(k)&&cached.has(k)&&old===v)return;
   cached.set(k,v);dirty.set(k,v);
   try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch{}
   writes=writes.catch(()=>{}).then(async()=>{
     if(!dirty.has(k)||dirty.get(k)!==v)return;
     try{
       await call({op:'preference',key:k,value:v});
       if(dirty.get(k)===v)dirty.delete(k);
     }catch{window.StudioJobs?.notice?.('Saved locally. Could not sync settings to other windows.')}
   });
 }
 async function poll(){
   const {catalog,preferences:p,syncing,pendingID}=await call({op:'status',key:seen?revision:'bootstrap'});
   let changed=false;
   if(p.values){
    const names=new Set([...cached.keys(),...Object.keys(p.values)]);
    for(const k of names)if(permitted(k)&&!dirty.has(k)){
     const v=p.values[k]??null;
     if(v!==read(k)){
       cached.set(k,v);changed=true;
       try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch{}
     }else cached.set(k,v);
    }
    if(!seen)try{
      // Migrate existing v8 preferences on first opening this browser.
      for(let i=0;i<localStorage.length;i++){
       const k=localStorage.key(i);
       if(k&&permitted(k)&&!cached.has(k))save(k,localStorage.getItem(k));
      }
    }catch{}
    revision=p.revision;seen=true;
   }
   return {catalog,changed,syncing,pendingID};
 }
 return {getItem:read,setItem:(k,v)=>save(k,String(v)),removeItem:k=>save(k,null),poll,call};
})();
