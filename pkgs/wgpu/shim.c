// Blood の FFI で書けない部分だけの薄い層。
//  - 記述子の中から別の記述子を指すもの（パイプライン、バインドグループ、パス）
//  - 値渡しのコールバック情報と非同期の結果待ち（アダプター、デバイス、マップ）
// 描画中に毎回呼ぶ関数はここを通さず、Blood から webgpu.h の関数を直接呼ぶ。
#include <stdint.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <webgpu/webgpu.h>
#include <webgpu/wgpu.h>

// ---- エラー -------------------------------------------------------------

static _Atomic uint32_t error_count;

static void on_error(WGPUDevice const *device, WGPUErrorType type, WGPUStringView message,
                     void *u1, void *u2) {
    (void)device; (void)u1; (void)u2;
    error_count++;
    fprintf(stderr, "wgpu error %d: %.*s\n", (int)type, (int)message.length, message.data);
}

/// これまでに届いた検証エラーの数。
uint32_t kw_error_count(void) { return error_count; }

// ---- 作成 ---------------------------------------------------------------

WGPUInstance kw_instance(uint32_t backend) {
    if (!backend) return wgpuCreateInstance(NULL);
    WGPUInstanceExtras extras = {
        .chain = {.sType = WGPUSType_InstanceExtras},
        .backends = backend == 1 ? WGPUInstanceBackend_Vulkan : WGPUInstanceBackend_GL,
    };
    return wgpuCreateInstance(&(WGPUInstanceDescriptor){.nextInChain = &extras.chain});
}

static void on_adapter(WGPURequestAdapterStatus status, WGPUAdapter adapter,
                       WGPUStringView message, void *out, void *done) {
    if (status == WGPURequestAdapterStatus_Success) {
        *(WGPUAdapter *)out = adapter;
    } else {
        fprintf(stderr, "wgpu adapter: %.*s\n", (int)message.length, message.data);
    }
    atomic_store((_Atomic int *)done, 1);
}

/// `surface` は NULL でもよい（画面なし）。見つからなければ NULL。
WGPUAdapter kw_adapter(WGPUInstance instance, WGPUSurface surface,
                       uint32_t power, uint32_t fallback) {
    WGPUAdapter adapter = NULL;
    _Atomic int done = 0;
    WGPURequestAdapterOptions options = {
        .featureLevel = WGPUFeatureLevel_Core,
        .powerPreference = power == 1 ? WGPUPowerPreference_LowPower :
                           power == 2 ? WGPUPowerPreference_HighPerformance : WGPUPowerPreference_Undefined,
        .forceFallbackAdapter = fallback != 0,
        .compatibleSurface = surface,
    };
    wgpuInstanceRequestAdapter(instance, &options, (WGPURequestAdapterCallbackInfo){
        .mode = WGPUCallbackMode_AllowProcessEvents,
        .callback = on_adapter, .userdata1 = &adapter, .userdata2 = &done,
    });
    while (!done) wgpuInstanceProcessEvents(instance);
    return adapter;
}

static void on_device(WGPURequestDeviceStatus status, WGPUDevice device,
                      WGPUStringView message, void *out, void *done) {
    if (status == WGPURequestDeviceStatus_Success) {
        *(WGPUDevice *)out = device;
    } else {
        fprintf(stderr, "wgpu device: %.*s\n", (int)message.length, message.data);
    }
    atomic_store((_Atomic int *)done, 1);
}

/// アダプターの上限をそのまま要求する。作れなければ NULL。
WGPUDevice kw_device(WGPUInstance instance, WGPUAdapter adapter) {
    WGPUDevice device = NULL;
    _Atomic int done = 0;
    WGPULimits limits = {0};
    if (wgpuAdapterGetLimits(adapter, &limits) != WGPUStatus_Success) return NULL;
    limits.nextInChain = NULL;
    WGPUDeviceDescriptor desc = {
        .requiredLimits = &limits,
        .deviceLostCallbackInfo = {.mode = WGPUCallbackMode_AllowSpontaneous},
        .uncapturedErrorCallbackInfo = {.callback = on_error},
    };
    wgpuAdapterRequestDevice(adapter, &desc, (WGPURequestDeviceCallbackInfo){
        .mode = WGPUCallbackMode_AllowProcessEvents,
        .callback = on_device, .userdata1 = &device, .userdata2 = &done,
    });
    while (!done) wgpuInstanceProcessEvents(instance);
    return device;
}

// RawInfo と同じ並び。可変長の名前は別の領域に写してから、C 側の情報を解放する。
typedef struct {
    uint64_t buffer_size, storage_size;
    uint32_t dimension, backend, kind, vendor_id, device_id;
} KwInfo;

size_t kw_info(WGPUAdapter adapter, KwInfo *out, uint8_t *name, size_t capacity) {
    WGPUAdapterInfo info = {0};
    WGPULimits limits = {0};
    if (wgpuAdapterGetLimits(adapter, &limits) != WGPUStatus_Success ||
        wgpuAdapterGetInfo(adapter, &info) != WGPUStatus_Success) return SIZE_MAX;
    *out = (KwInfo){
        .buffer_size = limits.maxBufferSize,
        .storage_size = limits.maxStorageBufferBindingSize,
        .dimension = limits.maxTextureDimension2D,
        .backend = info.backendType, .kind = info.adapterType,
        .vendor_id = info.vendorID, .device_id = info.deviceID,
    };
    size_t len = info.device.length;
    if (len && len <= capacity) memcpy(name, info.device.data, len);
    wgpuAdapterInfoFreeMembers(info);
    return len;
}

WGPUShaderModule kw_shader(WGPUDevice device, const char *code, size_t length) {
    WGPUShaderSourceWGSL source = {
        .chain = {.sType = WGPUSType_ShaderSourceWGSL},
        .code = {.data = code, .length = length},
    };
    return wgpuDeviceCreateShaderModule(device, &(WGPUShaderModuleDescriptor){
        .nextInChain = &source.chain,
    });
}

/// サンプラー (0) とテクスチャ (1) を断片シェーダーに渡すグループ。
WGPUBindGroupLayout kw_blit_layout(WGPUDevice device, uint32_t filter) {
    const int linear = filter == WGPUFilterMode_Linear;
    WGPUBindGroupLayoutEntry entries[2] = {
        {.binding = 0, .visibility = WGPUShaderStage_Fragment,
         .sampler = {.type = linear ? WGPUSamplerBindingType_Filtering : WGPUSamplerBindingType_NonFiltering}},
        {.binding = 1, .visibility = WGPUShaderStage_Fragment,
         .texture = {.sampleType = linear ? WGPUTextureSampleType_Float : WGPUTextureSampleType_UnfilterableFloat,
                     .viewDimension = WGPUTextureViewDimension_2D}},
    };
    return wgpuDeviceCreateBindGroupLayout(device, &(WGPUBindGroupLayoutDescriptor){
        .entryCount = 2, .entries = entries,
    });
}

WGPUBindGroupLayout kw_texture_layout(WGPUDevice device) {
    return kw_blit_layout(device, WGPUFilterMode_Linear);
}

// 読み書きするレベルが重ならないよう、1段だけのビューを作る。
WGPUTextureView kw_mip_view(WGPUTexture texture, uint32_t level) {
    if (level >= wgpuTextureGetMipLevelCount(texture)) return NULL;
    WGPUTextureViewDescriptor desc = WGPU_TEXTURE_VIEW_DESCRIPTOR_INIT;
    desc.dimension = WGPUTextureViewDimension_2D;
    desc.baseMipLevel = level;
    desc.mipLevelCount = 1;
    desc.arrayLayerCount = 1;
    return wgpuTextureCreateView(texture, &desc);
}

WGPUPipelineLayout kw_pipeline_layout(WGPUDevice device, WGPUBindGroupLayout group) {
    return wgpuDeviceCreatePipelineLayout(device, &(WGPUPipelineLayoutDescriptor){
        .bindGroupLayoutCount = 1, .bindGroupLayouts = &group,
    });
}

WGPUBindGroup kw_texture_group(WGPUDevice device, WGPUBindGroupLayout layout,
                               WGPUSampler sampler, WGPUTextureView view) {
    WGPUBindGroupEntry entries[2] = {
        {.binding = 0, .sampler = sampler},
        {.binding = 1, .textureView = view},
    };
    return wgpuDeviceCreateBindGroup(device, &(WGPUBindGroupDescriptor){
        .layout = layout, .entryCount = 2, .entries = entries,
    });
}

/// Blood 側の `POST_NEAREST` と同じ数字。
enum { POST_NEAREST = 2 };

// 画面全体の処理。各パスは同じ設定とサンプラーを使い、2枚目はブルームかカメラの深度。
WGPUBindGroupLayout kw_post_layout(WGPUDevice device, uint32_t depth_samples) {
    WGPUBindGroupLayoutEntry entries[4] = {
        {.binding = 0, .visibility = WGPUShaderStage_Fragment,
         .buffer = {.type = WGPUBufferBindingType_Uniform, .minBindingSize = 32}},
        {.binding = 1, .visibility = WGPUShaderStage_Fragment,
         .sampler = {.type = WGPUSamplerBindingType_Filtering}},
        {.binding = 2, .visibility = WGPUShaderStage_Fragment,
         .texture = {.sampleType = WGPUTextureSampleType_Float, .viewDimension = WGPUTextureViewDimension_2D}},
    };
    entries[3] = entries[2];
    entries[3].binding = 3;
    if (depth_samples == POST_NEAREST) {
        // R32Float は補間できない。
        entries[3].texture.sampleType = WGPUTextureSampleType_UnfilterableFloat;
    } else if (depth_samples) {
        entries[3].texture.sampleType = WGPUTextureSampleType_Depth;
        entries[3].texture.multisampled = depth_samples > 1;
    }
    return wgpuDeviceCreateBindGroupLayout(device, &(WGPUBindGroupLayoutDescriptor){
        .entryCount = 4, .entries = entries,
    });
}

WGPUBindGroup kw_post_group(WGPUDevice device, WGPUBindGroupLayout layout, WGPUBuffer params,
                            WGPUSampler sampler, WGPUTextureView image, WGPUTextureView aux) {
    WGPUBindGroupEntry entries[4] = {
        {.binding = 0, .buffer = params, .size = 32},
        {.binding = 1, .sampler = sampler},
        {.binding = 2, .textureView = image},
        {.binding = 3, .textureView = aux},
    };
    return wgpuDeviceCreateBindGroup(device, &(WGPUBindGroupDescriptor){
        .layout = layout, .entryCount = 4, .entries = entries,
    });
}

/// 頂点の並び。Blood 側の `VertexLayout` と同じ数字。
enum { VERTICES_NONE = 0, VERTICES_F32 = 1, VERTICES_PACKED = 2, VERTICES_ATLAS = 3 };

/// `blend` は {色: 演算, 元, 先, アルファ: 演算, 元, 先} の6個。NULL なら混ぜない。
WGPURenderPipeline kw_pipeline(WGPUDevice device, WGPUPipelineLayout layout,
                               WGPUShaderModule shader, uint32_t vertices,
                               const char *vs, const char *fs,
                               uint32_t format, const uint32_t *blend) {
    // x, y, u, v, r, g, b, a（f32 が8個、32バイト）
    static const WGPUVertexAttribute f32_attributes[3] = {
        {.format = WGPUVertexFormat_Float32x2, .offset = 0, .shaderLocation = 0},
        {.format = WGPUVertexFormat_Float32x2, .offset = 8, .shaderLocation = 1},
        {.format = WGPUVertexFormat_Float32x4, .offset = 16, .shaderLocation = 2},
    };
    // x, y, u, v と RGBA8（20バイト）
    static const WGPUVertexAttribute packed_attributes[3] = {
        {.format = WGPUVertexFormat_Float32x2, .offset = 0, .shaderLocation = 0},
        {.format = WGPUVertexFormat_Float32x2, .offset = 8, .shaderLocation = 1},
        {.format = WGPUVertexFormat_Unorm8x4, .offset = 16, .shaderLocation = 2},
    };
    // 既存の頂点は書き換えず、アトラスにまとめるときだけ矩形を別の列で渡す。
    static const WGPUVertexAttribute region = {
        .format = WGPUVertexFormat_Uint16x4, .offset = 0, .shaderLocation = 3,
    };
    int packed = vertices == VERTICES_PACKED || vertices == VERTICES_ATLAS;
    WGPUVertexBufferLayout buffers[2] = {
        {.stepMode = WGPUVertexStepMode_Vertex, .arrayStride = packed ? 20 : 32,
         .attributeCount = 3, .attributes = packed ? packed_attributes : f32_attributes},
        {.stepMode = WGPUVertexStepMode_Vertex, .arrayStride = 8,
         .attributeCount = 1, .attributes = &region},
    };
    WGPUBlendState state;
    if (blend) {
        state = (WGPUBlendState){
            .color = {.operation = blend[0], .srcFactor = blend[1], .dstFactor = blend[2]},
            .alpha = {.operation = blend[3], .srcFactor = blend[4], .dstFactor = blend[5]},
        };
    }
    WGPUColorTargetState target = {
        .format = format, .blend = blend ? &state : NULL, .writeMask = WGPUColorWriteMask_All,
    };
    WGPUFragmentState fragment = {
        .module = shader, .entryPoint = {fs, WGPU_STRLEN}, .targetCount = 1, .targets = &target,
    };
    return wgpuDeviceCreateRenderPipeline(device, &(WGPURenderPipelineDescriptor){
        .layout = layout,
        .vertex = {.module = shader, .entryPoint = {vs, WGPU_STRLEN},
                   .bufferCount = vertices == VERTICES_NONE ? 0 : (vertices == VERTICES_ATLAS ? 2 : 1),
                   .buffers = buffers},
        .primitive = {.topology = WGPUPrimitiveTopology_TriangleList},
        .multisample = {.count = 1, .mask = 0xFFFFFFFF},
        .fragment = &fragment,
    });
}

/// `clear` が 0 なら前の内容に重ねる。
WGPURenderPassEncoder kw_begin_pass(WGPUCommandEncoder encoder, WGPUTextureView view,
                                    uint32_t clear, float r, float g, float b, float a) {
    WGPURenderPassColorAttachment color = {
        .view = view, .depthSlice = WGPU_DEPTH_SLICE_UNDEFINED,
        .loadOp = clear ? WGPULoadOp_Clear : WGPULoadOp_Load,
        .storeOp = WGPUStoreOp_Store, .clearValue = {r, g, b, a},
    };
    return wgpuCommandEncoderBeginRenderPass(encoder, &(WGPURenderPassDescriptor){
        .colorAttachmentCount = 1, .colorAttachments = &color,
    });
}

// ---- 3D -----------------------------------------------------------------

/// 影は32ビットの深度をそのまま使う。画面の深度も同じ形式にそろえる。
static const WGPUTextureFormat DEPTH = WGPUTextureFormat_Depth32Float;

WGPUTexture kw_depth_texture(WGPUDevice device, uint32_t width, uint32_t height, uint32_t samples) {
    return wgpuDeviceCreateTexture(device, &(WGPUTextureDescriptor){
        .usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding,
        .dimension = WGPUTextureDimension_2D, .size = {width, height, 1},
        .format = DEPTH, .mipLevelCount = 1, .sampleCount = samples,
    });
}

/// 影の深度と比べた結果を、隣と混ぜて返すサンプラー。
WGPUSampler kw_shadow_sampler(WGPUDevice device) {
    return wgpuDeviceCreateSampler(device, &(WGPUSamplerDescriptor){
        .addressModeU = WGPUAddressMode_ClampToEdge, .addressModeV = WGPUAddressMode_ClampToEdge,
        .addressModeW = WGPUAddressMode_ClampToEdge,
        .magFilter = WGPUFilterMode_Linear, .minFilter = WGPUFilterMode_Linear,
        .compare = WGPUCompareFunction_LessEqual, .maxAnisotropy = 1,
    });
}

/// 場面のグループ。0: カメラや光、1: 骨の行列、2: 影の深度、3: 影のサンプラー。
/// 影を描く側は、描いている途中の深度を読めないので 2 と 3 を持たない。
WGPUBindGroupLayout kw_scene_layout(WGPUDevice device, uint32_t shadow) {
    WGPUBindGroupLayoutEntry entries[4] = {
        {.binding = 0, .visibility = WGPUShaderStage_Vertex | WGPUShaderStage_Fragment,
         .buffer = {.type = WGPUBufferBindingType_Uniform}},
        {.binding = 1, .visibility = WGPUShaderStage_Vertex,
         .buffer = {.type = WGPUBufferBindingType_ReadOnlyStorage}},
        {.binding = 2, .visibility = WGPUShaderStage_Fragment,
         .texture = {.sampleType = WGPUTextureSampleType_Depth,
                     .viewDimension = WGPUTextureViewDimension_2D}},
        {.binding = 3, .visibility = WGPUShaderStage_Fragment,
         .sampler = {.type = WGPUSamplerBindingType_Comparison}},
    };
    return wgpuDeviceCreateBindGroupLayout(device, &(WGPUBindGroupLayoutDescriptor){
        .entryCount = shadow ? 4 : 2, .entries = entries,
    });
}

/// `shadow` が NULL なら影の2つを入れない。
WGPUBindGroup kw_scene_group(WGPUDevice device, WGPUBindGroupLayout layout, WGPUBuffer frame,
                             WGPUBuffer joints, WGPUTextureView shadow, WGPUSampler sampler) {
    WGPUBindGroupEntry entries[4] = {
        {.binding = 0, .buffer = frame, .size = WGPU_WHOLE_SIZE},
        {.binding = 1, .buffer = joints, .size = WGPU_WHOLE_SIZE},
        {.binding = 2, .textureView = shadow},
        {.binding = 3, .sampler = sampler},
    };
    return wgpuDeviceCreateBindGroup(device, &(WGPUBindGroupDescriptor){
        .layout = layout, .entryCount = shadow ? 4 : 2, .entries = entries,
    });
}

/// `image` が NULL なら、場面のグループだけ。
WGPUPipelineLayout kw_scene_pipeline_layout(WGPUDevice device, WGPUBindGroupLayout scene,
                                            WGPUBindGroupLayout image) {
    WGPUBindGroupLayout groups[2] = {scene, image};
    return wgpuDeviceCreatePipelineLayout(device, &(WGPUPipelineLayoutDescriptor){
        .bindGroupLayoutCount = image ? 2 : 1, .bindGroupLayouts = groups,
    });
}

/// 描くものの種類。Blood 側の `DRAW_*` と同じ数字。
enum { DRAW_MESH = 0, DRAW_SKINNED = 1, DRAW_SKY = 2, DRAW_SPARKS = 3 };

/// `fs` が NULL なら影（深度だけ）。`blend` は `kw_pipeline` と同じ並び。
WGPURenderPipeline kw_scene_pipeline(WGPUDevice device, WGPUPipelineLayout layout,
                                     WGPUShaderModule shader, uint32_t kind, const char *vs,
                                     const char *fs, uint32_t format, uint32_t samples,
                                     const uint32_t *blend) {
    // 位置、法線、UV、骨の番号、重み
    static const WGPUVertexAttribute mesh[5] = {
        {.format = WGPUVertexFormat_Float32x3, .offset = 0, .shaderLocation = 0},
        {.format = WGPUVertexFormat_Float32x3, .offset = 12, .shaderLocation = 1},
        {.format = WGPUVertexFormat_Float32x2, .offset = 24, .shaderLocation = 2},
        {.format = WGPUVertexFormat_Uint8x4, .offset = 32, .shaderLocation = 8},
        {.format = WGPUVertexFormat_Unorm16x4, .offset = 36, .shaderLocation = 9},
    };
    // 変換の上3行、色、骨の始まりと材質
    static const WGPUVertexAttribute thing[5] = {
        {.format = WGPUVertexFormat_Float32x4, .offset = 0, .shaderLocation = 3},
        {.format = WGPUVertexFormat_Float32x4, .offset = 16, .shaderLocation = 4},
        {.format = WGPUVertexFormat_Float32x4, .offset = 32, .shaderLocation = 5},
        {.format = WGPUVertexFormat_Unorm8x4, .offset = 48, .shaderLocation = 6},
        {.format = WGPUVertexFormat_Uint32x2, .offset = 52, .shaderLocation = 7},
    };
    // 中心と半分の大きさ、色
    static const WGPUVertexAttribute spark[2] = {
        {.format = WGPUVertexFormat_Float32x4, .offset = 0, .shaderLocation = 0},
        {.format = WGPUVertexFormat_Unorm8x4, .offset = 16, .shaderLocation = 1},
    };
    int skinned = kind == DRAW_SKINNED;
    WGPUVertexBufferLayout buffers[2] = {
        {.stepMode = WGPUVertexStepMode_Vertex, .arrayStride = skinned ? 44 : 32,
         .attributeCount = skinned ? 5 : 3, .attributes = mesh},
        {.stepMode = WGPUVertexStepMode_Instance, .arrayStride = 64,
         .attributeCount = 5, .attributes = thing},
    };
    if (kind == DRAW_SPARKS) {
        buffers[0] = (WGPUVertexBufferLayout){
            .stepMode = WGPUVertexStepMode_Instance, .arrayStride = 20,
            .attributeCount = 2, .attributes = spark,
        };
    }
    int solid = kind == DRAW_MESH || kind == DRAW_SKINNED;
    WGPUBlendState state;
    if (blend) {
        state = (WGPUBlendState){
            .color = {.operation = blend[0], .srcFactor = blend[1], .dstFactor = blend[2]},
            .alpha = {.operation = blend[3], .srcFactor = blend[4], .dstFactor = blend[5]},
        };
    }
    WGPUColorTargetState target = {
        .format = format, .blend = blend ? &state : NULL, .writeMask = WGPUColorWriteMask_All,
    };
    WGPUFragmentState fragment = {
        .module = shader, .entryPoint = {fs, WGPU_STRLEN}, .targetCount = 1, .targets = &target,
    };
    return wgpuDeviceCreateRenderPipeline(device, &(WGPURenderPipelineDescriptor){
        .layout = layout,
        .vertex = {.module = shader, .entryPoint = {vs, WGPU_STRLEN},
                   .bufferCount = solid ? 2 : kind == DRAW_SPARKS ? 1 : 0, .buffers = buffers},
        // 影は薄い板の裏からも落ちるので、両面を描く。
        .primitive = {.topology = WGPUPrimitiveTopology_TriangleList,
                      .cullMode = solid && fs ? WGPUCullMode_Back : WGPUCullMode_None},
        .depthStencil = &(WGPUDepthStencilState){
            .format = DEPTH,
            .depthWriteEnabled = solid ? WGPUOptionalBool_True : WGPUOptionalBool_False,
            .depthCompare = WGPUCompareFunction_LessEqual,
            .stencilFront = {.compare = WGPUCompareFunction_Always},
            .stencilBack = {.compare = WGPUCompareFunction_Always},
        },
        .multisample = {.count = samples, .mask = 0xFFFFFFFF},
        .fragment = fs ? &fragment : NULL,
    });
}

/// 深度つきのパス。色も深度も消してから始める。`color` が NULL なら影で、深度を残す。
/// `resolve` があれば、`color` を平らにならして書き出す。後処理で使う時だけカメラの深度を残す。
WGPURenderPassEncoder kw_begin_scene_with_depth(WGPUCommandEncoder encoder, WGPUTextureView color,
                                                WGPUTextureView resolve, WGPUTextureView depth,
                                                float r, float g, float b, uint32_t keep_depth) {
    WGPURenderPassColorAttachment to = {
        .view = color, .resolveTarget = resolve, .depthSlice = WGPU_DEPTH_SLICE_UNDEFINED,
        .loadOp = WGPULoadOp_Clear, .storeOp = resolve ? WGPUStoreOp_Discard : WGPUStoreOp_Store,
        .clearValue = {r, g, b, 1.0},
    };
    return wgpuCommandEncoderBeginRenderPass(encoder, &(WGPURenderPassDescriptor){
        .colorAttachmentCount = color ? 1 : 0, .colorAttachments = &to,
        .depthStencilAttachment = &(WGPURenderPassDepthStencilAttachment){
            .view = depth, .depthLoadOp = WGPULoadOp_Clear, .depthClearValue = 1.0f,
            .depthStoreOp = color && !keep_depth ? WGPUStoreOp_Discard : WGPUStoreOp_Store,
        },
    });
}

WGPURenderPassEncoder kw_begin_scene(WGPUCommandEncoder encoder, WGPUTextureView color,
                                     WGPUTextureView resolve, WGPUTextureView depth,
                                     float r, float g, float b) {
    return kw_begin_scene_with_depth(encoder, color, resolve, depth, r, g, b, 0);
}

// ---- 読み戻し -----------------------------------------------------------

static void on_map(WGPUMapAsyncStatus status, WGPUStringView message, void *ok, void *done) {
    if (status == WGPUMapAsyncStatus_Success) {
        *(int *)ok = 1;
    } else {
        fprintf(stderr, "wgpu map: %.*s\n", (int)message.length, message.data);
    }
    atomic_store((_Atomic int *)done, 1);
}

/// GPU を待って `out` にバッファの先頭 `size` バイトを写す。写せなければ 0。
uint32_t kw_read_buffer(WGPUDevice device, WGPUBuffer buffer, uint8_t *out, size_t size) {
    int ok = 0;
    _Atomic int done = 0;
    wgpuBufferMapAsync(buffer, WGPUMapMode_Read, 0, size, (WGPUBufferMapCallbackInfo){
        .mode = WGPUCallbackMode_AllowSpontaneous,
        .callback = on_map, .userdata1 = &ok, .userdata2 = &done,
    });
#ifdef __APPLE__
    // Metal では待つ指定の poll が、終わった後も数 ms 戻らない。
    while (wgpuDevicePoll(device, 0, NULL), !done) nanosleep(&(struct timespec){.tv_nsec = 50000}, NULL);
#else
    while (!done) wgpuDevicePoll(device, 1, NULL);
#endif
    if (!ok) return 0;
    const void *data = wgpuBufferGetConstMappedRange(buffer, 0, size);
    if (data) memcpy(out, data, size);
    wgpuBufferUnmap(buffer);
    return data != NULL;
}

uint32_t kw_read_f32(WGPUDevice device, WGPUBuffer buffer, float *out, size_t count) {
    return kw_read_buffer(device, buffer, (uint8_t *)out, count * sizeof(float));
}

// ---- コンピュート。main とグループ 0 の連番のバッファを使う。 ---------------

WGPUComputePipeline kw_compute_pipeline(WGPUDevice device, WGPUShaderModule shader) {
    return wgpuDeviceCreateComputePipeline(device, &(WGPUComputePipelineDescriptor){
        .compute = {.module = shader, .entryPoint = {"main", 4}},
    });
}

WGPUBindGroup kw_compute_group(WGPUDevice device, WGPUComputePipeline pipeline,
                               const WGPUBuffer *buffers, size_t count) {
    WGPUBindGroupEntry entries[16] = {0};
    if (count > sizeof(entries) / sizeof(entries[0])) return NULL;
    WGPUBindGroupLayout layout = wgpuComputePipelineGetBindGroupLayout(pipeline, 0);
    if (!layout) return NULL;
    for (size_t i = 0; i < count; ++i) {
        entries[i].binding = (uint32_t)i;
        entries[i].buffer = buffers[i];
        entries[i].size = wgpuBufferGetSize(buffers[i]);
    }
    WGPUBindGroup group = wgpuDeviceCreateBindGroup(device, &(WGPUBindGroupDescriptor){
        .layout = layout, .entryCount = count, .entries = entries,
    });
    wgpuBindGroupLayoutRelease(layout);
    return group;
}

void kw_dispatch(WGPUCommandEncoder encoder, WGPUComputePipeline pipeline,
                 WGPUBindGroup group, uint32_t x, uint32_t y, uint32_t z) {
    WGPUComputePassEncoder pass = wgpuCommandEncoderBeginComputePass(encoder, NULL);
    wgpuComputePassEncoderSetPipeline(pass, pipeline);
    wgpuComputePassEncoderSetBindGroup(pass, 0, group, 0, NULL);
    wgpuComputePassEncoderDispatchWorkgroups(pass, x, y, z);
    wgpuComputePassEncoderEnd(pass);
    wgpuComputePassEncoderRelease(pass);
}
