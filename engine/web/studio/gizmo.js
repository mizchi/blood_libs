import { add, sub, dot, mul, axis, transform } from './scene.js'
import { normal } from './geometry.js'

const colors=['#de4039','#15955e','#346cde']
const length=p=>Math.hypot(...p)
const stroke=(ctx,a,b,color,width)=>{
  ctx.strokeStyle=color
  ctx.lineWidth=width
  ctx.beginPath()
  ctx.moveTo(...a)
  ctx.lineTo(...b)
  ctx.stroke()
}

function nearest(p,a,b=a) {
  const v=sub(b,a), u=sub(p,a)
  const t=Math.max(0,Math.min(1,dot(u,v)/(dot(v,v)||1)))
  return length(sub(u,mul(v,t)))
}

// Interpolate picks only on the frontmost polygon under the cursor.
export function pickElement(geometry,part,face,point,project) {
  const f=geometry.faces[face]
  if(part==='face') return {face,ids:f.slice()}
  let best=Infinity,ids=[]
  f.forEach((id,i)=>{
    const next=f[(i+1)%f.length]
    const a=project(geometry.points[id]), b=project(geometry.points[next])
    const distance=nearest(point,a,part==='edge'?b:a)
    if(distance<best){ best=distance; ids=part==='edge'?[id,next]:[id] }
  })
  return {face,ids}
}

export function wire(ctx,project,basis,geometry,part,selected) {
  const points=geometry.points.map(project)
  geometry.faces.forEach((f,i)=>{
    if(dot(normal(f.map(k=>geometry.points[k])),basis.e)<=0) return
    ctx.beginPath()
    ctx.moveTo(...points[f[0]])
    for(const k of f.slice(1)) ctx.lineTo(...points[k])
    ctx.closePath()
    if(part==='face' && selected?.face===i) {
      ctx.fillStyle='#ffd24555'
      ctx.fill()
    }
    for(let j=0;j<f.length;j++) {
      const a=f[j], b=f[(j+1)%f.length]
      const hot=selected?.ids.includes(a) && selected.ids.includes(b)
      stroke(ctx,points[a],points[b],hot?'#ffe566':'#27364a',hot?3:1.6)
      if(part==='vertex'){
        ctx.fillStyle=selected?.ids.includes(a)?'#ffe566':'white'
        ctx.beginPath()
        ctx.arc(...points[a],5,0,Math.PI*2)
        ctx.fill()
        ctx.strokeStyle='#27364a'
        ctx.lineWidth=1.5
        ctx.stroke()
      }
    }
  })
}

export function bounds(ctx,project,triangles,ids) {
  const boxes=new Map()
  for(const tri of triangles){
    if(!ids.includes(tri.id)) continue
    if(!boxes.has(tri.id)) boxes.set(tri.id,[tri.points[0].slice(),tri.points[0].slice()])
    const [lo,hi]=boxes.get(tri.id)
    for(const p of tri.points) for(let i=0;i<3;i++) {
      lo[i]=Math.min(lo[i],p[i])
      hi[i]=Math.max(hi[i],p[i])
    }
  }
  for(const [lo,hi] of boxes.values()){
    const corners=Array.from({length:8},(_,i)=>project(lo.map((x,j)=>i&(1<<j)?hi[j]:x)))
    for(let i=0;i<8;i++) for(const bit of [1,2,4]) {
      if(i&bit) stroke(ctx,corners[i],corners[i^bit],'#fef2a3',1.6)
    }
  }
}

export function handles(ctx,project,origin,parent,mode) {
  const start=project(origin)
  const list=[]
  for(let i=0;i<3;i++){
    const direction=parent?transform(parent,axis(i),0):axis(i)
    const v=sub(project(add(origin,direction)),start)
    const pixels=length(v)
    if(pixels<.1) continue
    const dir=mul(v,1/pixels)
    const end=add(start,mul(dir,72))
    const ink=colors[i]
    stroke(ctx,start,end,'#ffffffdc',5)
    stroke(ctx,start,end,ink,3)
    ctx.beginPath()
    if(mode==='scale') ctx.rect(end[0]-9,end[1]-9,18,18)
    else ctx.arc(...end,10,0,Math.PI*2)
    ctx.fillStyle=ink
    ctx.fill()
    ctx.lineWidth=mode==='rotation'?3:1
    ctx.strokeStyle='white'
    ctx.stroke()
    ctx.fillStyle='white'
    ctx.font='bold 11px system-ui'
    ctx.textAlign='center'
    ctx.fillText('XYZ'[i],end[0],end[1]+4)
    list.push({i,dir,pixels,end,hit:p=>nearest(p,add(start,mul(dir,22)),end)<11})
  }
  return list
}
