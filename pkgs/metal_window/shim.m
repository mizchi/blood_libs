// AppKit のウィンドウと入力。状態はウィンドウごとの BWindow が持つ。
#import <AppKit/AppKit.h>
#import <QuartzCore/CAMetalLayer.h>

@interface BWindow : NSObject <NSWindowDelegate> {
@public
    NSWindow *window;
    uint64_t held[8], pressed[8], buttons, clicks;
    double wheel_x, wheel_y;
    bool closed;
}
@end

@implementation BWindow
- (BOOL)windowShouldClose:(NSWindow *)sender { (void)sender; closed = true; return NO; }
// 離したことは、ほかのウィンドウに移ると届かない。
- (void)windowDidResignKey:(NSNotification *)note { (void)note; memset(held, 0, sizeof held); buttons = 0; }
@end

#define WIN(h) ((__bridge BWindow *)(void *)(h))

/// macOS のキーの番号から GLFW の番号へ。ない番号は 0。
static const uint16_t keys[128] = {
    [0x00] = 'A', [0x0B] = 'B', [0x08] = 'C', [0x02] = 'D', [0x0E] = 'E', [0x03] = 'F', [0x05] = 'G', [0x04] = 'H', [0x22] = 'I',
    [0x26] = 'J', [0x28] = 'K', [0x25] = 'L', [0x2E] = 'M', [0x2D] = 'N', [0x1F] = 'O', [0x23] = 'P', [0x0C] = 'Q', [0x0F] = 'R',
    [0x01] = 'S', [0x11] = 'T', [0x20] = 'U', [0x09] = 'V', [0x0D] = 'W', [0x07] = 'X', [0x10] = 'Y', [0x06] = 'Z',
    [0x1D] = '0', [0x12] = '1', [0x13] = '2', [0x14] = '3', [0x15] = '4', [0x17] = '5', [0x16] = '6', [0x1A] = '7', [0x1C] = '8', [0x19] = '9',
    [0x31] = 32, [0x27] = 39, [0x2B] = 44, [0x1B] = 45, [0x2F] = 46, [0x2C] = 47, [0x29] = 59, [0x18] = 61, [0x21] = 91, [0x2A] = 92, [0x1E] = 93, [0x32] = 96,
    [0x35] = 256, [0x24] = 257, [0x30] = 258, [0x33] = 259, [0x72] = 260, [0x75] = 261, [0x7C] = 262, [0x7B] = 263, [0x7D] = 264, [0x7E] = 265,
    [0x74] = 266, [0x79] = 267, [0x73] = 268, [0x77] = 269, [0x39] = 280,
    [0x7A] = 290, [0x78] = 291, [0x63] = 292, [0x76] = 293, [0x60] = 294, [0x61] = 295, [0x62] = 296, [0x64] = 297, [0x65] = 298, [0x6D] = 299, [0x67] = 300, [0x6F] = 301,
    [0x52] = 320, [0x53] = 321, [0x54] = 322, [0x55] = 323, [0x56] = 324, [0x57] = 325, [0x58] = 326, [0x59] = 327, [0x5B] = 328, [0x5C] = 329,
    [0x41] = 330, [0x4B] = 331, [0x43] = 332, [0x4E] = 333, [0x45] = 334, [0x4C] = 335, [0x51] = 336,
    [0x38] = 340, [0x3B] = 341, [0x3A] = 342, [0x37] = 343, [0x3C] = 344, [0x3E] = 345, [0x3D] = 346, [0x36] = 347,
};

/// 修飾キーごとの、左右を分けた印。
static uint64_t modifier_mask(uint16_t key) {
    switch (key) {
    case 340: return 0x02; case 341: return 0x01; case 342: return 0x20; case 343: return 0x08;
    case 344: return 0x04; case 345: return 0x2000; case 346: return 0x40; case 347: return 0x10;
    case 280: return NSEventModifierFlagCapsLock;
    default: return 0;
    }
}

static void set_key(BWindow *w, uint16_t key, bool down) {
    uint64_t bit = UINT64_C(1) << (key % 64);
    if (down) { w->held[key / 64] |= bit; w->pressed[key / 64] |= bit; }
    else w->held[key / 64] &= ~bit;
}

static void set_button(BWindow *w, NSInteger button, bool down) {
    if (button < 0 || button > 63) return;
    uint64_t bit = UINT64_C(1) << button;
    if (down) { w->buttons |= bit; w->clicks |= bit; }
    else w->buttons &= ~bit;
}

/// 戻り値が false なら AppKit には渡さない。
static bool take_event(BWindow *w, NSEvent *e) {
    switch (e.type) {
    case NSEventTypeKeyDown:
    case NSEventTypeKeyUp: {
        bool down = e.type == NSEventTypeKeyDown, command = e.modifierFlags & NSEventModifierFlagCommand;
        uint16_t key = e.keyCode < 128 ? keys[e.keyCode] : 0;
        if (command && down && key == 'Q') w->closed = true;
        if (key && !(down && e.isARepeat)) set_key(w, key, down);
        // ビューが受けないキーは警告音になる。
        return command;
    }
    case NSEventTypeFlagsChanged: {
        uint16_t key = e.keyCode < 128 ? keys[e.keyCode] : 0;
        uint64_t mask = modifier_mask(key);
        if (mask) set_key(w, key, e.modifierFlags & mask);
        return true;
    }
    case NSEventTypeLeftMouseDown:
    case NSEventTypeRightMouseDown:
    case NSEventTypeOtherMouseDown:
        // 題名の帯や縁を押したときは数えない。
        if (NSPointInRect(e.locationInWindow, w->window.contentView.frame)) set_button(w, e.buttonNumber, true);
        return true;
    case NSEventTypeLeftMouseUp:
    case NSEventTypeRightMouseUp:
    case NSEventTypeOtherMouseUp: set_button(w, e.buttonNumber, false); return true;
    case NSEventTypeScrollWheel: {
        // トラックパッドは画素、ホイールは行で届く。行に揃える。
        double unit = e.hasPreciseScrollingDeltas ? 0.1 : 1.0;
        w->wheel_x += e.scrollingDeltaX * unit;
        w->wheel_y += e.scrollingDeltaY * unit;
        return true;
    }
    default: return true;
    }
}

uint32_t bwin_main_thread(void) { return NSThread.isMainThread; }

/// `activate` が 0 なら、使っているウィンドウの後ろに置き、キーの入力先も変えない。
uint64_t bwin_open(uint64_t layer, const uint8_t *title, size_t length, uint32_t width, uint32_t height, uint32_t activate) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:activate ? NSApplicationActivationPolicyRegular : NSApplicationActivationPolicyAccessory];
        [NSApp finishLaunching];
        BWindow *w = [BWindow new];
        w->window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, width, height)
                                                styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
                                                  backing:NSBackingStoreBuffered defer:NO];
        if (!w->window) return 0;
        w->window.releasedWhenClosed = NO;
        w->window.delegate = w;
        w->window.title = [[NSString alloc] initWithBytes:title length:length encoding:NSUTF8StringEncoding];
        NSView *view = w->window.contentView;
        view.layer = (__bridge CAMetalLayer *)(void *)layer;
        view.wantsLayer = YES;
        [w->window center];
        if (activate) {
            [w->window makeKeyAndOrderFront:nil];
            [NSApp activateIgnoringOtherApps:YES];
        } else [w->window orderBack:nil];
        return (uint64_t)(__bridge_retained void *)w;
    }
}

void bwin_close(uint64_t h) {
    @autoreleasepool {
        BWindow *w = (__bridge_transfer BWindow *)(void *)h;
        w->window.delegate = nil;
        [w->window close];
    }
}

/// たまっているイベントを、すべてのウィンドウについて処理する。
void bwin_poll(void) {
    @autoreleasepool {
        for (NSEvent *e; (e = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:NSDate.distantPast inMode:NSDefaultRunLoopMode dequeue:YES]);) {
            id owner = e.window.delegate;
            if (![owner isKindOfClass:BWindow.class] || take_event(owner, e)) [NSApp sendEvent:e];
        }
    }
}

typedef struct { uint32_t width, height, closed, minimized, occluded, focused; double x, y; } State;

void bwin_state(uint64_t h, State *out) {
    @autoreleasepool {
        BWindow *w = WIN(h);
        NSView *view = w->window.contentView;
        NSRect size = [view convertRectToBacking:view.bounds];
        NSPoint at = [view convertPointToBacking:[view convertPoint:w->window.mouseLocationOutsideOfEventStream fromView:nil]];
        *out = (State){(uint32_t)size.size.width, (uint32_t)size.size.height, w->closed, w->window.miniaturized,
                       !(w->window.occlusionState & NSWindowOcclusionStateVisible), w->window.keyWindow, at.x, size.size.height - at.y};
        // ほかの倍率の画面に移ったときも、画素を引き伸ばさない。
        view.layer.contentsScale = w->window.backingScaleFactor;
    }
}

void bwin_take(uint64_t h, uint64_t *held, size_t n, uint64_t *pressed, size_t m, uint64_t *buttons, uint64_t *clicks, double *dx, double *dy) {
    BWindow *w = WIN(h);
    if (n < 8 || m < 8) return;
    for (int i = 0; i < 8; i++) { held[i] = w->held[i]; pressed[i] |= w->pressed[i]; w->pressed[i] = 0; }
    *buttons = w->buttons;
    *clicks |= w->clicks;
    *dx = w->wheel_x;
    *dy = w->wheel_y;
    w->clicks = 0;
    w->wheel_x = w->wheel_y = 0;
}

/// 取り出さずに、今押されているものだけを見る。
void bwin_held(uint64_t h, uint64_t held[8], uint64_t *buttons) {
    BWindow *w = WIN(h);
    memcpy(held, w->held, sizeof w->held);
    *buttons = w->buttons;
}

void bwin_set_title(uint64_t h, const uint8_t *title, size_t length) {
    @autoreleasepool { WIN(h)->window.title = [[NSString alloc] initWithBytes:title length:length encoding:NSUTF8StringEncoding]; }
}
void bwin_set_size(uint64_t h, uint32_t width, uint32_t height) { @autoreleasepool { [WIN(h)->window setContentSize:NSMakeSize(width, height)]; } }
void bwin_fullscreen(uint64_t h) { @autoreleasepool { [WIN(h)->window toggleFullScreen:nil]; } }
