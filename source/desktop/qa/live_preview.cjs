'use strict'
// Exercise the packaged loaders without contacting Dolphin or using a replay.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const html=fs.readFileSync(process.argv[2]||'app.html','utf8')
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0]
const watch=script('desktop-watch'),editor=script('arcade-editor')
assert.ok(watch.includes('await prepareVideo(mask,match,controller.signal,report)'))
assert.ok(editor.includes("prepareVideo($('.gi-message'),game,abort.signal,report,cut)"))
assert.ok(editor.includes('prepareVideo(cover,g,abort.signal,'))
assert.ok(html.includes('Silent preview'))
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function gate(){
  let resolve,reject
  const promise=new Promise((a,b)=>{resolve=a;reject=b})
  return {promise,resolve,reject}
}
function session(){
  const timers=new Map(),urls=new Set(),images=[],signals=[],messages=[]
  const pending=gate(),controller=new AbortController(),game={},cut={}
  const host={classList:new Set(),isConnected:true,hidden:false,prepend(image){this.child=image}}
  host.classList.remove=host.classList.delete
  let seq=0,report,next
  const c={AbortController,
    setTimeout(fn,ms){timers.set(fn,ms);return fn},
    clearTimeout(fn){timers.delete(fn)},
    URL:{createObjectURL(){const id='blob:'+ ++seq;urls.add(id);return id},revokeObjectURL(id){urls.delete(id)}},
    document:{hidden:false,createElement(tag){
      assert.equal(tag,'img')
      const ready=gate(),img={ready,decode:()=>ready.promise,
        removeAttribute(k){delete this[k]},
        replaceWith(image){assert.equal(host.child,this);host.child=image},
        remove(){if(host.child===this)delete host.child}}
      images.push(img)
      return img
    }},
    Desktop:{prepareGame(g,s,update,range){
      assert.equal(g,game);assert.equal(s,controller.signal);assert.equal(range,cut)
      report=update
      return pending.promise
    }}}
  c.window=c
  vm.runInNewContext(watch,c)
  const live={frame(signal){signals.push(signal);next=gate();return next.promise}}
  const task=c.MatchWatch.prepareVideo(host,game,controller.signal,(...args)=>messages.push(args),cut)
  const update=()=>report('Recording',.2,live)
  function poll(){
    assert.equal(timers.size,1)
    const [[fn,delay]]=timers
    assert.ok(delay>=125)
    timers.delete(fn);fn()
  }
  function clean(){
    assert.equal(urls.size,0)
    assert.equal(timers.size,0)
    assert.equal(host.child,undefined)
    assert.equal(host.classList.size,0)
    assert.ok(images.every(img=>!img.src))
    assert.ok(signals.every(s=>s.aborted))
  }
  return {poll,task,update,report,pending,controller,host,images,document:c.document,signals,
    messages,timers,urls,clean,get frame(){return next}}
}
const sample=new Blob(['sample'],{type:'image/jpeg'})
;(async()=>{
  const plain=session()
  plain.report('Opening',.1)
  assert.deepEqual(plain.messages,[['Opening',.1]])
  plain.pending.resolve('video')
  assert.equal(await plain.task,'video')
  plain.clean()

  const p=session()
  p.update();p.update()
  assert.equal(p.signals.length,1)
  p.frame.resolve(sample);await tick()
  p.update()
  assert.equal(p.timers.size,0,'overlapped image decoding')
  assert.equal(p.host.child,undefined,'displayed an undecoded frame')
  p.images[0].ready.resolve();await tick()
  assert.equal(p.urls.size,0)
  assert.equal(p.host.child,p.images[0])
  assert.ok(p.host.classList.has('mw-sampling'))
  p.document.hidden=true;p.poll()
  assert.equal(p.signals.length,1,'fetched a frame in a hidden tab')
  p.document.hidden=false;p.poll()
  p.frame.resolve(null);await tick()
  assert.equal(p.host.child,p.images[0])
  p.poll();p.frame.resolve(sample);await tick()
  assert.equal(p.host.child,p.images[0])
  p.images[1].ready.resolve();await tick()
  assert.equal(p.host.child,p.images[1])
  assert.ok(!p.images[0].src)
  assert.equal(new Set(p.signals).size,1)
  p.report('Loading gameplay into the player…',1)
  p.clean()
  p.pending.resolve('finished video')
  assert.equal(await p.task,'finished video')
  p.clean()

  for(const duringDecode of [false,true]){
    const s=session()
    s.update()
    if(duringDecode){s.frame.resolve(sample);await tick();assert.equal(s.urls.size,1)}
    s.controller.abort()
    s.clean()
    if(duringDecode)s.images[0].ready.resolve()
    else s.frame.resolve(sample)
    await tick()
    s.pending.reject(Error('canceled'))
    await assert.rejects(s.task,/canceled/)
    s.clean()
  }
  const broken=session()
  broken.update();broken.frame.resolve(sample);await tick()
  broken.images[0].ready.reject(Error('unreadable still'));await tick()
  broken.update();broken.clean()
  assert.equal(broken.signals.length,1)
  broken.pending.resolve('valid video')
  assert.equal(await broken.task,'valid video')
  console.log('PASS silent Dolphin loading previews, bounded requests, hidden tab, cancellation, cleanup and fallback')
})().catch(error=>{console.error(error);process.exitCode=1})
