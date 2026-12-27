// どのウィンドウでも同じ、サーフェスの設定と取得。
#define _POSIX_C_SOURCE 199309L
#include <stdint.h>
#include <time.h>
#include <webgpu/webgpu.h>
#include <webgpu/wgpu.h>

/// 色をそのまま格納する形式を選んで設定し、その形式を返す。設定できなければ 0。
/// `vsync` が 0 なら、待たない方式があればそれを使う。
uint32_t kw_surface_configure(WGPUSurface surface, WGPUAdapter adapter, WGPUDevice device,
                              uint32_t width, uint32_t height, uint32_t vsync) {
    WGPUSurfaceCapabilities caps = {0};
    if (wgpuSurfaceGetCapabilities(surface, adapter, &caps) != WGPUStatus_Success) return 0;
    uint32_t format = 0;
    for (size_t i = 0; i < caps.formatCount && !format; i++) {
        if (caps.formats[i] == WGPUTextureFormat_BGRA8Unorm ||
            caps.formats[i] == WGPUTextureFormat_RGBA8Unorm) format = caps.formats[i];
    }
    WGPUPresentMode mode = WGPUPresentMode_Fifo;
    for (size_t i = 0; i < caps.presentModeCount && !vsync; i++) {
        if (caps.presentModes[i] == WGPUPresentMode_Immediate) mode = WGPUPresentMode_Immediate;
        if (caps.presentModes[i] == WGPUPresentMode_Mailbox && mode == WGPUPresentMode_Fifo)
            mode = WGPUPresentMode_Mailbox;
    }
    if (format) {
        wgpuSurfaceConfigure(surface, &(WGPUSurfaceConfiguration){
            .device = device, .format = format,
            .usage = WGPUTextureUsage_RenderAttachment,
            .width = width, .height = height,
            .alphaMode = caps.alphaModeCount ? caps.alphaModes[0] : WGPUCompositeAlphaMode_Auto,
            .presentMode = mode,
        });
    }
    wgpuSurfaceCapabilitiesFreeMembers(caps);
    return format;
}

/// 次に描くテクスチャ。サーフェスを作り直す必要があれば NULL。
WGPUTexture kw_surface_acquire(WGPUSurface surface) {
    WGPUSurfaceTexture current = {0};
    wgpuSurfaceGetCurrentTexture(surface, &current);
    if (current.status == WGPUSurfaceGetCurrentTextureStatus_SuccessOptimal ||
        current.status == WGPUSurfaceGetCurrentTextureStatus_SuccessSuboptimal) {
        return current.texture;
    }
    // 隠れたウィンドウでは表示の待ちが起きないので、休まないとループが空回りする。
    if ((int)current.status == WGPUSurfaceGetCurrentTextureStatus_Occluded)
        nanosleep(&(struct timespec){.tv_nsec = 16000000}, NULL);
    if (current.texture) wgpuTextureRelease(current.texture);
    return NULL;
}
