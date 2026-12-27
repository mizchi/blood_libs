# lapack

Real dense factorization and solving in Blood 0.0.25, built on [blas](../blas). Inspired by the [playground LU experiment](https://github.com/mizchi/playground/tree/main/2026-12-20-linalg-lib-design/lu). All indices, including pivots and error positions, start at zero.

Add `blas` and `lapack` at the same version with `--caps Scheduler`. This allows Blood to check the parallel routines. Serial calls run without a task pool.

## Solve AX = B

```blood
let s = blas.Layout.row_major(2, 2)
let rhs = blas.Layout.col_major(2, 1)
let a = [3.0f64, 1.0, 1.0, 2.0]
let b = [9.0f64, 8.0]
let answer = lapack.solve(s.bind(a), rhs.bind(b), .Mixed(6))?
assert (answer.view().at(0, 0) - 2.0).abs() < 1e-12
assert (answer.view().at(1, 0) - 3.0).abs() < 1e-12
```

`solve` preserves both inputs and returns a row-major solution, path, number of correction solves and scaled residual. `.Double` uses FP64 throughout. `.Mixed(limit)` factors once in FP32 and computes residuals and accumulates corrections in FP64. It accepts a mixed result when the worst scaled residual is at most one. Range errors, a lost pivot, stalled refinement or exhaustion of the limit trigger a fresh FP64 solve, reported as `.Fallback`. This is an explicit numerical policy. Its speed depends on the matrix and the number of refinement steps.

For in-place solving, `gesv(mut a, s, mut b, rhs)?` stores LU in A and the solution in B. For repeated solves, keep the packed matrix and the returned pivot data.

```blood
let lu = lapack.getrf(mut a, s)?
lapack.getrs(s.bind(a), lu, mut b, rhs)?
```

## LU storage

When allocating a matrix for in-place LU, `lapack.lu_layout(m, n)` returns a column-major layout. For a positive multiple of 512 rows and at least two columns, it inserts one extra double per column to avoid a 4 KiB stride multiple. Allocate `s.cs * s.cols` entries and populate only the logical matrix via `s.index(i, j)`. Existing buffers keep their supplied layout. The FP64 path of `solve` uses this layout for its private factor copy, including after a mixed-precision fallback.

Column-major LU swaps rows immediately within the active panel. At the panel boundary it applies the recorded pivots to the remaining columns in elimination order, one column at a time. The same pivot vector is used by `getrs` and `getrs_transposed`.

## Parallel LU

Use the same inputs as above for an in-place solve. Provide a task pool in `main` or a test from a package with the `.Scheduler` capability.

```blood
let work = blas.Workspace.new()
provide { std.tasks.PoolTasks } {
    let lu = lapack.gesv_parallel(mut a, s, mut b, rhs, mut work, 4)?
    assert lu.singular == .None
}
```

For factorization alone use `lapack.getrf_parallel(mut a, s, mut work, 4)?`. The worker limit follows the [BLAS pool conventions](../blas#parallel-products). Recursive LU parallelizes the trailing matrix updates. Pivot selection, small panels and triangular solves retain their serial order. Small problems may see no speedup.

A [calibrated workspace](../blas#host-tuning) also controls blocking and parallel dispatch for LU. `getrf_using` and `gesv_using` select the caller's `blas.TileKernel` for the recursive trailing updates above the 48-pivot cutoff. The small recursive base case and triangular solves stay portable. See [blas_avx512](../blas_avx512).

Setting `work.kernel = .Ozaki(16)` or `.OzakiExact` applies the [Ozaki-II policy](../blas#ozaki-ii-for-dgemm) to GEMM updates, including those in `getrf_with`. Each update makes its own conversion decision. `work.last` describes only the latest update. Check the residuals when using fixed counts because truncation can change pivots or the solution.

### One-panel look-ahead

`lapack.getrf_lookahead(mut a, s, mut work, width, workers)?` uses a positive panel width. After updating the next panel it factors a private copy while the remaining workers update the columns farther right. It applies the new pivots to those columns after the update completes. The returned LU works with `getrs` as usual. Use `getrf_lookahead_using` to provide a custom tile kernel. One worker executes blocked LU serially. The extra panel copy and task overhead can outweigh the overlap, particularly for small widths. Compare against recursive LU on the target host.

### Parallel refinement

`lapack.solve_parallel(a, b, .Mixed(6), workers)?` has the same acceptance and retry rules as `solve`. It uses 32-column FP32 panels with parallel SGEMM updates, divides independent correction solves by right-hand side, and computes FP64 residuals in row bands. The norm of A is reused across iterations. Both `.Double` and a mixed-precision retry use recursive parallel FP64 LU. A single worker, fewer than 64 rows or zero right-hand sides select the serial solver.

## Factorizations

| API | Behavior |
| --- | --- |
| `getrf`, `getrf_with` | Rectangular LU with partial row pivoting. Strict lower entries hold L with an implicit unit diagonal. Remaining entries hold U. |
| `getrs`, `getrs_transposed`, `getri` | Reuse a square LU for multiple right-hand sides, a transposed system or an inverse in another buffer. |
| `potrf`, `potrs`, `posv` | Cholesky factorization and solving with a positive definite matrix. Read and overwrite only the selected triangle of A. |
| `geqrf`, `ormqr`, `orgqr` | Compact Householder QR, left application of Q or its transpose, and explicit thin or full Q. |
| `gels` | Unpivoted QR least squares for full column rank, m ≥ n. The first n rows of B hold X and the rest hold the transformed residual. |
| `syev` | Cyclic Jacobi diagonalization for small real symmetric matrices. Eigenvalues ascend and the corresponding eigenvectors are columns of `basis()`. |

`getrf_with(mut a, s, algorithm, mut work)?` accepts `.Recursive` (the default), `.Blocked(width)` with positive width and `.Unblocked`. Recursive triangular solves and Schur updates reuse the GEMM workspace. The pivot at step i is the row swapped with i. A zero pivot sets `lu.singular` to the first such index and factorization continues. Solving then fails with `blas.Error.Singular`.

In-place factorizations can leave partial factors on numerical failure. Use finite inputs. Cholesky reports the failing leading minor. Least squares rejects a diagonal of R at or below ε m max |Rᵢᵢ| and provides no rank-revealing pivoting. The symmetric eigensolver reports `NoConvergence` after 64 sweeps.

## Accuracy checks

`factor_error` independently reconstructs the factors and measures ‖PA − LU‖₁ / (n ε ‖A‖₁). `solve_error` returns the worst ‖Ax − b‖∞ / (n ε (‖A‖∞ ‖x‖∞ + ‖b‖∞)) across right-hand sides. Here ε is 2⁻⁵². At zero scale an exact match scores zero and any nonzero error scores infinity.

Run `just linalg-test` and see [the comparison](../../bench/linalg) for a reproducible check against system libraries.
