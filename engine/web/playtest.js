import { mesher } from './studio/mesh.js'
import { glb } from './studio/glb.js'
import { load } from './studio/project.js'

export async function stage(binary) {
  const {cells,palette}=load(sessionStorage.getItem('tidegate-playtest'))
  const {mesh,solids}=await mesher(binary)
  return glb(mesh(cells),palette,solids(cells))
}
