// glfw.blood が使う関数を、GLFW の代わりに metal_window のウィンドウで実装する。
#import <AppKit/AppKit.h>
#import <QuartzCore/CAMetalLayer.h>
#include <webgpu/webgpu.h>

// metal_window/shim.m と同じ形にする。
typedef struct { uint32_t width, height, closed, minimized, occluded, focused; double x, y; } State;
uint32_t bwin_main_thread(void);
uint64_t bwin_open(uint64_t layer, const uint8_t *title, size_t length, uint32_t width, uint32_t height, uint32_t activate);
void bwin_close(uint64_t h);
void bwin_poll(void);
void bwin_state(uint64_t h, State *out);
void bwin_take(uint64_t h, uint64_t *held, size_t n, uint64_t *pressed, size_t m, uint64_t *buttons, uint64_t *clicks, double *dx, double *dy);
void bwin_held(uint64_t h, uint64_t held[8], uint64_t *buttons);
void bwin_set_size(uint64_t h, uint32_t width, uint32_t height);

// App が同時に開くウィンドウは 1 つだけ。
static CAMetalLayer *layer;

int32_t glfwInit(void) { return bwin_main_thread(); }
void glfwTerminate(void) { layer = nil; }
void glfwWindowHint(int32_t name, int32_t value) { (void)name; (void)value; }

uint64_t glfwCreateWindow(int32_t width, int32_t height, const char *title, void *monitor, uint64_t share) {
    (void)monitor; (void)share;
    @autoreleasepool {
        layer = [CAMetalLayer layer];
        return bwin_open((uint64_t)(__bridge void *)layer, (const uint8_t *)title, strlen(title), (uint32_t)width, (uint32_t)height, 1);
    }
}

void glfwDestroyWindow(uint64_t window) { bwin_close(window); }
void glfwPollEvents(void) { bwin_poll(); }
void glfwSetWindowSize(uint64_t window, int32_t width, int32_t height) { bwin_set_size(window, (uint32_t)width, (uint32_t)height); }

int32_t glfwWindowShouldClose(uint64_t window) {
    State s;
    bwin_state(window, &s);
    return s.closed;
}

/// 最小化しているあいだは 0。
void glfwGetFramebufferSize(uint64_t window, int32_t *width, int32_t *height) {
    State s;
    bwin_state(window, &s);
    *width = s.minimized ? 0 : (int32_t)s.width;
    *height = s.minimized ? 0 : (int32_t)s.height;
}

int32_t glfwGetKey(uint64_t window, int32_t key) {
    uint64_t held[8], buttons;
    bwin_held(window, held, &buttons);
    return key >= 0 && key < 512 && (held[key / 64] >> (key % 64) & 1);
}

/// マウスカーソルの固定などには対応していない。
void glfwSetInputMode(uint64_t window, int32_t mode, int32_t value) { (void)window; (void)mode; (void)value; }

WGPUSurface kw_surface(WGPUInstance instance, uint64_t window) {
    (void)window;
    WGPUSurfaceSourceMetalLayer source = {
        .chain = {.sType = WGPUSType_SurfaceSourceMetalLayer}, .layer = (__bridge void *)layer,
    };
    return wgpuInstanceCreateSurface(instance, &(WGPUSurfaceDescriptor){.nextInChain = &source.chain});
}

void kw_mouse(uint64_t window, double *out, size_t n, uint32_t *buttons) {
    if (n < 2) return;
    State s;
    uint64_t held[8], bits;
    bwin_state(window, &s);
    bwin_held(window, held, &bits);
    out[0] = s.x;
    out[1] = s.y;
    *buttons = bits & 7;
}

/// 開いたばかりのウィンドウには、捨てる入力がない。
void kw_watch(uint64_t window) { (void)window; }

void kw_take(uint64_t window, uint64_t *held, size_t held_len, uint64_t *pressed, size_t pressed_len,
             uint64_t *buttons, uint64_t *clicks, double *dx, double *dy) {
    bwin_take(window, held, held_len, pressed, pressed_len, buttons, clicks, dx, dy);
}

/// ゲームパッドには対応していない。
int32_t kw_pad(float *axes, size_t count, uint32_t *buttons) {
    memset(axes, 0, count * sizeof *axes);
    *buttons = 0;
    return -1;
}
