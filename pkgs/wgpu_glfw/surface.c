#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <webgpu/webgpu.h>
#include <webgpu/wgpu.h>

#define GLFW_INCLUDE_NONE
#define GLFW_EXPOSE_NATIVE_X11
#include <GLFW/glfw3.h>
#include <GLFW/glfw3native.h>

/// GLFW のウィンドウ（X11）に描くサーフェス。X11 でなければ NULL。
WGPUSurface kw_surface(WGPUInstance instance, GLFWwindow *window) {
    Display *display = glfwGetX11Display();
    if (!display) return NULL;
    WGPUSurfaceSourceXlibWindow source = {
        .chain = {.sType = WGPUSType_SurfaceSourceXlibWindow},
        .display = display, .window = glfwGetX11Window(window),
    };
    return wgpuInstanceCreateSurface(instance, &(WGPUSurfaceDescriptor){
        .nextInChain = &source.chain,
    });
}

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
    if (current.texture) wgpuTextureRelease(current.texture);
    return NULL;
}

/// `out` に x, y と、押されているボタンのビット（左1、右2、中4）を書く。
void kw_mouse(GLFWwindow *window, double out[2], uint32_t *buttons) {
    glfwGetCursorPos(window, &out[0], &out[1]);
    int w, h, fw, fh;
    glfwGetWindowSize(window, &w, &h);
    glfwGetFramebufferSize(window, &fw, &fh);
    if (w > 0 && h > 0) {
        out[0] *= (double)fw / w;
        out[1] *= (double)fh / h;
    }
    uint32_t bits = 0;
    if (glfwGetMouseButton(window, GLFW_MOUSE_BUTTON_LEFT) == GLFW_PRESS) bits |= 1;
    if (glfwGetMouseButton(window, GLFW_MOUSE_BUTTON_RIGHT) == GLFW_PRESS) bits |= 2;
    if (glfwGetMouseButton(window, GLFW_MOUSE_BUTTON_MIDDLE) == GLFW_PRESS) bits |= 4;
    *buttons = bits;
}
