import {projects,bitmap,png,printPng} from './projects'
import {loadFont,lettering} from './lettering'
import {createTransfer} from './transfer'
import {geometry,uid,separate,bounds,transform,editNode,shape,lines,create,sliceShape} from './objects'
import {createElement,Send,FolderOpen,Type,PaintBucket,SlidersHorizontal,CircleHelp,Blend,Link2,Unlink2,ChevronLeft,ChevronRight,MousePointer2,Spline,Hand,Scissors,RectangleHorizontal,Circle,Copy,Trash2,RotateCw,FlipHorizontal,FlipVertical,BringToFront,SendToBack,ZoomIn,PenTool,Grid2X2,Shirt,Undo2,Redo2,Download,ChevronDown,Upload,RotateCcw,Shapes,ScanLine,Columns2,Grid3X3,Maximize,Minimize,ChevronsLeftRight,Plus,Minus,Scan,CircleCheck,Layers,Eye,EyeOff,Pipette,X} from 'lucide'
import {landscape} from './art'
import {solidPrint,psd,rasterize,encodeSVG} from './export'
const icons={Send,FolderOpen,Type,PaintBucket,SlidersHorizontal,CircleHelp,Blend,Link2,Unlink2,ChevronLeft,ChevronRight,MousePointer2,Spline,Hand,Scissors,RectangleHorizontal,Circle,Copy,Trash2,RotateCw,FlipHorizontal,FlipVertical,BringToFront,SendToBack,ZoomIn,PenTool,Grid2X2,Shirt,Undo2,Redo2,Download,ChevronDown,Upload,RotateCcw,Shapes,ScanLine,Columns2,Grid3X3,Maximize,Minimize,ChevronsLeftRight,Plus,Minus,Scan,CircleCheck,Layers,Eye,EyeOff,Pipette,X}
const $=id=>document.getElementById(id),on=(id,fn)=>$(id).onclick=fn,icon=name=>'<i data-i="'+name+'"></i>',paint=()=>document.querySelectorAll('i[data-i]').forEach(el=>{const svg=createElement(icons[el.dataset.i]);svg.setAttribute('aria-hidden','true');el.replaceWith(svg)}),esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let source,w=1000,h=1000,layers=[],job,zoom=1,x=0,y=0,split=50,view='vector',selection=new Set(),past=[],future=[],timer,dirty=false,loading=false
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3500)}
let lastConfig=null
const presets={Print:[3,0,0],Smooth:[10,30,3],Illustration:[6,30,3],Logo:[4,22,2],Ink:[2,35,4],Detailed:[12,14,1]}
const ranges=['colors','smooth','noise','strength']
const printSliders={pitch:' px',angle:'°',threshold:'%',detail:'%',cutoff:'',minimum:' px'}
const initialInks=['#FFFFFF','#41608E','#E2333A','#FDB12D','#25AC8D','#994DBE']
let inkCount=3,hiRes=null
for(let [i,col] of initialInks.entries()){
 const input=document.createElement('input');input.type='color';input.value=col
 input.setAttribute('aria-label','Print color '+(i+1));input.oninput=pending
 $('inkWells').append(input)
}
function inputPlate(){
 let p={shirt:$('shirt').value,method:$('method').value,inks:[...$('inkWells').children].slice(0,inkCount).map(el=>el.value)}
 for(let key in printSliders)p[key]=+$(key).value
 return p
}
function setPlate(p){
 if(!p)return
 inkCount=p.inks.length;for(let [i,v] of p.inks.entries())$('inkWells').children[i].value=v
 for(let k of ['method','shirt',...Object.keys(printSliders)])$(k).value=p[k]
}
function resetPrint(){
 setPlate({method:'screen',inks:initialInks.slice(0,3),shirt:'#000000',pitch:3,angle:22.5,detail:65,minimum:.8,cutoff:14,threshold:42});$('showShirt').checked=true
}
function syncPrint(){
 let print=$('mode').value==='Print',keep=$('method').value==='keep'
 $('printFields').hidden=!print;$('standardFields').hidden=print
 $('quickScreen').hidden=keep
 $('finePrint').classList.toggle('active',+$('pitch').value===2&&+$('minimum').value===.6&&+$('detail').value===80&&+$('cutoff').value===9)
 $('boldPrint').classList.toggle('active',+$('pitch').value===5&&+$('minimum').value===1.2&&+$('detail').value===60&&+$('cutoff').value===15)
 $('inkCount').value=inkCount
 $('fewer').disabled=inkCount===1;$('more').disabled=inkCount===6
 for(let [i,input] of [...$('inkWells').children].entries()){input.hidden=i>=inkCount;input.title='Ink '+(i+1)+' · '+input.value.toUpperCase()}
 for(let [id,suffix] of Object.entries(printSliders)){
 const el=$(id);$('n'+id).value=el.value+suffix
 el.style.setProperty('--v',(el.value-el.min)*100/(el.max-el.min)+'%')
 }
 $('field-angle').hidden=$('field-pitch').hidden=keep;$('field-threshold').hidden=!keep
 $('printHint').textContent=keep?'Keep existing dots. Use 0 px minimum to retain single-pixel marks.':'Smaller spacing preserves finer detail. Increase it for bolder dots.'
 previewShirt()
}
function previewShirt(){
 const show=$('mode').value==='Print'&&$('showShirt').checked
 if($('mode').value!=='Print'&&$('board').classList.contains('garment')){$('board').classList.add('check');$('grid').classList.add('active');$('grid').setAttribute('aria-pressed','true')}
 $('board').classList.toggle('garment',show)
 $('board').style.setProperty('--fabric',$('shirt').value)
 if($('mode').value==='Print'){$('board').classList.toggle('check',!show);$('grid').classList.toggle('active',!show);$('grid').setAttribute('aria-pressed',!show)}
}
function plateSummary(){
 const p=lastConfig?.print
 $('printSummary').hidden=!p;$('objects').textContent=p?'Ink layers':'Objects'
 $('exportInfo').textContent=p?'Shirt preview excluded. SVG and PSD keep separate inks. PNG uses solid ink pixels and transparent gaps.':'Hidden layers stay hidden in SVG and PSD. PNG includes only visible layers.'
 $('pngsize').textContent=p?w*4+' × '+h*4+' px · 4× solid dots':w*2+' × '+h*2+' px · 2× trace size'
 if(!p)return
 const inches=Math.min(100,Math.max(.1,+$('printInches').value||12)),mm=inches*25.4/p.inputWidth
 $('printMetrics').textContent=(p.method==='screen'?'Approx. '+(p.inputWidth/inches/p.pitch).toFixed(1)+' LPI · ':'')+(p.minimum?'Min. filter '+(p.minimum*mm).toFixed(2)+' mm':'No dot size filter')+' at this width'
 $('plateInfo').textContent=(p.adjustedFrom?'Spacing adjusted from '+p.adjustedFrom+' to '+p.pitch+' px for this dense image. ':'')+p.inputWidth+' × '+p.inputHeight+' px source grid. Check the smallest dots with a test print. Alt-click to separate a dot.'
}
$('printInches').oninput=plateSummary
$('method').onchange=()=>{$('minimum').value=$('method').value==='keep'?0:.8;pending()}
for(const id of ['shirt',...Object.keys(printSliders)])$(id).oninput=pending
$('shirt').onchange=()=>{
 let old=$('inkWells').children[0],light=rgb($('shirt').value).reduce((a,b)=>a+b,0)>490
 if(old.value==='#ffffff'&&light)old.value='#000000'
 else if(old.value==='#000000'&&!light)old.value='#ffffff'
 pending()
}
$('showShirt').onchange=previewShirt
for(const [btn,settings] of [['finePrint',[2,.6,80,9]],['boldPrint',[5,1.2,60,15]]])on(btn,()=>{
 ;['pitch','minimum','detail','cutoff'].forEach((k,i)=>$(k).value=settings[i]);pending()
})
on('fewer',()=>{inkCount=Math.max(1,inkCount-1);pending()})
on('more',()=>{inkCount=Math.min(6,inkCount+1);pending()})
function config(){return {print:$('mode').value==='Print'?inputPlate():null,colors:+$('colors').value,smooth:+$('smooth').value,noise:+$('noise').value,bg:$('bg').checked,mode:$('mode').value,merge:$('clean').checked?$('merge').value:'off',strength:+$('strength').value}}
function restoreConfig(values){
 if(!values)return
 for(let key of ranges)$(key).value=values[key]
 $('mode').value=values.mode;$('clean').checked=values.merge!=='off';$('merge').value=values.merge==='off'?'smart':values.merge;$('bg').checked=values.bg
 setPlate(values.print);dirty=false;sync()
}
function sync(){syncPrint();ranges.forEach((id,i)=>{let el=$(id);$('n'+id).value=el.value+['','%',' px','%'][i];el.style.setProperty('--v',(el.value-el.min)*100/(el.max-el.min)+'%')});$('colors').disabled=$('mode').value==='Ink'
 $('mergeOptions').hidden=!$('clean').checked
 $('mergeHint').textContent={smart:'Balances shade, size and shared edges.',closest:'Favors the most similar nearby color.',largest:'Favors the largest touching area.'}[$('merge').value]
}
function pending(){sync();dirty=true;$('state').textContent='Trace to apply changes';$('apply').disabled=false}
function preset(mode){
 if(mode!=='Print'&&$('board').classList.contains('garment')){
 $('board').classList.add('check');$('grid').classList.add('active');$('grid').setAttribute('aria-pressed','true')
 }
 $('mode').value=mode;ranges.forEach((id,i)=>$(id).value=presets[mode][i]??55);$('clean').checked=mode==='Smooth';$('merge').value='smart';pending()}
$('mode').onchange=()=>preset($('mode').value)
for(let id of [...ranges,'bg','clean','merge'])$(id).oninput=pending
on('reset',()=>{$('bg').checked=false;if($('mode').value==='Print'){resetPrint();preset('Print')}else preset('Illustration');run()})
function setSource(c,name,size,large=null,restored=null){
 fileRequest++;job?.terminate();loading=false;$('busy').hidden=true;$('apply').disabled=false
 vertices=[];drag=null;page=0;byColor=false
 $('projectName').value=name.replace(/\.[^.]+$/,'').slice(0,90)

 hiRes=large
 source=c;lastConfig=null;w=c.width;h=c.height;past=[];future=[];historyButtons()
 $('thumbnail').src=$('before').src=c.toDataURL()
 $('filename').textContent=name;$('filename').title=name;$('dimensions').textContent=size+' px'
 $('pngsize').textContent=w*2+' × '+h*2+' px · 2× trace size'
 selection.clear();layers=[];overlay();$('layers').replaceChildren();$('after').replaceChildren();$('number').textContent=0;$('stats').textContent=''
 if(restored){
  layers=restored.layers.map(o=>({...o,id:uid()}))
  lastConfig=restored.config
  $('printInches').value=restored.inches
  $('showShirt').checked=restored.preview
  restoreConfig(lastConfig);setTool('move',false);setView('vector');fit();draw()
  return
 }
 $('bg').checked=false;preset($('mode').value==='Print'?'Print':'Illustration');fit();setView('original');run()
}
function loadSample(){let c=landscape();c.dataset.demo='yes';setSource(c,'Alpine Sunset.png','1000 × 1000')}
on('sample',loadSample);on('upload',()=>$('picker').click())
let fileRequest=0
async function file(f){
 if(!f||document.querySelector('dialog[open]'))return
 const request=++fileRequest
 if(!/^image\/(png|jpeg|webp)$/.test(f.type))return toast('Please select a JPG, PNG or WebP image.')
 try{
 const im=await createImageBitmap(f),c=document.createElement('canvas'),s=Math.min(1,1200/Math.max(im.width,im.height))
 if(request!==fileRequest||document.querySelector('dialog[open]')){im.close();return}
 c.width=Math.max(1,Math.round(im.width*s));c.height=Math.max(1,Math.round(im.height*s));let ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(im,0,0,c.width,c.height)
 let large=null
 if(s<1){
 large=document.createElement('canvas');let z=Math.min(1,2400/Math.max(im.width,im.height))
 large.width=Math.max(1,Math.round(im.width*z));large.height=Math.max(1,Math.round(im.height*z))
 large.getContext('2d').drawImage(im,0,0,large.width,large.height)
 }
 setSource(c,f.name,im.width+' × '+im.height,large);im.close()
 if(s<1)toast('Existing dots mode reads up to 2,400 px. Other modes use up to 1,200 px.')
 }catch{toast('Unable to open this image. Try another file.')}
}
$('picker').onchange=e=>{file(e.target.files[0]);e.target.value=''}
window.ondragover=e=>{e.preventDefault();$('drop').hidden=false};window.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true}
window.ondrop=e=>{e.preventDefault();$('drop').hidden=true;file(e.dataTransfer.files[0])}
window.onpaste=e=>{if(e.clipboardData.files.length)file(e.clipboardData.files[0])}
const rgb=c=>c.slice(1).match(/../g).map(v=>parseInt(v,16))
function colorName(hex){
 let [r,g,b]=rgb(hex),hi=Math.max(r,g,b),lo=Math.min(r,g,b)
 if(hi-lo<18)return hi<60?'Black':lo>230?'White':hi>175?'Silver':'Gray'
 if(lo>180&&hi===r)return 'Cream'
 if(hi<90)return b>r?'Midnight blue':'Deep brown'
 if(hi===r)return g>175?'Golden yellow':b>g?'Rose':g<65?'Crimson':'Vermilion'
 if(hi===g)return b>r&&g-b<50?'Seafoam':'Green'
 return g>b*.68?'Deep teal':r>g?'Violet':'Blue'
}
function run(){
 if(job)job.terminate()
 const requested=config(),previousView=view,first=lastConfig===null
 const src=requested.print?.method==='keep'&&hiRes?hiRes:source
 if(requested.print){requested.print.inputWidth=src.width;requested.print.inputHeight=src.height}
 let data={image:src.getContext('2d').getImageData(0,0,src.width,src.height),...requested}
 loading=true;dirty=false;$('busy').hidden=false;$('state').textContent='Tracing…';$('export').disabled=$('apply').disabled=true
 function done(error){job.terminate();loading=false;$('busy').hidden=true;$('apply').disabled=false;$('export').disabled=!layers.length
 if(error){toast(error);$('state').textContent='Trace failed';dirty=true;return}
 $('state').textContent=dirty?'Trace to apply changes':'Trace complete';setView(previousView==='split'?'split':'vector');draw();if(first)fit()
 }
 job=new Worker('/vector-studio/trace.js')
 job.onerror=()=>done('Trace failed. Try a smaller image.')
 job.onmessage=({data})=>{
 if(data.error)return done(data.error)
 let seen={}
 if(layers.length)save();else{past=[];future=[]}
 if(src!==source)for(let layer of data.layers)for(let ring of layer.rings)for(let seg of ring){
 for(let j=1;j<=(seg.type==='Q'?3:2);j++){seg['x'+j]*=w/src.width;seg['y'+j]*=h/src.height}
 }
 const spacing=data.layers[0]?.actualPitch
 if(spacing&&spacing!==requested.print?.pitch){
  requested.print.adjustedFrom=requested.print.pitch
  requested.print.pitch=spacing
  if(!dirty){$('pitch').value=spacing;syncPrint()}
  toast('Dense image. Dot spacing increased to '+spacing+' px to keep the trace editable.')
 }
 lastConfig=requested
 layers=separate(data.layers.map(l=>{let title=l.plate?'Ink '+(data.layers.indexOf(l)+1)+' · '+colorName(l.color):colorName(l.color);seen[title]=(seen[title]||0)+1;return {...l,hidden:false,original:l.color,name:title+(seen[title]>1?' '+seen[title]:'')}}))
 layers.forEach(o=>o.traced=!o.plate);selection.clear();page=0;byColor=false
 if(!requested.print&&source.dataset?.demo && data.layers.length===6 && layers[1]?.box.y<220){
 for(let [i,o] of layers.entries())if(i>0&&o.color===layers[0].color&&o.box.w<140&&o.box.y<350)o.name='Bird '+i
 selection.add(layers[1].id)
 }
 setTool('move',false);done()
 }
 job.postMessage(data,[data.image.data.buffer])
}
on('apply',run)
function setView(v){
 view=v;overlay();for(let b of $('views').children){b.classList.toggle('active',b.dataset.view===v);b.setAttribute('aria-pressed',b.dataset.view===v)}
 $('before').hidden=v==='vector';$('after').hidden=v==='original';$('divider').hidden=v!=='split'
 $('divider').style.left=split+'%';$('divider').setAttribute('aria-valuenow',Math.round(split))
 $('before').style.clipPath=v==='split'?'inset(0 '+(100-split)+'% 0 0)':''
 $('after').style.clipPath=v==='split'?'inset(0 0 0 '+split+'%)':''
}
on('views',e=>{let v=e.target.closest('button')?.dataset.view;if(v&&layers.length)setView(v)})
function place(){
 let ww=$('space').clientWidth,hh=$('space').clientHeight
 let small=matchMedia('(max-width:850px),(max-height:555px)').matches;let a=Math.min((ww-(small?30:105))/w,(hh-(small?122:103))/h)*zoom
 x=Math.min(w*a*.5,Math.max(-w*a*.5,x));y=Math.min(h*a*.5,Math.max(-h*a*.5,y))
 Object.assign($('board').style,{width:w*a+'px',height:h*a+'px',marginLeft:x+'px',marginTop:y+'px',cursor:cursor()})
 $('percent').textContent=Math.round(zoom*100)+'%';overlay()
}
function fit(){zoom=1;x=y=0;place()}
function magnify(s){let next=Math.min(10,Math.max(.25,zoom*s));x*=next/zoom;y*=next/zoom;zoom=next;place()}
new ResizeObserver(place).observe($('space'))
on('in',()=>magnify(1.25));on('out',()=>magnify(.8));on('fit',fit);on('percent',fit)
on('grid',()=>{if($('mode').value==='Print'){$('showShirt').checked=!$('showShirt').checked;previewShirt();return}$('grid').setAttribute('aria-pressed',$('grid').classList.toggle('active',$('board').classList.toggle('check')))})
on('expand',()=>{let f=document.body.classList.toggle('focus');$('expand').innerHTML=icon(f?'Minimize':'Maximize');paint();fit()})
$('space').onwheel=e=>{if(innerWidth>850||e.ctrlKey){e.preventDefault();magnify(e.deltaY<0?1.12:1/1.12)}}
let byColor=false,page=0,tool='move',ratio=true,ink='#007E80',vertices=[],drag=null,spaceKey=false
const pageSize=48,selected=()=>layers.filter(o=>selection.has(o.id)),round=v=>Math.round(v*10)/10
const svg=flag=>encodeSVG(layers,w,h,flag),render=(list,scale=1)=>rasterize(list,w,h,scale)
const snapshot=()=>({layers:layers.map(o=>({...o})),selection:new Set(selection),lastConfig})
function save(){past.push(snapshot());if(past.length>40)past.shift();future=[];historyButtons()}
function historyButtons(){$('undo').disabled=!past.length;$('redo').disabled=!future.length}
function rewind(a,b){if(!a.length||loading||drag)return;b.push(snapshot());({layers,selection,lastConfig}=a.pop());restoreConfig(lastConfig);vertices=[];setView(view==='split'?'split':'vector');draw(true)}
on('undo',()=>rewind(past,future));on('redo',()=>rewind(future,past))
function updateStatus(){
 const visible=layers.filter(o=>!o.hidden)
 $('stats').textContent=new Set(visible.map(o=>o.color)).size+' colors · '+visible.length.toLocaleString()+' objects'
 if(lastConfig?.print)$('stats').textContent=new Set(visible.map(o=>o.color)).size+' inks · '+visible.reduce((n,o)=>n+o.groups[0].length,0).toLocaleString()+(lastConfig.print.method==='keep'?' contours':' dots')
 plateSummary()
 $('state').textContent=dirty?'Settings pending':selection.size?selection.size+' selected':'Trace complete'
 $('export').disabled=!visible.length
}
function draw(reveal=false){
 previewShirt()
 historyButtons();$('after').innerHTML=svg(false);updateStatus();list(reveal);properties();overlay();paint()
}
function choose(items,add=false,reveal=true){
 if(!add)selection.clear()
 const remove=add&&items.every(o=>selection.has(o.id))
 items.forEach(o=>remove?selection.delete(o.id):selection.add(o.id))
 if(selection.size&&view==='original')setView('vector')
 properties();overlay();updateStatus();list(reveal);paint()
}
function list(reveal){
 const groups=new Map()
 for(let o of layers){const key=byColor?o.color:o.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(o)}
 const rows=[...groups.values()]
 if(reveal){let idx=rows.findIndex(items=>items.some(o=>selection.has(o.id)));if(idx>=0)page=Math.floor(idx/pageSize)}
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/pageSize)-1))
 $('number').textContent=rows.length.toLocaleString()
 $('palette').classList.toggle('active',byColor);$('objects').classList.toggle('active',!byColor)
 $('paging').hidden=rows.length<=pageSize;$('prev').disabled=page===0;$('next').disabled=(page+1)*pageSize>=rows.length
 $('page').textContent=(page*pageSize+1)+'–'+Math.min(pageSize*(page+1),rows.length)+' of '+rows.length
 const any=layers.some(l=>!l.hidden)
 $('all').innerHTML=icon(any?'Eye':'EyeOff');$('all').title=any?'Hide all layers':'Show all layers'
 const pane=$('layers'),scroll=pane.scrollTop;pane.replaceChildren()
 let focus
 for(let items of rows.slice(page*pageSize,(page+1)*pageSize)){
 const o=items[0],name=byColor?colorName(o.color):o.name,off=items.every(i=>i.hidden)
 const row=document.createElement('div'),sel=items.some(i=>selection.has(i.id));row.className='layer'+(off?' off':'')+(sel?' selected':'')
 if(sel&&!focus)focus=row
 const b=bounds(items),pad=Math.max(b.w,b.h)*.04
 row.innerHTML='<svg class="thumb" viewBox="'+[b.x-pad,b.y-pad,b.w+pad*2,b.h+pad*2].join(' ')+'"><path fill-rule="evenodd" fill="'+o.color+'" d="'+items.map(o=>o.path).join('')+'"/></svg><div class="info"><strong>'+esc(name)+'</strong><small>'+(byColor?items.length+' objects':o.color)+'</small></div><span class="color" style="background:'+o.color+'"><input type="color" value="'+o.color+'" aria-label="Edit '+esc(name)+'"></span><button class="icon" title="'+(off?'Show':'Hide')+' '+esc(name)+'">'+icon(off?'EyeOff':'Eye')+'</button>'
 const label=row.querySelector('strong'),col=row.querySelector('input')
 row.onclick=e=>{
 if(e.target.closest('button,input,.color'))return
 if(e.detail===2&&!byColor){rename(label,o);return}
 if(e.detail>1)return
 if(!e.shiftKey)selection.clear()
 if(e.shiftKey&&items.every(o=>selection.has(o.id)))items.forEach(o=>selection.delete(o.id))
 else items.forEach(o=>selection.add(o.id))
 if(view==='original')setView('vector')
 for(let r of pane.children)r.classList.toggle('selected',r._items.some(o=>selection.has(o.id)))
 properties();overlay();updateStatus()
 }
 row._items=items;label.title=byColor?o.color:'Double-click to rename'
 bindColor(col,()=>items,val=>{row.querySelector('.color').style.background=val;row.querySelector('path').setAttribute('fill',val);if(!byColor)row.querySelector('small').textContent=val;properties()})
 row.querySelector('button').onclick=()=>{save();items.forEach(i=>i.hidden=!off);if(view==='original')setView('vector');draw()}
 pane.append(row)
 }
 pane.scrollTop=scroll
 if(reveal&&focus){
 const d=focus.getBoundingClientRect(),r=pane.getBoundingClientRect()
 if(d.top<r.top||d.bottom>r.bottom)pane.scrollTop+=d.top-r.top-50
 }
}
function rename(label,o){
 const edit=document.createElement('input');edit.value=o.name;edit.style.width='100%';edit.maxLength=40;label.replaceWith(edit);edit.focus();edit.select()
 edit.onkeydown=e=>{if(e.key==='Enter')edit.blur();if(e.key==='Escape'){edit.value=o.name;edit.blur()}}
 edit.onblur=()=>{if(edit.value.trim()&&edit.value.trim()!==o.name){save();o.name=edit.value.trim()}draw()}
}
on('objects',()=>{byColor=false;page=0;list(true);paint()})
on('palette',()=>{byColor=true;page=0;list(true);paint()})
for(const [id,n] of [['next',1],['prev',-1]])on(id,()=>{page+=n;list(false);$('layers').scrollTop=0;paint()})
on('all',()=>{if(!layers.length)return;save();let hide=layers.some(l=>!l.hidden);layers.forEach(l=>l.hidden=hide);setView('vector');draw()})
on('restore',()=>{save();layers.forEach(o=>o.color=o.original);draw()})
function bindColor(input,targets,cb){
 let started=false
 input.oninput=()=>{
 const items=targets();if(!started&&items.length){save();started=true}
 const val=ink=input.value.toUpperCase()
 for(let o of items)o.color=val
 if(view==='original')setView('vector')
 $('after').innerHTML=svg(false);cb(val)
 }
 input.onchange=()=>{started=false;draw()}
}
bindColor($('fill'),selected,v=>{$('hex').value=v;$('chip').style.background=v})
function properties(){
 const items=selected(),o=items[0],b=items.length?bounds(items):null
 $('gap').hidden=!(items.length===1&&o.gap)
 $('choice').textContent=items.length>1?items.length+' objects':o?.name||'Select an object'
 $('align').disabled=$('deselect').disabled=!o
 $('chip').style.background=$('hex').value=$('fill').value=o?.color||ink
 $('opacity').value=Math.round((o?.opacity??1)*100);$('opacity').disabled=!o
 for(let k of 'xywh'){$('p'+k).disabled=!b;$('p'+k).value=b?round(b[k]):''}
 for(let button of $('quick').children)button.disabled=!o
}
on('deselect',()=>choose([]))
function modify(fn,reveal=false){
 if(!selection.size)return
 save();setView('vector');layers=layers.map(o=>selection.has(o.id)?fn(o):o);draw(reveal)
}
function move(fn){
 if(!selection.size)return
 save();setView('vector')
 const picked=selected()
 if(picked.every(o=>!o.ordered))layers=[...picked,...layers.filter(o=>!selection.has(o.id))]
 layers=layers.map(o=>selection.has(o.id)?transform(remember(o),fn):o);draw(true)
}
function aboutCenter(fn){
 let b=bounds(selected())
 move((x,y)=>{let [a,c]=fn(x-b.cx,y-b.cy);return [a+b.cx,c+b.cy]})
}
$('hex').onchange=e=>{
 const value='#'+e.target.value.replace(/^#/,'').toUpperCase()
 if(!/^#[0-9A-F]{6}$/.test(value)){properties();return toast('Enter a six-digit hex color.')}
 ink=value;modify(o=>({...o,color:value}));properties()
}
$('opacity').onchange=e=>modify(o=>({...o,opacity:Math.min(1,Math.max(0,+e.target.value/100))}))
on('ratio',()=>{ratio=!ratio;$('ratio').innerHTML=icon(ratio?'Link2':'Unlink2');$('ratio').setAttribute('aria-pressed',ratio);paint()})
for(let k of 'xywh')$('p'+k).onchange=e=>{
 let b=bounds(selected()),v=+e.target.value
 if(!e.target.value||Math.abs(v)>12000||('wh'.includes(k)&&v<=0))return properties()
 if(k==='x'||k==='y')return move((x,y)=>[x+(k==='x'?v-b.x:0),y+(k==='y'?v-b.y:0)])
 let sx=k==='w'?v/b.w:ratio?v/b.h:1,sy=k==='h'?v/b.h:ratio?v/b.w:1
 if(b.w*sx>12000||b.h*sy>12000)return properties()
 move((x,y)=>[b.x+(x-b.x)*sx,b.y+(y-b.y)*sy])
}
function remember(o){
 if(!o.traced||o.gap)return o
 return {...o,gap:{box:o.box,groups:o.groups,path:o.path}}
}
on('gap',()=>{
 const object=selected()[0],old=object?.gap
 if(!old)return
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d'),path=new Path2D(old.path)
 ctx.lineWidth=Math.max(4,Math.min(w,h)*.012);ctx.stroke(path);ctx.globalCompositeOperation='destination-out';ctx.fill(path,'evenodd')
 const ring=ctx.getImageData(0,0,w,h).data,pixels=source.getContext('2d').getImageData(0,0,w,h).data
 let counts=new Map(),max=0,col=null
 for(let i=0;i<ring.length;i+=4){
 if(ring[i+3]<140||pixels[i+3]<180)continue
 const val=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2]
 const count=(counts.get(val)||0)+1;counts.set(val,count)
 if(count>max){max=count;col=val}
 }
 if(col===null)return toast('No opaque background found next to this shape.')
 const hex='#'+col.toString(16).padStart(6,'0').toUpperCase()
 const patch={...old,name:'Gap fill',hidden:false,color:hex,original:hex,id:uid(),opacity:1}
 save();layers.push(patch);object.gap=null;object.traced=false;selection=new Set([patch.id]);byColor=false
 setTool('move');setView('vector');draw(true);toast('Added an editable patch. Change its fill to match.')
})
function duplicate(){
 if(!selection.size)return
 const offset=Math.min(w,h)*.025
 let copies=selected().map(o=>transform({...o,id:uid(),traced:false,gap:null,name:o.name+' copy',hidden:false},(x,y)=>[x+offset,y+offset]))
 insert(copies)
}
function insert(items){save();layers=[...items,...layers];selection=new Set(items.map(o=>o.id));byColor=false;setView('vector');draw(true)}
function remove(){if(!selection.size)return;save();layers=layers.filter(o=>!selection.has(o.id));selection.clear();draw()}
function reorder(front){
 if(!selection.size)return;save()
 let a=selected().map(o=>({...o,ordered:true})),b=layers.filter(o=>!selection.has(o.id))
 layers=front?[...a,...b]:[...b,...a];draw(true)
}
for(let [ic,title,fn] of [
 ['RotateCw','Rotate 90°',()=>aboutCenter((a,b)=>[-b,a])],['FlipHorizontal','Flip horizontal',()=>aboutCenter((a,b)=>[-a,b])],['FlipVertical','Flip vertical',()=>aboutCenter((a,b)=>[a,-b])],
 ['BringToFront','Bring to front',()=>reorder(true)],['SendToBack','Send to back',()=>reorder(false)],['Copy','Duplicate (Ctrl+D)',duplicate],['Trash2','Delete (Del)',remove]
]){
 let button=document.createElement('button');button.className='icon';button.title=title;button.innerHTML=icon(ic);button.onclick=fn;$('quick').append(button)
}
const tools=[
 ['move','MousePointer2','V','Select','Drag to move. Shift-click for multiple objects.'],
 ['node','Spline','A','Direct selection','Drag an anchor or a round curve control.'],
 ['pen','PenTool','P','Pen','Click points. Click the first point or press Enter to close.'],
 ['text','Type','T','Vector text','Create letter outlines for printing.'],
 ['rect','RectangleHorizontal','M','Rectangle','Drag to draw. Hold Shift for a square.'],
 ['ellipse','Circle','L','Ellipse','Drag to draw. Hold Shift for a circle.'],
 ['cut','Scissors','C','Scissors','Select one shape and drag a straight cut across it.'],
 ['pick','Pipette','I','Eyedropper','Click a color to apply it to your selection.'],
 ['pan','Hand','H','Hand','Drag to pan, or hold Space with any tool.'],
 ['zoom','ZoomIn','Z','Zoom','Click to zoom in. Alt-click to zoom out.']
]
for(let [id,ic,key,name,help] of tools){
 const b=document.createElement('button')
 b.className='icon';b.dataset.tool=id;b.setAttribute('aria-label',name+' ('+key+')');b.innerHTML=icon(ic);b.onclick=()=>setTool(id)
 if(['pen','pan'].includes(id))$('tools').insertAdjacentHTML('beforeend','<b class="sep"></b>')
 $('tools').append(b);$('keys').insertAdjacentHTML('beforeend','<div><kbd>'+key+'</kbd><span><strong>'+name+'</strong> '+help+'</span></div>')
}
function cursor(){return spaceKey||tool==='pan'?'grab':tool==='move'?'default':tool==='zoom'?'zoom-in':'crosshair'}
function setTool(id,hint=true){
 if(id==='text'){
  if(loading||vertices.length)return toast('Finish tracing or drawing first.')
  $('typeStatus').textContent=''
  $('typeColor').value=selected()[0]?.color||layers[0]?.color||ink
  $('typeSize').value=Math.max(1,Math.round(w/9))
  $('typeBox').showModal();$('letters').select()
  return
 }
 tool=id;vertices=[];
 if(id==='pen'&&selection.size){ink=selected()[0].color;choose([])}for(let b of $('tools').querySelectorAll('button')){b.classList.toggle('active',b.dataset.tool===id);b.setAttribute('aria-pressed',b.dataset.tool===id)}
 if(hint&&!['zoom','pan'].includes(tool)&&view!=='vector')setView('vector')
 $('board').style.cursor=cursor();$('guide').hidden=!hint||tool==='move';$('guide').textContent=tools.find(t=>t[0]===tool)[4];overlay()
}
on('help',()=>$('helpBox').showModal());on('helpClose',()=>$('helpBox').close())
function overlay(){
 const el=$('handles');if(view!=='vector'||!layers.length&&!drag&&!vertices.length){el.innerHTML='';return}
 const z=$('board').getBoundingClientRect().width/w||1,k=1/z,items=selected().filter(o=>!o.hidden)
 el.setAttribute('viewBox','0 0 '+w+' '+h)
 let html='',c='#0079e9',stroke=' stroke="'+c+'" stroke-width="'+1.5*k+'" fill="none"'
 function line(a,b,d,e){return '<path d="M'+a+' '+b+'L'+d+' '+e+'"'+stroke+'/>'}
 function handle(a,b,key,round=false,cur='move',sz=8){
 const s=sz*k
 return '<'+(round?'circle cx="'+a+'" cy="'+b+'" r="'+s/2:'rect x="'+(a-s/2)+'" y="'+(b-s/2)+'" width="'+s+'" height="'+s)+'" stroke="'+c+'" stroke-width="'+k*1.5+'" fill="white" data-h="'+key+'" style="cursor:'+cur+'"/>'
 }
 if(items.length&&['move','node','cut','pick'].includes(tool)){
 const b=bounds(items)
 if(tool==='node'||tool==='cut'||items.length>1)for(let o of items)html+='<path d="'+o.path+'"'+stroke+'/>'
 if(tool==='node'&&items.length===1){
 const region=$('space').getBoundingClientRect(),board=$('board').getBoundingClientRect()
 let n=0
 for(let [i,ss] of items[0].groups[0].entries()){
 for(let [j,s] of ss.entries()){
 let px=board.left+s.x1*z,py=board.top+s.y1*z
 if(px<region.left-20||px>region.right+20||py<region.top-20||py>region.bottom+20||n++>4000)continue
 if(s.type==='Q'){html+=line(s.x1,s.y1,s.x2,s.y2)+handle(s.x2,s.y2,'q:'+i+':'+j,true,'move',6)}
 html+=handle(s.x1,s.y1,'n:'+i+':'+j,false,'move',6)
 }
 }
 }else if(tool==='move'){
 const pad=Math.max(k*3,(22*k-b.w)/2),pady=Math.max(k*3,(22*k-b.h)/2)
 let left=b.x-pad,top=b.y-pady,right=b.x+b.w+pad,bottom=b.y+b.h+pady
 html+='<rect x="'+left+'" y="'+top+'" width="'+(right-left)+'" height="'+(bottom-top)+'"'+stroke+'/>'
 html+=line(b.cx,top,b.cx,top-20*k)+handle(b.cx,top-20*k,'rot',true,'grab',10)
 for(let [a,u] of [[left,'w'],[right,'e']])for(let [d,v] of [[top,'n'],[bottom,'s']])html+=handle(a,d,v+u,false,['nw','se'].includes(v+u)?'nwse-resize':'nesw-resize')
 }
 }
 if(vertices.length)html+='<polyline points="'+vertices.map(a=>a.join(',')).join(' ')+'"'+stroke+'/> '+vertices.map(([a,b],i)=>handle(a,b,'pen'+i,true,'crosshair')).join('')
 if(drag?.preview)html+='<path d="'+drag.preview.path+'" fill="'+ink+'" opacity=".75" stroke="'+c+'" stroke-width="'+k+'"/>'
 if(drag?.end&&drag.type==='cut')html+=line(drag.start.x,drag.start.y,drag.end.x,drag.end.y)
 el.innerHTML=html
}
function pos(e){const r=$('board').getBoundingClientRect();return {x:(e.clientX-r.left)*w/r.width,y:(e.clientY-r.top)*h/r.height}}
function finishPen(){
 if(vertices.length<3)return toast('Place at least three points to close a path.')
 const item=create('Pen path',ink,lines(vertices));vertices=[];insert([item]);setTool('move')
}
function useFill(val){ink=val;modify(o=>({...o,color:val}));properties()}
const stage=$('space')
stage.onpointerdown=e=>{
 if(loading||drag||e.target.closest('button,.zoom,#tools')||e.button===2)return
 const handle=e.target.closest('[data-h]')?.dataset.h,hit=layers[e.target.closest('g[data-idx]')?.dataset.idx]
 let type=e.target.closest('#divider')?'split':spaceKey||e.button===1||view!=='vector'?'pan':tool,start=pos(e)
 if(type==='move'&&e.altKey&&hit?.plate){
 const rings=hit.groups[0]
 const ctx=document.createElement('canvas').getContext('2d')
 const idx=rings.findIndex(ss=>{
 let p=ss[0]
 if(lastConfig?.print?.method==='screen'&&Math.hypot(p.x1-start.x,p.y1-start.y)>lastConfig.print.pitch*2)return false
 const path=new Path2D();path.moveTo(p.x1,p.y1)
 for(let s of ss)if(s.type==='Q')path.quadraticCurveTo(s.x2,s.y2,s.x3,s.y3);else path.lineTo(s.x2,s.y2)
 path.closePath();return ctx.isPointInPath(path,start.x,start.y)
 })
 if(idx>=0&&rings.length>1){
 save();const dot=geometry({...hit,name:'Separated mark',id:uid()},[rings[idx]])
 layers[layers.indexOf(hit)]=geometry(hit,rings.filter((s,i)=>i!==idx))
 layers.unshift(dot);selection=new Set([dot.id]);draw(true)
 }
 return
 }
 if(type==='zoom'){magnify(e.altKey?.8:1.25);return}
 if(type==='pick'){if(hit){useFill(hit.color);setTool('move')}return}
 if(type==='pen'){
 if(handle==='pen0'&&vertices.length>=3)return finishPen()
 if(start.x<0||start.x>w||start.y<0||start.y>h)return
 vertices.push([start.x,start.y]);overlay();return
 }
 if(type==='cut'&&(selected()[0]||hit)?.plate&&(selected()[0]||hit).groups[0].length>1)return toast('Alt-click with Select to isolate a mark before cutting.')
 if(type==='cut'&&(!selection.size||selection.size>1)){
 if(!hit)return toast('Select a single object to cut.')
 choose([hit])
 }
 if(['ellipse','rect'].includes(type)&&!drag){if(selection.size)ink=selected()[0].color;choose([])}
 if(type==='move'||type==='node'){
 if(handle)type=handle
 else if(hit){
 if(e.shiftKey&&type==='move'){choose([hit],true);return}
 if(!selection.has(hit.id)||type==='node')choose([hit])
 if(type==='node')return
 }else{choose([]);return}
 }
 const items=selected()
 drag={type,start,sx:e.clientX,sy:e.clientY,x0:x,y0:y,b:items.length?bounds(items):null,items,base:layers.slice()}
 stage.setPointerCapture(e.pointerId);e.preventDefault()
}
stage.onpointermove=e=>{
 if(!drag)return
 let d=drag,a=d.start,b=d.b,pt=pos(e),dx=pt.x-a.x,dy=pt.y-a.y,t=d.type
 if(t==='split'){split=Math.min(100,Math.max(0,100*pt.x/w));setView('split');return}
 if(t==='pan'){x=d.x0+e.clientX-d.sx;y=d.y0+e.clientY-d.sy;place();return}
 if(!d.changed&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<2)return
 if(t==='cut'){d.end=pt;overlay();return}
 if(['rect','ellipse'].includes(t)){
 if(e.shiftKey){const size=Math.max(Math.abs(dx),Math.abs(dy));dx=(Math.sign(dx)||1)*size;dy=(Math.sign(dy)||1)*size}
 d.preview=shape(t,ink,a.x,a.y,a.x+dx,a.y+dy);overlay();return
 }
 if(!b)return
 if(!d.changed){
 save();d.changed=true
 if(t==='move'&&d.items.every(o=>!o.ordered)){
 layers=[...d.items,...layers.filter(o=>!selection.has(o.id))]
 d.base=layers.slice();$('after').innerHTML=svg(false)
 }
 }
 let change
 if(t==='move')change=o=>transform(o,(x,y)=>[x+dx,y+dy])
 else if(t==='rot'){
 let theta=Math.atan2(pt.y-b.cy,pt.x-b.cx)-Math.atan2(a.y-b.cy,a.x-b.cx)
 if(e.shiftKey)theta=Math.round(theta*12/Math.PI)*Math.PI/12
 let cos=Math.cos(theta),sin=Math.sin(theta)
 change=o=>transform(o,(x,y)=>[b.cx+(x-b.cx)*cos-(y-b.cy)*sin,b.cy+(x-b.cx)*sin+(y-b.cy)*cos])
 }else if(t.includes(':')){
 const [k,i,j]=t.split(':');change=o=>editNode(o,+i,+j,k==='q',dx,dy)
 }else{
 let west=t.endsWith('w'),north=t.startsWith('n'),cx=b.x+(west?b.w:0),cy=b.y+(north?b.h:0)
 let sx=Math.max(.02,1+dx*(west?-1:1)/b.w),sy=Math.max(.02,1+dy*(north?-1:1)/b.h)
 if(ratio!==e.shiftKey)sx=sy=Math.abs(sx-1)>Math.abs(sy-1)?sx:sy
 if(sx*b.w>12000||sy*b.h>12000)return
 change=o=>transform(o,(x,y)=>[cx+(x-cx)*sx,cy+(y-cy)*sy])
 }
 layers=d.base.map((o,i)=>{
 if(!selection.has(o.id))return o
 let next=change(remember(o));$('after').querySelector('g[data-idx="'+i+'"] path').setAttribute('d',next.path);return next
 })
 overlay();properties()
}
stage.onpointerup=e=>{
 if(!drag)return
 let d=drag;drag=null
 if(d.type==='cut'&&d.end){
 try{
 let o=d.items[0],pieces=sliceShape(o,d.start,d.end)
 if(pieces.length<2)return toast('Draw a line through the selected object.')
 save();pieces.forEach(p=>{p.gap=null;p.traced=false});layers.splice(layers.indexOf(o),1,...pieces);selection=new Set([pieces[0].id]);byColor=false;setTool('move');draw(true);toast('Separated into '+pieces.length+' objects')
 }catch{toast('Could not cut this path. Try a different angle.')}
 finally{overlay()}
 }else if(d.preview&&Math.min(d.preview.box.w,d.preview.box.h)>.1){insert([d.preview]);setTool('move')}
 else if(d.changed)draw(true)
 else overlay()
}
stage.onpointercancel=()=>{let old=drag;drag=null;if(old?.changed)rewind(past,future);overlay()}
$('divider').onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.stopPropagation();split=Math.min(100,Math.max(0,split+(e.key==='ArrowLeft'?-4:4)));setView('split')}}
window.onkeydown=e=>{
 if(e.key==='Enter'&&e.target.closest('#inspector input')){e.target.blur();return}
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||document.querySelector('dialog[open]')||drag)return
 const k=e.key.toLowerCase()
 if(e.ctrlKey||e.metaKey){
 if(k==='s'){e.preventDefault();$('project').click();return}
 if(['y','z','d'].includes(k)){e.preventDefault();if(k==='d')duplicate();else $(k==='y'||e.shiftKey?'redo':'undo').click()}
 return
 }
 if(k===' '){e.preventDefault();spaceKey=true;$('board').style.cursor=cursor();return}
 if(k==='enter'&&tool==='pen')return finishPen()
 if(k==='escape'){if(vertices.length){vertices=[];overlay()}else if(tool!=='move')setTool('move');else if(selection.size)choose([]);else if(document.body.classList.contains('focus'))$('expand').click();return}
 if(k==='delete'||k==='backspace'){e.preventDefault();if(vertices.length){vertices.pop();overlay()}else remove();return}
 if(k==='f')$('expand').click()
 if(k==='?' )$('help').click()
 const shortcut=tools.find(t=>t[2].toLowerCase()===k)
 if(shortcut)setTool(shortcut[0])
 const delta={arrowup:[0,-1],arrowdown:[0,1],arrowleft:[-1,0],arrowright:[1,0]}[k]
 if(delta&&selection.size){e.preventDefault();let n=e.shiftKey?10:1;move((x,y)=>[x+n*delta[0],y+n*delta[1]])}
}
window.onkeyup=e=>{if(e.key===' '){spaceKey=false;$('board').style.cursor=cursor()}}
window.onblur=()=>{spaceKey=false}
function outputDialog(send){
 if(loading)return toast('Wait for tracing to finish.')
 if(lastConfig?.print&&new Set(layers.map(l=>l.color)).size>lastConfig.print.inks.length)return toast('Too many ink colors after edits. Recolor or remove extra shapes before exporting.')
 if(dirty)return toast('Click Trace image to apply the new settings first.')
 if(lastConfig?.print&&layers.some(o=>!o.hidden&&o.opacity!==1))return toast('Use 100% opacity for solid ink. Hide unwanted layers with the eye icon.')
 if(vertices.length)return toast('Finish the pen path with Enter or press Escape.');if(!layers.some(l=>!l.hidden))return toast('Show at least one layer to export.');if(!send)return $('exportBox').showModal()
 $('delivery').textContent=''
 $('fresh').hidden=!transfer.connected()
 $('outWidth').value=lastConfig?.print?$('printInches').value:$('outWidth').value
 refreshSize()
 $('transferBox').showModal()
}
on('send',()=>outputDialog(true))
on('export',()=>outputDialog(false))
on('close',()=>$('exportBox').close())
function download(blob,ext){
 const a=document.createElement('a');a.download=$('filename').textContent.replace(/\.[^.]*$/,'')+'-vector.'+ext;a.href=URL.createObjectURL(blob);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
document.querySelectorAll('.format').forEach(b=>b.onclick=async()=>{
 const ext=b.dataset.format;$('exportBox').close()
 try{
 if(ext==='print')return outputDialog(true)
 if(ext==='svg')download(new Blob([svg(true)],{type:'image/svg+xml'}),ext)
 if(ext==='psd')download(new Blob([psd(layers,w,h,render)],{type:'image/vnd.adobe.photoshop'}),ext)
 if(ext==='png')(lastConfig?.print?solidPrint(layers,w,h):render(layers.filter(l=>!l.hidden),2)).toBlob(blob=>blob?download(blob,ext):toast('PNG exceeds memory. Try SVG instead.'))
 }catch(err){toast('Export failed. '+err.message)}
})

$('self').onclick=e=>e.preventDefault()
for(const close of document.querySelectorAll('[data-close]')) close.onclick=()=>close.closest('dialog').close()
const transfer=createTransfer(window)
const outWidth=$('outWidth')
function refreshSize(){
 const width=Math.round(outWidth.valueAsNumber*300),height=Math.round(h*width/w)
 const good=outWidth.value!==''&&outWidth.validity.valid&&height>=1&&height<=12000&&width*height<=24000000
 $('actualSize').textContent=good?width+' × '+height+' px · 300 DPI · Transparent PNG':'Choose a width between 0.1 and 40 in, up to 24 megapixels and 40 in tall.'
 for(const id of ['toSheet','toDTF','fresh','savePrint'])$(id).disabled=!good
 return good?width:0
}
outWidth.oninput=refreshSize
async function sendArtwork(destination,fresh=false){
 const width=refreshSize()
 if(!width)return
 const scale=width/w,print=lastConfig?.print
 const name=$('filename').textContent.replace(/\.[^.]+$/,'')+'-vector.png'
 const visible=layers.filter(o=>!o.hidden&&o.opacity>0)
 if(!visible.length){$('delivery').textContent='Show at least one visible layer.';return}
 for(const item of $('transferBox').querySelectorAll('button,input'))item.disabled=true
 $('delivery').textContent='Rendering artwork and waiting for the destination…'
 try {
  const makePNG=()=>{
   const result=print?solidPrint(visible,w,h,scale):render(visible,scale)
   return printPng(result)
  }
  if(destination==='download'){
   $('delivery').textContent='Rendering transparent PNG…'
   download(await makePNG(),'png')
  }else await transfer.send(destination,makePNG,name,Math.max(1,Math.min(300,(print?.inputWidth||w)*300/width)),fresh)
  if(print){$('printInches').value=outWidth.value;plateSummary()}
  $('transferBox').close()
  toast(destination==='download'?'PNG downloaded at 300 DPI.':destination==='dtf'?'Opened in DTF Studio.':'Added to Sheet Builder under Designs.')
 }catch(err){$('delivery').textContent=err.message}
 finally{for(const item of $('transferBox').querySelectorAll('button,input'))item.disabled=false;refreshSize()}
}
$('transferBox').oncancel=e=>{if(outWidth.disabled)e.preventDefault()}
on('savePrint',()=>sendArtwork('download'))
on('toDTF',()=>sendArtwork('dtf'))
on('toSheet',()=>sendArtwork('sheet'))
on('fresh',()=>sendArtwork('sheet',true))

on('align',()=>{
 if(!selection.size)return
 $('alignHint').textContent=selection.size===1?'Align the object to the canvas.':'Align the selected objects to their combined bounds.'
 $('alignBox').showModal()
})
for(const button of $('alignOptions').children)button.onclick=()=>{
 const items=selected(),area=items.length===1?{x:0,y:0,w,h}:bounds(items)
 const edge=button.dataset.edge
 const vertical=['top','center','bottom'].includes(edge)
 const ratio=['left','top'].includes(edge)?0:['right','bottom'].includes(edge)?1:.5
 $('alignBox').close()
 modify(o=>{
  const b=o.box
  const dx=vertical?0:area.x-b.x+(area.w-b.w)*ratio
  const dy=vertical?area.y-b.y+(area.h-b.h)*ratio:0
  return transform(remember(o),(x,y)=>[x+dx,y+dy])
 })
}
$('typeForm').onsubmit=async e=>{
 e.preventDefault()
 const add=e.submitter||$('typeForm').querySelector('.primary')
 add.disabled=true
 try{
  const font=await loadFont($('weight').value)
  if(!$('typeBox').open)return
  const text=lettering(font,$('letters').value,+$('typeSize').value,$('typeColor').value.toUpperCase(),w,h)
  $('typeBox').close()
  setTool('move',false)
  insert([text])
 }catch(err){$('typeStatus').textContent=err.message}
 finally{add.disabled=false}
}

on('project',async()=>{
 if(loading||vertices.length)return toast('Finish tracing or drawing first.')
 $('savedStatus').textContent=''
 $('projectBox').showModal()
 try{await listSaved()}catch{$('savedStatus').textContent='Local project storage is unavailable in this browser.'}
})
async function listSaved(){
 const keys=await projects('getAllKeys')
 $('savedList').replaceChildren()
 for(const key of keys){
  const row=document.createElement('div'),open=document.createElement('button'),del=document.createElement('button')
  row.className='row';open.textContent=key;open.title='Open project'
  del.textContent='Delete';del.className='link'
  open.onclick=async()=>{
   if(!confirm('Open this project? Unsaved edits to the current artwork will be lost.'))return
   try{
    const saved=await projects('get',key)
    const image=await bitmap(saved.source),large=saved.large?await bitmap(saved.large):null
    if(!$('projectBox').open)return
    setSource(image,saved.filename,saved.size,large,saved)
    $('projectName').value=key
    $('projectBox').close();toast('Project opened.')
   }catch{$('savedStatus').textContent='Could not open this project.'}
  }
  del.onclick=async()=>{
   if(!confirm('Delete “'+key+'” from this browser?'))return
   try{await projects('delete',key);await listSaved()}
   catch{$('savedStatus').textContent='Could not remove this project.'}
  }
  row.append(open,del);$('savedList').append(row)
 }
 return keys
}
on('saveLocal',async()=>{
 const key=$('projectName').value.trim()
 if(!key||!lastConfig||dirty){$('savedStatus').textContent='Enter a name and trace pending settings before saving.';return}
 $('saveLocal').disabled=true
 try{
  if((await projects('getAllKeys')).includes(key)&&!confirm('Replace the saved copy of “'+key+'”?'))return
  const doc={config:lastConfig,filename:$('filename').textContent,size:$('dimensions').textContent.replace(/ px$/,''),inches:$('printInches').value,preview:$('showShirt').checked,layers}
  const original=source,large=hiRes
  doc.source=await png(original);doc.large=large?await png(large):null
  await projects('put',key,doc)

  $('savedStatus').textContent='Saved on this device.'
  await listSaved()
 }catch{$('savedStatus').textContent='Could not save locally. Check available storage and export a backup.'}
 finally{$('saveLocal').disabled=false}
})
paint();loadSample()
