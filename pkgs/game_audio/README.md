# game_audio

WAV decoding, stereo mixing, resampling, effects, crossfades and spatial audio.

Register sounds once and use their IDs to play multiple voices. `Sound.new` accepts interleaved samples in the range −1 to 1. `Mixer.mix` fills an even-length buffer of alternating left and right samples at the mixer rate. The application sends this buffer to an audio device. Spatial audio uses [geom3d](../geom3d).

```blood
let mixer = game_audio.Mixer.new(48000)
let id = mixer.add(game_audio.Sound.new(1, 48000, [0.25, 0.0, -0.25, 0.0]))
let voice = mixer.play(id, game_audio.Play { looping: true })
let block: [f32; 16] = [0.0; 16]
mixer.mix(mut block)
assert mixer.state(voice) == .Playing
assert block[0] > 0.0 && block[0] == block[1]
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@game_audio-v0.1.1 --path pkgs/game_audio
```

In this workspace add `Dep { name: "game_audio" }` to your package's `deps`. Run `blood test pkgs/game_audio` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
