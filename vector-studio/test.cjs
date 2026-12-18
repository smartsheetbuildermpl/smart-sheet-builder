const {createCanvas,Path2D,ImageData}=require('@napi-rs/canvas'),ag=require('ag-psd'),assert=require('assert'),fs=require('fs');
global.document={createElement:()=>createCanvas(1,1)};global.Path2D=Path2D;ag.initializeCanvas(createCanvas,(w,h)=>new ImageData(w,h))
const {landscape}=require('./art.js'),{trace}=require('./trace.js'),{psd,rasterize,encodeSVG}=require('./export.js')
let c=landscape(),w=c.width,h=c.height
let opt={colors:6,smooth:30,noise:3,bg:false,mode:'Illustration'}
let layers=trace({...opt,image:c.getContext('2d').getImageData(0,0,w,h)}).map((l,i)=>({...l,hidden:i===3,name:'Layer '+i}))
console.log(layers.map(l=>[l.color,l.count,l.path.length]))
assert.equal(layers.length,6)
let bytes=psd(layers,w,h,list=>rasterize(list,w,h))
let check=ag.readPsd(bytes,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true})
assert.equal(check.children.length,6)
for(let [i,l] of check.children.entries()){
assert.equal(l.name,layers[5-i].name);assert(l.vectorMask.paths.length);assert.equal(l.vectorFill.type,'color');assert.equal(l.hidden,layers[5-i].hidden)
for(let p of l.vectorMask.paths)assert(p.knots.every(k=>k.points.every(Number.isFinite)))
}
console.log('PSD readback',bytes.byteLength)
let svg=encodeSVG(layers,w,h,true);assert(!svg.includes('<image')&&!svg.includes('NaN'));assert.equal(svg.match(/<g /g).length,6)
fs.writeFileSync('/tmp/demo.svg',svg);let png=rasterize(layers,w,h,2).toBuffer('image/png')
assert.equal(png.readUInt32BE(16),2000);console.log('PNG',png.length)
let ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.fillStyle='red';ctx.fillRect(30,50,600,250)
assert.equal(trace({...opt,bg:true,image:ctx.getImageData(0,0,w,h)}).length,1)
console.log('Background removal OK')
const {separate,shape,sliceShape,transform,editNode}=require('./objects.js')
let objs=separate(layers)
const o=objs[1],other=objs[2],ref=other.path
assert.equal(o.color,other.color)
objs[1]={...transform(o,(x,y)=>[x+31,y-7]),color:'#00FF00',opacity:.45}
assert.equal(objs[1].box.x,o.box.x+31);assert.equal(objs[2].path,ref)
objs[2].hidden=true
let out=encodeSVG(objs,w,h,true)
assert.equal(out.match(/<path /g).length,objs.length);assert(out.includes('opacity="0.45"'));assert(out.includes('#00FF00'))
let psdBytes=psd(objs,w,h,list=>rasterize(list,w,h)),result=ag.readPsd(psdBytes,{useImageData:true})
assert.equal(result.children.length,objs.length)
result.children.reverse().forEach((l,i)=>{
 assert.equal(l.name,objs[i].name);assert.equal(l.vectorFill.type,'color');assert.equal(l.hidden,objs[i].hidden);assert(l.vectorMask.paths.length)
 assert(Math.abs(l.opacity-objs[i].opacity)<.005)
 assert(Math.abs(l.vectorMask.paths[0].knots[0].points[2]-objs[i].groups[0][0][0].x1)<.005)
 assert.equal(l.left,Math.floor(objs[i].box.x)-2)
})
assert.equal(result.children[1].vectorFill.color.g,255)
console.log('Full PSD/SVG test passed',objs.length, 'objects',psdBytes.byteLength)
let box=shape('rect','#AA0099',5,5,105,105)
let halves=sliceShape(box,{x:50,y:-15},{x:50,y:136})
assert.equal(halves.length,2);assert.equal(halves[0].box.w+halves[1].box.w,100)
let ellipse=shape('ellipse','#ABAAFF',11,19,72,139)
let changed=editNode(ellipse,0,0,false,23,-7)
assert.equal(changed.groups[0][0].at(-1).x3,ellipse.groups[0][0][0].x1+23)
ctx.clearRect(0,0,w,h);ctx.fillStyle='#FE12AD';ctx.fillRect(20,20,100,100);ctx.fillRect(220,20,100,100);ctx.clearRect(40,40,30,30)
let dual=separate(trace({...opt,image:ctx.getImageData(0,0,w,h)}))
assert.equal(dual.length,2);assert.equal(dual[0].color,dual[1].color);assert.equal(dual[0].groups[0].length,2)
console.log('Two same-color shapes, inner hole, cut and node test passed')
const small=createCanvas(100,100), sc=small.getContext('2d')
sc.fillStyle='#e8650c';sc.fillRect(8,8,84,84)
sc.fillStyle='#311403';sc.fillRect(22,25,56,50)
sc.fillStyle='#ffefdc';sc.fillRect(33,44,34,21)
sc.fillStyle='#f8fcab';sc.fillRect(36,32,3,3);sc.fillRect(61,32,3,3)
for(const merge of ['smart','largest','closest']){
 let cfg={...opt,colors:4,image:sc.getImageData(0,0,100,100)}
 const plain=separate(trace(cfg)),cleaned=separate(trace({...cfg,merge,strength:55}))
 assert(plain.length>cleaned.length);assert.equal(cleaned.length,3)
 const raster=rasterize(cleaned,100,100).getContext('2d').getImageData(0,0,100,100).data
 for(let y=12;y<88;y++)for(let x=12;x<88;x++)assert(raster[4*(y*100+x)+3]>220)
 assert.equal(raster[3],0)
 assert.equal(raster[4*(33*100+37)],raster[4*(35*100+40)])
 for(const item of cleaned)for(const ring of item.groups[0]){
  let end=ring.at(-1),suffix=end.type==='Q'?3:2
  assert.equal(ring[0].x1,end['x'+suffix]);assert.equal(ring[0].y1,end['y'+suffix])
 }
 let isolated=separate(trace({...cfg,merge,strength:55,image:ctx.getImageData(0,0,w,h)}))
 assert.equal(isolated.length,2);assert.equal(isolated[0].groups[0].length,2)
 console.log(merge,'removed specks and preserved transparent holes')
}
const print={method:'keep',pitch:3,angle:22.5,detail:65,threshold:42,minimum:0,cutoff:14,shirt:'#000000',inks:['#FFFFFF','#41608E','#E2333A']}
const fixture=createCanvas(96,96),g=fixture.getContext('2d')
g.fillStyle='black';g.fillRect(0,0,96,96)
for(let y=0;y<9;y++)for(let x=0;x<9;x++){
 g.fillStyle=print.inks[(x+y)%3];g.fillRect(3+10*x,3+10*y,1,1)
}
const indexed=g.getImageData(0,0,96,96)
const single=trace({image:indexed,mode:'Print',print})
assert.deepStrictEqual(single.map(l=>l.rings.length),[27,27,27])
const {solidPrint}=require('./export.js')
const one=separate(single)
let coded=solidPrint(one,96,96,4).getContext('2d').getImageData(0,0,384,384)
let keys=new Set(new Uint32Array(coded.data.buffer))
assert.equal(keys.size,4);assert(keys.has(0))
const vector=encodeSVG(one,96,96,true)
assert.equal(vector.match(/<path /g).length,3);assert(!vector.includes('#000000'));assert(!vector.includes('<image'))
const re=ag.readPsd(psd(one,96,96,a=>rasterize(a,96,96)),{skipLayerImageData:true,skipCompositeImageData:true})
assert.equal(re.children.length,3);assert(re.children.every(l=>l.vectorMask.paths.length===27))
for(let i=0;i<3;i++) {g.fillStyle=print.inks[i];g.fillRect(i*32,0,32,42)}
let screened=trace({image:g.getImageData(0,0,96,96),mode:'Print',print:{...print,method:'screen'}})
assert.deepEqual(screened.map(l=>l.color),print.inks);assert(screened.every(l=>l.rings.length>100))
console.log('Screened and existing dot tests passed. 81 isolated 1 px circles and 3 inks.')
const dense=trace({image:{width:700,height:700,data:new Uint8ClampedArray(700*700*4).fill(255)},mode:'Print',print:{...print,method:'screen',pitch:2}})
assert.equal(dense[0].actualPitch,2.5)
assert(dense[0].rings.length<=110000)
console.log('Dense screen recovered at',dense[0].actualPitch,'px')

const {lettering}=require('./lettering.js')
for (const weight of [400,700,900]){
 const buf=fs.readFileSync('../public/vector-studio/inter-'+weight+'.woff')
 const font=require('opentype.js').parse(Uint8Array.from(buf).buffer)
 const letters=lettering(font,'MPL 08 Ñ',120,'#E2333A',500,150)
 assert(letters.box.w<=471 && letters.box.h<150)
 assert(letters.groups[0].length>=10)
 for(const ring of letters.groups[0]){
  const s=ring.at(-1),k=s.type==='L'?2:3
  assert.equal(s['x'+k],ring[0].x1);assert.equal(s['y'+k],ring[0].y1)
 }
 assert(!encodeSVG([letters],500,150,true).includes('NaN'))
}
console.log('Inter regular, bold and black outlines passed')
const {createTransfer}=require('./transfer.js')
;(async()=>{
 const sheetId=crypto.randomUUID()
 const sheet=new BroadcastChannel('ssb-dtf-studio-'+sheetId)
 let received=0,imports=0
 sheet.onmessage=({data})=>{
  assert.equal(data.type,'artwork');assert.equal(data.dpi,300);assert.equal(data.sourcePpi,150)
  assert.equal(data.fileName,'print.png');assert.equal(data.blob.type,'image/png')
  received++
  sheet.postMessage({type:'received',id:'mismatch',ok:false})
  sheet.postMessage({type:'received',id:data.id,ok:true})
 }
 const mock={crypto,BroadcastChannel,location:{search:''},open(url,target,features){
  assert.equal(features,'noopener')
  const ch=new BroadcastChannel('ssb-vector-'+url.split('#vector=')[1])
  if(url.startsWith('/dtf-studio.html')){
   assert(url.includes('?sheet='+sheetId))
   ch.onmessage=({data})=>{
    assert.equal(data.type,'vector-png');assert.equal(data.name,'print.png')
    imports++;ch.postMessage({type:'imported',ok:true});ch.close()
   }
   ch.postMessage({type:'dtf-ready'})
  }else{ch.postMessage({type:'sheet-ready',sheet:sheetId});ch.close()}
 }}
 const bridge=createTransfer(mock)
 const send=to=>bridge.send(to,()=>new Blob(['test'],{type:'image/png'}),'print.png',150)
 try{
  assert(!bridge.connected())
  const first=send('sheet')
  await assert.rejects(send('sheet'),/in progress/)
  await first;assert(bridge.connected())
  // Node closes BroadcastChannel ports on the next event loop turn.
  await new Promise(resolve=>setImmediate(()=>setImmediate(resolve)))
  await send('sheet');await send('dtf')
  assert.equal(received,2);assert.equal(imports,1)
  console.log('Sheet and DTF channel handshakes passed, including new tab, duplicate and mismatched acknowledgements')
 }finally{sheet.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
