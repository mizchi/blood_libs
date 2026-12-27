import { mesher } from './studio/mesh.js'
import { glb } from './studio/glb.js'
import { load } from './studio/project.js'

export async function stage(binary) {
  const {mesh,solids,edit}=await mesher(binary)
  const {cells,palette,scene}=load(sessionStorage.getItem('tidegate-playtest'),edit)
  return glb(mesh(cells),palette,solids(cells),scene)
}
