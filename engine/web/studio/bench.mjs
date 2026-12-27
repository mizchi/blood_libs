// Run from the repository root with node engine/web/studio/bench.mjs
import assert from 'node:assert/strict'
import {node,worlds,worldCache} from './scene.js'

function median(fn,reps=100) {
  for(let i=0;i<15;i++) fn()
  const samples=[]
  for(let j=0;j<7;j++){
    const start=performance.now()
    for(let i=0;i<reps;i++) fn()
    samples.push((performance.now()-start)*1000/reps)
  }
  return samples.sort((a,b)=>a-b)[3].toFixed(2)
}
const nodes=Array.from({length:256},(_,i)=>{
  const n=node(i+1,'group',[0,i/32,0])
  if(i%8) n.parent=i-i%8+1
  return n
})
for(const count of [0,2,26,128,256]){
  const incremental=worldCache()
  function run(fn){
    const step=Math.floor(256/(count||1))
    for(let i=0;i<count;i++) nodes[255-step*i].position[0]+=.01
    return fn(nodes)
  }
  run(incremental)
  const before=incremental(nodes)
  const after=run(incremental)
  assert.deepEqual(after,worlds(nodes))
  const updates=nodes.filter(n=>before.get(n.id)!==after.get(n.id)).length
  const full=median(()=>run(worlds),25)
  const cached=median(()=>run(incremental),25)
  console.log('transforms', {changed:count,updated:updates,full_us:full,cached_us:cached})
}

import {readFile} from 'node:fs/promises'
import {mesher,index} from './mesh.js'
import {lighthouse} from './project.js'
const {mesh,chunks}=await mesher(await readFile(new URL('../../../dist/tidegate/game.wasm',import.meta.url)))
for(const position of [[3,4,5],[9,4,5],[9,10,9]]){
  const i=index(...position)
  const a=lighthouse().cells,b=a.slice()
  b[i]=a[i]?0:1
  const update=chunks()
  update(a)
  let n=0
  const next=()=>++n%2?b:a
  const full=median(()=>mesh(next()))
  const local=median(()=>update(next(),[i]))
  console.log('voxels',{position,rebuilt:update.rebuilt,full_us:full,chunk_us:local})
}
