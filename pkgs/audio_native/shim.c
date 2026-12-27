// 音の装置は、専用のスレッドから「次のフレームをくれ」と呼んでくる。ゲームの側は混ぜた音を
// 先に輪の形の領域へ書いておき、装置の側はそこから写すだけにする。書く側も読む側も1つなので、
// 位置の読み書きだけで受け渡しできる。
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define MA_NO_DECODING
#define MA_NO_ENCODING
#define MA_NO_GENERATION
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_NODE_GRAPH
#define MA_NO_ENGINE
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"

#define CHANNELS 2

typedef struct {
    ma_context context;
    ma_device device;
    float *ring;
    uint32_t capacity; // 2のべき乗
    // どちらも増え続ける。差が、書いてあってまだ鳴らしていないフレーム数。
    _Atomic uint32_t written;
    _Atomic uint32_t played;
    _Atomic uint32_t starved;
} ka_output;

/// 輪の `at` から `frames` フレーム。端をまたぐなら2回に分ける。
static void copy_frames(float *to, const float *from, uint32_t frames) {
    memcpy(to, from, (size_t)frames * CHANNELS * sizeof(float));
}

static void on_frames(ma_device *device, void *out, const void *in, ma_uint32 frames) {
    (void)in;
    ka_output *o = device->pUserData;
    uint32_t played = atomic_load_explicit(&o->played, memory_order_relaxed);
    uint32_t ready = atomic_load_explicit(&o->written, memory_order_acquire) - played;
    uint32_t n = ready < frames ? ready : frames;
    uint32_t at = played & (o->capacity - 1);
    uint32_t head = o->capacity - at < n ? o->capacity - at : n;
    copy_frames(out, o->ring + (size_t)at * CHANNELS, head);
    copy_frames((float *)out + (size_t)head * CHANNELS, o->ring, n - head);
    atomic_store_explicit(&o->played, played + n, memory_order_release);
    // 足りない分は無音。miniaudio が先に 0 で埋めている。
    if (n < frames) atomic_fetch_add_explicit(&o->starved, frames - n, memory_order_relaxed);
}

/// 装置を開いて鳴らし始める。開けなければ NULL。`silent` なら、装置なしで時間だけが進む。
ka_output *ka_open(uint32_t rate, uint32_t capacity, uint32_t silent) {
    if (rate == 0 || capacity == 0 || (capacity & (capacity - 1)) != 0) return NULL;
    ka_output *o = calloc(1, sizeof *o);
    if (!o) return NULL;
    o->capacity = capacity;
    o->ring = calloc((size_t)capacity * CHANNELS, sizeof(float));
    ma_backend none = ma_backend_null;
    if (!o->ring || ma_context_init(silent ? &none : NULL, silent ? 1 : 0, NULL, &o->context) != MA_SUCCESS) {
        free(o->ring);
        free(o);
        return NULL;
    }
    ma_device_config config = ma_device_config_init(ma_device_type_playback);
    config.playback.format = ma_format_f32;
    config.playback.channels = CHANNELS;
    config.sampleRate = rate;
    config.dataCallback = on_frames;
    config.pUserData = o;
    if (ma_device_init(&o->context, &config, &o->device) == MA_SUCCESS) {
        if (ma_device_start(&o->device) == MA_SUCCESS) return o;
        ma_device_uninit(&o->device);
    }
    ma_context_uninit(&o->context);
    free(o->ring);
    free(o);
    return NULL;
}

void ka_close(ka_output *o) {
    // ここで装置のスレッドが終わるのを待つ。
    ma_device_uninit(&o->device);
    ma_context_uninit(&o->context);
    free(o->ring);
    free(o);
}

/// 書いてあって、まだ鳴らしていないフレーム数。
uint32_t ka_waiting(ka_output *o) {
    uint32_t written = atomic_load_explicit(&o->written, memory_order_relaxed);
    return written - atomic_load_explicit(&o->played, memory_order_acquire);
}

/// 間に合わずに無音になったフレーム数。
uint32_t ka_starved(ka_output *o) { return atomic_load_explicit(&o->starved, memory_order_relaxed); }

/// 左右交互の `count` 個の値を書き、書けたフレーム数を返す。
uint32_t ka_write(ka_output *o, const float *samples, size_t count) {
    uint32_t written = atomic_load_explicit(&o->written, memory_order_relaxed);
    uint32_t room = o->capacity - (written - atomic_load_explicit(&o->played, memory_order_acquire));
    uint32_t n = count / CHANNELS < room ? (uint32_t)(count / CHANNELS) : room;
    uint32_t at = written & (o->capacity - 1);
    uint32_t head = o->capacity - at < n ? o->capacity - at : n;
    copy_frames(o->ring + (size_t)at * CHANNELS, samples, head);
    copy_frames(o->ring, samples + (size_t)head * CHANNELS, n - head);
    atomic_store_explicit(&o->written, written + n, memory_order_release);
    return n;
}
