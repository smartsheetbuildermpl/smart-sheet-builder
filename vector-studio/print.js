// Indexed print separation. The garment is a non-printing substrate, never an ink.
import tracer from 'imagetracerjs'
const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16))
const clamp=n=>Math.max(0,Math.min(1,n))
const length=(r,g,b)=>Math.sqrt(r*r+g*g+b*b)
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=v=>{let n=length(...v)||1;return v.map(x=>x/n)}
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const chroma=v=>{let avg=(v[0]+v[1]+v[2])/3;return v.map(x=>x-avg)}
function inkModel(inks,shirt,cutoff){
 const bg=rgb(shirt)
 const models=inks.map(hex=>{
  let v=sub(rgb(hex),bg),sat=chroma(v),norm=length(...v)
  return {axis:unit(v),hue:unit(sat),sat:length(...sat)/norm,norm}
 })
 // Score color direction separately from brightness, so gray shadows don't
 // introduce blue dots and muted blue stays on the blue plate.
 return function separate(r,g,b){
  r-=bg[0];g-=bg[1];b-=bg[2]
  let norm=length(r,g,b)
  if(norm<=cutoff*1.732)return -1
  const avg=(r+g+b)/3,cr=r-avg,cg=g-avg,cb=b-avg
  const sat=length(cr,cg,cb)/norm
  let best=-Infinity,k=0
  for(let i=0;i<models.length;i++){
   const m=models[i],axis=m.axis,hue=m.hue
   const match=(r*axis[0]+g*axis[1]+b*axis[2])/norm
   const likeness=(cr*hue[0]+cg*hue[1]+cb*hue[2])/norm
   const target=clamp((sat-.055)*5)
   const score=match+.95*likeness-.34*Math.abs(target-Math.min(1,m.sat*4))-.05*Math.abs(Math.log(norm/m.norm))
   if(score>best){best=score;k=i}
  }
  const m=models[k]
  const val=clamp((norm-cutoff*1.732)/Math.max(1,m.norm-cutoff*1.732))
  return k+val*.99999
 }
}
function circle(x,y,r,cos=1,sin=0){
 const a=r*cos,b=r*sin
 const pts=[[x+a,y+b],[x-b,y+a],[x-a,y-b],[x+b,y-a]]
 return pts.map(([x1,y1],i)=>{
  const [x3,y3]=pts[(i+1)%4]
  return {type:'Q',x1,y1,x2:x1+x3-x,y2:y1+y3-y,x3,y3}
 })
}
function square(x,y,r,cos,sin){
 const a=r*cos,b=r*sin,pts=[[x-a+b,y-a-b],[x+a+b,y-a+b],[x+a-b,y+a+b],[x-a-b,y+a-b]]
 return pts.map(([x1,y1],i)=>{const [x2,y2]=pts[(i+1)%4];return {type:'L',x1,y1,x2,y2}})
}
function screen(image,settings,classify,plates){
 const {width:w,height:h,data}=image,{pitch,angle,minimum,detail}=settings
 const rad=angle*Math.PI/180,co=Math.cos(rad),si=Math.sin(rad),boost=detail/100
 const width=Math.ceil((w*Math.abs(co)+h*Math.abs(si))/pitch)+4,height=Math.ceil((h*Math.abs(co)+w*Math.abs(si))/pitch)+4
 const N=width*height,amount=new Float32Array(N*plates.length),peaks=new Float32Array(N*plates.length),pixels=new Uint16Array(N)
 const ox=Math.floor(width/2),oy=Math.floor(height/2)
 // Integrate every input pixel into its screen cell. Peak information keeps
 // narrow lines visible even when they don't pass through the cell center.
 for(let y=0,j=0;y<h;y++)for(let x=0;x<w;x++,j+=4){
  const dx=x+.5-w/2,dy=y+.5-h/2
  const k=(oy+Math.round((dy*co-dx*si)/pitch))*width+ox+Math.round((dx*co+dy*si)/pitch)
  pixels[k]++
  if(data[j+3]===0)continue
  const c=classify(data[j],data[j+1],data[j+2]);if(c<0)continue
  const ink=Math.floor(c),value=(c-ink)*data[j+3]/255,slot=ink*N+k
  amount[slot]+=value;peaks[slot]=Math.max(peaks[slot],value)
 }
 // Count before allocating curve segments. Dense photographs may need
 // a wider screen to stay editable within the browser's memory budget.
 const cap=110000, cells=new Float64Array(Math.min(cap,N)*4)
 let count=0
 for(let k=0;k<N;k++){
  if(!pixels[k])continue
  let win=0,score=0,sum=0
  for(let i=0;i<plates.length;i++){
   const a=amount[i*N+k];sum+=a
   if(a>score){win=i;score=a}
  }
  if(!score)continue
  const u=(k%width-ox)*pitch,v=(Math.floor(k/width)-oy)*pitch
  const x=w/2+co*u-si*v,y=h/2+si*u+co*v
  if(x<0||y<0||x>w||y>h)continue
  let tone=sum/pixels[k],peak=peaks[win*N+k]
  tone=clamp(tone+boost*(Math.max(0,peak-tone)*.34+.14*tone*(1-tone)))
  if(tone<.008)continue
  // Four quadratic arcs have area 10/3 for unit radius. At high coverage
  // switch to a square with the same area instead of overlapping dots.
  const solid=tone>5/6
  const r=solid?pitch*Math.sqrt(tone)*.5:pitch*Math.sqrt(tone*.3)
  if(r*2<minimum)continue
  if(count===cap)return false
  const off=4*count++
  cells[off]=win;cells[off+1]=x;cells[off+2]=y;cells[off+3]=solid?-r:r
 }
 for(let off=0;off<4*count;off+=4){
  const win=cells[off],x=cells[off+1],y=cells[off+2],r=cells[off+3]
  plates[win].rings.push(r<0?square(x,y,-r,co,si):circle(x,y,r,co,si))
 }
 for(const p of plates)p.actualPitch=pitch
 return true
}
// Existing screens are read at the original pixel grid. Never rescreen them,
// and don't use the illustration noise filter on one-pixel marks.
function originalDots(image,settings,classify,plates){
 const {width:w,height:h,data}=image,{threshold,detail,minimum}=settings
 const a=Array.from({length:h+2},()=>new Int16Array(w+2).fill(-1))
 const val=new Float32Array(w*h),ix=new Uint8Array(w*h)
 for(let i=0;i<w*h;i++){
  const j=i*4,c=classify(data[j],data[j+1],data[j+2]);if(c<0)continue
  ix[i]=Math.floor(c);val[i]=(c-ix[i])*data[j+3]/255
 }
 for(let i=0;i<val.length;i++){
  const x=i%w,y=Math.floor(i/w),p=val[i]
  if(!p)continue
  const mean=((x?val[i-1]:p)+(x<w-1?val[i+1]:p)+(y?val[i-w]:p)+(y<h-1?val[i+w]:p))/4
  if(p+(p-mean)*detail*.009>=threshold*.00999)a[y+1][x+1]=ix[i]
 }
 let num=0
 for(let k=0;k<plates.length;k++){
  const edges=tracer.layeringstep({array:a,palette:plates},k)
  // Walk boundary edges directly. Even-odd fill preserves negative spaces
  // without a quadratic search for each tiny hole's parent.
  for(let y=0;y<edges.length;y++)for(let x=0;x<edges[y].length;x++){
   if(edges[y][x]!==4&&edges[y][x]!==11)continue
   let i=x,j=y,dir=1,pts=[],area=0,x0=x-1,x1=x-1,y0=y-1,y1=y-1
   do{
    const next=tracer.pathscan_combined_lookup[edges[j][i]][dir]
    edges[j][i]=next[0]
    if(!pts.length||dir!==next[1])pts.push([i-1,j-1])
    x0=Math.min(x0,i-1);x1=Math.max(x1,i-1);y0=Math.min(y0,j-1);y1=Math.max(y1,j-1)
    dir=next[1];area+=(i-1)*next[3]-(j-1)*next[2];i+=next[2];j+=next[3]
   }while(i!==x||j!==y)
   const size=Math.abs(area)/2,dx=x1-x0,dy=y1-y0
   if(!size||Math.sqrt(size*4/Math.PI)<minimum)continue
   if(++num>140000)throw Error('Too many contours. Increase the minimum dot size or cutoff.')
   if(dx<=9&&dy<=9&&Math.min(dx,dy)>=Math.max(dx,dy)*.72&&size>=dx*dy*.53){
    plates[k].rings.push(circle((x0+x1)/2,(y0+y1)/2,Math.min(dx*.5,dy*.5,Math.sqrt(size*.3))))
   }else{
    // Midpoint interpolation rounds stair steps, retaining narrow strokes.
    plates[k].rings.push(pts.map(([cx,cy],t)=>{
     const p=pts[(t+pts.length-1)%pts.length],q=pts[(t+1)%pts.length]
     const a=Math.min(.5,Math.hypot(p[0]-cx,p[1]-cy)*.5),b=Math.min(.5,Math.hypot(q[0]-cx,q[1]-cy)*.5)
     return {type:'Q',x1:cx+Math.sign(p[0]-cx)*a,y1:cy+Math.sign(p[1]-cy)*a,x2:cx,y2:cy,x3:cx+Math.sign(q[0]-cx)*b,y3:cy+Math.sign(q[1]-cy)*b}
    }).flatMap((s,t,arr)=>{
     const q=arr[(t+1)%arr.length]
     return s.x3===q.x1&&s.y3===q.y1?[s]:[s,{type:'L',x1:s.x3,y1:s.y3,x2:q.x1,y2:q.y1}]
    }))
   }
  }
 }
}
export function printTrace(image,settings){
 const inks=[...new Set(settings.inks.map(v=>v.toUpperCase()))]
 if(inks.includes(settings.shirt.toUpperCase()))throw Error('Choose an ink different from the shirt color.')
 if(inks.length!==settings.inks.length)throw Error('Two inks match. Change a swatch or reduce the ink count.')
 const plates=inks.map(color=>({color,rings:[],plate:true}))
 const classify=inkModel(inks,settings.shirt,settings.cutoff)
 if(settings.method==='keep')originalDots(image,settings,classify,plates)
 else {
  let pitch=settings.pitch
  while(!screen(image,{...settings,pitch},classify,plates)){
   pitch+=.5
   if(pitch>12)throw Error('Too many dots. Use a smaller image.')
  }
 }
 const used=plates.filter(p=>p.rings.length)
 if(!used.length)throw Error('No ink remains. Lower the cutoff or minimum dot size.')
 return used
}
