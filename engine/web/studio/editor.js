import {sub, dot, centerOf, validate, worldCache, kinds, node, cube,
  roots, subtree, instantiate} from './scene.js'
import {sceneTriangles} from './geometry.js'
import {handles,bounds,pickElement,wire} from './gizmo.js'

const $=id=>document.getElementById(id)
const buttons=name=>Array.from(document.querySelectorAll('[data-'+name+']'))
const mark=(name,value)=>buttons(name).forEach(b=>b.setAttribute('aria-pressed',b.dataset[name]===value))
const round=n=>Math.round(n*1e5)/1e5
const describe={
  group:'Group objects using the Parent field. Children inherit this local transform.',
  solid:'Solid box. Walkable surfaces, steps and walls.',
  player_spawn:'The blue marker places the player’s feet. Use exactly one spawn.',
  pickup:'Collect all sunstones to open the gates.',
  door:'Blocks movement until every sunstone is collected.',
  exit:'Reach this zone with all sunstones to win.',
  enemy:'Touching this stationary enemy restarts the run.',
  voxel:'All instances use the model in Voxels. Its collision boxes follow the transform.',
  mesh:'Decorative mesh. Add a platform as a separate collision proxy if needed.'
}
function inputs(parent,key,label,values,commit) {
  const row=document.createElement('div')
  row.className='numbers'
  const title=document.createElement('strong')
  title.textContent=label
  row.append(title)
  for (const [i,x] of values.entries()){
    const el=document.createElement('input')
    el.type='number'
    el.step=key==='rotation'?'5':'0.1'
    el.value=round(x)
    el.id=key+'-'+i
    el.setAttribute('aria-label',label+' '+'XYZ'[i])
    el.onchange=()=>{
      const next=el.valueAsNumber
      if(Number.isFinite(next)){ el.onchange=null; commit(i,next) }
      else el.value=round(x)
    }
    row.append(el)
  }
  $(parent).append(row)
}

export function editor(view,get,replace,edit,notice) {
  let mode='voxel', ids=[], part='face', element=null, tool='position', bytes
  let axes=[], drag=null
  const worlds=worldCache()
  const scene=()=>get().scene
  const primary=(nodes=scene())=>nodes.find(n=>n.id===ids[0])
  const selectedMesh=()=>primary()?.kind==='mesh'?primary():null
  const point=e=>{
    const r=$('view').getBoundingClientRect()
    return [e.clientX-r.left,e.clientY-r.top]
  }
  function attempt(fn) {
    try { fn() }
    catch(error){ notice(error.message); refresh() }
  }
  function commit(nodes,selection=ids) {
    validate(nodes,undefined,worlds)
    ids=selection
    replace({...get(),scene:nodes})
  }
  function mutate(change) {
    attempt(()=>{
      const nodes=structuredClone(scene())
      change(primary(nodes),nodes)
      commit(nodes)
    })
  }
  function switchTo(next) {
    notice('')
    drag=null
    element=null
    if(next==='mesh') {
      const first=selectedMesh()||scene().find(n=>n.kind==='mesh')
      ids=first?[first.id]:[]
      $('new-kind').value='mesh'
    } else if(next==='scene') {
      if(!ids.length && scene().length) ids=[scene()[0].id]
      $('new-kind').value='solid'
    }
    mode=next
    axes=[]
    refresh()
    view.home()
  }
  function select(id,multi=false) {
    element=null
    if(!id) ids=[]
    else if(multi && mode==='scene') ids=ids.includes(id)?ids.filter(x=>x!==id):[id,...ids]
    else ids=[id]
    refresh()
  }
  function choosePart(next) {
    part=next
    element=null
    refresh()
  }
  function modify(op) {
    mutate(n=>{
      const result=edit(n.geometry,op,element?.face||0,$('distance').valueAsNumber)
      n.geometry=result
      if(element) element={face:element.face,ids:result.faces[element.face]}
      part='face'
    })
  }
  function move(nodes,key,i,d) {
    if(mode==='mesh'){
      const n=primary(nodes)
      for(const id of element.ids) n.geometry.points[id][i]=round(n.geometry.points[id][i]+d)
      n.geometry=edit(n.geometry)
    } else {
      for(const obj of roots(nodes,ids)) obj[key][i]=round(obj[key][i]+d)
    }
    validate(nodes,undefined,worlds)
  }
  function moveTo(key,i,d) {
    attempt(()=>{
      const nodes=structuredClone(scene())
      move(nodes,key,i,d)
      commit(nodes)
    })
  }
  function library() {
    const prefabs=get().prefabs
    const previous=$('prefab').value
    $('prefab').replaceChildren(...prefabs.map((p,i)=>new Option(p.name,i)))
    if(previous && prefabs[previous]) $('prefab').value=previous
    if(!prefabs.length) $('prefab').add(new Option('No prefabs',''))
    $('insert-prefab').disabled=!prefabs.length
    $('store-prefab').disabled=!ids.length || prefabs.length>=32
  }
  function insert(source,duplicate=false) {
    attempt(()=>{
      const copies=instantiate(scene(),source,.5,duplicate)
      const rootsOfCopy=copies.filter(n=>!copies.some(p=>p.id===n.parent))
      if(mode==='mesh' && !copies.every(n=>n.kind==='mesh')) mode='scene'
      element=null
      commit([...scene(),...copies],rootsOfCopy.map(n=>n.id))
    })
  }
  function tree() {
    const nodes=scene()
    const y=$('tree').scrollTop
    $('tree').replaceChildren()
    function append(parent,depth) {
      for(const n of nodes) if(n.parent===parent){
        if(mode!=='mesh' || n.kind==='mesh') {
          const b=document.createElement('button')
          b.textContent=n.name
          b.dataset.id=n.id
          b.title=kinds[n.kind][0]+' · '+n.name
          b.style.setProperty('--depth',mode==='mesh'?0:depth)
          b.style.setProperty('--dot',n.color)
          b.setAttribute('aria-pressed',ids.includes(n.id))
          b.onclick=e=>select(n.id,e.ctrlKey||e.metaKey||e.shiftKey)
          $('tree').append(b)
        }
        append(n.id,depth+1)
      }
    }
    append(null,0)
    $('tree').scrollTop=y
    const count=$('tree').childElementCount
    $('n-count').textContent=count+(count===1?' object':' objects')
    $('remove-node').disabled=$('duplicate').disabled=!ids.length
    $('new-kind').disabled=mode==='mesh'
    $('new-kind').value=mode==='mesh'?'mesh':$('new-kind').value
    library()
  }
  function inspect(n) {
    const poly=mode==='mesh'
    $('no-selection').hidden=!!n
    $('no-selection').textContent=poly?'Add a polygon cube to start editing. The object will also appear in Scene.':
      'Select an object. Use Ctrl-click for multiple objects.'
    $('properties').hidden=!n
    $('selection').textContent=ids.length+' selected'
    $('explain').textContent=''
    if(!n) return
    $('trs').hidden=poly
    $('topology').hidden=!poly
    $('object-name').value=n.name
    $('kind').value=n.kind
    $('kind').disabled=poly || ids.length>1
    $('tint').value=n.color
    $('tint-label').hidden=['voxel','group','player_spawn'].includes(n.kind)
    const excluded=new Set(subtree(scene(),[n.id]).map(o=>o.id))
    $('parent').replaceChildren(new Option('World',''),...scene().filter(o=>!excluded.has(o.id)).map(o=>new Option(o.name,o.id)))
    $('parent').value=n.parent??''
    $('parent').disabled=poly || ids.length>1
    $('edit-mesh').hidden=n.kind!=='mesh'
    if(poly) {
      const {points,faces}=n.geometry
      if(element && (!faces[element.face] || element.ids.some(i=>!points[i]))) element=null
      if(element && part==='face') element.ids=faces[element.face]
      mark('part',part)
      $('poly-count').textContent=points.length+' vertices · '+faces.length+' faces'
      $('extrude').disabled=$('split').disabled=part!=='face'||!element
      $('move-part').replaceChildren()
      if(element) {
        const c=centerOf(element.ids.map(i=>points[i]))
        inputs('move-part','part','Center (local)',c,(i,x)=>moveTo('position',i,x-c[i]))
      }
      $('explain').textContent='Click the surface to select a '+part+'. Drag an axis to move it. Distances use local units.'
    } else {
      mark('trs',tool)
      $('fields').replaceChildren()
      for(const [key,label] of [['position','Position (m)'],['rotation','Rotation (°)'],['scale','Scale']]){
        inputs('fields',key,label,n[key],(i,x)=>moveTo(key,i,x-n[key][i]))
      }
      $('explain').textContent=describe[n.kind]
    }
  }
  function display(nodes) {
    const n=primary(nodes)
    const poly=mode==='mesh'
    const objects=poly?(n?[{...n,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],parent:null}]:[]):nodes
    const world=worlds(objects)
    const tris=sceneTriangles(objects,bytes,get().palette,world)
    const overlay=(ctx,project,basis)=>{
      axes=[]
      if(!n) return
      if(poly) wire(ctx,project,basis,n.geometry,part,element)
      else bounds(ctx,project,tris,ids)
      if(poly && !element) return
      const origin=poly?centerOf(element.ids.map(i=>n.geometry.points[i])):world.get(n.id).slice(12,15)
      axes=handles(ctx,project,origin,poly?null:world.get(n.parent),poly?'position':tool)
    }
    view.display({mode,tris,overlay,center:poly?[0,0,0]:[0,1,0],span:poly?3:22})
  }
  function refresh(data=bytes) {
    bytes=data
    mark('mode',mode)
    const voxel=mode==='voxel'
    $('export').disabled=voxel ? !data.length : mode==='mesh' && !selectedMesh()
    $('voxel-panel').hidden=$('toolbar').hidden=!voxel
    $('hierarchy').hidden=$('inspector').hidden=voxel
    $('view').style.cursor=voxel?'crosshair':'default'
    $('hint').textContent=voxel?'Click to edit':mode==='mesh'?'Click a polygon':'Ctrl-click to select several'
    if(voxel) {
      view.update(bytes,get())
      return
    }
    ids=ids.filter(id=>scene().some(n=>n.id===id && (mode!=='mesh'||n.kind==='mesh')))
    tree()
    inspect(primary())
    display(scene())
    $('xyz').textContent=primary()?.name||'No selection'
  }
  function down(e) {
    if(mode==='voxel' || e.button!==0 || e.shiftKey) return false
    const p=point(e)
    const handle=axes.find(a=>a.hit(p))
    if(!handle) return false
    drag={p,handle,nodes:null}
    return true
  }
  function preview(e) {
    if(!drag) return
    const {i,dir,pixels}=drag.handle
    const key=mode==='mesh'?'position':tool
    const px=dot(sub(point(e),drag.p),dir)
    const factor=key==='rotation' ? 1 : key==='scale' ? .01 : 1/pixels
    const step=key==='rotation' ? 15 : key==='scale' ? .1 : .25
    const d=$('snap').checked&&!e.altKey?Math.round(px*factor/step)*step:px*factor
    const nodes=structuredClone(scene())
    try {
      move(nodes,key,i,d)
      drag.nodes=d?nodes:null
      display(nodes)
      $('xyz').textContent='XYZ'[i]+' '+round(d)
    } catch {
      drag.nodes=null
      display(scene())
      $('xyz').textContent='Invalid transform'
    }
  }
  function finish(cancel=false) {
    if(!drag) return
    const {nodes}=drag
    drag=null
    if(!cancel && nodes) commit(nodes)
    else refresh()
  }
  function pick(e) {
    const p=point(e), hit=view.select(...p)
    if(mode==='scene') select(hit?.id,e.ctrlKey||e.metaKey)
    else {
      element=hit?pickElement(primary().geometry,part,hit.face,p,view.project):null
      refresh()
    }
  }
  for(const b of buttons('mode')) b.onclick=()=>switchTo(b.dataset.mode)
  for(const b of buttons('part')) b.onclick=()=>choosePart(b.dataset.part)
  for(const b of buttons('trs')) b.onclick=()=>{ tool=b.dataset.trs; refresh() }
  for(const [k,[label]] of Object.entries(kinds)){
    for(const input of ['new-kind','kind']) $(input).add(new Option(label,k))
  }
  $('new-kind').value='solid'
  $('add-node').onclick=()=>attempt(()=>{
    const kind=$('new-kind').value
    const id=1+Math.max(0,...scene().map(n=>n.id))
    const n=node(id,kind)
    if(kind==='voxel'||kind==='group'||kind==='player_spawn') n.position[1]=0
    n.position[0]=3.5
    n.name+=' '+id
    element=null
    commit([...scene(),n],[id])
    if(mode==='mesh') view.home()
  })
  $('remove-node').onclick=()=>{
    const deleted=subtree(scene(),ids)
    element=null
    commit(scene().filter(n=>!deleted.includes(n)),[])
  }
  $('object-name').onchange=e=>mutate(n=>{ n.name=e.target.value.trim()||kinds[n.kind][0] })
  $('parent').onchange=e=>mutate(n=>{ n.parent=Number(e.target.value)||null })
  $('kind').onchange=e=>mutate(n=>{
    const k=e.target.value
    if(k===n.kind) return
    n.kind=k
    if(k==='mesh') n.geometry=cube()
    else delete n.geometry
    n.color=kinds[k][1]
  })
  $('tint').onchange=e=>mutate(n=>{ n.color=e.target.value })
  $('duplicate').onclick=()=>insert(subtree(scene(),ids),true)
  $('store-prefab').onclick=()=>{
    const prefab={name:primary().name,nodes:instantiate([],subtree(scene(),ids),0)}
    replace({...get(),prefabs:[...get().prefabs,prefab]})
    $('prefab').selectedIndex=get().prefabs.length-1
  }
  $('insert-prefab').onclick=()=>insert(get().prefabs[$('prefab').value].nodes)
  $('edit-mesh').onclick=()=>switchTo('mesh')
  $('to-scene').onclick=()=>switchTo('scene')
  $('extrude').onclick=()=>modify(1)
  $('split').onclick=()=>modify(2)
  $('flip').onclick=()=>modify(3)
  $('focus').onclick=()=>view.focus(worlds(scene()).get(primary().id).slice(12,15))
  return {
    switchTo,
    get mode(){return mode},refresh,down,preview,finish,pick,
    get polygon(){return selectedMesh()},
    key(code){
      if(code==='Escape') finish(true)
      if(mode==='scene'){
        const key={KeyG:'position',KeyR:'rotation',KeyS:'scale'}[code]
        if(key){ tool=key; refresh() }
      }
    }
  }
}
