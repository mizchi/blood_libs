// MetalPerformanceShaders のカーネルを作って積む。返すカーネルは +1 の参照。
#import <MetalPerformanceShaders/MetalPerformanceShaders.h>

#define KEEP(x) ((uint64_t)(__bridge_retained void *)(x))

uint32_t bmps_supported(void *d) { return MPSSupportsMTLDevice((__bridge id<MTLDevice>)d); }
void bmps_release(uint64_t h) { if (h) CFRelease((void *)h); }

uint64_t bmps_matmul(void *d, uint32_t ta, uint32_t tb, uint64_t m, uint64_t n, uint64_t k, double alpha, double beta) {
    @autoreleasepool {
        return KEEP([[MPSMatrixMultiplication alloc] initWithDevice:(__bridge id<MTLDevice>)d transposeLeft:ta transposeRight:tb
                                                         resultRows:m resultColumns:n interiorColumns:k alpha:alpha beta:beta]);
    }
}

typedef struct { uint64_t rows, cols, stride, offset; } Layout;

static MPSMatrix *matrix(void *b, const Layout *l) {
    MPSMatrixDescriptor *d = [MPSMatrixDescriptor matrixDescriptorWithRows:l->rows columns:l->cols rowBytes:l->stride * 4 dataType:MPSDataTypeFloat32];
    return [[MPSMatrix alloc] initWithBuffer:(__bridge id<MTLBuffer>)b offset:l->offset * 4 descriptor:d];
}

void bmps_matmul_encode(uint64_t h, uint64_t c, void *a, const Layout *la, void *b, const Layout *lb, void *out, const Layout *lc) {
    @autoreleasepool {
        [(__bridge MPSMatrixMultiplication *)(void *)h encodeToCommandBuffer:(__bridge id<MTLCommandBuffer>)(void *)c
                                                                  leftMatrix:matrix(a, la) rightMatrix:matrix(b, lb) resultMatrix:matrix(out, lc)];
    }
}

uint64_t bmps_blur(void *d, float sigma) {
    @autoreleasepool {
        MPSImageGaussianBlur *k = [[MPSImageGaussianBlur alloc] initWithDevice:(__bridge id<MTLDevice>)d sigma:sigma];
        k.edgeMode = MPSImageEdgeModeClamp;
        return KEEP(k);
    }
}
uint64_t bmps_resize(void *d, uint32_t lanczos) {
    @autoreleasepool {
        id<MTLDevice> device = (__bridge id<MTLDevice>)d;
        MPSImageScale *k = lanczos ? [[MPSImageLanczosScale alloc] initWithDevice:device] : [[MPSImageBilinearScale alloc] initWithDevice:device];
        k.edgeMode = MPSImageEdgeModeClamp;
        return KEEP(k);
    }
}
void bmps_image_encode(uint64_t h, uint64_t c, void *src, void *dst) {
    @autoreleasepool {
        [(__bridge MPSUnaryImageKernel *)(void *)h encodeToCommandBuffer:(__bridge id<MTLCommandBuffer>)(void *)c
                                                           sourceTexture:(__bridge id<MTLTexture>)src destinationTexture:(__bridge id<MTLTexture>)dst];
    }
}
