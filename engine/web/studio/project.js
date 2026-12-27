import {defaultScene, validate} from './scene.js'
import { N, index } from './mesh.js'

export const colors = [
  '#242c44','#465570','#71849a','#aabcca','#e5e3d5','#fff9e8',
  '#9f3934','#e55240','#ff8553','#ffba3c','#ffe496','#fff9ac',
  '#275549','#338761','#69ad57','#a4d867','#81534c','#cc9465',
  '#205386','#197daa','#22baba','#71e4d7','#aec8ff','#b89bdf'
]
export function blank() {
  return { version:2, scene:defaultScene(), prefabs:[], side:N, cells:new Uint8Array(N**3), palette:colors.slice() }
}
export function save(project) {
  return JSON.stringify({...project, cells:Array.from(project.cells)})
}
export function load(text,edit) {
  const p=JSON.parse(text)
  if (![1,2].includes(p?.version) || p.side!==N || !Array.isArray(p.palette) || p.palette.length!==colors.length ||
    !p.palette.every(c=>typeof c==='string' && /^#[a-f0-9]{6}$/i.test(c)) ||
    !Array.isArray(p.cells) || p.cells.length!==N**3 ||
    !p.cells.every(c=>Number.isInteger(c) && c>=0 && c<=colors.length)) {
    throw Error('Expected a 20³ Tidegate Studio project')
  }
  const scene=p.version===1 ? defaultScene() : p.scene
  const prefabs=p.version===1 ? [] : p.prefabs
  validate(scene,edit)
  if(!Array.isArray(prefabs) || prefabs.length>32) throw Error('Invalid prefab library')
  for(const item of prefabs) {
    if(typeof item.name!=='string' || !item.nodes?.length) throw Error('Invalid prefab')
    validate(item.nodes,edit)
  }
  return {version:2,scene,prefabs,side:N,cells:Uint8Array.from(p.cells),palette:p.palette}
}

// A small navigational beacon on a stepped island. Coordinates are inclusive.
export function lighthouse() {
  const p=blank()
  function box(x0,y0,z0,x1,y1,z1,id) {
    for (let z=z0;z<=z1;z++) for (let y=y0;y<=y1;y++)
      p.cells.fill(id,index(x0,y,z),index(x1,y,z)+1)
  }
  function ring(x,z,y,r,cut,id) {
    for (let i=-r;i<=r;i++) for (let k=-r;k<=r;k++)
      if (Math.abs(i)+Math.abs(k)<=2*r-cut) p.cells[index(x+i,y,z+k)]=id
  }
  for (let x=1;x<19;x++) for (let z=1;z<19;z++) {
    const dx=x-9, dz=z-9, d=dx*dx+dz*dz
    if (Math.abs(dx)+Math.abs(dz)>15) continue
    p.cells[index(x,0,z)]=19
    p.cells[index(x,1,z)]=d<67?21:20
    if (d>56 && (x*13+z*19)%17===0) p.cells[index(x,1,z)]=22
    if (d+((x*3+z*5)%9) < 55) p.cells[index(x,2,z)]=18
    if (d < 38) p.cells[index(x,3,z)]=15
  }
  for (const [x,z,r] of [[3,8,1],[5,5,1],[15,7,2],[15,12,1],[6,14,1],[9,3,1]]) {
    ring(x,z,2,r,1,2)
    ring(x,z,3,r,1,3)
    ring(x,z,4,r-1,0,4)
  }
  // Landing, pilings and a short footpath.
  box(9,3,12,11,3,18,18)
  box(9,2,16,11,2,18,17)
  for (const x of [8,12]) for (const z of [14,17]) box(x,2,z,x,4,z,17)
  for (const [x,z,y] of [[5,10,4],[6,7,4],[14,10,4]]) {
    box(x,y,z,x,y+1,z,17)
    ring(x,z,y+2,1,1,13)
    ring(x,z,y+3,1,1,14)
    box(x,y+4,z,x,y+4,z,16)
  }
  for (let y=4;y<=12;y++) {
    ring(10,8,y,y<8?3:2,1,y===4?2:y===7||y===8||y===11||y===12?8:6)
  }
  box(10,5,11,10,6,11,1)
  box(12,6,10,12,6,10,2)
  box(10,9,10,10,9,10,2)
  box(12,10,8,12,10,8,1)
  ring(10,8,13,3,1,1)
  for (let y=14;y<=15;y++) ring(10,8,y,2,1, y===14?10:12)
  for (const a of [-2,2]) for (const b of [-1,1]) {
    box(10+a,14,8+b,10+a,15,8+b,2)
    box(10+b,14,8+a,10+b,15,8+a,2)
  }
  ring(10,8,16,3,1,7)
  ring(10,8,17,2,1,8)
  ring(10,8,18,1,0,8)
  box(10,19,8,10,19,8,1)
  return p
}
