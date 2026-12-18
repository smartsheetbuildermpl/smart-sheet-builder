import {printTrace} from './print.js'
import {mergeRegions,smoothPaths} from "./cleanup.js"
import tracer from 'imagetracerjs'
function dist(a,b){return (a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2}
function near(a,p){let d=Infinity,i=0;for(let j=0;j<p.length;j++){const e=dist(a,p[j]);if(e<d){i=j;d=e}}return i}
function paletteOf(bins,n){
 let list=Array.from(bins.values()).sort((a,b)=>b[3]-a[3])
 if(!list.length)throw Error('No visible artwork. Try keeping the background.')
 let pal=[list[0].slice(0,3)]
 while(pal.length<n){
 let best=0,b=null
 for(let c of list){let d=dist(c,pal[near(c,pal)])*Math.sqrt(c[3]);if(d>best){best=d;b=c}}
 if(!b||best<28)break
 pal.push(b.slice(0,3))
 }
 for(let i=0;i<5;i++){
 const sums=pal.map(()=>[0,0,0,0])
 for(let c of list){let s=sums[near(c,pal)];for(let j=0;j<3;j++)s[j]+=c[j]*c[3];s[3]+=c[3]}
 pal=pal.map((c,k)=>sums[k][3]?c.map((_,j)=>Math.round(sums[k][j]/sums[k][3])):c)
 }
 return pal
}
function isolate(d,w,h){
 const corners=[0,w-1,w*(h-1),w*h-1].map(i=>Array.from(d.slice(i*4,i*4+4))).filter(c=>c[3]>120)
 if(!corners.length)return
 let bg=corners.sort((a,b)=>corners.filter(c=>dist(c,b)<900).length-corners.filter(c=>dist(c,a)<900).length)[0]
 const queue=new Int32Array(w*h);let n=0
 function push(i){let k=i*4;if(d[k+3]&&(d[k]-bg[0])**2+(d[k+1]-bg[1])**2+(d[k+2]-bg[2])**2<1660){d[k+3]=0;queue[n++]=i}}
 for(let x=0;x<w;x++){push(x);push((h-1)*w+x)}
 for(let y=0;y<h;y++){push(y*w);push(y*w+w-1)}
 for(let j=0;j<n;j++){let i=queue[j];if(i%w)push(i-1);if(i%w!==w-1)push(i+1);if(i>=w)push(i-w);if(i<w*(h-1))push(i+w)}
}
export function trace({image,colors,smooth,noise,bg,mode,merge='off',strength=55,print}){
 if(mode==='Print')return printTrace(image,print)
 const {width:w,height:h,data:d}=image
 if(bg)isolate(d,w,h)
 const bins=new Map(),keys=new Int32Array(w*h)
 for(let i=0;i<keys.length;i++){
 let j=i*4;if(d[j+3]<120){keys[i]=-1;continue}
 let a=d[j],b=d[j+1],c=d[j+2],k=(a>>3)*1024+(b>>3)*32+(c>>3)
 let bin=bins.get(k)
 if(!bin){bin=[0,0,0,0];bins.set(k,bin)}
 bin[0]+=a;bin[1]+=b;bin[2]+=c;bin[3]++;keys[i]=k
 }
 for(let bin of bins.values())for(let j=0;j<3;j++)bin[j]=Math.round(bin[j]/bin[3])
 const pal=mode==='Ink' ? [[21,36,47],[255,255,255]] : paletteOf(bins,colors)
 const lookup=new Uint8Array(32768)
 for(let [k,c] of bins)lookup[k]=near(c,pal)
 const arr=Array.from({length:h+2},()=>new Int16Array(w+2).fill(-1))
 for(let y=0,i=0;y<h;y++)for(let x=1;x<=w;x++,i++)arr[y+1][x]=keys[i]<0?pal.length:lookup[keys[i]]
 const clean=merge!=='off'
 if(clean)mergeRegions(arr,w,h,pal,merge,strength,noise,d)
 const result=[]
 for(let i=0;i<pal.length;i++){
 let edge=tracer.layeringstep({array:arr,palette:pal},i)
 let paths=tracer.pathscan(edge,clean?4:4+noise*2)
 let tol=.18+smooth*smooth*.00078
 let curves=clean?smoothPaths(paths,arr,w,h,smooth,strength,mode==='Logo'):tracer.batchtracepaths(tracer.internodes(paths,{rightangleenhance:mode==='Logo'}),tol,tol*1.4)
 let count=0,all='',groups=[]
 for(let a of curves){
 if(a.isholepath||!a.segments.length)continue
 let group=[]
 for(let item of [a,...a.holechildren.map(i=>curves[i])]){
 const ss=item.segments;if(!ss.length)continue
 let s=ss[0],cmd='M'+s.x1+' '+s.y1
 const r=v=>Math.round(v*100)/100
 for(let v of ss){cmd+=v.type==='Q'?'Q'+r(v.x2)+' '+r(v.y2)+' '+v.x3+' '+v.y3:'L'+v.x2+' '+v.y2}
 group.push(ss);all+=cmd+'Z'
 }
 count++;groups.push(group)
 }
 if(count)result.push({color:'#'+pal[i].map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase(),path:all,groups,count})
 }
 if(!result.length)throw Error('No paths found. Reduce noise removal or keep the background.')
 return result
}
if(typeof self!=='undefined')self.onmessage=e=>{try{self.postMessage({layers:trace(e.data)})}catch(err){self.postMessage({error:err.message})}}
