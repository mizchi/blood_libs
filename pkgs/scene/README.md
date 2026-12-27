# scene

`Stack.new(initial)` starts with one screen. Update `active.state` and call `advance()` each tick. Use `push` to suspend play while a pause screen or menu runs. `pop()` restores both state and elapsed ticks, returning false at the root. `replace` changes only the active screen. `reset` discards all suspended screens.

[Lantern Run](../../tests/game/lantern/game.blood) uses an enum for the four screens and keeps the level state in the game.
