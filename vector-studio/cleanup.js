// Quantized pixels are relabelled as whole connected regions, before path extraction.
// Transparent pixels are never destinations or sources for a color merge.
export function mergeRegions(rows,w,h,palette,mode,strength,noise,src){
 const stride=w+2,n=(h+2)*stride,empty=palette.length
 const col=new Uint8Array(n).fill(empty),id=new Int32Array(n),queue=new Int32Array(n)
 const size=new Int32Array(n+1),start=new Int32Array(n+1)
 const dirs=[1,-1,stride,-stride]
 for(let y=1;y<=h;y++)col.set(rows[y].subarray(1,w+1),y*stride+1)
 const t=Math.min(1,Math.max(.01,strength/100))
 const minArea=Math.round(Math.max(2,noise*noise*.45,1+125*t*t))
 const maxShade=Math.round(8+124*t),shadeLimit=Math.max(minArea,Math.round(2500*t*t))
 const dist=palette.map(c=>palette.map(p=>Math.hypot(c[0]-p[0],c[1]-p[1],c[2]-p[2])))
 function pass(){
  id.fill(0)
  let num=0,q=0
  for(let i=stride+1;i<n-stride;i++){
   if(col[i]===empty||id[i])continue
   const c=col[i],k=++num
   start[k]=q;id[i]=k;queue[q++]=i
   for(let j=start[k];j<q;j++){
    const p=queue[j]
    for(let d of dirs)if(!id[p+d]&&col[p+d]===c){id[p+d]=k;queue[q++]=p+d}
   }
   size[k]=q-start[k]
  }
  const dest=new Int32Array(num+1),contacts=new Int32Array(num+1),touching=[],diffs=new Float32Array(num+1)
  for(let k=1;k<=num;k++){
   const area=size[k],s=start[k],c=col[queue[s]]
   if(area>shadeLimit)continue
   touching.length=0
   let border=0
   for(let j=s;j<s+area;j++){
    const p=queue[j]
    for(let d of dirs){
     const adj=id[p+d]
     if(adj===k)continue
     border++
     if(!adj||size[adj]<area||(size[adj]===area&&adj>k))continue
     if(!contacts[adj]++)touching.push(adj)
     if(area>minArea){
      const l=((Math.floor(p/stride)-1)*w+(p%stride)-1)*4,r=l+4*(Math.abs(d)>1?Math.sign(d)*w:d)
      diffs[adj]+=Math.abs(src[l]-src[r])+Math.abs(src[l+1]-src[r+1])+Math.abs(src[l+2]-src[r+2])
     }
    }
   }
   let best=-Infinity
   for(let adj of touching){
    const share=contacts[adj]/border,other=col[queue[start[adj]]],delta=dist[c][other]
    const contrast=diffs[adj]/contacts[adj];contacts[adj]=diffs[adj]=0
    const similar=(delta<=maxShade || contrast<10+65*t&&delta<maxShade*1.9) && share>=.14 && (area<minArea*3||size[adj]>=area*1.15)
    if(area>minArea&&!similar)continue
    const scale=Math.min(1,Math.log2(size[adj]/area+1)/8)
    const score=(size[adj]<=minArea?-5:0)+(mode==='largest'?1.5*scale+share-delta/700:
       mode==='closest'?share*.32+scale*.12-delta/135:
       1.45*share+.48*scale-delta/175)
    if(score>best){best=score;dest[k]=adj}
   }
  }
  let changed=0
  for(let k=1;k<=num;k++)if(dest[k]){
   let target=dest[k]
   while(dest[target]){dest[target]=dest[dest[target]];target=dest[target]}
   const fill=col[queue[start[target]]]
   for(let j=start[k],end=j+size[k];j<end;j++)col[queue[j]]=fill
   changed++
  }
  return changed
 }
 for(let p=0;p<3;p++)if(!pass())break
 // Remove single-pixel edge burrs without eroding complete outlines.
 const hist=new Uint8Array(empty+1),out=col.slice()
 for(let y=1;y<=h;y++)for(let x=1;x<=w;x++){
  const p=y*stride+x,c=col[p]
  if(c===empty||col[p-1]===c&&col[p+1]===c&&col[p-stride]===c&&col[p+stride]===c)continue
  hist.fill(0)
  for(let j=p-stride;j<=p+stride;j+=stride){hist[col[j-1]]++;hist[col[j]]++;hist[col[j+1]]++}
  for(let a=0;a<empty;a++)if(a!==c&&hist[a]>= (t>.65?6:7))out[p]=a
 }
 col.set(out);pass()
 for(let y=1;y<=h;y++)rows[y].set(col.subarray(y*stride+1,y*stride+1+w),1)
}

// Fit both sides of a color boundary using the same samples, corner anchors and
// chord-based simplification. Changes of adjacent region stay pinned.
export function smoothPaths(paths,rows,w,h,smooth,strength,logo){
 const radius=Math.max(1,Math.round(1+smooth*.055+strength*.028))
 const eps=.24+smooth*.009+strength*.002
 function fixed(p){
  const {x,y}=p
  if((x===0||x===w)&&(y===0||y===h))return true
  const a=rows[y][x],b=rows[y][x+1],c=rows[y+1][x+1],d=rows[y+1][x]
  return (a!==b)+(b!==c)+(c!==d)+(d!==a)>=3
 }
 function simplify(q){
  const keep=new Uint8Array(q.length),stack=[0,q.length-1];keep[0]=keep[q.length-1]=1
  while(stack.length){
   let end=stack.pop(),begin=stack.pop(),a=q[begin],b=q[end],dx=b.x-a.x,dy=b.y-a.y
   let top=eps*eps,at=-1
   for(let i=begin+1;i<end;i++){
    let p=q[i],t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)))
    let dd=(p.x-a.x-t*dx)**2+(p.y-a.y-t*dy)**2
    if(dd>top){top=dd;at=i}
   }
   if(at>=0){keep[at]=1;stack.push(begin,at,at,end)}
  }
  return q.filter((_,i)=>keep[i])
 }
 function fit(raw,loop){
  const n=raw.length
  if(n<2)return []
  const r=Math.min(radius,Math.floor(n/6))
  const sm=raw.map((v,i)=>{
   if(!loop&&(i===0||i===n-1))return v
   let x=0,y=0,z=0
   for(let j=-r;j<=r;j++){
    const p=raw[loop?(i+j+n)%n:Math.max(0,Math.min(n-1,i+j))],t=r+1-Math.abs(j)
    x+=t*p.x;y+=t*p.y;z+=t
   }
   return {x:x/z,y:y/z}
  })
  let pts
  if(loop){
   let far=1,max=0
   for(let i=1;i<n;i++){let d=(sm[i].x-sm[0].x)**2+(sm[i].y-sm[0].y)**2;if(d>max){far=i;max=d}}
   pts=simplify(sm.slice(0,far+1)).slice(0,-1).concat(simplify([...sm.slice(far),sm[0]]).slice(0,-1))
   if(pts.length<3)pts=sm
  }else pts=simplify(sm)
  const result=[],m=pts.length
  const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
  if(m===2)return [{type:'L',x1:pts[0].x,y1:pts[0].y,x2:pts[1].x,y2:pts[1].y}]
  const controls=pts.map((p,i)=>{
   if(!loop&&(i===0||i===m-1))return p
   const prev=pts[(i+m-1)%m],next=pts[(i+1)%m],u=Math.hypot(prev.x-p.x,prev.y-p.y)||1,v=Math.hypot(next.x-p.x,next.y-p.y)||1
   const d=Math.min(1.1,u*.22,v*.22)
   return {x:p.x+d*((p.x-prev.x)/u+(p.x-next.x)/v),y:p.y+d*((p.y-prev.y)/u+(p.y-next.y)/v)}
  })
  for(let i=loop?0:1;i<(loop?m:m-1);i++){
   const c=controls[i],a=!loop&&i===1?pts[0]:mid(controls[(i+m-1)%m],c),b=!loop&&i===m-2?pts[m-1]:mid(c,controls[(i+1)%m])
   result.push({type:'Q',x1:a.x,y1:a.y,x2:c.x,y2:c.y,x3:b.x,y3:b.y})
  }
  return result
 }
 function ring(points){
  let stops=[],first=0,n=points.length
  for(let i=0;i<n;i++){
   const p=points[i]
   if(fixed(p))stops.push(i)
   else if(logo&&n>=12){
    const a=points[(i+n-3)%n],b=points[(i+3)%n]
    if((a.x===p.x&&b.y===p.y||a.y===p.y&&b.x===p.x)&&Math.hypot(a.x-b.x,a.y-b.y)>4)stops.push(i)
   }
   if(p.y<points[first].y||p.y===points[first].y&&p.x<points[first].x)first=i
  }
  let segments=[]
  const key=p=>p.y*(w+1)+p.x
  for(let j=0;j<(stops.length||1);j++){
   let begin=stops[j]??first,end=stops[(j+1)%stops.length]??first
   let q=begin<end?points.slice(begin,end+1):points.slice(begin).concat(points.slice(0,end+1))
   let reverse=key(q[0])>key(q.at(-1))||key(q[0])===key(q.at(-1))&&key(q[1])>key(q.at(-2))
   if(reverse)q.reverse()
   if(!stops.length)q.pop()
   let sub=fit(q,!stops.length)
   if(reverse)sub=sub.reverse().map(s=>s.type==='L'?{type:'L',x1:s.x2,y1:s.y2,x2:s.x1,y2:s.y1}:{...s,x1:s.x3,y1:s.y3,x3:s.x1,y3:s.y1})
   for(let seg of sub)segments.push(seg)
  }
  return segments
 }
 return paths.map(p=>({isholepath:p.isholepath,holechildren:p.holechildren,segments:ring(p.points)}))
}
