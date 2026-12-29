#!/usr/bin/env python3
"""Compare the two native renderers on identical RGBA8 frames."""
import argparse
import csv
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PKG = 'platform_native/gfx_wgpu_native'
MODES = {'moon': ('separate', 'atlas', 'bulk'), 'blood': ('separate', 'atlas', 'auto')}
OUT = ROOT / 'dist/wgpu'
CLOCK = """
#include <time.h>
double ab_now_ms(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (double)t.tv_sec * 1000.0 + (double)t.tv_nsec / 1e6;
}
"""


def run(cwd, *args):
    p = subprocess.run(args, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if p.returncode:
        raise SystemExit(p.stdout)
    return p.stdout


def build(tmp, origin):
    run(ROOT, 'bash', 'tools/setup-wgpu.sh')
    gpu = ROOT / 'pkgs/wgpu/vendor'
    glfw = ROOT / 'pkgs/wgpu_glfw/vendor'
    sdk = tmp / 'sdk'
    meta = sdk / 'wgpu-native-meta'
    meta.mkdir(parents=True)
    shutil.copyfile(gpu / '.version', meta / 'wgpu-native-git-tag')
    for name in ['include', 'lib']:
        (sdk / name).symlink_to(gpu / name)
    os.environ.update(MBT_WGPU_NATIVE_ROOT=str(sdk), MBT_WGPU_LINK_MODE='static', MOON_CC='clang')
    os.environ.setdefault('XDG_RUNTIME_DIR', str(tmp))
    # Kagura links both libraries by name even on hosts with only versioned sonames.
    for lib, soname in [('libXxf86vm.so', '1'), ('libasound.so', '2')]:
        installed = Path(run(tmp, 'clang', '-print-file-name=' + lib + '.' + soname).strip())
        if installed.is_file():
            (tmp / lib).symlink_to(installed.resolve())
    for var, path in [('CPATH', glfw / 'include'), ('LIBRARY_PATH', glfw / 'lib'), ('LIBRARY_PATH', tmp)]:
        os.environ[var] = os.pathsep.join(filter(None, [str(path), os.getenv(var)]))

    # Archive committed sources. Only the disposable copy gets test imports and the clock.
    moon = tmp / 'kagura'
    moon.mkdir()
    revision = run(origin, 'git', 'rev-parse', 'HEAD').strip()
    print('Kagura', revision, 'wgpu-native', (gpu / '.version').read_text().strip())
    archive = tmp / 'kagura.tar'
    run(origin, 'git', 'archive', '-o', archive, revision)
    run(moon, 'tar', 'xf', archive)
    pkg = moon / PKG
    manifest = pkg / 'moon.pkg'
    s = manifest.read_text().replace('import {', 'import {\n  "mizchi/atlas",\n  "mizchi/renderer2d",', 1)
    manifest.write_text(s.replace('"cc-flags": "', '"cc-flags": "-O3 ', 1))
    with (pkg / 'host_stub.c').open('a') as f:
        f.write(CLOCK)
    stub = 'sprites_wbtest.mbt'
    (pkg / stub).write_text((HERE / stub).read_text().replace('@@OUT@@', str(tmp)))
    if not (moon / 'scripts/ar').exists():
        (moon / 'scripts/ar').symlink_to(shutil.which('ar'))
    cmd = ['moon', 'test', '--target', 'native', '--release', PKG, '--filter', 'sprite benchmark']
    run(moon, *cmd, '--build-only')
    if not os.getenv('DISPLAY'):
        cmd = ['xvfb-run', '-a', '-s', '-screen 0 1920x1080x24', *cmd]

    blood = tmp / 'blood'
    entry = blood / 'pkgs/sprite_compare'
    entry.mkdir(parents=True)
    for name in ['main.blood', 'package.blood']:
        shutil.copyfile(HERE / name, entry / name)
    for name in ['game_loop', 'maxrects', 'geom3d', 'raster2d', 'scene3d', 'wgpu', 'render_graph', 'wgpu_render']:
        shutil.copytree(ROOT / 'pkgs' / name, blood / 'pkgs' / name)
    (blood / 'workspace.blood').write_text('Workspace { members: ["pkgs/*"], toolchain: "0.0.26" }\n')
    run(blood, 'blood', 'build', 'sprite_compare.main', '--opt', '3', '-o', tmp / 'sprites')
    return {'moon': [moon, *cmd], 'blood': [tmp, tmp / 'sprites']}


def samples(engine, log, iteration):
    adapter = next((line[8:] for line in log.splitlines() if line.startswith('ADAPTER ')), None)
    if not adapter:
        raise SystemExit(f'{engine} did not report an adapter\n{log}')
    # WGPUBackendType_Vulkan is 6 in webgpu.h v29.
    name, backend = adapter.rsplit(' ', 1)
    if backend != ('6' if engine == 'moon' else 'Vulkan'):
        raise SystemExit(f'{engine} did not select Vulkan: {adapter}')
    expected = {(s, m, f) for s in (2, 8) for m in MODES[engine] for f in range(5, 30)}
    rows = []
    for line in log.splitlines():
        if not line.startswith('SAMPLE '):
            continue
        _, side, mode, frame, draws, *times = line.split()
        expected.remove((int(side), mode, int(frame)))
        if int(draws) != (10000 if mode == 'separate' else 1):
            raise SystemExit(f'unexpected draw count: {line}')
        scale = 1 if engine == 'moon' else 1e-6
        build_ms, submit, wait = [float(x) * scale for x in times]
        cpu = build_ms + submit
        rows.append([iteration, engine, int(side), mode, int(frame), int(draws),
                     build_ms, submit, cpu, wait, cpu + wait])
    if expected:
        raise SystemExit(f'{engine} missing {len(expected)} samples')
    return name, rows


def check_pixels(tmp):
    for side in (2, 8):
        first = None
        for frame in (5, 29):
            ref = (tmp / f'moon-{side}-bulk-{frame}.rgba').read_bytes()
            if len(ref) != 1920 * 1080 * 4 or ref == ref[:4] * (1920 * 1080):
                raise SystemExit('empty or incomplete frame')
            if first is not None and (first == ref) != (side == 2):
                raise SystemExit('unexpected motion')
            first = ref
            for engine, modes in MODES.items():
                for mode in modes:
                    path = tmp / f'{engine}-{side}-{mode}-{frame}.rgba'
                    if path.read_bytes() != ref:
                        raise SystemExit(f'pixel mismatch: {path.name}')
                    path.unlink()
    return ref


def report(rows):
    print('side engine mode draws build_ms submit_ms cpu_ms wait_ms total_ms p95_ms')
    for side in (2, 8):
        for engine, modes in MODES.items():
            for mode in modes:
                group = [r for r in rows if r[1:4] == [engine, side, mode]]
                times = [statistics.median(col) for col in list(zip(*group))[6:]]
                p95 = statistics.quantiles([r[-1] for r in group], n=20, method='inclusive')[18]
                print(side, engine, mode, group[0][5], *(f'{x:.3f}' for x in times + [p95]))
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / 'kagura.csv').open('w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow('round engine side mode frame draws build_ms submit_ms cpu_ms wait_ms total_ms'.split())
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kagura', nargs='?', type=Path, default=ROOT.parent / 'kagura')
    parser.add_argument('--rounds', type=int, default=4)
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('--rounds must be positive')
    for cmd in [('moonc', '-v'), ('clang', '--version'), ('blood', '--version')]:
        print(run(ROOT, *cmd).splitlines()[0])
    with tempfile.TemporaryDirectory(prefix='sprites-') as directory:
        tmp = Path(directory)
        commands = build(tmp, args.kagura.resolve())
        rows = []
        adapter = None
        for n in range(args.rounds):
            for engine in (['moon', 'blood'] if n % 2 == 0 else ['blood', 'moon']):
                print(f'round {n+1}/{args.rounds}: {engine}', flush=True)
                name, measured = samples(engine, run(*commands[engine]), n+1)
                if adapter is not None and name != adapter:
                    raise SystemExit(f'adapter mismatch: {name} vs {adapter}')
                adapter = name
                rows.extend(measured)
            pixels = check_pixels(tmp)
        print(f'{adapter}: matched {24 * args.rounds} RGBA frames')
        report(rows)
        if shutil.which('ffmpeg'):
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format',
                            'rgba', '-video_size', '1920x1080', '-i', '-', '-frames:v', '1',
                            OUT / 'kagura.png'], input=pixels, check=True)


if __name__ == '__main__':
    main()
