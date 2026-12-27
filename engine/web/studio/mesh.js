import { sceneImports } from '../../../pkgs/wgpu/browser.mjs'

export const N = 20
export const index = (x,y,z) => x + N * (y + N * z)
export const inside = p => p.every(c => Number.isInteger(c) && c >= 0 && c < N)
export const rgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16) / 255)

// One Wasm instance and two fixed host buffers for the lifetime of the editor.
export async function mesher(binary) {
  const gpu = sceneImports()
  const { instance } = await WebAssembly.instantiate(binary, { env:gpu.env })
  const w = instance.exports
  gpu.attach(w.memory)
  w.__wasm_call_ctors?.()
  const length = N ** 3, capacity = length * 6 * 8
  const input = w.blood_alloc(length,16) >>> 0, output = w.blood_alloc(capacity,16) >>> 0
  if (!input || !output) throw Error('Cannot allocate the voxel grid')
  function run(fn, stride, cells) {
    if (cells.length !== length) throw Error('Incorrect grid size')
    new Uint8Array(w.memory.buffer, input, length).set(cells)
    const count = fn(input,length,N,output,capacity) >>> 0
    if (count > capacity / stride) throw Error('Cannot build the voxel mesh')
    return new Uint8Array(w.memory.buffer, output, count*stride).slice()
  }
  // The quad output allocation is also large enough for the edit scratch
  // buffer. Each operation copies the results out before reusing it.
  function edit({points,faces},op=0,face=0,distance=0) {
    if(points.length>4096 || faces.length>4096) throw Error('Mesh limit is 4096 vertices and faces')
    const length=capacity/8
    let buf=new Float64Array(w.memory.buffer,output,length)
    buf.set([points.length,faces.length])
    let k=2
    for(const p of points){ buf.set(p,k); k+=3 }
    for(const f of faces){ buf.set([f[0],f[1],f[2],f[3]??f[2]],k); k+=4 }
    if(!w.tide_edit(op,face,distance,output,length)) throw Error('Invalid geometry or mesh limit reached')
    buf=new Float64Array(w.memory.buffer,output,length)
    k=2
    function read(n){ k+=n; return Array.from(buf.subarray(k-n,k)) }
    return {
      points:Array.from({length:buf[0]},()=>read(3)),
      faces:Array.from({length:buf[1]},()=>{const f=read(4); return f[3]===f[2]?f.slice(0,3):f})
    }
  }
// Cell arrays in the editor are immutable snapshots. For brush edits
  // the caller knows the changed indices. Undo and file loads use a diff.
  function chunks(collision=false) {
    let previous,joined
    const pieces=new Array(8)
    const stride=collision?6:8
    function update(cells,changed) {
      if(cells.length!==length) throw Error('Incorrect grid size')
      let dirty=previous?0:255
      function mark(i){
        if(cells[i]===previous[i]) return
        const xyz=[i%N,Math.floor(i/N)%N,Math.floor(i/(N*N))]
        const h=N/2
        const id=Number(xyz[0]>=h)+2*Number(xyz[1]>=h)+4*Number(xyz[2]>=h)
        dirty|=1<<id
        if(collision || (cells[i] && previous[i])) return
        for(let k=0;k<3;k++) if(xyz[k]===h-1 || xyz[k]===h) dirty|=1<<(id^(1<<k))
      }
      if(previous && cells!==previous){
        if(changed) changed.forEach(mark)
        else for(let i=0;i<length && dirty!==255;i++) if(previous[i]!==cells[i]) mark(i)
      }
      update.rebuilt=0
      if(dirty) {
        new Uint8Array(w.memory.buffer,input,length).set(cells)
        for(let i=0;i<8;i++) if(dirty & (1<<i)){
          const count=w.tide_chunk(input,length,N,i,Number(collision),output,capacity)>>>0
          if(count>capacity/stride) throw Error('Cannot build voxel chunk')
          pieces[i]=new Uint8Array(w.memory.buffer,output,count*stride).slice()
          update.rebuilt++
        }
        joined=new Uint8Array(pieces.reduce((n,b)=>n+b.length,0))
        let offset=0
        for(const b of pieces){ joined.set(b,offset); offset+=b.length }
      }
      previous=cells
      return joined
    }
    return update
  }
  return {
    edit,chunks,
    mesh: cells=>run(w.tide_mesh,8,cells),
    solids: cells=>run(w.tide_solids,6,cells)
  }
}

// Expand the same cyclic axes and outward winding for both viewport and GLB.
export function faces(bytes, visit) {
  for (let i=0; i<bytes.length; i+=8) {
    const a=bytes[i], u=(a+1)%3, v=(a+2)%3, positive=bytes[i+1]
    const corner = (s,t) => {
      const p = [0,0,0]
      p[a]=bytes[i+2]
      p[u]=bytes[i+3] + s*bytes[i+5]
      p[v]=bytes[i+4] + t*bytes[i+6]
      return p
    }
    const normal = [0,0,0]
    normal[a]=positive ? 1 : -1
    visit(bytes[i+7], normal, [corner(0,0),corner(positive,1-positive),corner(1,1),corner(1-positive,positive)])
  }
}

// The camera looks along -eye. Find the nearest front-facing rectangle.
// Convert its hit point back to one cell even when a quad spans many voxels.
export function pick(bytes, origin, eye) {
  let best = Infinity, result = null
  for (let i=0; i<bytes.length; i+=8) {
    const a=bytes[i], u=(a+1)%3, v=(a+2)%3, sign=bytes[i+1] ? 1 : -1
    if (eye[a]*sign < 1e-8) continue
    const t=(origin[a]-bytes[i+2])/eye[a]
    if (t<0 || t>=best) continue
    const x=origin[u]-t*eye[u], y=origin[v]-t*eye[v]
    if (x<bytes[i+3] || x>=bytes[i+3]+bytes[i+5] || y<bytes[i+4] || y>=bytes[i+4]+bytes[i+6]) continue
    const cell = [0,0,0]
    cell[u]=Math.floor(x)
    cell[v]=Math.floor(y)
    cell[a]=bytes[i+2]-bytes[i+1]
    const next = [...cell]
    next[a]+=sign
    best=t
    result={cell,next}
  }
  if (!result && eye[1]>0) {
    const t=origin[1]/eye[1]
    const next=[Math.floor(origin[0]-t*eye[0]),0,Math.floor(origin[2]-t*eye[2])]
    if (inside(next)) result={cell:null,next}
  }
  return result
}
