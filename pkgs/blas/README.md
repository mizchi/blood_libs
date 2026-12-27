# blas

Dense, real BLAS operations in Blood 0.0.25. The serial and parallel kernels have no native library dependencies. The [playground DGEMM experiment](https://github.com/mizchi/playground/tree/main/2026-12-20-linalg-lib-design/dgemm) informed the packing and layout design.

## Matrices

A layout describes a rectangular view in elements. A read-only input pairs a layout with a borrowed slice. An output uses a mutable slice and a layout so the same buffer can be reused. Transpose and submatrix operations only change metadata.

```blood
let a = [1.0f64, 2.0, 3.0, 4.0, 5.0, 6.0]
let s = blas.Layout.row_major(2, 3)
let gram = [0.0f64; 4]
blas.dgemm(1.0, s.bind(a), s.bind(a).transpose(), 0.0, mut gram, blas.Layout.row_major(2, 2))?
assert gram == [14.0, 32.0, 32.0, 77.0]
```

For column-major data, use `Layout.col_major(m, n)`. With padding, use `blas.Layout { rows: m, cols: n, rs: 1, cs: lda }`. Element `(i,j)` lives at `offset + i*rs + j*cs`. Use `layout.sub(i, j, rows, cols)?` for a window onto the original buffer.

Strides are unsigned. Elements must be distinct, including for input views. Binding is cheap and defers validation to each BLAS operation. Use `view.check()?` before manual access with `view.at(i, j)` and keep indices within the logical shape. Routines report `Shape`, `Bounds` or `Overlap` before writing. A zero coefficient skips the corresponding data reads.

## Operations

| Functions | Operation |
| --- | --- |
| `ddot`, `daxpy`, `dscal`, `dcopy`, `dswap` | Contiguous vector operations |
| `dasum`, `dnrm2`, `idamax` | Absolute sum, scaled Euclidean norm, first zero-based maximum magnitude index or None |
| `dgemv`, `dger` | Matrix-vector product and rank-one update |
| `dtrsv`, `dtrsm` | Left triangular solve with a vector or several right-hand sides |
| `dsyrk` | Symmetric rank-k update of one triangle |
| `dgemm`, `sgemm` | Double and single precision C = αAB + βC |

Triangular solves take the triangle of the view **after** transposition. Use `.Unit` to ignore the stored diagonal. `.NonUnit` reports the first zero diagonal as `Singular(index)`. Transpose both operands for a right-side solve.

## Repeated products

Reuse `let work = blas.Workspace.new()` and call `work.dgemm(...)?` with the same arguments as `blas.dgemm`. The workspace retains its packing buffers. Set `work.kernel` to `.Direct` or `.Packed` to force a path for comparison. The default `.Auto` skips packing on small or thin products.

The packed path blocks M, K and N at 24, 128 and 512 and accumulates a 4 × 8 tile in eight SIMD registers. Column-major outputs use the transposed product. The first K block applies β and subsequent blocks add to it. `schur` and `update_trailing` let [lapack](../lapack) update disjoint regions of one buffer without allocating a copy of the trailing matrix. Single precision uses a separate direct 4 × 8 SIMD loop for contiguous rows and a scalar path for irregular strides.

## Parallel products

Provide `std.tasks.PoolTasks` in `main` or a test and declare `.Scheduler` in the calling package. Functions that accept an existing pool declare `needs { std.tasks.Tasks }`. The serial APIs need neither. This example reuses the inputs above with a fresh output buffer.

```blood
let work = blas.Workspace.new()
let out = blas.Layout.row_major(2, 2)
let c = [0.0f64; 4]
provide { std.tasks.PoolTasks } {
    work.dgemm_parallel(1.0, s.bind(a), s.bind(a).transpose(), 0.0, mut c, out, 4)?
}
assert c == [14.0, 32.0, 32.0, 77.0]
```

Set `BLOOD_THREADS=4` before startup to size the pool. The final argument limits the number of concurrent tasks. Use zero for the whole pool or one for serial execution. `blas.sgemm_parallel` takes the same arguments with FP32 data. Each task owns complete output rows or columns, keeping the reduction order independent of the worker count. Small products and layouts with interleaved output bands run serially.

## Ozaki-II for DGEMM

Set `work.kernel` before either serial or parallel DGEMM. The [playground Ozaki-II experiment](https://github.com/mizchi/playground/tree/main/2026-12-20-linalg-lib-design/ozaki) inspired this portable SIMD implementation. It uses signed INT8 dot products with INT32 accumulation. It requires no AMX instructions.

- `.Ozaki(16)` requests a fixed number of pairwise coprime moduli. Values from 8 through 16 are valid. Any other count returns `Error.Moduli` before writing. Smaller counts trade precision for fewer integer products. Even at 16, a wide exponent range within one row of A or column of B can truncate small values toward zero.
- `.OzakiExact` chooses the smallest count that preserves every input bit needed for the product. If no count fits, it runs packed FP64 for the whole product. This guarantee covers conversion to integers. The dot product rounds once to FP64 after reconstruction, then α and β are applied in FP64.
- `work.last` reports `.Native`, `.Ozaki(count)`, or `.Fallback(reason)`. Fallback reasons include `.Inexact` in exact mode, `.NonFinite` for NaN or infinity, `.Depth` for k ≥ 131072 to protect the INT32 sum, and `.Size` for buffer length overflow. Zero α or an empty product skips encoding.

The algorithm scales each row of A and column of B by a power of two. For modulus product M it chooses a bit budget b such that k × 2²ᵇ ≤ M/4. Mixed-radix reconstruction uses two 64-bit words to recover each signed integer dot product. Residue buffers take `count × (m + n) × roundup(k, 32)` bytes. The default `.Auto` stays on FP64.

Run `just linalg-test` for native tests. See [the benchmark](../../bench/linalg) for comparisons with BLAS and LAPACK.
