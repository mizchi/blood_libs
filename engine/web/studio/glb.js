import { N, rgb } from './mesh.js'
import { local, node, defaultScene, playable, validate } from './scene.js'
import { cellSize as unit, normal, triangles } from './geometry.js'

const linear = x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4

// One primitive per palette entry. All views are four-byte aligned.
export function glb(bytes, palette, boxes, nodes) {
  nodes ??= boxes ? defaultScene() : [node(1,'voxel',[0,0,0])]
  if (boxes) playable(nodes)
  else validate(nodes)
  const doc = {
    asset:{version:'2.0',generator:'Tidegate Studio'}, scene:0, scenes:[{nodes:[]}],
    nodes:[], meshes:[], materials:[], buffers:[], bufferViews:[], accessors:[]
  }
  const chunks=[]
  let length=0
  function accessor(array, type, bounds={}) {
    const bufferView=doc.bufferViews.length
    doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength})
    length+=array.byteLength
    chunks.push(new Uint8Array(array.buffer))
    const vertex=type==='VEC3'
    return doc.accessors.push({bufferView,type,componentType:vertex?5126:5125,
      count:array.length/(vertex?3:1),...bounds})-1
  }
  function mesh(n) {
    const groups=new Map()
    triangles(n,bytes,palette,(points,color)=>{
      if (!groups.has(color)) groups.set(color,{positions:[],normals:[],indices:[],vertices:new Map()})
      const g=groups.get(color), face=normal(points)
      if (!face.some(Boolean)) throw Error('Degenerate face')
      for(const p of points) {
        const key=p.join(',')+'/'+face.join(',')
        if(!g.vertices.has(key)) {
          g.vertices.set(key,g.positions.length/3)
          g.positions.push(...p)
          g.normals.push(...face)
        }
        g.indices.push(g.vertices.get(key))
      }
    })
    const primitives=[]
    for (const [color,g] of groups) {
      const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity]
      const positions=new Float32Array(g.positions)
      positions.forEach((v,i) => { min[i%3]=Math.min(min[i%3],v); max[i%3]=Math.max(max[i%3],v) })
      const material=doc.materials.push({pbrMetallicRoughness:{
        baseColorFactor:[...rgb(color).map(linear),1],metallicFactor:0,roughnessFactor:0.85
      }})-1
      const POSITION=accessor(positions,'VEC3',{min,max})
      const NORMAL=accessor(new Float32Array(g.normals),'VEC3')
      const indices=accessor(new Uint32Array(g.indices),'SCALAR')
      primitives.push({attributes:{POSITION,NORMAL},indices,material})
    }
    return doc.meshes.push({primitives})-1
  }
  const ids=new Map(nodes.map((n,i)=>[n.id,i]))
  const cache=new Map()
  doc.nodes=nodes.map(n=>({name:n.name,matrix:local(n)}))
  for(const n of nodes) {
    const id=ids.get(n.id), obj=doc.nodes[id]
    if(n.parent===null) doc.scenes[0].nodes.push(id)
    else (doc.nodes[ids.get(n.parent)].children??=[]).push(id)
    if(n.kind==='group') continue
    if(boxes && !['mesh','voxel'].includes(n.kind)) obj.extras={kagura_kind:n.kind}
    if(n.kind==='player_spawn' || (n.kind==='voxel' && !bytes.length)) continue
    const key=n.kind==='mesh'?n.id:n.kind==='voxel'?'voxel':n.color
    if(!cache.has(key)) cache.set(key,mesh(n))
    obj.mesh=cache.get(key)
    if(n.kind==='voxel' && boxes) {
      for(let i=0;i<boxes.length;i+=6) {
        const [x,y,z,w,h,d]=boxes.subarray(i,i+6)
        const proxy={name:'Hull',extras:{kagura_kind:'solid'},
          translation:[(x+(w-N)/2)*unit,(y+h/2)*unit,(z+(d-N)/2)*unit],scale:[w*unit,h*unit,d*unit]}
        obj.children??=[]
        obj.children.push(doc.nodes.push(proxy)-1)
      }
    }
  }
  if(!doc.meshes.length) throw Error('Add geometry before exporting')
  doc.buffers.push({byteLength:length})
  const json=new TextEncoder().encode(JSON.stringify(doc))
  const padded=(json.length+3)&~3
  const output=new Uint8Array(28+padded+length)
  const view=new DataView(output.buffer)
  const word=(offset,n)=>view.setUint32(offset,n,true)
  word(0,0x46546c67)
  word(4,2)
  word(8,output.length)
  word(12,padded)
  word(16,0x4e4f534a)
  output.set(json,20)
  output.fill(32,20+json.length,20+padded)
  word(20+padded,length)
  word(24+padded,0x004e4942)
  let offset=28+padded
  for (const chunk of chunks) { output.set(chunk,offset); offset+=chunk.length }
  return output
}
