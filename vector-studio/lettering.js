import {parse} from 'opentype.js'
import {uid,geometry,transform} from './objects.js'
const cache = new Map()
export async function loadFont(weight) {
  if (!cache.has(weight)) {
    const response = await fetch('/vector-studio/inter-'+weight+'.woff')
    if (!response.ok) throw Error('Could not load the font.')
    cache.set(weight, parse(await response.arrayBuffer()))
  }
  return cache.get(weight)
}
// Preserve TrueType quadratic outlines, including the counters in A, O and B.
export function lettering(font,text,size,color,w,h) {
  text=text.trim()
  if (!text || !Array.from(text).every(c=>font.charToGlyphIndex(c))) throw Error('Use supported Latin characters, numbers and punctuation.')
  let group=[], ring, x,y
  for (const c of font.getPath(text,0,0,size,{kerning:true}).commands) {
    if (c.type==='M') { ring=[];group.push(ring) }
    else if (c.type==='Z') {
      if (ring.length && (x!==ring[0].x1 || y!==ring[0].y1)) ring.push({type:'L',x1:x,y1:y,x2:ring[0].x1,y2:ring[0].y1})
      continue
    } else if (c.type==='Q') ring.push({type:'Q',x1:x,y1:y,x2:c.x1,y2:c.y1,x3:c.x,y3:c.y})
    else if (c.type==='L') ring.push({type:'L',x1:x,y1:y,x2:c.x,y2:c.y})
    else throw Error('Unsupported outline.')
    x=c.x;y=c.y
  }
  group=group.filter(r=>r.length)
  if (!group.length) throw Error('Enter text to add.')
  const object=geometry({name:text,id:uid(),color,original:color,opacity:1,hidden:false,ordered:true},group)
  const box=object.box, scale=Math.min(1,w*.94/box.w,h*.94/box.h)
  return transform(object,(x,y)=>[w/2+(x-box.x-box.w/2)*scale,h/2+(y-box.y-box.h/2)*scale])
}
