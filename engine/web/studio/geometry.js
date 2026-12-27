import {faces,N} from './mesh.js'
import {cube,cross,unit,sub,transform,worlds} from './scene.js'

export const cellSize=.25
export function normal(tri) {
  return unit(cross(sub(tri[1],tri[0]),sub(tri[2],tri[0])))
}

export function triangles(n,bytes,palette,emit) {
  function polygon(corners,color,face) {
    emit(corners.slice(0,3),color,face)
    if(corners.length===4) emit([corners[0],corners[2],corners[3]],color,face)
  }
  if(n.kind==='voxel') {
    faces(bytes,(id,_,corners)=>polygon(corners.map(([x,y,z])=>
      [(x-N/2)*cellSize,y*cellSize,(z-N/2)*cellSize]),palette[id-1]))
  } else if(n.kind!=='group') {
    const {points,faces}=n.kind==='mesh'?n.geometry:cube()
    faces.forEach((f,i)=>polygon(f.map(k=>points[k]),n.color,i))
  }
}

export function sceneTriangles(nodes,bytes,palette) {
  const world=worlds(nodes), result=[]
  for(const n of nodes) {
    triangles(n,bytes,palette,(tri,color,face)=>{
      const ps=tri.map(p=>transform(world.get(n.id), n.kind==='player_spawn'?[p[0]*.56,p[1]*1.44+.72,p[2]*.56]:p))
      result.push({id:n.id,points:ps,color,face})
    })
  }
  return result
}
