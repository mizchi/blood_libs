import { sceneImports } from '../../pkgs/wgpu/browser.mjs'

// Mirrors the action IDs in engine/level.blood.
export const LEFT = 1, RIGHT = 2, FORWARD = 4, BACK = 8, JUMP = 16, RESET = 32
export async function openGame(bytes, glb, gpu = sceneImports()) {
  const { instance } = await WebAssembly.instantiate(bytes, {env:gpu.env})
  const wasm = instance.exports
  gpu.attach(wasm.memory)
  wasm.__wasm_call_ctors?.()
  const data = wasm.blood_alloc(glb.byteLength, 16) >>> 0
  if (!data) throw Error('Could not allocate the level')
  let handle
  try {
    new Uint8Array(wasm.memory.buffer, data, glb.byteLength).set(new Uint8Array(glb))
    handle = wasm.tide_open(data, glb.byteLength)
  } finally {
    wasm.blood_free(data, glb.byteLength)
  }
  if (!handle) throw Error('Could not open the level')
  if(gpu.indirect || gpu.lod) wasm.tide_render_options(handle,(gpu.indirect?1:0)|(gpu.lod?2:0))
  const size = 6
  const ptr = wasm.blood_alloc(size * 8, 16) >>> 0
  if (!ptr) throw Error('Could not allocate frame data')
  return {
    memoryBytes:()=>wasm.memory.buffer.byteLength,
    frame(mask, ticks = 1) {
      const n = wasm.tide_frame(handle, mask, ticks, ptr, size)
      if (n !== size) throw Error('Simulation failed')
      const [x,y,z,collected,total,won] = new Float64Array(wasm.memory.buffer, ptr, size)
      return {x,y,z,collected,total,won:!!won}
    },
    draw(view,format,width,height,samples,alpha) {
      const draws = gpu.withView(view, id => wasm.tide_draw(handle,id,format,width,height,samples,alpha))
      if (!draws) throw Error('Blood renderer failed to draw the scene')
      return draws
    }
  }
}
