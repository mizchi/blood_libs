import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {openGame, LEFT, FORWARD} from '../simulation.js'
import {mesher, index, pick, N} from './mesh.js'
import {glb} from './glb.js'
import {blank, lighthouse, load, save} from './project.js'

const binary=await readFile(new URL('../../../dist/tidegate/game.wasm',import.meta.url))
const {mesh,solids}=await mesher(binary)
const p=blank()
assert.equal(mesh(p.cells).length,0)
assert.throws(()=>glb(mesh(p.cells), p.palette))
assert.throws(()=>load('{"version":1}'))
assert.throws(()=>load(save({...p,palette:['invalid']})))
p.cells[index(9,0,9)]=1
p.cells[index(10,0,9)]=1
const pair=mesh(p.cells)
assert.equal(pair.length,6*8)
assert.deepEqual(pick(pair,[10.5,40,9.5],[0,1,0]),{cell:[10,0,9],next:[10,1,9]})
assert.deepEqual(pick(pair,[-1,0.5,9.5],[-1,0,0]),{cell:[9,0,9],next:[8,0,9]})
assert.deepEqual(pick(pair,[1.2,30,2.7],[0,1,0]),{cell:null,next:[1,0,2]})
p.cells[index(10,0,9)]=2
assert.equal(mesh(p.cells).length,10*8)
p.cells.fill(1)
assert.equal(mesh(p.cells).length,6*8)
assert.deepEqual(load(save(p)),p)

const sample=lighthouse()
assert.equal(sample.cells.length, N**3)
const data=mesh(sample.cells)
const only=glb(data,sample.palette)
const view=new DataView(only.buffer)
assert.equal(view.getUint32(0,true),0x46546c67)
assert.equal(view.getUint32(8,true),only.length)
const doc=JSON.parse(new TextDecoder().decode(only.subarray(20,20+view.getUint32(12,true))))
assert.equal(doc.nodes.length,1)
const total=doc.meshes[0].primitives.reduce((n,g)=>n+doc.accessors[g.indices].count,0)
assert.equal(total,6*data.length/8)
const boxes=solids(sample.cells)
assert.equal(boxes.length%6,0)
const stage=glb(data,sample.palette,boxes)
const {frame}=await openGame(binary,stage)
assert.equal(frame(0,0).total,3)
for(let i=0;i<48;i++) frame(LEFT)
for(let i=0;i<140;i++) frame(FORWARD)
assert.equal(frame(0,0).won,true)
console.log('Studio GLB replay passed.',sample.cells.filter(Boolean).length,'blocks,',data.length/8,'quads,',boxes.length/6,'colliders,',only.byteLength,'bytes')

// Compare coverage, not greedy rectangle boundaries, after every brush edit.
function surface(bytes) {
  const result=new Uint8Array(6*N**3)
  for(let i=0;i<bytes.length;i+=8) {
    const [a,s,plane,u,v,w,h,c]=bytes.subarray(i,i+8)
    const xyz=[0,0,0]
    xyz[a]=plane-s
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      xyz[(a+1)%3]=u+x
      xyz[(a+2)%3]=v+y
      const slot=6*index(...xyz)+2*a+s
      assert.equal(result[slot],0)
      result[slot]=c
    }
  }
  return result
}
function volume(bytes){
  const result=new Uint8Array(N**3)
  for(let i=0;i<bytes.length;i+=6) {
    const [a,b,c,w,h,d]=bytes.subarray(i,i+6)
    for(let z=c;z<c+d;z++) for(let y=b;y<b+h;y++) for(let x=a;x<a+w;x++) {
      assert.equal(result[index(x,y,z)],0)
      result[index(x,y,z)]=1
    }
  }
  return result
}
const {chunks}=await mesher(binary)
const paint=chunks(), collide=chunks(true)
let grid=blank().cells
paint(grid)
collide(grid)
for(const [x,y,z,c,count] of [[1,1,1,2,1],[9,1,1,2,2],[10,1,1,1,2],[9,1,1,1,1],[9,1,1,0,2],[10,9,10,3,4]]) {
  const i=index(x,y,z)
  grid=grid.slice()
  grid[i]=c
  assert.deepEqual(surface(paint(grid,[i])),surface(mesh(grid)))
  assert.equal(paint.rebuilt,count)
  assert.deepEqual(volume(collide(grid,[i])),volume(solids(grid)))
  assert.equal(collide.rebuilt,1)
}
for(const cells of [sample.cells,grid,grid]){
  assert.deepEqual(surface(paint(cells)),surface(mesh(cells)))
  assert.deepEqual(volume(collide(cells)),volume(solids(cells)))
}
assert.equal(paint.rebuilt,0)
console.log('Incremental voxel surface and collider coverage passed')
