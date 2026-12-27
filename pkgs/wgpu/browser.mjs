// Browser counterpart to the 3D and blit subset of sys.blood + shim.c.
// Blood owns the scene, shaders, buffers and command sequence. A device is
// requested up front because the Wasm imports themselves are synchronous.
const formats = {0x0e:'r32float', 0x16:'rgba8unorm', 0x1b:'bgra8unorm', 0x28:'rgba16float'}
const filters = [null, 'nearest', 'linear']
const operations = [null, 'add', 'subtract', 'reverse-subtract', 'min', 'max']
const factors = [null, 'zero', 'one', 'src', 'one-minus-src', 'src-alpha', 'one-minus-src-alpha',
  'dst', 'one-minus-dst', 'dst-alpha', 'one-minus-dst-alpha', 'src-alpha-saturated', 'constant', 'one-minus-constant']
const depth = 'depth32float'
const attribute = (shaderLocation, offset, format) => ({shaderLocation, offset, format})
const mesh = [attribute(0,0,'float32x3'), attribute(1,12,'float32x3'), attribute(2,24,'float32x2')]
const skin = [...mesh, attribute(8,32,'uint8x4'), attribute(9,36,'unorm16x4')]
const things = {arrayStride:64, stepMode:'instance', attributes:[
  attribute(3,0,'float32x4'), attribute(4,16,'float32x4'), attribute(5,32,'float32x4'),
  attribute(6,48,'unorm8x4'), attribute(7,52,'uint32x2')
]}
const layouts = [
  [{arrayStride:32, attributes:mesh}, things],
  [{arrayStride:44, attributes:skin}, things],
  [],
  [{arrayStride:20, stepMode:'instance', attributes:[attribute(0,0,'float32x4'), attribute(1,16,'unorm8x4')]}]
]

export function sceneImports(adapter, device, profile) {
  // On wasm32 opaque handle arguments are i32, 0 means None. Release drops a
  // reference, just as in webgpu.h. Submitted work may still use the resource.
  const handles = [null], free = []
  function own(object) {
    const id = free.pop() ?? handles.length
    handles[id] = object
    return id
  }
  function get(id) {
    const object = handles[id]
    if (!object) throw Error('Invalid WebGPU handle ' + id)
    return object
  }
  function release(id) {
    get(id)
    handles[id] = null
    free.push(id)
  }
  let memory, data
  function view() {
    if (data?.buffer !== memory.buffer) data = new DataView(memory.buffer)
    return data
  }
  const u32 = p => view().getUint32(p, true)
  const u64 = p => Number(view().getBigUint64(p, true))
  const decoder = new TextDecoder()
  const text = (p,n) => decoder.decode(new Uint8Array(memory.buffer,p,n))
  function cstring(p) {
    const n = new Uint8Array(memory.buffer,p).indexOf(0)
    if (n < 0) throw Error('Missing WGSL entry point terminator')
    return text(p,n)
  }
  const extent = p => [u32(p),u32(p+4),u32(p+8)]
  const blend = p => ({operation:operations[u32(p)],srcFactor:factors[u32(p+4)],dstFactor:factors[u32(p+8)]})
  function colorTarget(format,p) {
    const target = {format:formats[format]}
    if (p) target.blend = {color:blend(p),alpha:blend(p+12)}
    return target
  }
  function textureLayout(linear) {
    return own(device.createBindGroupLayout({entries:[
      {binding:0, visibility:GPUShaderStage.FRAGMENT, sampler:{type:linear ? 'filtering' : 'non-filtering'}},
      {binding:1, visibility:GPUShaderStage.FRAGMENT, texture:{sampleType:linear ? 'float' : 'unfilterable-float'}}
    ]}))
  }
  function beginScene(encoder,color,resolve,z,r,g,b,keepDepth=0) {
    const colorAttachments = color ? [{
      view:get(color), resolveTarget:resolve ? get(resolve) : undefined,
      clearValue:[r,g,b,1], loadOp:'clear', storeOp:resolve ? 'discard' : 'store'
    }] : []
    return own(get(encoder).beginRenderPass({timestampWrites:profile?.timestamps(), colorAttachments, depthStencilAttachment:{
      view:get(z), depthLoadOp:'clear', depthClearValue:1, depthStoreOp:!color || keepDepth ? 'store' : 'discard'
    }}))
  }
  const env = {
    kw_instance: backend => backend === 0 ? own(navigator.gpu) : 0,
    kw_adapter: () => own(adapter),
    kw_device: () => own(device),
    wgpuDeviceGetQueue: () => own(device.queue),
    kw_info(_,out,name,capacity) {
      const limits = device.limits
      view().setBigUint64(out, BigInt(limits.maxBufferSize), true)
      view().setBigUint64(out+8, BigInt(limits.maxStorageBufferBindingSize), true)
      view().setUint32(out+16, limits.maxTextureDimension2D, true)
      const label = new TextEncoder().encode(adapter.info?.description || 'WebGPU')
      if (label.length <= capacity) new Uint8Array(memory.buffer,name,label.length).set(label)
      return BigInt(label.length)
    },
    kw_compute_pipeline(_,shader) {
      return own(device.createComputePipeline({layout:'auto',compute:{module:get(shader),entryPoint:'main'}}))
    },
    kw_compute_group(_,pipeline,buffers,n) {
      const entries=Array.from({length:n},(_,binding)=>({binding,resource:{buffer:get(u32(buffers+binding*8))}}))
      return own(device.createBindGroup({layout:get(pipeline).getBindGroupLayout(0),entries}))
    },
    kw_dispatch(encoder,pipeline,group,x,y,z) {
      const pass=get(encoder).beginComputePass({timestampWrites:profile?.timestamps()})
      pass.setPipeline(get(pipeline))
      pass.setBindGroup(0,get(group))
      pass.dispatchWorkgroups(x,y,z)
      pass.end()
    },
    kw_shader: (_,p,n) => own(device.createShaderModule({code:text(p,n)})),
    // The repr(C) descriptors in sys.blood use u64 lengths even on wasm32.
    // The first 24 bytes hold the extension pointer and padded StringView.
    wgpuDeviceCreateBuffer: (_,p) => own(device.createBuffer({usage:u64(p+24), size:u64(p+32)})),
    wgpuDeviceCreateTexture: (_,p) => own(device.createTexture({
      usage:u64(p+24), size:extent(p+36), format:formats[u32(p+48)],
      mipLevelCount:u32(p+52), sampleCount:u32(p+56)
    })),
    kw_depth_texture: (_,w,h,sampleCount) => own(device.createTexture({
      size:[w,h], format:depth, sampleCount, usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    })),
    wgpuTextureCreateView: texture => own(get(texture).createView()),
    wgpuTextureGetMipLevelCount: texture => get(texture).mipLevelCount,
    kw_mip_view(texture,level) {
      const t = get(texture)
      if ((level >>> 0) >= t.mipLevelCount) return 0
      return own(t.createView({dimension:'2d',baseMipLevel:level,mipLevelCount:1,arrayLayerCount:1}))
    },
    wgpuDeviceCreateSampler: (_,p) => own(device.createSampler({
      magFilter:filters[u32(p+36)], minFilter:filters[u32(p+40)], mipmapFilter:filters[u32(p+44)],
      lodMinClamp:view().getFloat32(p+48,true), lodMaxClamp:view().getFloat32(p+52,true)
    })),
    kw_shadow_sampler: () => own(device.createSampler({compare:'less-equal',magFilter:'linear',minFilter:'linear'})),
    kw_texture_layout: () => textureLayout(true),
    kw_blit_layout: (_,filter) => textureLayout(filter === 2),
    kw_texture_group: (_,layout,sampler,tex) => own(device.createBindGroup({layout:get(layout),entries:[
      {binding:0,resource:get(sampler)}, {binding:1,resource:get(tex)}
    ]})),
    kw_pipeline_layout: (_,layout) => own(device.createPipelineLayout({bindGroupLayouts:[get(layout)]})),
    kw_scene_layout(_,shadow) {
      const {VERTEX,FRAGMENT} = GPUShaderStage
      const entries = [
        {binding:0,visibility:VERTEX|FRAGMENT,buffer:{type:'uniform'}},
        {binding:1,visibility:VERTEX,buffer:{type:'read-only-storage'}}
      ]
      if (shadow) entries.push(
        {binding:2,visibility:FRAGMENT,texture:{sampleType:'depth'}},
        {binding:3,visibility:FRAGMENT,sampler:{type:'comparison'}}
      )
      return own(device.createBindGroupLayout({entries}))
    },
    kw_scene_group(_,layout,frame,joints,shadow,sampler) {
      const entries = [{binding:0,resource:{buffer:get(frame)}}, {binding:1,resource:{buffer:get(joints)}}]
      if (shadow) entries.push({binding:2,resource:get(shadow)}, {binding:3,resource:get(sampler)})
      return own(device.createBindGroup({layout:get(layout),entries}))
    },
    kw_scene_pipeline_layout(_,scene,image) {
      const bindGroupLayouts = [get(scene)]
      if (image) bindGroupLayouts.push(get(image))
      return own(device.createPipelineLayout({bindGroupLayouts}))
    },
    kw_pipeline(_,layout,shader,vertices,vs,fs,format,p) {
      if (vertices !== 0) throw Error('Only fullscreen pipelines are supported by kw_pipeline on WebGPU')
      const module = get(shader)
      return own(device.createRenderPipeline({
        layout:get(layout), vertex:{module,entryPoint:cstring(vs)},
        fragment:{module,entryPoint:cstring(fs),targets:[colorTarget(format,p)]}
      }))
    },
    kw_scene_pipeline(_,layout,shader,kind,vs,fs,format,count,p) {
      const module = get(shader), solid = kind < 2
      return own(device.createRenderPipeline({
        layout:get(layout),
        vertex:{module,entryPoint:cstring(vs),buffers:layouts[kind]},
        fragment:fs ? {module,entryPoint:cstring(fs),targets:[colorTarget(format,p)]} : undefined,
        primitive:{cullMode:solid && fs ? 'back' : 'none'},
        depthStencil:{format:depth,depthWriteEnabled:solid,depthCompare:'less-equal'},
        multisample:{count}
      }))
    },
    wgpuQueueWriteBuffer(queue,buffer,offset,p,n) {
      get(queue).writeBuffer(get(buffer),Number(offset),memory.buffer,p,n)
    },
    wgpuQueueWriteTexture(queue,to,p,n,layout,size) {
      get(queue).writeTexture({
        texture:get(u32(to)), mipLevel:u32(to+4), origin:extent(to+8)
      },new Uint8Array(memory.buffer,p,n),{
        offset:u64(layout), bytesPerRow:u32(layout+8), rowsPerImage:u32(layout+12)
      },extent(size))
    },
    wgpuDeviceCreateCommandEncoder: () => own(device.createCommandEncoder()),
    kw_begin_pass: (encoder,color,clear,r,g,b,a) => own(get(encoder).beginRenderPass({colorAttachments:[{
      view:get(color), clearValue:[r,g,b,a], loadOp:clear ? 'clear' : 'load', storeOp:'store'
    }]})),
    kw_begin_scene:beginScene,
    kw_begin_scene_with_depth:beginScene,
    wgpuRenderPassEncoderSetPipeline: (pass,pipeline) => get(pass).setPipeline(get(pipeline)),
    wgpuRenderPassEncoderSetBindGroup(pass,index,group,count,p) {
      get(pass).setBindGroup(index,get(group),count ? new Uint32Array(memory.buffer,p,count) : undefined)
    },
    wgpuRenderPassEncoderSetVertexBuffer(pass,slot,buffer,offset,n) {
      get(pass).setVertexBuffer(slot,get(buffer),Number(offset),Number(n))
    },
    wgpuRenderPassEncoderSetIndexBuffer(pass,buffer,format,offset,n) {
      get(pass).setIndexBuffer(get(buffer),format === 2 ? 'uint32' : 'uint16',Number(offset),Number(n))
    },
    wgpuRenderPassEncoderDraw: (p,n,count,first,base) => { profile?.draw(n,count); get(p).draw(n,count,first,base) },
    wgpuRenderPassEncoderDrawIndexed: (p,n,count,first,base,start) => { profile?.draw(n,count); get(p).drawIndexed(n,count,first,base,start) },
    wgpuRenderPassEncoderDrawIndexedIndirect(pass,args,offset) {
      const buffer=get(args)
      profile?.indirect(buffer,Number(offset))
      get(pass).drawIndexedIndirect(buffer,Number(offset))
    },
    wgpuRenderPassEncoderEnd: pass => get(pass).end(),
    wgpuCommandEncoderFinish(encoder) {
      profile?.finish(get(encoder))
      return own(get(encoder).finish())
    },
    wgpuQueueSubmit(queue,count,p) {
      // @ptr [CommandBuffer] is an array of Blood's transparent u64 fields.
      const commands = []
      for (let i=0; i<count; i++) commands.push(get(u32(p+i*8)))
      get(queue).submit(commands)
      profile?.submitted()
    }
  }
  for (const kind of ['Instance','Adapter','Device','Queue','Buffer','Texture','TextureView','Sampler',
    'ComputePipeline','ShaderModule','BindGroupLayout','PipelineLayout','BindGroup','RenderPipeline','CommandEncoder',
    'RenderPassEncoder','CommandBuffer']) env['wgpu'+kind+'Release'] = release
  return {
    env,
    attach(wasmMemory) { memory = wasmMemory },
    withView(textureView, draw) {
      const handle = own(textureView)
      try { return draw(handle) } finally { release(handle) }
    }
  }
}
