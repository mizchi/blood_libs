import {N, index, inside, mesher} from './mesh.js'
import {blank, lighthouse, load, save} from './project.js'
import {glb} from './glb.js'
import {viewport} from './viewport.js'

const $=id=>document.getElementById(id)
const key='tidegate-studio-v1'
let timer
function notice(text,sticky=false) {
  clearTimeout(timer)
  $('notice').textContent=text
  if (!sticky) timer=setTimeout(()=>{ $('notice').textContent='' },2500)
}
function download(name,contents,type) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([contents],{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

async function start() {
  const view=viewport($('view'),n=>{ $('zoom').textContent=n+'%' })
  const response=await fetch('./game.wasm')
  if (!response.ok) throw Error('Cannot load game.wasm')
  const {mesh,solids}=await mesher(await response.arrayBuffer())
  const undo=[], redo=[]
  const tools=[...document.querySelectorAll('[data-tool]')]
  const hints={add:'Click to add',cut:'Click to erase',paint:'Click to paint',pick:'Click a color',orbit:'Drag to rotate'}
  let selected=8, tool='add', project=lighthouse(), data, pointer
  let restored=false
  try {
    const saved=localStorage.getItem(key)
    if(saved){ project=load(saved); restored=true }
  } catch { notice('Could not restore the saved project',true) }
  function chooseTool(name) {
    tool=name
    for (const b of tools) b.setAttribute('aria-pressed',b.dataset.tool===tool)
    $('hint').textContent=hints[tool]
    $('view').style.cursor=name==='orbit'?'grab':'crosshair'
    hover(null)
  }
  function select(id) {
    selected=id
    const hex=project.palette[id-1]
    $('hex').textContent=hex.toUpperCase()
    $('color').value=hex
    for (const [i,b] of [...$('swatches').children].entries()) {
      b.setAttribute('aria-pressed',i===id-1)
      b.style.setProperty('--swatch',project.palette[i])
      b.title=project.palette[i].toUpperCase()
      b.setAttribute('aria-label','Color '+(i+1)+' '+b.title)
    }
  }
  project.palette.forEach((_,i)=>{
    const b=document.createElement('button')
    b.onclick=()=>select(i+1)
    $('swatches').append(b)
  })
  function refresh(changed=true) {
    data=mesh(project.cells)
    view.update(data,project)
    select(selected)
    $('undo').disabled=!undo.length
    $('redo').disabled=!redo.length
    for (const id of ['export','level','play']) $(id).disabled=!data.length
    $('blocks').textContent=project.cells.filter(Boolean).length.toLocaleString('en')
    $('quads').textContent=(data.length/8).toLocaleString('en')
    $('triangles').textContent=(data.length/4).toLocaleString('en')
    if(changed) {
      try { localStorage.setItem(key,save(project)); $('saved').textContent='Saved locally' }
      catch { $('saved').textContent='Unsaved'; notice('Local storage unavailable. Use File → Save project.') }
    }
  }
  function replace(newProject) {
    undo.push(project)
    if(undo.length>80) undo.shift()
    redo.length=0
    project=newProject
    refresh()
  }
  function history(from,to) {
    if (!from.length) return
    to.push(project)
    project=from.pop()
    refresh()
  }
  function target(e) {
    if (!e || tool==='orbit') return null
    const hit=view.hit(e.clientX,e.clientY)
    const cell=tool==='add'?hit?.next:hit?.cell
    return cell && inside(cell) ? cell : null
  }
  function hover(e) {
    const cell=target(e)
    $('xyz').textContent=cell?'X '+cell[0]+'  Y '+cell[1]+'  Z '+cell[2]:'X —   Y —   Z —'
    view.highlight(cell,tool==='cut'?'#ff7254':'#f9ffdc')
  }
  function edit(e) {
    const cell=target(e)
    if (!cell) { if(tool==='add') notice('Click the floor or a face inside the grid'); return }
    const id=project.cells[index(...cell)]
    if (tool==='pick') { select(id); chooseTool('paint'); return }
    const value=tool==='cut'?0:selected
    const cells=project.cells.slice()
    const targets=[cell]
    if($('mirror').checked) targets.push([N-1-cell[0],cell[1],cell[2]])
    for(const pos of targets) {
      const i=index(...pos)
      if ((tool==='add')===(cells[i]===0)) cells[i]=value
    }
    if (targets.some(p=>cells[index(...p)]!==project.cells[index(...p)])) replace({...project,cells})
  }
  const area=$('view')
  area.oncontextmenu=e=>e.preventDefault()
  area.onpointerdown=e=>{
    if (pointer) return
    area.setPointerCapture(e.pointerId)
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===1,
      rotate:tool==='orbit'||e.button!==0,drag:false}
  }
  area.onpointermove=e=>{
    if (!pointer) { hover(e); return }
    if (pointer.id!==e.pointerId) return
    const dx=e.clientX-pointer.x, dy=e.clientY-pointer.y
    if(!pointer.drag && Math.hypot(dx,dy)<4) return
    pointer.drag=true
    pointer.x=e.clientX; pointer.y=e.clientY
    if(pointer.pan) view.pan(dx,dy)
    else view.orbit(dx,dy)
    hover(null)
  }
  area.onpointerup=e=>{
    if (pointer?.id!==e.pointerId) return
    if (!pointer.drag && !pointer.rotate && !pointer.pan) edit(e)
    pointer=null
    hover(null)
  }
  area.onlostpointercapture=e=>{ if(pointer?.id===e.pointerId) pointer=null }
  area.onpointerleave=()=>hover(null)
  area.onwheel=e=>{ e.preventDefault(); view.zoom(Math.exp(-e.deltaY*.0015)) }
  for (const b of tools) b.onclick=()=>chooseTool(b.dataset.tool)
  $('undo').onclick=()=>history(undo,redo)
  $('redo').onclick=()=>history(redo,undo)
  $('less').onclick=()=>view.zoom(1/1.2)
  $('more').onclick=()=>view.zoom(1.2)
  $('home').onclick=view.home
  $('grid').onchange=()=>view.setGrid($('grid').checked)
  $('color').onchange=e=>{
    const palette=project.palette.slice()
    palette[selected-1]=e.target.value
    replace({...project,palette})
  }
  $('new').onclick=()=>{ replace(blank()); chooseTool('add'); view.home() }
  $('sample').onclick=()=>{ replace(lighthouse()); view.home() }
  $('save').onclick=()=>download('tidegate.json',save(project),'application/json')
  $('open').onclick=()=>$('upload').click()
  $('upload').onchange=async e=>{
    const file=e.target.files[0]
    if (!file) return
    e.target.value=''
    try {
      if(file.size>100000) throw Error('Project file is too large')
      replace(load(await file.text()))
      view.home()
    } catch { notice('Open a valid Tidegate Studio JSON file') }
  }
  $('export').onclick=()=>download('model.glb',glb(data,project.palette),'model/gltf-binary')
  $('level').onclick=()=>download('level.glb',glb(data,project.palette,solids(project.cells)),'model/gltf-binary')
  $('play').onclick=()=>{
    try {
      sessionStorage.setItem('tidegate-playtest',save(project))
      location.assign('./?playtest')
    } catch { notice('Enable session storage to playtest') }
  }
  document.addEventListener('click',e=>{
    if(!e.target.closest('summary')) $('files').open=false
  })
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape') $('files').open=false
    if(e.altKey || e.target.tagName==='INPUT') return
    if(e.ctrlKey || e.metaKey) {
      if(e.code==='KeyZ'){ e.preventDefault(); $(e.shiftKey?'redo':'undo').click() }
      if(e.code==='KeyS'){ e.preventDefault(); $('save').click() }
      return
    }
    if(e.code==='KeyF') view.home()
    const toolKey={KeyA:'add',KeyP:'paint',KeyE:'cut',KeyI:'pick',KeyO:'orbit'}[e.code]
    if(toolKey) chooseTool(toolKey)
  })
  if(restored) $('saved').textContent='Saved locally'
  if($('notice').textContent==='Loading Blood…') notice('')
  refresh(false)
}
start().catch(error=>{ console.error(error); notice(error.message,true) })
