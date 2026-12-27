"""Check native Blood results and time the LP64 system BLAS and LAPACK on identical inputs."""
import argparse
import ctypes as ct
import math
import os
from pathlib import Path
import shutil
import statistics
import struct
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
I, D = ct.c_int, ct.c_double
P, Q = ct.POINTER(I), ct.POINTER(D)


def libraries(threads):
    for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'BLIS_NUM_THREADS'):
        os.environ[key] = str(threads)
    blas = ct.CDLL(os.environ.get('BLAS_LIB', 'libblas.so.3'))
    lapack = ct.CDLL(os.environ.get('LAPACK_LIB', 'liblapack.so.3'))
    gemm = blas.cblas_dgemm
    gemm.argtypes = [I] * 6 + [D, Q, I, Q, I, D, Q, I]
    gemm.restype = None
    gesv = lapack.dgesv_
    gesv.argtypes = [P, P, Q, P, P, Q, P, P]
    gesv.restype = None
    print(f'Reference     {blas._name}  {lapack._name}  (requested threads = {threads})')
    return gemm, gesv


def build(root):
    pkgs = root / 'pkgs'
    pkgs.mkdir()
    (root / 'workspace.blood').write_text('Workspace { members: ["pkgs/*"], toolchain: "0.0.25" }\n')
    for name in ('blas', 'lapack', 'blas_avx512'):
        shutil.copytree(ROOT / 'pkgs' / name, pkgs / name)
    shutil.copytree(HERE, pkgs / 'compare_linalg', ignore=shutil.ignore_patterns('*.py', '__pycache__'))
    exe = root / 'run'
    subprocess.run(['blood', 'build', 'compare_linalg.main', '-o', exe, '--opt', '3'], cwd=root, check=True)
    return exe


def compare(exe, n, rounds, gemm, gesv, threads, ozaki, pad_lu=False, avx512=False, tuning=(), lookahead=0, mixed=False):
    raw = subprocess.check_output([exe, str(n), str(rounds), str(threads), ozaki,
                                   'pad' if pad_lu else 'dense', 'avx512' if avx512 else 'portable',
                                   str(lookahead), 'mixed' if mixed else 'double', *tuning],
                                  env=dict(os.environ, BLOOD_THREADS=str(threads)))
    tm, ts, factor, residual, used, pool = struct.unpack_from('<6d', raw)
    route = {0: 'native', -1: 'fallback'}.get(used, f'ozaki{int(used)}')
    num = n * n
    pos = 48

    def take(size):
        nonlocal pos
        values = (D * size).from_buffer_copy(raw, pos)
        pos += size * 8
        return values

    a, b, y, product, solution = take(num), take(num), take(3*n), take(num), take(3*n)
    extra = ''
    if mixed:
        elapsed, err, accepted, iterations = take(4)
        refined = take(3*n)
        if not 0 <= err <= (1 if accepted else 16):
            raise ValueError(f'{n=} mixed solve {err=}')
        path = 'mixed' if accepted else 'fallback'
        extra = f' {elapsed/1e6:10.3f} {err:10.3g} {path:>8} {int(iterations):4}'
    mc, kc, nc, minimum, wide = map(int, struct.unpack_from('<5d', raw, pos))
    pos += 40
    if tuning == ('tune',):
        print(f'Calibrated MC={mc} KC={kc} NC={nc} min_work={minimum}')
    if wide and (used == -1 or (used == 0 and n > 24)):
        route = 'avx512' if used == 0 else 'fb-avx512'
    if avx512 and not wide:
        print('AVX-512 unavailable on this host, using portable FP64')
    if pos != len(raw) or not (0 <= factor < 30 and 0 <= residual < 16):
        raise ValueError(f'{n=} {ozaki=} {factor=} {residual=} bytes={len(raw)}')
    c = (D * num)()
    pivots = (I * n)()
    size, nrhs, info = I(n), I(3), I()
    mult, solve = [], []
    for r in range(rounds + 1):
        start = time.perf_counter_ns()
        gemm(102, 111, 111, n, n, n, 1, a, n, b, n, 0, c, n)
        elapsed = time.perf_counter_ns() - start
        if r:
            mult.append(elapsed)
        f, x = (D * num).from_buffer_copy(a), (D * (3*n)).from_buffer_copy(y)
        start = time.perf_counter_ns()
        gesv(size, nrhs, f, size, pivots, x, size, info)
        elapsed = time.perf_counter_ns() - start
        if info.value:
            raise ValueError(f'dgesv INFO = {info.value}')
        if r:
            solve.append(elapsed)
    checks = [('dgemm', product, c), ('gesv', solution, x)]
    if mixed:
        checks.append(('mixed', refined, x))
    for name, actual, ref in checks:
        limit = 16 * n * math.ulp(1.0) * max(map(abs, ref))
        for i, (got, expected) in enumerate(zip(actual, ref)):
            if not abs(got - expected) <= limit:
                raise ValueError(f'{n=} {ozaki=} {name}[{i}] = {got}, expected {expected}, tolerance {limit}')
    flops = 2 * n**3
    print(f'{n:5} {flops/tm:10.2f} {flops/statistics.median(mult):10.2f} '
          f'{ts/1e6:11.3f} {statistics.median(solve)/1e6:11.3f} {factor:10.3g} {residual:10.3g} '
          f'{route:>9} {int(pool):4}{extra}')
    return tuple(map(str, (mc, kc, nc, minimum)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sizes', type=int, nargs='*', default=[63, 128, 257, 512])
    parser.add_argument('--rounds', type=int, default=5)
    parser.add_argument('--threads', type=int, default=1)
    parser.add_argument('--avx512', action='store_true', help='request AVX-512 for FP64 on supported hosts')
    parser.add_argument('--tune', action='store_true', help='calibrate FP64 blocking and dispatch once before timing')
    parser.add_argument('--pad-lu', action='store_true', help='use lapack.lu_layout for Blood factor storage')
    parser.add_argument('--lookahead', type=int, metavar='WIDTH', help='use one-panel look-ahead for GESV')
    parser.add_argument('--mixed', action='store_true', help='also time parallel mixed refinement and verify its solution')
    parser.add_argument('--ozaki', choices=['exact', *map(str, range(8, 17))], default='native',
                        help='request Ozaki-II with 8 to 16 moduli or lossless input conversion')
    args = parser.parse_args()
    if args.lookahead is not None and args.lookahead < 1:
        parser.error('look-ahead width must be positive')
    if args.threads < 1:
        parser.error('threads must be positive')
    if args.rounds <= 0 or args.rounds % 2 == 0 or min(args.sizes) < 1:
        parser.error('use positive sizes and a positive odd number of rounds')
    gemm, gesv = libraries(args.threads)
    if args.pad_lu:
        print("Blood LU uses lapack.lu_layout")
    if args.lookahead:
        print(f'Blood GESV uses look-ahead with panel width {args.lookahead}')
    with tempfile.TemporaryDirectory() as tmp:
        exe = build(Path(tmp))
        print('           GEMM GFLOP/s         GESV ms         scaled errors')
        extra = '   mixed ms   residual     path iter' if args.mixed else ''
        print('    n      Blood        ref       Blood         ref     factor      solve      gemm pool' + extra)
        tuning = ('tune',) if args.tune else ()
        for n in args.sizes:
            tuning = compare(exe, n, args.rounds, gemm, gesv, args.threads, args.ozaki,
                             args.pad_lu, args.avx512, tuning, args.lookahead or 0, args.mixed)


if __name__ == '__main__':
    main()
