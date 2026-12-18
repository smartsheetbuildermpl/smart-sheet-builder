// Keep the original bitmap, editable paths, and settings in this browser only.
let database
function open() {
  if (!database) database = new Promise((resolve,reject)=>{
    const req=indexedDB.open('mpl-vector-studio',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('projects')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>{database=null;reject(req.error)}
  })
  return database
}
export async function projects(action,key,value){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('projects',['put','delete'].includes(action)?'readwrite':'readonly')
    const store=tx.objectStore('projects')
    const req=action==='put'?store.put(value,key):action==='getAllKeys'?store.getAllKeys():store[action](key)
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
  })
}
export function png(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG rendering failed. Try a smaller size.'))))
}
export async function bitmap(blob){
  const im=await createImageBitmap(blob)
  const c=document.createElement('canvas')
  c.width=im.width;c.height=im.height
  c.getContext('2d').drawImage(im,0,0);im.close()
  return c
}

// Canvas encoders can omit resolution or write a default of 96 DPI.
// Replace any existing pHYs chunk before IDAT without recompressing pixels.
export async function printPng(canvas) {
  const blob = await png(canvas)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const density = new Uint8Array(21)
  const data = new DataView(density.buffer)
  data.setUint32(0,9)
  data.setUint32(4,0x70485973)
  data.setUint32(8,Math.round(300/0.0254))
  data.setUint32(12,Math.round(300/0.0254))
  density[16]=1
  let crc=0xffffffff
  for (const b of density.subarray(4,17)) {
    crc ^= b
    for(let k=0;k<8;k++) crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  data.setUint32(17,crc^0xffffffff)
  const parts=[blob.slice(0,8)]
  for (let at=8;at+12<=bytes.length;) {
    const end=at+view.getUint32(at)+12
    const type=view.getUint32(at+4)
    if (end>bytes.length) break
    if (type===0x49444154) return new Blob([...parts,density,blob.slice(at)],{type:'image/png'})
    if (type!==0x70485973) parts.push(blob.slice(at,end))
    at=end
  }
  throw Error('PNG encoding failed.')
}
