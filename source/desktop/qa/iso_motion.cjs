'use strict'
// Private, opt-in Windows acceptance test. Set STUDIO_TEST_ISO to a local
// US 1.02 image and run node --expose-gc qa/iso_motion.cjs app.html.
// Uses the real embedded renderer. No game data or settings are written.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const image=process.env.STUDIO_TEST_ISO
if(!image){
  console.log('SKIP real motion bindings (STUDIO_TEST_ISO unset)')
  process.exit(0)
}
function check(ok,reason){if(!ok)throw new Error(reason)}
const sha256=b=>crypto.createHash('sha256').update(b).digest('hex')
const limit=4<<20
// Follow solid.go's in-disc lookup and allow only catalogued lengths and
// SHA-256 values. Never interpret disc strings as paths on the host.
function openTable(fd){
  const stat=fs.fstatSync(fd)
  check(stat.isFile(),'Expected a local image file')
  function read(offset,length){
    check(offset>=0&&length>0&&length<=limit&&offset+length<=stat.size,'Invalid disc extent')
    const buf=Buffer.alloc(length)
    check(fs.readSync(fd,buf,0,length,offset)===length,'Short disc read')
    return buf
  }
  const header=read(0,0x440)
  check(header.subarray(0,8).equals(Buffer.from('GALE01\0\x02'))&&
    header.readUInt32BE(0x1c)===0xc2339f3d,'Expected a US 1.02 disc header')
  const base=header.readUInt32BE(0x424),size=header.readUInt32BE(0x428)
  check(base>=header.length&&size>=12,'Invalid file table bounds')
  const table=read(base,size),count=table.readUInt32BE(8)
  check(table[0]===1&&count>=2&&count*12<size,'Invalid file table')
  const source=fs.readFileSync(path.join(__dirname,'../solid.go'),'utf8')
  const catalog=new Map()
  for(const m of source.matchAll(/"(Pl\w+\.dat)":\s*\{(\d+), "([a-f0-9]{64})"\}/g)){
    catalog.set(m[1],{size:+m[2],hash:m[3]})
  }
  return name=>{
    const spec=catalog.get(name),needle=Buffer.from(name+'\0')
    check(spec,'Unsupported test resource')
    for(let pos=12;pos<count*12;pos+=12){
      if(table[pos]!==0)continue
      const i=count*12+table.readUIntBE(pos+1,3)
      if(!table.subarray(i,i+needle.length).equals(needle))continue
      const offset=table.readUInt32BE(pos+4),length=table.readUInt32BE(pos+8)
      check(offset>=header.length&&length===spec.size,'Unexpected resource size or location')
      const bytes=read(offset,length)
      check(sha256(bytes)===spec.hash,'Unverified game resource')
      return bytes
    }
    throw new Error('Missing game resource')
  }
}
function exercise(module,asset,id,code){
  const wasm=new WebAssembly.Instance(module).exports
  const prefix='Pl'+code
  const files=['PlCo.dat',prefix+'.dat',(id===11?'PlPp':prefix)+'AJ.dat']
  if(id===11)files.push('PlPp.dat')
  files.push(prefix+'Nr.dat')
  for(const [i,name] of files.entries()){
    const bytes=asset(name),ptr=wasm.reserve(bytes.length)
    check(ptr,'Failed to allocate model')
    new Uint8Array(wasm.memory.buffer,ptr,bytes.length).set(bytes)
    if(i<files.length-1)check(wasm.add_reference(),'Invalid model reference')
  }
  check(wasm.attach(id)===1,'Could not attach fighter '+id)
  if(id===3){
    // The unposed tie projects through the face in Wait1 and several
    // units below the pivot in EscapeF, jump squat and landing. Bound the faulty
    // projection only. Hands can legitimately extend below the pivot.
    const zoom=12
    for(const [motion,frame] of [[2,0],[15,4],[36,4],[75,6],[42,16],[42,19]]){
      const ptr=wasm.render(motion,motion,frame,zoom,1,0,0,0xffffff)
      const [left,top,width,height,actual]=new Int32Array(wasm.memory.buffer,wasm.bounds(),5)
      check(ptr&&actual===motion&&width>0&&height>0,'Missing DK accessory pose')
      const extent=motion===2?left+width:top+height
      const limit=motion===2?12:motion===42?3:1.5
      check(extent<=limit*zoom,'DK tie projection exceeds the pose envelope for motion '+motion)
    }
  }
  for(const motion of [10,11,42]){
    const label='fighter '+id+' motion '+motion
    let first
    for(const [frame,sign] of [[1,1],[4,-1],[1,1]]){
      const ptr=wasm.render(motion,motion,frame,5,sign,0,0,0xffffff)
      check(ptr,'Missing raster for '+label)
      const memory=wasm.memory.buffer
      const [left,top,width,height,actual]=new Int32Array(memory,wasm.bounds(),5)
      check(actual===motion,'Unexpected fallback for '+label+' to '+actual)
      check(width>0&&height>0&&width<=1536&&height<=1536,'Invalid bounds for '+label)
      const pixels=new Uint8Array(memory,ptr,width*height*4)
      check(pixels.some(v=>v!==0),'Empty raster for '+label)
      if(frame===1){
        const snap=[left,top,width,height,sha256(pixels)].join('/')
        if(first)check(first===snap,'Inconsistent reverse seek for '+label)
        first=snap
      }
    }
  }
}
function run(){
  check(path.isAbsolute(image)&&!/^[/\\]{2}/.test(image)&&/\.(iso|gcm)$/i.test(image),
    'Expected an absolute local ISO or GCM path')
  const page=fs.readFileSync(process.argv[2]||'app.html','utf8')
  const binary=page.match(/const binary=atob\('([A-Za-z0-9+/=]+)'\)/)
  const roster=page.match(/const codes='(Mr Fx Ca [A-Za-z ]+)'/)
  check(binary&&roster,'Expected the full generated Studio UI')
  const module=new WebAssembly.Module(Buffer.from(binary[1],'base64'))
  const codes=roster[1].split(' ')
  check(codes.length===27&&codes[11]==='Nn','Unexpected roster')
  const fd=fs.openSync(image,'r')
  try{
    const asset=openTable(fd)
    for(const [id,code] of codes.entries()){
      exercise(module,asset,id,code)
      global.gc?.()
    }
  }finally{fs.closeSync(fd)}
  console.log('PASS 27 real rigs, 81 turn, running turn and forward roll bindings with reverse seeks')
}
try{run()}catch(e){
  // Do not leak local image paths or filenames from a filesystem exception.
  console.error('FAIL motion test:',e.code||e.message)
  process.exitCode=1
}
