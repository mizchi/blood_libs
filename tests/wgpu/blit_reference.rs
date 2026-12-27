---
[package]
edition = "2024"
[dependencies]
pollster = "0.4"
wgpu = { version = "=31.0.1", default-features = false, features = ["std", "wgsl", "vulkan"] }
---
// Regenerate the RGBA8 reference pixels for wgpu_render/blit_tests.blood on Vulkan.
use wgpu::{util::TextureBlitterBuilder, *};

fn main() {
    use FilterMode::{Linear, Nearest};
    use TextureFormat::{Bgra8Unorm, R32Float, Rgba8Unorm};
    use TextureUsages as U;
    let instance = Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    eprintln!("{:?}", adapter.get_info().name);
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let texture = |w, h, format, usage, mip_level_count| {
        device.create_texture(&TextureDescriptor {
            label: None,
            size: Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
    };
    let view = |t: &Texture, level| {
        t.create_view(&TextureViewDescriptor {
            base_mip_level: level,
            mip_level_count: Some(1),
            ..Default::default()
        })
    };
    let run = |name, format, w, h, pixels: &[u32], filter, alpha: bool, levels, width, height| {
        let src = texture(w, h, format, U::TEXTURE_BINDING | U::COPY_DST | U::RENDER_ATTACHMENT, levels);
        queue.write_texture(
            src.as_image_copy(),
            &pixels.iter().flat_map(|n| n.to_le_bytes()).collect::<Vec<_>>(),
            TexelCopyBufferLayout { bytes_per_row: Some(4 * w), ..Default::default() },
            src.size(),
        );
        let dst = texture(width, height, Rgba8Unorm, U::RENDER_ATTACHMENT | U::COPY_SRC, 1);
        let target = view(&dst, 0);
        let mut encoder = device.create_command_encoder(&Default::default());
        let mut builder = TextureBlitterBuilder::new(&device, Rgba8Unorm).sample_type(filter);
        if alpha {
            encoder.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations { load: LoadOp::Clear(Color::BLUE), store: StoreOp::Store },
                })],
                ..Default::default()
            });
            builder = builder.blend_state(BlendState::ALPHA_BLENDING);
        }
        let blit = builder.build();
        for n in 1..levels {
            blit.copy(&device, &mut encoder, &view(&src, n - 1), &view(&src, n));
        }
        blit.copy(&device, &mut encoder, &view(&src, levels - 1), &target);
        let buffer = device.create_buffer(&BufferDescriptor {
            label: None,
            size: 256 * u64::from(height),
            usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_texture_to_buffer(
            dst.as_image_copy(),
            TexelCopyBufferInfo {
                buffer: &buffer,
                layout: TexelCopyBufferLayout { bytes_per_row: Some(256), ..Default::default() },
            },
            dst.size(),
        );
        queue.submit([encoder.finish()]);
        buffer.map_async(MapMode::Read, .., |r| r.unwrap());
        device.poll(PollType::wait_indefinitely()).unwrap();
        let data = buffer.slice(..).get_mapped_range().unwrap();
        let rgba: Vec<_> = data
            .chunks_exact(256)
            .flat_map(|row| row[..width as usize * 4].chunks_exact(4))
            .map(|p| u32::from_le_bytes(p.try_into().unwrap()))
            .collect();
        println!("{name} {rgba:08x?}");
    };
    let corners = [0xff0000f0, 0xff00f000, 0xfff00000, 0xfff0f0f0];
    run("nearest", Rgba8Unorm, 2, 2, &corners, Nearest, false, 1, 4, 4);
    run("linear", Rgba8Unorm, 2, 2, &corners, Linear, false, 1, 4, 4);
    run("blend", Rgba8Unorm, 1, 1, &[0x800000ff], Nearest, true, 1, 1, 1);
    run("bgra", Bgra8Unorm, 1, 1, &[0xff123456], Nearest, false, 1, 1, 1);
    run("float", R32Float, 2, 1, &[0.25f32.to_bits(), 0.75f32.to_bits()], Nearest, false, 1, 2, 1);
    let odd = [0, 64, 84, 160, 208, 0, 96, 104, 192, 240].map(|r| 0xff000000 | r);
    run("mip1", Rgba8Unorm, 5, 2, &odd, Linear, false, 2, 2, 1);
    run("mip2", Rgba8Unorm, 5, 2, &odd, Linear, false, 3, 1, 1);
}
