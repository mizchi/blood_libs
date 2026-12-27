
// Compiled only in the disposable test workspace.
static _Atomic uint32_t handled, shown;
void bwin_test_watch(uint64_t drawable) {
    [(__bridge id<CAMetalDrawable>)(void *)drawable addPresentedHandler:^(id<MTLDrawable> d) { handled++; if (d.presentedTime > 0) shown++; }];
}
uint32_t bwin_test_handled(void) { return handled; }
uint32_t bwin_test_shown(void) { return shown; }

void bwin_test_key(uint64_t h, uint32_t code, uint32_t down, uint32_t repeat, uint32_t flags) {
    @autoreleasepool {
        [NSApp postEvent:[NSEvent keyEventWithType:down ? NSEventTypeKeyDown : NSEventTypeKeyUp location:NSZeroPoint modifierFlags:flags timestamp:0
                                      windowNumber:WIN(h)->window.windowNumber context:nil characters:@"" charactersIgnoringModifiers:@""
                                         isARepeat:repeat keyCode:code] atStart:NO];
    }
}
void bwin_test_shift(uint64_t h, uint32_t down) {
    @autoreleasepool {
        [NSApp postEvent:[NSEvent keyEventWithType:NSEventTypeFlagsChanged location:NSZeroPoint modifierFlags:down ? NSEventModifierFlagShift | 2 : 0 timestamp:0
                                      windowNumber:WIN(h)->window.windowNumber context:nil characters:@"" charactersIgnoringModifiers:@""
                                         isARepeat:NO keyCode:0x38] atStart:NO];
    }
}
void bwin_test_mouse(uint64_t h, double x, double y, uint32_t down) {
    @autoreleasepool {
        [NSApp postEvent:[NSEvent mouseEventWithType:down ? NSEventTypeLeftMouseDown : NSEventTypeLeftMouseUp location:NSMakePoint(x, y) modifierFlags:0 timestamp:0
                                        windowNumber:WIN(h)->window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1] atStart:NO];
    }
}
void bwin_test_scroll(uint64_t h, int32_t lines) {
    @autoreleasepool {
        CGEventRef e = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitLine, 1, lines);
        take_event(WIN(h), [NSEvent eventWithCGEvent:e]);
        CFRelease(e);
    }
}
void bwin_test_close_button(uint64_t h) { @autoreleasepool { [WIN(h)->window performClose:nil]; } }
void bwin_test_resign(uint64_t h) { [WIN(h) windowDidResignKey:[NSNotification notificationWithName:@"" object:nil]]; }
