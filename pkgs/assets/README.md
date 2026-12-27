# assets

`Cache.new()` stores decoded assets by exact path. `load(path)?` returns the existing handle on a cache hit. `get(handle)` borrows the value. `reload(handle)?` replaces it and increments its revision only after a successful read and decode. The caller chooses when to reload and upload changed images. `release(handle)` invalidates the handle even if its slot is reused. Invalid handles have revision zero.

`decode(path, move bytes)?` accepts `.png`, `.wav`, `.ttf`, `.otf` and `.ttc` with the first font face. Use this function for data you already own. Cache file operations require `std.sys.Fs`.
