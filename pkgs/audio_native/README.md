# audio_native

Native stereo output for [game_audio](../game_audio), adapted from [Kagura's Blood backend](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/native). The audio thread only reads a ring buffer. Mixing runs on the game thread.

Run `bash tools/setup-audio.sh` before a native build on Linux or macOS. It verifies [miniaudio 0.11.24](https://github.com/mackron/miniaudio/tree/0.11.24) from `MINIAUDIO_HEADER` or `../kagura/deps/miniaudio/miniaudio.h`, downloading the pinned header if needed.

Provide `audio_native.Device` and call `Speaker.open(48000, 1600)` for a 48 kHz mixer. The second argument is the target number of queued stereo frames. If opening succeeds, defer `speaker.close()` and call `speaker.feed(mut mixer, mut music)` on each display frame. `starved()` counts missing frames. Use `Speaker.silent` for a clocked null device in tests.
