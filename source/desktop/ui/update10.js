 // Shares the desktop bridge's authenticated POST helper. All release content is plain text.
 function connectUpdates(){
   const entry=document.querySelector('#updates10'),badge=entry.querySelector('small');
   const jobs=document.querySelector('[data-jobs]');
   jobs?.after(entry);
   const notice=document.createElement('section');
   notice.id='notice10';notice.hidden=true;notice.setAttribute('aria-label','Software updates');
   notice.innerHTML='<span role="status"></span><button type="button" aria-haspopup="dialog">Review update</button><button type="button">Later</button>';
   document.querySelector('#status').before(notice);
   const panel=document.createElement('dialog');
   panel.className='ds-dialog up10';panel.setAttribute('aria-labelledby','up10-title');
   panel.innerHTML=`
    <div class="ds-head"><div>
      <div class="ds-kicker" id="up10-version"></div>
      <h2 id="up10-title" aria-live="polite" aria-atomic="true"></h2>
    </div><button type="button" class="sq flat" aria-label="Close updates" autofocus>×</button></div>
    <div class="ds-main">
      <p id="up10-message" class="up10-text"></p>
      <progress aria-label="Update progress" hidden></progress>
      <div class="ds-value" id="up10-progress" hidden></div>
      <p class="ds-error" id="up10-error" role="alert" hidden></p>
      <fieldset class="up10-choices" aria-label="Download options" hidden>
        <label><input type="radio" name="up10-mode" value="auto" checked>
          <span><strong>Small update</strong><small>Reuse your current video encoder.</small></span><b></b></label>
        <label><input type="radio" name="up10-mode" value="full">
          <span><strong>Full download</strong><small>Includes the video encoder.</small></span><b></b></label>
      </fieldset>
      <details hidden><summary>What’s new</summary><p class="up10-text" dir="auto" tabindex="0"></p></details>
      <div id="up10-folder" class="ds-value" hidden></div>
      <p id="up10-info" hidden></p>
      <p id="up10-jobs" class="ds-warn" hidden>Wait for renders, exports and replay syncs to finish before launching. See Activity for progress.</p>
      <div class="up10-meta">
        <label class="ds-opt"><input type="checkbox">Check GitHub at startup, at most once a day</label>
        <div id="up10-checked" class="ds-value"></div>
        <div class="up10-links">
          <a target="_blank" rel="noopener noreferrer" href="https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases/latest">Manual download ↗</a>
          <a target="_blank" rel="noopener noreferrer" href="https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues">Browse issues ↗</a>
          <a target="_blank" rel="noopener noreferrer" href="https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues/new/choose">Report a bug ↗</a>
        </div>
      </div>
    </div>
    <div class="ds-actions">
      <button type="button" class="btn" data-up="close">Close</button>
      <button type="button" class="btn" data-up="cancel">Cancel</button>
      <button type="button" class="btn" data-up="check">Check now</button>
      <button type="button" class="btn primary" data-up="start">Download</button>
      <button type="button" class="btn" data-up="open">Open folder</button>
      <button type="button" class="btn primary" data-up="launch">Launch Studio</button>
    </div>`;
   document.body.append(panel);
   const get=s=>panel.querySelector(s),action=name=>get('[data-up="'+name+'"]');
   const later=notice.lastElementChild,automatic=get('input[type=checkbox]'),small=get('[value=auto]'),full=get('[value=full]');
   const downloading=s=>['downloading','installing'].includes(s.phase);
   const busy=s=>downloading(s)||s.phase==='checking'||s.phase==='launching';
   const jobsActive=()=>running||jobs?.classList.contains('working');
   let state={current:badge.textContent.slice(1),phase:'idle'},pending='',failure='',timer,serial=0,seen='';
   let pollFailure='',cancelling=false;
   function size(bytes){
     if(!bytes)return '';
     const unit=bytes<1024?0:Math.min(3,Math.floor(Math.log2(bytes)/10));
     return (bytes/1024**unit).toFixed(unit?1:0)+' '+['B','KB','MB','GB'][unit];
   }
   function line(selector,value){
     const el=get(selector);
     if(el.textContent!==value)el.textContent=value;
     el.hidden=!value;
   }
   function render(){
     const s=state,p=s.phase,active=busy(s),transferring=downloading(s),ready=p==='ready',launching=p==='launching';
     const version=s.latest?'v'+s.latest:'',choice=!!version&&!!(s.patchSize||s.fullSize)&&!active&&!ready;
     const locked=!!pending&&pending!=='status',waiting=ready&&jobsActive();
     const pct=s.total>0?Math.min(100,Math.max(0,Math.floor(100*(s.done||0)/s.total))):0;
     const titles={
       idle:'Software updates',checking:version?'Verifying '+version:'Checking for updates…',current:'You’re up to date',
       available:version+' is available',downloading:'Downloading '+version,installing:'Preparing '+version,
       ready:version+' is ready',launching:'Launching '+version,cancelled:'Update cancelled',error:'Update interrupted'
     };
     const defaults={
       idle:'Check for new versions whenever you like. Downloads only start when you choose one.',
       checking:version?'Confirming the selected download on GitHub.':'Looking for the latest official release on GitHub.',
       current:'You have the latest official release.',available:s.patchSize?'Choose a download for this computer.':'This update requires a full download.',
       downloading:'You can close this panel and keep working. Leave the app open.',
       installing:'Keep the app open while the new folder is prepared.',
       ready:'Open the new folder or launch the update when you’re ready.',
       launching:'Keep this app open until the new window appears.',
       cancelled:'You can try again when you’re ready.',error:'Try again or use the manual download link.'
     };
     const failedDownload=p==='error'&&!!version;
     const highlight=transferring||ready||launching||failedDownload||p==='available'&&!s.snoozed;
     entry.classList.toggle('highlight',highlight);
     badge.textContent=ready?'Ready':transferring?(p==='installing'?'Setup':s.total?pct+'%':'…'):launching?'Opening':failedDownload?'Retry':highlight?'New':'v'+s.current;
     entry.title='Updates · '+titles[p];
     // A new release gets a quiet, dismissible banner, never a forced modal.
     const announce=p==='available'&&!s.snoozed||ready||failedDownload;
     const key=p+version;
     if(panel.open&&announce)seen=key;
     notice.hidden=!announce||seen===key||panel.open;
     if(!notice.hidden){
       notice.firstElementChild.textContent=failedDownload?'Melee Studio could not finish the update.':'Melee Studio '+titles[p]+'.';
       later.textContent=p==='available'?'Later':'Dismiss';
       later.disabled=locked;
     }
     line('#up10-version','UPDATES  /  '+(s.edition?s.edition.toUpperCase()+'  /  ':'')+'INSTALLED v'+s.current);
     line('#up10-title',titles[p]||titles.idle);
     line('#up10-message',p==='error'?defaults.error:s.message||defaults[p]||'');
     line('#up10-error',pollFailure||failure||(p==='error'?s.message:'')||'');
     const bar=get('progress');
     bar.hidden=!transferring;
     if(s.total>0){bar.max=s.total;bar.value=s.done||0}
     else bar.removeAttribute('value');
     const amount=s.total?(size(s.done)||'0 B')+' of '+size(s.total)+' · '+pct+'%':size(s.done);
     line('#up10-progress',transferring?(s.usingPatch?'Small update':'Full download')+(amount?' · '+amount:''):'');
     const choices=get('fieldset');
     choices.hidden=!choice;choices.disabled=locked;
     for(const [input,bytes] of [[small,s.patchSize],[full,s.fullSize]]){
       input.parentElement.hidden=!bytes;
       input.parentElement.querySelector('b').textContent=size(bytes);
     }
     if(!s.patchSize)full.checked=true;
     if(!s.fullSize)small.checked=true;
     get('details').hidden=!s.notes||!version;
     line('details p',s.notes||'');
     line('#up10-folder',ready?s.folder||'':'');
     line('#up10-info',choice||ready||launching?
       'The update goes into a separate folder. Your original app stays in place and existing shortcuts still open it.'+
       (ready?' Launch Studio opens the new app in another window.':''):'');
     get('#up10-jobs').hidden=!waiting;
     if(!pending.startsWith('auto?'))automatic.checked=s.auto!==false;
     automatic.disabled=locked||s.auto==null;
     line('#up10-checked',s.checked?'Last checked '+new Date(s.checked*1000).toLocaleString():'');
     action('close').textContent=active?'Hide':'Close';
     action('cancel').hidden=!active||launching;
     action('cancel').textContent=cancelling?'Cancelling…':'Cancel';
     action('check').hidden=active||ready;
     action('check').textContent=choice?'Check again':p==='error'?'Retry':'Check now';
     action('check').classList.toggle('primary',!choice);
     action('start').hidden=!choice;
     action('open').hidden=!ready;
     action('launch').hidden=!ready;
     for(const button of panel.querySelectorAll('[data-up]:not([data-up=close])'))button.disabled=locked;
     action('cancel').disabled=locked||cancelling;
     action('launch').disabled=locked||waiting;
   }
   // A button can supersede a slow status read. Ignore late replies from older polls.
   async function send(route){
     if(pending&&pending!=='status')return;
     const id=++serial;
     clearTimeout(timer);pending=route;
     if(route!=='status'){failure='';render()}
     try{
       const next=await request('updates/'+route);
       if(id!==serial)return;
       if(state.latest!==next.latest){small.checked=!!next.patchSize;get('details').open=false}
       state=next;pollFailure='';
       cancelling=busy(state)&&(route==='cancel'||cancelling);
       if(route.startsWith('start?')||route==='check')seen='';
     }catch(e){
       if(id!==serial)return;
       if(route==='status')pollFailure=e.message;
       else failure=e.message;
       if(route==='snooze')api.toast(failure);
     }finally{
       if(id===serial){
         pending='';render();
         if(busy(state))timer=setTimeout(()=>send('status'),pollFailure?2500:750);
       }
     }
   }
   function show(){
     document.body.classList.remove('open');
     document.querySelector('#menu').setAttribute('aria-expanded','false');
     failure='';panel.showModal();panel.scrollTop=0;render();send('status');
   }
   entry.onclick=show;
   notice.querySelector('button').onclick=show;
   later.onclick=()=>{
     if(state.phase!=='available'){seen=state.phase+'v'+state.latest;render()}
     else send('snooze');
   };
   automatic.onchange=()=>send('auto?enabled='+(automatic.checked?1:0));
   get('.sq').onclick=action('close').onclick=()=>panel.close();
   action('start').onclick=()=>send('start?mode='+(full.checked?'full':'auto'));
   action('launch').onclick=()=>jobsActive()?render():send('launch');
   for(const name of ['check','cancel','open'])action(name).onclick=()=>send(name);
   // Activity is shared across editors. Re-enable Launch as soon as pending work finishes.
   if(jobs)new MutationObserver(()=>{if(panel.open&&state.phase==='ready')render()}).observe(jobs,{attributes:true,attributeFilter:['class']});
   render();send('status');
 }
