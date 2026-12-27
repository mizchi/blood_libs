///|
/// Installed only in a temporary copy of gfx_wgpu_native by compare.py.
extern "C" fn ab_now() -> Double = "ab_now_ms"

///|
fn sprite_pixels(side : Int32, kind : Int32) -> Array[Int32] {
  let mask = if kind == 0 {
    [24, 24, 60, 255, 255, 60, 24, 24]
  } else {
    [24, 60, 102, 195, 195, 102, 60, 24]
  }
  let rgb = if side == 2 {
    if kind == 0 {
      0xffffff
    } else {
      0x10c0ff
    }
  } else if kind == 0 {
    0x53decf
  } else {
    0xffb54d
  }
  let pixels = Array::make(side * side * 4, 0)
  for i in 0..<(side * side) {
    if side == 2 || (mask[i / 8] & (1 << (i % 8))) != 0 {
      pixels[i * 4] = rgb >> 16
      pixels[i * 4 + 1] = (rgb >> 8) & 255
      pixels[i * 4 + 2] = rgb & 255
      pixels[i * 4 + 3] = 255
    }
  }
  pixels
}

///|
fn sprite_sources(
  side : Int32,
  manual : Bool,
) -> Array[@atlas.AtlasDrawSource] raise {
  let repo = @atlas.new_simple_atlas_image_repository(32, 32, 3)
  let sources = []
  for kind in 0..<2 {
    let pixels = sprite_pixels(side, kind)
    if manual {
      let key = @atlas.new_asset_key("sprite\{kind}")
      let _ = @atlas.create_atlas_image(
        repo,
        key,
        @atlas.image_spec_with_rgba8(side, side, pixels),
      )
      guard @atlas.get_atlas_draw_source(repo, key) is Some(source) else {
        fail("atlas full")
      }
      sources.push(source)
    } else {
      runtime_register_source_image_rgba8(kind + 1, side, side, pixels)
      sources.push(@atlas.new_unmanaged_atlas_draw_source(kind + 1))
    }
  }
  for page in @atlas.list_dirty_atlas_page_bindings(repo) {
    runtime_register_source_image_rgba8(
      page.image_id,
      page.width,
      page.height,
      page.pixels_rgba8,
    )
  }
  sources
}

///|
/// Same prepare and encode as Renderer::present, with a persistent RGBA8
/// attachment instead of swapchain acquisition and the extra screenshot copy.
fn submit_sprites(
  r : Renderer,
  view : @wgpu.TextureView,
  clear : @gfx.Color,
) -> Int32 raise {
  r.release_unused_textures()
  let passes = r.prepare()
  let encoder = r.device.create_command_encoder()
  let mut draws = 0
  for pass in passes {
    encode(encoder, pass, view, clear, clear_color=true, clear_depth=true)
    draws += pass.draws.length()
  }
  let commands = encoder.finish()
  r.queue.submit_one(commands)
  commands.release()
  encoder.release()
  r.release_replaced()
  draws
}

///|
fn sprite_scene(
  r : Renderer,
  out : LastFrame,
  side : Int32,
  mode : String,
) -> Unit raise {
  let sources = sprite_sources(side, mode != "separate")
  let bulk = mode == "bulk"
  let dst = @gfx.new_image_handle(0, 1920, 1080)
  let shader = @gfx.new_shader_handle(1, "2d")
  let clip = @gfx.new_dst_region(0, 0, 1920, 1080, 6)
  let white = [255, 255, 255, 255]
  let clear = if side == 2 {
    @gfx.new_color(0.0, 0.0, 0.0, 1.0)
  } else {
    @gfx.new_color(9.0 / 255.0, 19.0 / 255.0, 40.0 / 255.0, 1.0)
  }
  // A single source per batch would require sorting. Fill mixed UVs in
  // original order and reuse the index pattern and vertex array instead.
  let verts = Array::make(160000, 0.0)
  let pattern = [0, 1, 2, 2, 3, 0]
  let indices = Array::makei(60000, i => i / 6 * 4 + pattern[i % 6])
  let full = @gfx.new_dst_region(0, 0, 1920, 1080, 60000)
  for frame in 0..<30 {
    let start = ab_now()
    runtime_begin_frame(clear)
    for i in 0..<10000 {
      let src = sources[i % 2]
      let x = if side == 2 {
        i % 256 * 2
      } else {
        (i * 631 + frame * (1 + i % 5)) % 1913
      }
      let y = if side == 2 {
        i / 256 * 2
      } else {
        (i * i + i * 73 + frame * (1 + i % 3)) % 1073
      }
      let l = x.to_double() / 960.0 - 1.0
      let t = 1.0 - y.to_double() / 540.0
      let right = (x + side).to_double() / 960.0 - 1.0
      let b = 1.0 - (y + side).to_double() / 540.0
      if bulk {
        let n = i * 16
        verts[n] = l
        verts[n + 1] = t
        verts[n + 2] = src.u0
        verts[n + 3] = src.v0
        verts[n + 4] = right
        verts[n + 5] = t
        verts[n + 6] = src.u1
        verts[n + 7] = src.v0
        verts[n + 8] = right
        verts[n + 9] = b
        verts[n + 10] = src.u1
        verts[n + 11] = src.v1
        verts[n + 12] = l
        verts[n + 13] = b
        verts[n + 14] = src.u0
        verts[n + 15] = src.v1
      } else {
        runtime_record_draw(
          @renderer2d.new_atlas_quad_draw_command(
            dst,
            shader,
            clip,
            0,
            7,
            11,
            Alpha,
            src,
            l,
            t,
            right,
            b,
            white,
          ),
        )
      }
    }
    if bulk {
      runtime_record_draw(
        @gfx.new_draw_triangles_command(
          dst,
          shader,
          [full],
          0,
          7,
          11,
          Alpha,
          verts,
          indices,
          [sources[0].page_image_id],
          white,
        ),
      )
    }
    let built = ab_now()
    let draws = submit_sprites(r, out.view, clear)
    let sent = ab_now()
    runtime_wait_for_gpu()
    let done = ab_now()
    if frame >= 5 {
      println(
        "SAMPLE \{side} \{mode} \{frame} \{draws} \{built-start} \{sent-built} \{done-sent}",
      )
    }
    if frame == 5 || frame == 29 {
      let bytes = r.download(out)
      assert_true(
        write_file_bytes("@@OUT@@/moon-\{side}-\{mode}-\{frame}.rgba", bytes),
      )
    }
  }
  assert_eq(runtime_skipped_command_count(), 0)
}

///|
test "sprite benchmark" {
  @services.set_clock(ab_now)
  assert_true(ensure_headless_runtime_context(1920, 1080))
  defer shutdown_runtime_context()
  guard runtime_context.val is Some(ctx) else { fail("no runtime") }
  let format = @wgpu.TextureFormat::from_u32(@wgpu.TEXTURE_FORMAT_RGBA8_UNORM)
  let r : Renderer = { ..ctx.renderer, format, }
  runtime_context.val = Some({ ..ctx, renderer: r, })
  println(
    "ADAPTER \{r.adapter.info_device()} \{r.adapter.info_backend_type_u32()}",
  )
  let texture = r.create_target_texture(
    1920,
    1080,
    format,
    @wgpu.TEXTURE_USAGE_RENDER_ATTACHMENT |
    @wgpu.TEXTURE_USAGE_COPY_SRC |
    @wgpu.TEXTURE_USAGE_TEXTURE_BINDING,
  )
  let view = texture.create_view()
  let out : LastFrame = {
    width: 1920,
    height: 1080,
    texture,
    view,
    drawn: false,
    readable: false,
    pixels: None,
    bind_group: r.device.create_bind_group_sampler_texture_2d(
      r.texture_layout,
      r.nearest,
      view,
    ),
  }
  defer out.release()
  for side in [2, 8] {
    for mode in ["separate", "atlas", "bulk"] {
      sprite_scene(r, out, side, mode)
    }
  }
}
