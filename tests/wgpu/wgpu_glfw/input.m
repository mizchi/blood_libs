// Compiled only in the disposable window test workspace.
void kw_test_tap(uint64_t h) {
    BWindow *w = WIN(h);
    set_key(w, 32, true);
    set_key(w, 32, false);
    set_button(w, 0, true);
    set_button(w, 0, false);
    w->wheel_x -= 1;
    w->wheel_y += 3;
}
/// 使っているウィンドウの後ろに開くと、macOS では描けない。キーの入力先は変えずに前へ出す。
void kw_test_show(uint64_t h) { [WIN(h)->window orderFrontRegardless]; }
