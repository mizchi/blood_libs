// Y-up, meters, local Euler angles in degrees. Colors are sRGB.
export const kinds={
  group:['Group','#8895aa',[1,1,1]],
  voxel:['Voxel model','#99d8dd',[1,1,1]],
  mesh:['Polygon','#e8a35f',[1,1,1]],
  solid:['Platform','#79ac9b',[2,.5,2]],
  player_spawn:['Spawn','#4bbffa',[1,1,1]],
  pickup:['Sunstone','#ffbc42',[.52,.52,.52]],
  door:['Gate','#d5573c',[2.5,2,.35]],
  exit:['Exit','#66ffe1',[2.5,.08,1.3]],
  enemy:['Enemy','#cb3876',[.9,1.2,.9]]
}
export const add=(a,b)=>a.map((x,i)=>x+b[i])
export const sub=(a,b)=>a.map((x,i)=>x-b[i])
export const mul=(a,k)=>a.map(x=>x*k)
export const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
export const unit=v=>mul(v,1/(Math.hypot(...v)||1))
export const axis=i=>[0,1,2].map(k=>Number(i===k))
export const centerOf=points=>mul(points.reduce(add,[0,0,0]),1/points.length)

export function cube() {
  return {
    points:Array.from({length:8},(_,i)=>[0,1,2].map(k=>((i>>k)&1)-.5)),
    faces:[[0,4,6,2],[1,3,7,5],[0,1,5,4],[2,6,7,3],[0,2,3,1],[4,5,7,6]]
  }
}
export function node(id,kind,position,scale,name) {
  const [label,color,size]=kinds[kind]
  const obj={id,kind,name:name||label,parent:null,position:position||[0,size[1]/2,0],
    rotation:[0,0,0],scale:scale||[...size],color}
  if(kind==='mesh') obj.geometry=cube()
  return obj
}
export function defaultScene() {
  return [
    node(1,'voxel',[0,0,0],null,'Sculpture'),
    node(2,'solid',[0,-.25,0],[13,.5,15],'Floor'),
    node(3,'player_spawn',[0,0,5]),
    ...[3,0,-3].map((z,i)=>node(i+4,'pickup',[-4,.72,z],null,'Sunstone '+(i+1))),
    node(7,'door',[-4,1,-5]), node(8,'exit',[-4,.04,-6])
  ]
}

export function transform(m,p,w=1) {
  return [0,1,2].map(i=>m[i]*p[0]+m[i+4]*p[1]+m[i+8]*p[2]+m[i+12]*w)
}
export function local(n) {
  const [x,y,z]=n.rotation.map(d=>d*Math.PI/180)
  const [sx,sy,sz]=[x,y,z].map(Math.sin), [cx,cy,cz]=[x,y,z].map(Math.cos)
  const cols=[[cz*cy,sz*cy,-sy],[cz*sy*sx-sz*cx,sz*sy*sx+cz*cx,cy*sx],
    [cz*sy*cx+sz*sx,sz*sy*cx-cz*sx,cy*cx]]
  return [...cols.flatMap((v,i)=>[...mul(v,n.scale[i]),0]),...n.position,1]
}

// A parent's matrix changes identity only when its transform or ancestry
// changes. Retain snapshots so an in-place edit cannot invalidate the diff.
export function worldCache(retain=true) {
  let previous=new Map()
  const same=(a,b)=>a[0]===b[0] && a[1]===b[1] && a[2]===b[2]
  function update(nodes) {
    const byId=new Map(nodes.map(n=>[n.id,n]))
    if(byId.size!==nodes.length) throw Error('Duplicate object ID')
    const matrices=new Map(), next=new Map(), active=new Set()
    function visit(n) {
      if(!n || active.has(n.id)) throw Error('Invalid or circular parent')
      if(matrices.has(n.id)) return matrices.get(n.id)
      active.add(n.id)
      const parent=n.parent===null?null:visit(byId.get(n.parent))
      let item=previous.get(n.id)
      if(!item || item.parent!==parent || !same(item.position,n.position) ||
          !same(item.rotation,n.rotation) || !same(item.scale,n.scale)) {
        let matrix=local(n)
        if(parent) matrix=[0,4,8,12].flatMap(i=>[...transform(parent,matrix.slice(i,i+3),matrix[i+3]),matrix[i+3]])
        if(!matrix.every(Number.isFinite) || [0,4,8].some(i=>Math.hypot(...matrix.slice(i,i+3))<1e-6))
          throw Error('Invalid world transform')
        item=retain?{matrix,parent,position:n.position.slice(),rotation:n.rotation.slice(),scale:n.scale.slice()}:{matrix}
      }
      active.delete(n.id)
      matrices.set(n.id,item.matrix)
      if(retain) next.set(n.id,item)
      return item.matrix
    }
    nodes.forEach(visit)
    previous=next
    return matrices
  }
  return update
}
export const worlds=nodes=>worldCache(false)(nodes)

const triple=a=>Array.isArray(a) && a.length===3 && a.every(x=>Number.isFinite(x) && Math.abs(x)<=10000)
export function validate(nodes, edit, resolve=worlds) {
  if(!Array.isArray(nodes) || nodes.length>256) throw Error('Scene limit is 256 objects')
  for(const n of nodes) {
    if(!Number.isSafeInteger(n.id) || n.id<=0 || n.id>1e8 || typeof n.kind!=='string' || !Object.hasOwn(kinds,n.kind) ||
      typeof n.name!=='string' || n.name.length>64 || !/^#[a-f0-9]{6}$/i.test(n.color) ||
      ![n.position,n.rotation,n.scale].every(triple) || n.scale.some(x=>x<.01)) throw Error('Invalid object')
    if(n.kind!=='mesh' && n.geometry!==undefined) throw Error('Unexpected polygon data')
    if(n.kind==='mesh') {
      const {points,faces}=n.geometry
      if(!points.length || !faces.length || points.length>4096 || faces.length>4096 ||
        !points.every(triple) || !faces.every(f=>Array.isArray(f) && [3,4].includes(f.length) &&
          f.every(i=>Number.isInteger(i) && i>=0 && i<points.length) && new Set(f).size===f.length))
        throw Error('Invalid polygon mesh')
      if(edit) edit(n.geometry)
    }
  }
  return resolve(nodes)
}

export function playable(nodes) {
  const world=validate(nodes)
  if(nodes.filter(n=>n.kind==='player_spawn').length!==1) throw Error('Place exactly one Spawn')
  if(!nodes.some(n=>n.kind==='exit')) throw Error('Place an Exit')
  for(const n of nodes) {
    if(['group','player_spawn','mesh'].includes(n.kind)) continue
    const m=world.get(n.id)
    const [u,v,w]=[0,4,8].map(i=>unit(m.slice(i,i+3)))
    if([dot(u,v),dot(v,w),dot(w,u)].some(d=>Math.abs(d)>1e-6))
      throw Error(n.name+' has shear. Use uniform parent scale.')
  }
}

// Selected roots move once. Children inherit their parent's movement.
export function roots(nodes,ids) {
  const byId=new Map(nodes.map(n=>[n.id,n]))
  return nodes.filter(n=>{
    if(!ids.includes(n.id)) return false
    let p=n.parent
    while(p!==null) { if(ids.includes(p)) return false; p=byId.get(p).parent }
    return true
  })
}
export function subtree(nodes,ids) {
  const include=new Set(ids)
  for(let size=-1; size!==include.size;) {
    size=include.size
    for(const n of nodes) if(include.has(n.parent)) include.add(n.id)
  }
  return nodes.filter(n=>include.has(n.id))
}
export function instantiate(nodes,source,offset=.5,keepParent=false) {
  let next=Math.max(0,...nodes.map(n=>n.id))
  const remap=new Map(source.map(n=>[n.id,++next]))
  return source.map(n=>{
    const parent=remap.get(n.parent)??(keepParent?n.parent:null)
    return {...structuredClone(n),id:remap.get(n.id),parent,
      position:!remap.has(n.parent)?add(n.position,[offset,0,0]):[...n.position]}
  })
}
