import clip from 'polygon-clipping'
let seq=0
export const uid=()=>++seq
const r=n=>Math.round(n*1000)/1000
export function geometry(obj,group){
 let path='',x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity
 function visit(a,b){x=Math.min(x,a);y=Math.min(y,b);X=Math.max(X,a);Y=Math.max(Y,b)}
 for(let ring of group){
 let v=ring[0];path+='M'+r(v.x1)+' '+r(v.y1)
 for(let s of ring){
 visit(s.x1,s.y1)
 if(s.type==='Q'){
  path+='Q'+r(s.x2)+' '+r(s.y2)+' '+r(s.x3)+' '+r(s.y3)
  for(let key of ['x','y']){
   let t=(s[key+1]-s[key+2])/(s[key+1]-2*s[key+2]+s[key+3])
   if(t>0&&t<1)visit(...curvePoint(s,t))
  }
 }else path+='L'+r(s.x2)+' '+r(s.y2)
 }
 path+='Z'
 }
 return {...obj,path,groups:[group],box:{x,y,w:Math.max(.01,X-x),h:Math.max(.01,Y-y)}}
}
function curvePoint(s,t){
 const a=(1-t)**2,b=2*t*(1-t)
 return [a*s.x1+b*s.x2+t*t*s.x3,a*s.y1+b*s.y2+t*t*s.y3]
}
export function separate(layers){
 return layers.flatMap(l=>l.plate?[geometry({name:l.name||l.color,id:uid(),color:l.color,original:l.color,hidden:false,opacity:1,plate:true},l.rings)]:l.groups.map(group=>geometry({name:l.name,id:uid(),color:l.color,original:l.color,hidden:false,opacity:1},group))
 .sort((a,b)=>b.box.w*b.box.h-a.box.w*a.box.h)
 .map((o,i)=>({...o,name:l.name+' '+String(i+1).padStart(2,'0')})))
}
export function bounds(items){
 let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity
 for(let {box:b} of items){x=Math.min(x,b.x);y=Math.min(y,b.y);X=Math.max(X,b.x+b.w);Y=Math.max(Y,b.y+b.h)}
 return {x,y,w:X-x,h:Y-y,cx:(X+x)/2,cy:(Y+y)/2}
}
export function transform(item,fn){
 return geometry(item,item.groups[0].map(ss=>ss.map(s=>{
 let n={type:s.type}
 for(let i=1;i<=(s.type==='Q'?3:2);i++)[n['x'+i],n['y'+i]]=fn(s['x'+i],s['y'+i])
 return n
 })))
}
export function editNode(o,ring,idx,ctrl,dx,dy){
 let g=o.groups[0].slice(),ss=g[ring].map(s=>({...s})),p=ss[idx],prev=ss[(idx+ss.length-1)%ss.length];g[ring]=ss
 if(ctrl){p.x2+=dx;p.y2+=dy}
 else {
 p.x1+=dx;p.y1+=dy
 let j=prev.type==='L'?2:3;prev['x'+j]+=dx;prev['y'+j]+=dy
 }
 return geometry(o,g)
}
export function lines(points){
 return points.map(([x1,y1],i)=>{let [x2,y2]=points[(i+1)%points.length];return {type:'L',x1,y1,x2,y2}})
}
export function shape(kind,color,x,y,u,v){
 let ring
 if(kind==='rect')ring=lines([[x,y],[u,y],[u,v],[x,v]])
 else {
 const a=(u-x)/2,b=(v-y)/2,step=Math.PI/4
 const pt=(t,k=1)=>[x+a+a*Math.cos(t)*k,y+b+b*Math.sin(t)*k]
 ring=Array.from({length:8},(_,i)=>{let [x1,y1]=pt(i*step),[x2,y2]=pt((i+.5)*step,1/Math.cos(step/2)),[x3,y3]=pt(((i+1)%8)*step);return {type:'Q',x1,y1,x2,y2,x3,y3}})
 }
 return create(kind==='rect'?'Rectangle':'Ellipse',color,ring)
}
export function create(name,color,ring){
 return geometry({name,id:uid(),color,original:color,opacity:1,hidden:false},[ring])
}
export function sliceShape(item,a,b){
 let dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
 if(len<.01)return []
 let span=5*(len+item.box.w+item.box.h+Math.hypot(item.box.x-a.x,item.box.y-a.y))
 dx*=span/len;dy*=span/len
 const polygons=item.groups[0].map(ss=>{
 let points=[]
 for(let s of ss){
 points.push([s.x1,s.y1])
 if(s.type==='Q'){
 let n=Math.min(64,Math.ceil(Math.sqrt(Math.hypot(s.x1-2*s.x2+s.x3,s.y1-2*s.y2+s.y3)*2)))
 for(let j=1;j<n;j++)points.push(curvePoint(s,j/n))
 }
 }
 return [...points,points[0]]
 })
 let pieces=[1,-1].map(sign=>{
 const plane=[[a.x-dx,a.y-dy],[a.x+dx,a.y+dy],[a.x+dx-dy*sign,a.y+dy+dx*sign],[a.x-dx-dy*sign,a.y-dy+dx*sign]]
 return clip.intersection(polygons,[plane])
 })
 if(pieces.some(side=>!side.length))return []
 return pieces.flat().map((poly,i)=>geometry({...item,id:uid(),name:item.name+' • '+(i+1)},poly.map(r=>lines(r.slice(0,-1)))))
}
