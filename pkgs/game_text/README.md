# game_text

Create `Glyphs.new(move font, pixels, image_id, side)` with a [ttf](../ttf) font and the intended atlas image ID. Call `prepare(text)?` to rasterize missing glyphs, then register `atlas.page` with the renderer at that ID. Refresh the texture after preparing additional text. The fixed page returns `AtlasFull` if a glyph cannot fit.

`draw` takes the left edge, baseline and color and returns the widest line. It supports horizontal Unicode text, line breaks and pair kerning. Complex script shaping, bidirectional layout and font fallback are outside this implementation. See [Lantern Run](../../tests/game/lantern/main.blood) for a Japanese example.
