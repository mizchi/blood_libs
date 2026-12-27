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

/// `out` に x, y と、押されているボタンのビット（左1、右2、中4）を書く。
void kw_mouse(GLFWwindow *window, double *out, size_t n, uint32_t *buttons) {
    if (n < 2) return;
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

// GLFW events can arrive several times between two simulation ticks.
// App owns the only GLFW window, and all calls run on its thread.
static uint64_t key_presses[8], mouse_presses;
static double scroll_x, scroll_y;

static void note_key(GLFWwindow *w, int key, int scan, int action, int mods) {
    (void)w; (void)scan; (void)mods;
    if (action == GLFW_PRESS && key >= 0 && key <= GLFW_KEY_LAST)
        key_presses[key / 64] |= UINT64_C(1) << (key % 64);
}

static void note_button(GLFWwindow *w, int button, int action, int mods) {
    (void)w; (void)mods;
    if (action == GLFW_PRESS && button >= 0 && button <= GLFW_MOUSE_BUTTON_LAST)
        mouse_presses |= UINT64_C(1) << button;
}

static void note_scroll(GLFWwindow *w, double x, double y) {
    (void)w;
    scroll_x += x;
    scroll_y += y;
}

void kw_watch(GLFWwindow *window) {
    memset(key_presses, 0, sizeof key_presses);
    mouse_presses = 0;
    scroll_x = scroll_y = 0;
    glfwSetKeyCallback(window, note_key);
    glfwSetMouseButtonCallback(window, note_button);
    glfwSetScrollCallback(window, note_scroll);
}

void kw_take(GLFWwindow *window, uint64_t *held, size_t held_len, uint64_t *pressed,
             size_t pressed_len, uint64_t *buttons, uint64_t *clicks, double *dx, double *dy) {
    if (held_len < 8 || pressed_len < 8) return;
    memset(held, 0, sizeof key_presses);
    for (int k = GLFW_KEY_SPACE; k <= GLFW_KEY_LAST; k++) {
        if (glfwGetKey(window, k) == GLFW_PRESS) held[k / 64] |= UINT64_C(1) << (k % 64);
    }
    for (int i = 0; i < 8; ++i) pressed[i] |= key_presses[i];
    memset(key_presses, 0, sizeof key_presses);
    *buttons = 0;
    for (int b = 0; b <= GLFW_MOUSE_BUTTON_LAST; b++)
        if (glfwGetMouseButton(window, b) == GLFW_PRESS) *buttons |= UINT64_C(1) << b;
    *clicks |= mouse_presses;
    mouse_presses = 0;
    *dx = scroll_x;
    *dy = scroll_y;
    scroll_x = scroll_y = 0;
}

int32_t kw_pad(float *axes, size_t count, uint32_t *buttons) {
    if (count < 6) return -1;
    GLFWgamepadstate state;
    *buttons = 0;
    for (int i = GLFW_JOYSTICK_1; i <= GLFW_JOYSTICK_LAST; ++i) {
        if (!glfwGetGamepadState(i, &state)) continue;
        memcpy(axes, state.axes, sizeof state.axes);
        for (int j = 0; j <= GLFW_GAMEPAD_BUTTON_LAST; j++)
            if (state.buttons[j] == GLFW_PRESS) *buttons |= 1u << j;
        return i;
    }
    memset(axes, 0, sizeof state.axes);
    return -1;
}
