import {writePsd} from 'ag-psd'
export function maskPaths(groups){
 return groups.flatMap(group=>group.map(ss=>{
 const knots=ss.map((s,i)=>{
 const prev=ss[(i+ss.length-1)%ss.length],x=s.x1,y=s.y1
 const handle=q=>q.type==='Q'?[x+(q.x2-x)*2/3,y+(q.y2-y)*2/3]:[x,y]
 return {linked:false,points:[...handle(prev),x,y,...handle(s)]}
 })
 return {open:false,knots,operation:'exclude',fillRule:'even-odd'}
 }))
}
export function psd(layers,width,height,render){
 if(layers.reduce((a,b)=>a+b.path.length,0)>(layers.some(l=>l.plate)?34000000:4500000))throw Error('Too many points for PSD. Increase smoothing or reduce the color count.')
 if(layers.length>8000)throw Error('Use fewer than 8,001 objects or export as SVG.')
 let pixels=0
 const children=layers.slice().reverse().map(l=>{
 const [r,g,b]=l.color.slice(1).match(/../g).map(x=>parseInt(x,16))
 let top=0,left=0,imageData
 if(l.box){
 left=Math.floor(l.box.x)-2;top=Math.floor(l.box.y)-2
 const w=Math.ceil(l.box.w)+5,h=Math.ceil(l.box.h)+5
 pixels+=w*h
 if(pixels>36000000||Math.max(w,h)>12000)throw Error('Reduce artwork size or export as SVG.')
 const c=document.createElement('canvas');c.width=w;c.height=h
 const ctx=c.getContext('2d');ctx.translate(-left,-top);ctx.fillStyle=ctx.strokeStyle=l.color;ctx.lineWidth=.95;ctx.lineJoin='round'
 const path=new Path2D(l.path);ctx.fill(path,'evenodd');if(!l.plate)ctx.stroke(path)
 imageData=ctx.getImageData(0,0,w,h);c.width=1;c.height=1
 }
 return {name:l.name,hidden:l.hidden,top,left,opacity:l.opacity??1,...(imageData?{imageData}:{canvas:render([l])}),vectorFill:{type:'color',color:{r,g,b}},vectorMask:{paths:maskPaths(l.groups)}}
 })
 return writePsd({width,height,canvas:render(layers.filter(l=>!l.hidden)),children})
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function encodeSVG(layers,w,h,exporting=false){
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+(exporting?w:'100%')+'" height="'+(exporting?h:'100%')+'" viewBox="0 0 '+w+' '+h+'">'+layers.map((l,i)=>({l,i})).reverse().map(({l,i})=>{
 let attrs='<g id="layer-'+(i+1)+'" data-idx="'+i+'" opacity="'+(l.opacity??1)+'" fill="'+l.color+'" stroke="'+(l.plate?'none':l.color)+'" stroke-linejoin="round" stroke-width="0.95" fill-rule="evenodd"'+(l.hidden?' display="none"':'')+'><title>'+esc(l.name)+'</title>'
 if(exporting&&l.plate)attrs=attrs.replace('id="layer-'+(i+1)+'"','id="ink-'+l.color.slice(1)+'-'+(i+1)+'"')
 if(!exporting||l.plate)return attrs+'<path d="'+l.path+'"/></g>'
 let pieces=l.path.split('Z'),p=0
 return attrs+l.groups.map(group=>{let d=pieces.slice(p,p+group.length).join('Z')+'Z';p+=group.length;return '<path d="'+d+'"/>'}).join('')+'</g>'
 }).join('')+'</svg>'
}
export function rasterize(list,w,h,scale=1){
 let c=document.createElement('canvas');c.width=Math.round(w*scale);c.height=Math.round(h*scale)
 let ctx=c.getContext('2d');ctx.scale(scale,scale);ctx.lineJoin='round';ctx.lineWidth=.95
 for(let l of list.slice().reverse()){ctx.globalAlpha=l.opacity??1;let path=new Path2D(l.path);ctx.fillStyle=ctx.strokeStyle=l.color;ctx.fill(path,'evenodd');if(!l.plate)ctx.stroke(path)}
 return c
}
// Export screened art as exact ink RGB values plus clear pixels. Canvas
// antialiasing is used for the preview only.
export function solidPrint(list,w,h,scale=4){
 const out=document.createElement('canvas'),tmp=document.createElement('canvas')
 out.width=tmp.width=Math.round(w*scale);out.height=tmp.height=Math.round(h*scale)
 const ctx=out.getContext('2d'),mask=tmp.getContext('2d',{willReadFrequently:true})
 const pixels=ctx.createImageData(out.width,out.height),rgba=pixels.data
 for(const layer of list.slice().reverse()){
  if(layer.hidden||layer.opacity===0)continue
  const [r,g,b]=layer.color.slice(1).match(/../g).map(x=>parseInt(x,16))
  mask.clearRect(0,0,tmp.width,tmp.height);mask.save();mask.scale(scale,scale)
  mask.fill(new Path2D(layer.path),'evenodd');mask.restore()
  const d=mask.getImageData(0,0,tmp.width,tmp.height).data
  for(let p=3;p<d.length;p+=4)if(d[p]>=128){
   rgba[p-3]=r;rgba[p-2]=g;rgba[p-1]=b;rgba[p]=255
  }
 }
 ctx.putImageData(pixels,0,0);tmp.width=1;tmp.height=1
 return out
}
