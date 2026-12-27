import { N, faces, rgb } from './mesh.js'

const unit = 0.25
const triangles = [0,1,2,0,2,3]
const linear = x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4

// One primitive per palette entry. All views are four-byte aligned.
export function glb(bytes, palette, boxes) {
  if (!bytes.length) throw Error('Add a block before exporting')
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
  function mesh(data, colors, center, scale) {
    const groups=new Map()
    faces(data,(color,n,points) => {
      if (!groups.has(color)) groups.set(color,{positions:[],normals:[],indices:[]})
      const g=groups.get(color), base=g.positions.length/3
      for (const p of points) {
        g.positions.push(...p.map((v,i) => (v-center[i])*scale))
        g.normals.push(...n)
      }
      for (const i of triangles) g.indices.push(base+i)
    })
    const primitives=[]
    for (const [id,g] of groups) {
      const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity]
      g.positions.forEach((v,i) => { min[i%3]=Math.min(min[i%3],v); max[i%3]=Math.max(max[i%3],v) })
      const material=doc.materials.push({pbrMetallicRoughness:{
        baseColorFactor:[...rgb(colors[id-1]).map(linear),1],metallicFactor:0,roughnessFactor:0.85
      }})-1
      const POSITION=accessor(new Float32Array(g.positions),'VEC3',{min,max})
      const NORMAL=accessor(new Float32Array(g.normals),'VEC3')
      const indices=accessor(new Uint32Array(g.indices),'SCALAR')
      primitives.push({attributes:{POSITION,NORMAL},indices,material})
    }
    return doc.meshes.push({primitives})-1
  }
  function add(kind,translation,scale,mesh) {
    const node={name:kind||'Sculpture',translation,scale,mesh}
    if (kind) node.extras={kagura_kind:kind}
    doc.scenes[0].nodes.push(doc.nodes.push(node)-1)
  }
  add('',[0,0,0],[1,1,1],mesh(bytes,palette,[N/2,0,N/2],unit))
  if (boxes) {
    const box = color => mesh(Array.from({length:6},(_,i)=>[i>>1,i%2,i%2,0,0,1,1,1]).flat(),
      [color],[0.5,0.5,0.5],1)
    // Empty nodes become collision proxies, leaving doors and cavities open.
    for (let i=0; i<boxes.length; i+=6) {
      const [x,y,z,w,h,d]=boxes.subarray(i,i+6)
      add('solid', [(x+(w-N)/2)*unit,(y+h/2)*unit,(z+(d-N)/2)*unit], [w*unit,h*unit,d*unit])
    }
    add('player_spawn',[0,0,5],[1,1,1])
    add('solid',[0,-0.25,0],[13,0.5,15],box('#79ac9b'))
    const stone=box('#ffbc42')
    for (const z of [3,0,-3]) add('pickup',[-4,0.72,z],[0.52,0.52,0.52],stone)
    add('door',[-4,1,-5],[2.5,2,0.35],box('#d5573c'))
    add('exit',[-4,0.04,-6],[2.5,0.08,1.3],box('#66ffe1'))
  }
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
