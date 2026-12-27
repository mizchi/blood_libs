// Blood の FFI で書けない部分だけの薄い層。
//  - Objective-C のメッセージ、記述子、値渡しの構造体
//  - 返すオブジェクトは +1 の参照。Blood 側が bmtl_release で 1 回だけ放す
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>

#define KEEP(x) ((uint64_t)(__bridge_retained void *)(x))
#define AS(type, h) ((__bridge type)(void *)(h))

static _Thread_local char last_error[8192];

static uint64_t failed(NSError *error, const char *fallback) {
    const char *text = error.localizedDescription.UTF8String;
    strlcpy(last_error, text ? text : fallback, sizeof last_error);
    return 0;
}

static size_t copy_text(NSString *text, uint8_t *out, size_t capacity) {
    NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
    if (data.length && data.length <= capacity) memcpy(out, data.bytes, data.length);
    return data.length;
}

size_t bmtl_error(uint8_t *out, size_t capacity) {
    size_t n = strlen(last_error);
    if (n > capacity) n = capacity;
    memcpy(out, last_error, n);
    return n;
}

void bmtl_release(uint64_t h) { if (h) CFRelease((void *)h); }

// ---- デバイス -----------------------------------------------------------

typedef struct {
    uint64_t registry_id, max_buffer_length, working_set, threadgroup_memory;
    uint64_t threads_w, threads_h, threads_d;
    uint32_t unified, family;
} Info;

uint64_t bmtl_device(void) { return KEEP(MTLCreateSystemDefaultDevice()); }

size_t bmtl_device_name(uint64_t d, uint8_t *out, size_t capacity) {
    @autoreleasepool { return copy_text(AS(id<MTLDevice>, d).name, out, capacity); }
}

void bmtl_device_info(uint64_t h, Info *out) {
    id<MTLDevice> d = AS(id<MTLDevice>, h);
    MTLSize t = d.maxThreadsPerThreadgroup;
    uint32_t family = 0;
    for (uint32_t f = 1; f <= 20; f++) if ([d supportsFamily:(MTLGPUFamily)(1000 + f)]) family = f;
    *out = (Info){d.registryID, d.maxBufferLength, d.recommendedMaxWorkingSetSize, d.maxThreadgroupMemoryLength,
                  t.width, t.height, t.depth, d.hasUnifiedMemory, family};
}

uint64_t bmtl_allocated(uint64_t d) { return AS(id<MTLDevice>, d).currentAllocatedSize; }
uint64_t bmtl_queue(uint64_t d) { return KEEP([AS(id<MTLDevice>, d) newCommandQueue]); }

// ---- バッファ -----------------------------------------------------------

uint64_t bmtl_buffer(uint64_t d, uint64_t length, uint32_t private_) {
    return KEEP([AS(id<MTLDevice>, d) newBufferWithLength:length
                                                  options:private_ ? MTLResourceStorageModePrivate : MTLResourceStorageModeShared]);
}
uint64_t bmtl_buffer_length(uint64_t b) { return AS(id<MTLBuffer>, b).length; }
uint32_t bmtl_buffer_shared(uint64_t b) { return AS(id<MTLBuffer>, b).storageMode == MTLStorageModeShared; }
void bmtl_buffer_write(uint64_t b, uint64_t offset, uint64_t size, const void *data, size_t count) {
    if (count) memcpy((uint8_t *)AS(id<MTLBuffer>, b).contents + offset, data, count * size);
}
void bmtl_buffer_read(uint64_t b, uint64_t offset, uint64_t size, void *out, size_t count) {
    if (count) memcpy(out, (uint8_t *)AS(id<MTLBuffer>, b).contents + offset, count * size);
}

// ---- シェーダー ---------------------------------------------------------

uint64_t bmtl_library(uint64_t d, uint32_t fast_math, const uint8_t *source, size_t length) {
    @autoreleasepool {
        NSString *text = [[NSString alloc] initWithBytes:source length:length encoding:NSUTF8StringEncoding];
        MTLCompileOptions *options = [MTLCompileOptions new];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        options.fastMathEnabled = fast_math;
#pragma clang diagnostic pop
        NSError *error = nil;
        id<MTLLibrary> library = [AS(id<MTLDevice>, d) newLibraryWithSource:text options:options error:&error];
        return library ? KEEP(library) : failed(error, "newLibraryWithSource");
    }
}

size_t bmtl_function_names(uint64_t l, uint8_t *out, size_t capacity) {
    @autoreleasepool {
        return copy_text([AS(id<MTLLibrary>, l).functionNames componentsJoinedByString:@"\n"], out, capacity);
    }
}

/// `constants` は番号、型、値のビットの 3 語ずつ。型は 0 bool、1 int、2 uint、3 float。
uint64_t bmtl_function(uint64_t l, const uint8_t *name, size_t length, const uint32_t *constants, size_t words) {
    @autoreleasepool {
        static const MTLDataType types[] = {MTLDataTypeBool, MTLDataTypeInt, MTLDataTypeUInt, MTLDataTypeFloat};
        NSString *text = [[NSString alloc] initWithBytes:name length:length encoding:NSUTF8StringEncoding];
        id<MTLLibrary> library = AS(id<MTLLibrary>, l);
        // ない名前を定数つきで求めると例外になる。
        if (![library.functionNames containsObject:text]) return failed(nil, "function not found");
        if (!words) return KEEP([library newFunctionWithName:text]);
        MTLFunctionConstantValues *values = [MTLFunctionConstantValues new];
        for (size_t i = 0; i + 2 < words; i += 3) {
            bool flag = constants[i + 2] != 0;
            uint32_t type = constants[i + 1];
            [values setConstantValue:type ? (const void *)&constants[i + 2] : &flag type:types[type] atIndex:constants[i]];
        }
        NSError *error = nil;
        id<MTLFunction> f = [library newFunctionWithName:text constantValues:values error:&error];
        return f ? KEEP(f) : failed(error, "newFunctionWithName");
    }
}

uint64_t bmtl_compute_pipeline(uint64_t d, uint64_t f) {
    @autoreleasepool {
        id<MTLFunction> function = AS(id<MTLFunction>, f);
        if (function.functionType != MTLFunctionTypeKernel) return failed(nil, "not a kernel function");
        NSError *error = nil;
        id<MTLComputePipelineState> p = [AS(id<MTLDevice>, d) newComputePipelineStateWithFunction:function error:&error];
        return p ? KEEP(p) : failed(error, "newComputePipelineState");
    }
}
uint64_t bmtl_pipeline_width(uint64_t p) { return AS(id<MTLComputePipelineState>, p).threadExecutionWidth; }
uint64_t bmtl_pipeline_max(uint64_t p) { return AS(id<MTLComputePipelineState>, p).maxTotalThreadsPerThreadgroup; }

// ---- コマンドバッファ ---------------------------------------------------

uint64_t bmtl_commands(uint64_t q) { @autoreleasepool { return KEEP([AS(id<MTLCommandQueue>, q) commandBuffer]); } }
void bmtl_commit(uint64_t c) { @autoreleasepool { [AS(id<MTLCommandBuffer>, c) commit]; } }
uint32_t bmtl_wait(uint64_t h, double *times, size_t count) {
    @autoreleasepool {
        id<MTLCommandBuffer> c = AS(id<MTLCommandBuffer>, h);
        [c waitUntilCompleted];
        if (count >= 2) { times[0] = c.GPUStartTime; times[1] = c.GPUEndTime; }
        if (c.status == MTLCommandBufferStatusCompleted) return 1;
        failed(c.error, "command buffer");
        return 0;
    }
}

// ---- 計算 ---------------------------------------------------------------

uint64_t bmtl_compute(uint64_t c, uint32_t concurrent) {
    @autoreleasepool {
        return KEEP([AS(id<MTLCommandBuffer>, c) computeCommandEncoderWithDispatchType:concurrent ? MTLDispatchTypeConcurrent : MTLDispatchTypeSerial]);
    }
}
void bmtl_end(uint64_t e) { @autoreleasepool { [AS(id<MTLCommandEncoder>, e) endEncoding]; } }
#define COMPUTE(e) AS(id<MTLComputeCommandEncoder>, e)
void bmtl_compute_buffer(uint64_t e, uint64_t b, uint64_t offset, uint32_t i) { [COMPUTE(e) setBuffer:AS(id<MTLBuffer>, b) offset:offset atIndex:i]; }
void bmtl_compute_bytes(uint64_t e, uint32_t i, uint64_t size, const void *data, size_t count) { [COMPUTE(e) setBytes:data length:count * size atIndex:i]; }
void bmtl_compute_texture(uint64_t e, uint64_t t, uint32_t i) { [COMPUTE(e) setTexture:AS(id<MTLTexture>, t) atIndex:i]; }
void bmtl_compute_sampler(uint64_t e, uint64_t s, uint32_t i) { [COMPUTE(e) setSamplerState:AS(id<MTLSamplerState>, s) atIndex:i]; }
void bmtl_compute_local(uint64_t e, uint64_t length, uint32_t i) { [COMPUTE(e) setThreadgroupMemoryLength:length atIndex:i]; }
void bmtl_compute_barrier(uint64_t e) { [COMPUTE(e) memoryBarrierWithScope:MTLBarrierScopeBuffers | MTLBarrierScopeTextures]; }
void bmtl_dispatch(uint64_t e, uint64_t p, uint32_t groups, uint32_t w, uint32_t h, uint32_t d, uint32_t gw, uint32_t gh, uint32_t gd) {
    @autoreleasepool {
        [COMPUTE(e) setComputePipelineState:AS(id<MTLComputePipelineState>, p)];
        MTLSize size = MTLSizeMake(w, h, d), group = MTLSizeMake(gw, gh, gd);
        if (groups) [COMPUTE(e) dispatchThreadgroups:size threadsPerThreadgroup:group];
        else [COMPUTE(e) dispatchThreads:size threadsPerThreadgroup:group];
    }
}
void bmtl_dispatch_indirect(uint64_t e, uint64_t p, uint64_t b, uint64_t offset, uint32_t gw, uint32_t gh, uint32_t gd) {
    @autoreleasepool {
        [COMPUTE(e) setComputePipelineState:AS(id<MTLComputePipelineState>, p)];
        [COMPUTE(e) dispatchThreadgroupsWithIndirectBuffer:AS(id<MTLBuffer>, b) indirectBufferOffset:offset
                                     threadsPerThreadgroup:MTLSizeMake(gw, gh, gd)];
    }
}

// ---- 写し ---------------------------------------------------------------

uint64_t bmtl_blit(uint64_t c) { @autoreleasepool { return KEEP([AS(id<MTLCommandBuffer>, c) blitCommandEncoder]); } }
#define BLIT(e) AS(id<MTLBlitCommandEncoder>, e)
void bmtl_blit_copy(uint64_t e, uint64_t a, uint64_t from, uint64_t b, uint64_t to, uint64_t size) {
    [BLIT(e) copyFromBuffer:AS(id<MTLBuffer>, a) sourceOffset:from toBuffer:AS(id<MTLBuffer>, b) destinationOffset:to size:size];
}
void bmtl_blit_fill(uint64_t e, uint64_t b, uint64_t offset, uint64_t size, uint32_t value) {
    [BLIT(e) fillBuffer:AS(id<MTLBuffer>, b) range:NSMakeRange(offset, size) value:(uint8_t)value];
}
void bmtl_blit_mipmaps(uint64_t e, uint64_t t) { [BLIT(e) generateMipmapsForTexture:AS(id<MTLTexture>, t)]; }
void bmtl_blit_texture(uint64_t e, uint64_t h, uint64_t b, uint64_t offset, uint64_t row, uint32_t level, uint32_t w, uint32_t rows, uint32_t to_buffer) {
    id<MTLTexture> t = AS(id<MTLTexture>, h);
    MTLSize size = MTLSizeMake(w, rows, 1);
    MTLOrigin zero = MTLOriginMake(0, 0, 0);
    if (to_buffer) {
        [BLIT(e) copyFromTexture:t sourceSlice:0 sourceLevel:level sourceOrigin:zero sourceSize:size
                        toBuffer:AS(id<MTLBuffer>, b) destinationOffset:offset destinationBytesPerRow:row destinationBytesPerImage:row * rows];
    } else {
        [BLIT(e) copyFromBuffer:AS(id<MTLBuffer>, b) sourceOffset:offset sourceBytesPerRow:row sourceBytesPerImage:row * rows sourceSize:size
                      toTexture:t destinationSlice:0 destinationLevel:level destinationOrigin:zero];
    }
}

// ---- 画像 ---------------------------------------------------------------

typedef struct { uint32_t format, width, height, mipmaps, samples, usage, private_; } TextureDesc;

uint64_t bmtl_texture(uint64_t d, const TextureDesc *in) {
    @autoreleasepool {
        MTLTextureDescriptor *t = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:(MTLPixelFormat)in->format
                                                                                     width:in->width height:in->height mipmapped:in->mipmaps];
        t.usage = in->usage;
        t.storageMode = in->private_ ? MTLStorageModePrivate : MTLStorageModeShared;
        if (in->samples > 1) { t.textureType = MTLTextureType2DMultisample; t.sampleCount = in->samples; }
        return KEEP([AS(id<MTLDevice>, d) newTextureWithDescriptor:t]);
    }
}
void bmtl_texture_info(uint64_t h, TextureDesc *out) {
    id<MTLTexture> t = AS(id<MTLTexture>, h);
    *out = (TextureDesc){(uint32_t)t.pixelFormat, (uint32_t)t.width, (uint32_t)t.height, (uint32_t)t.mipmapLevelCount,
                         (uint32_t)t.sampleCount, (uint32_t)t.usage, (t.storageMode != MTLStorageModeShared) | (t.framebufferOnly ? 2 : 0)};
}
void bmtl_texture_write(uint64_t t, uint32_t level, uint32_t w, uint32_t h, uint64_t row, const uint8_t *data, size_t length) {
    (void)length;
    [AS(id<MTLTexture>, t) replaceRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:level withBytes:data bytesPerRow:row];
}
void bmtl_texture_read(uint64_t t, uint32_t level, uint32_t w, uint32_t h, uint64_t row, uint8_t *out, size_t length) {
    (void)length;
    [AS(id<MTLTexture>, t) getBytes:out bytesPerRow:row fromRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:level];
}
uint64_t bmtl_sampler(uint64_t d, uint32_t linear, uint32_t mip, uint32_t address) {
    @autoreleasepool {
        MTLSamplerDescriptor *s = [MTLSamplerDescriptor new];
        s.minFilter = s.magFilter = linear ? MTLSamplerMinMagFilterLinear : MTLSamplerMinMagFilterNearest;
        s.mipFilter = (MTLSamplerMipFilter)mip;
        s.sAddressMode = s.tAddressMode = (MTLSamplerAddressMode)address;
        return KEEP([AS(id<MTLDevice>, d) newSamplerStateWithDescriptor:s]);
    }
}

// ---- 描画 ---------------------------------------------------------------

uint64_t bmtl_render_pipeline(uint64_t d, uint64_t vs, uint64_t fs, uint32_t color, uint32_t depth, uint32_t samples, uint32_t blend) {
    @autoreleasepool {
        id<MTLFunction> v = AS(id<MTLFunction>, vs), f = AS(id<MTLFunction>, fs);
        if (v.functionType != MTLFunctionTypeVertex || f.functionType != MTLFunctionTypeFragment)
            return failed(nil, "expected a vertex and a fragment function");
        MTLRenderPipelineDescriptor *p = [MTLRenderPipelineDescriptor new];
        p.vertexFunction = v;
        p.fragmentFunction = f;
        p.rasterSampleCount = samples;
        p.depthAttachmentPixelFormat = (MTLPixelFormat)depth;
        MTLRenderPipelineColorAttachmentDescriptor *c = p.colorAttachments[0];
        c.pixelFormat = (MTLPixelFormat)color;
        if (blend) {
            c.blendingEnabled = YES;
            c.sourceRGBBlendFactor = blend == 1 ? MTLBlendFactorSourceAlpha : MTLBlendFactorOne;
            c.destinationRGBBlendFactor = blend == 2 ? MTLBlendFactorOne : MTLBlendFactorOneMinusSourceAlpha;
            c.sourceAlphaBlendFactor = MTLBlendFactorOne;
            c.destinationAlphaBlendFactor = blend == 2 ? MTLBlendFactorOne : MTLBlendFactorOneMinusSourceAlpha;
        }
        NSError *error = nil;
        id<MTLRenderPipelineState> state = [AS(id<MTLDevice>, d) newRenderPipelineStateWithDescriptor:p error:&error];
        return state ? KEEP(state) : failed(error, "newRenderPipelineState");
    }
}
uint64_t bmtl_depth_state(uint64_t d, uint32_t compare, uint32_t write) {
    @autoreleasepool {
        MTLDepthStencilDescriptor *s = [MTLDepthStencilDescriptor new];
        s.depthCompareFunction = (MTLCompareFunction)compare;
        s.depthWriteEnabled = write;
        return KEEP([AS(id<MTLDevice>, d) newDepthStencilStateWithDescriptor:s]);
    }
}
uint64_t bmtl_pass(void) { @autoreleasepool { return KEEP([MTLRenderPassDescriptor renderPassDescriptor]); } }
#define PASS(p) AS(MTLRenderPassDescriptor *, p)
void bmtl_pass_color(uint64_t p, uint64_t t, uint32_t clear, double r, double g, double b, double a) {
    MTLRenderPassColorAttachmentDescriptor *c = PASS(p).colorAttachments[0];
    c.texture = AS(id<MTLTexture>, t);
    c.loadAction = clear ? MTLLoadActionClear : MTLLoadActionLoad;
    c.clearColor = MTLClearColorMake(r, g, b, a);
    c.storeAction = MTLStoreActionStore;
}
void bmtl_pass_resolve(uint64_t p, uint64_t t) {
    MTLRenderPassColorAttachmentDescriptor *c = PASS(p).colorAttachments[0];
    c.resolveTexture = AS(id<MTLTexture>, t);
    c.storeAction = MTLStoreActionMultisampleResolve;
}
void bmtl_pass_depth(uint64_t p, uint64_t t, double clear, uint32_t keep) {
    MTLRenderPassDepthAttachmentDescriptor *c = PASS(p).depthAttachment;
    c.texture = AS(id<MTLTexture>, t);
    c.loadAction = MTLLoadActionClear;
    c.clearDepth = clear;
    c.storeAction = keep ? MTLStoreActionStore : MTLStoreActionDontCare;
}
uint64_t bmtl_render(uint64_t c, uint64_t p) {
    @autoreleasepool { return KEEP([AS(id<MTLCommandBuffer>, c) renderCommandEncoderWithDescriptor:PASS(p)]); }
}
#define RENDER(e) AS(id<MTLRenderCommandEncoder>, e)
void bmtl_render_pipeline_set(uint64_t e, uint64_t p) { [RENDER(e) setRenderPipelineState:AS(id<MTLRenderPipelineState>, p)]; }
void bmtl_render_depth(uint64_t e, uint64_t s) { [RENDER(e) setDepthStencilState:AS(id<MTLDepthStencilState>, s)]; }
void bmtl_render_cull(uint64_t e, uint32_t mode, uint32_t ccw) {
    [RENDER(e) setCullMode:(MTLCullMode)mode];
    [RENDER(e) setFrontFacingWinding:ccw ? MTLWindingCounterClockwise : MTLWindingClockwise];
}
void bmtl_render_scissor(uint64_t e, uint32_t x, uint32_t y, uint32_t w, uint32_t h) { [RENDER(e) setScissorRect:(MTLScissorRect){x, y, w, h}]; }
void bmtl_render_buffer(uint64_t e, uint32_t fragment, uint64_t b, uint64_t offset, uint32_t i) {
    if (fragment) [RENDER(e) setFragmentBuffer:AS(id<MTLBuffer>, b) offset:offset atIndex:i];
    else [RENDER(e) setVertexBuffer:AS(id<MTLBuffer>, b) offset:offset atIndex:i];
}
void bmtl_render_bytes(uint64_t e, uint32_t fragment, uint32_t i, uint64_t size, const void *data, size_t count) {
    if (fragment) [RENDER(e) setFragmentBytes:data length:count * size atIndex:i];
    else [RENDER(e) setVertexBytes:data length:count * size atIndex:i];
}
void bmtl_render_texture(uint64_t e, uint64_t t, uint32_t i) { [RENDER(e) setFragmentTexture:AS(id<MTLTexture>, t) atIndex:i]; }
void bmtl_render_sampler(uint64_t e, uint64_t s, uint32_t i) { [RENDER(e) setFragmentSamplerState:AS(id<MTLSamplerState>, s) atIndex:i]; }
void bmtl_draw(uint64_t e, uint32_t kind, uint32_t first, uint32_t count, uint32_t instances) {
    [RENDER(e) drawPrimitives:(MTLPrimitiveType)kind vertexStart:first vertexCount:count instanceCount:instances];
}
void bmtl_draw_indexed(uint64_t e, uint32_t kind, uint32_t count, uint64_t b, uint64_t offset, uint32_t instances) {
    [RENDER(e) drawIndexedPrimitives:(MTLPrimitiveType)kind indexCount:count indexType:MTLIndexTypeUInt32
                         indexBuffer:AS(id<MTLBuffer>, b) indexBufferOffset:offset instanceCount:instances];
}

// ---- 画面 ---------------------------------------------------------------

uint64_t bmtl_layer(uint64_t d, uint32_t format, uint32_t vsync, uint32_t readable) {
    @autoreleasepool {
        CAMetalLayer *l = [CAMetalLayer layer];
        l.device = AS(id<MTLDevice>, d);
        l.pixelFormat = (MTLPixelFormat)format;
        l.framebufferOnly = !readable;
        l.displaySyncEnabled = vsync;
        return KEEP(l);
    }
}
#define LAYER(l) AS(CAMetalLayer *, l)
void bmtl_layer_resize(uint64_t l, uint32_t w, uint32_t h) { @autoreleasepool { LAYER(l).drawableSize = CGSizeMake(w, h); } }
void bmtl_layer_vsync(uint64_t l, uint32_t vsync) { @autoreleasepool { LAYER(l).displaySyncEnabled = vsync; } }
uint64_t bmtl_layer_next(uint64_t l) { @autoreleasepool { return KEEP([LAYER(l) nextDrawable]); } }
uint64_t bmtl_drawable_texture(uint64_t d) { @autoreleasepool { return KEEP(AS(id<CAMetalDrawable>, d).texture); } }
void bmtl_present(uint64_t c, uint64_t d) { @autoreleasepool { [AS(id<MTLCommandBuffer>, c) presentDrawable:AS(id<CAMetalDrawable>, d)]; } }

// ---- 同期 ---------------------------------------------------------------

uint64_t bmtl_event(uint64_t d) { return KEEP([AS(id<MTLDevice>, d) newSharedEvent]); }
uint64_t bmtl_event_value(uint64_t e) { return AS(id<MTLSharedEvent>, e).signaledValue; }
void bmtl_event_set(uint64_t e, uint64_t value) { AS(id<MTLSharedEvent>, e).signaledValue = value; }
void bmtl_event_encode(uint64_t c, uint64_t e, uint64_t value, uint32_t signal) {
    if (signal) [AS(id<MTLCommandBuffer>, c) encodeSignalEvent:AS(id<MTLSharedEvent>, e) value:value];
    else [AS(id<MTLCommandBuffer>, c) encodeWaitForEvent:AS(id<MTLSharedEvent>, e) value:value];
}
