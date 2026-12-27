import { profiler } from './profiler.js'
import { sceneImports } from '../../pkgs/wgpu/browser.mjs'

// A canvas owns the device and the Wasm instance for the lifetime of the page.
export async function openSurface(canvas, onFailure) {
  const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'})
  if (!adapter) throw Error('WebGPU unavailable')
  const requiredFeatures=adapter.features.has('timestamp-query')?['timestamp-query']:[]
  const device=await adapter.requestDevice({requiredFeatures})
  const profile=profiler(device)
  const context = canvas.getContext('webgpu')
  if (!context) throw Error('WebGPU canvas unavailable')
  device.lost.then(info => onFailure(Error('GPU device lost: ' + info.message)))
  device.addEventListener('uncapturederror', event => onFailure(event.error))
  const format = navigator.gpu.getPreferredCanvasFormat()
  const code = format === 'bgra8unorm' ? 0x1b : 0x16
  context.configure({device,format,alphaMode:'opaque'})
  const compact = matchMedia('(pointer: coarse)').matches
  const samples = compact ? 1 : 4
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const scale = Math.min(devicePixelRatio, compact ? 1.5 : 2,
      Math.sqrt(2600000 / (w*h)), device.limits.maxTextureDimension2D / Math.max(w,h))
    const width = Math.max(1,Math.floor(w*scale)), height = Math.max(1,Math.floor(h*scale))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  const gpu=sceneImports(adapter,device,profile)
  const options=new URLSearchParams(location.search)
  gpu.lod=options.has('lod')
  gpu.indirect=options.has('indirect') &&
    typeof device.createComputePipeline==='function' &&
    typeof globalThis.GPURenderPassEncoder?.prototype.drawIndexedIndirect==='function' &&
    device.limits.maxStorageBuffersPerShaderStage>=3 && device.limits.maxComputeInvocationsPerWorkgroup>=64
  return {
    profile, gpu,
    render(draw,alpha) {
      const view = context.getCurrentTexture().createView()
      return draw(view,code,canvas.width,canvas.height,samples,alpha)
    }
  }
}
