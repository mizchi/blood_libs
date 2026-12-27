import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {FORWARD,openGame} from '../simulation.js'
import {mesher} from './mesh.js'
import {glb} from './glb.js'
import {blank,save,load} from './project.js'
import {node,worlds,transform,subtree,instantiate,validate,playable,roots,cube} from './scene.js'

const binary=await readFile(new URL('../../../dist/tidegate/game.wasm',import.meta.url))
const {mesh,solids,edit}=await mesher(binary)
const p=blank()
const legacy={...JSON.parse(save(p)),version:1}
delete legacy.scene
delete legacy.prefabs
assert.deepEqual(load(JSON.stringify(legacy),edit),p)
const empty=mesh(p.cells), boxes=solids(p.cells)
const level=nodes=>glb(empty,p.palette,boxes,nodes)
const root=node(1,'group',[3,0,0])
const floor=node(2,'solid',[0,-.25,0],[12,.5,12])
const spawn=node(3,'player_spawn',[0,0,3])
const exit=node(4,'exit',[0,.04,-2])
const gem=node(5,'pickup',[0,.7,2])
const door=node(6,'door',[0,1,0])
const enemy=node(7,'enemy',[0,.6,.5])
const route=[floor,spawn,exit,door]
assert.throws(()=>level([floor,exit]),/Spawn/)
assert.throws(()=>level([...route,node(9,'player_spawn')]),/Spawn/)
assert.throws(()=>level([floor,spawn]),/Exit/)
assert.throws(()=>validate([root,root]),/Duplicate/)
assert.throws(()=>validate([{...floor,parent:3},{...spawn,parent:2}]),/circular/)
assert.throws(()=>playable([...route,{...root,scale:[1,2,3]},
  {...enemy,parent:1,rotation:[0,45,0]}]),/shear/)
for(const items of [[],[gem]]) {
  const game=await openGame(binary,level([...route,...items]))
  assert.equal(game.frame(0,0).total,items.length)
  for(let i=0;i<65;i++) game.frame(FORWARD)
  assert.equal(game.frame(0,0).won,true)
}
const withEnemy=await openGame(binary,level([...route,gem,enemy]))
const start=withEnemy.frame(0,0)
let picked=false,reset=false
for(let i=0;i<40;i++){
  const frame=withEnemy.frame(FORWARD)
  if(frame.collected===1) picked=true
  if(picked && frame.collected===0){
    assert.deepEqual(frame,start)
    reset=true
    break
  }
}
assert.ok(reset,'Enemy must reset both position and collected count')

// A rotated group carries both a gameplay marker and the edited geometry.
root.rotation=[0,90,0]
const child={...spawn,parent:1,position:[2,0,-3]}
const poly={...node(8,'mesh',[0,1,0]),parent:1}
const cap=edit(cube(),1,3,.5)
assert.equal(cap.points.length,12)
assert.equal(cap.faces.length,10)
poly.geometry=edit(edit(cap,2,3),3)
assert.deepEqual(edit(poly.geometry),poly.geometry)
assert.throws(()=>edit(cube(),1,99,1))
assert.throws(()=>edit(cube(),1,0,-1))
const nodes=[root,child,poly,exit,floor]
const pos=transform(worlds(nodes).get(child.id),[0,0,0])
const group=subtree(nodes,[1])
assert.equal(group.length,3)
assert.deepEqual(roots(nodes,[1,8]),[root])
const copy=instantiate(nodes,group)
assert.equal(copy[1].parent,copy[0].id)
const prefab={name:'Arch',nodes:group}
const project={...p,scene:nodes,prefabs:[prefab]}
assert.equal(save(load(save(project),edit)),save(project))
const data=level(nodes)
const model=JSON.parse(new TextDecoder().decode(data.subarray(20,20+new DataView(data.buffer).getUint32(12,true))))
assert.deepEqual(model.nodes[0].children,[1,2])
const placed=(await openGame(binary,data)).frame(0,0)
assert.ok(Math.abs(placed.x-pos[0])<1e-6 && Math.abs(placed.z-pos[2])<1e-6)
assert.ok(Math.abs(placed.x)<1e-6 && Math.abs(placed.z+2)<1e-6)
assert.deepEqual(worlds([...nodes,...copy]).get(copy[2].id).slice(12,15),[3.5,1,0])
console.log('Studio hierarchy, prefabs, polygon operations, migration, zero/one pickups and enemy reset passed')

// A failed hierarchy change must leave the previous cache intact.
const {worldCache}=await import('./scene.js')
const update=worldCache(), editNodes=structuredClone(nodes).reverse()
const first=update(editNodes)
const byId=id=>editNodes.find(n=>n.id===id)
byId(1).position[1]+=3
const second=update(editNodes)
assert.deepEqual(second,worlds(editNodes))
for(const n of editNodes) assert.equal(first.get(n.id)!==second.get(n.id),[1,3,8].includes(n.id))
byId(8).parent=3
const third=update(editNodes)
assert.deepEqual(third,worlds(editNodes))
for(const n of editNodes) assert.equal(second.get(n.id)!==third.get(n.id),n.id===8)
byId(1).parent=8
assert.throws(()=>update(editNodes),/circular/)
byId(1).parent=null
assert.equal(update(editNodes).get(8),third.get(8))
