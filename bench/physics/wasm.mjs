// 同じ形の measure を export する Wasm を 1 本ずつ計測し、結果を JSON で 1 行ずつ出す。
// 使い方: node wasm.mjs <rigid2|rigid3> <pyramid|pile> <N> <STEPS> <rest|-> NAME=FILE...
//
// measure(scene, n, steps, rests, which) は、場面を作り、steps 回進め、値を 1 つ返す。which は 0 が最後の物体の高さ、2 が接触の数。
// 状態を呼び出しの間に持てない実装もあるので、0 step の呼び出しとの差を steps で割って 1 step の時間とする。
import { readFileSync } from "node:fs"
import { WASI } from "node:wasi"

// Lyren が出すのはコンポーネントなので、中の最初のコアモジュールを取り出す。
function core(bytes) {
  if (bytes[6] === 0) return bytes
  let i = 8
  const u32 = () => {
    let n = 0
    for (let s = 0; ; s += 7) {
      if (i >= bytes.length) throw new Error("Wasm が途中で切れている")
      const b = bytes[i++]
      n |= (b & 127) << s
      if (b < 128) return n >>> 0
    }
  }
  while (i < bytes.length) {
    const id = bytes[i++]
    const size = u32()
    if (id === 1) return bytes.subarray(i, i + size)
    i += size
  }
  throw new Error("コアモジュールがない")
}

async function load(file) {
  const module = await WebAssembly.compile(core(readFileSync(file)))
  const wasi = new WASI({ version: "preview1" })
  const imports = wasi.getImportObject()
  // Box3D は、使わない機能のための関数もいくつか import する。
  for (const { module: from, name } of WebAssembly.Module.imports(module)) (imports[from] ??= {})[name] ??= () => 0
  const instance = await WebAssembly.instantiate(module, imports)
  if (instance.exports._initialize) wasi.initialize(instance)
  const { measure, cabi_post_measure: after } = instance.exports
  return (...args) => {
    const r = measure(...args)
    after?.(r)
    return r
  }
}

const [suite, scene, n, steps, rest, ...files] = process.argv.slice(2)
const args = [scene === "pyramid" ? 0 : 1, Number(n)]
const rests = rest === "rest" ? 1 : 0
for (const pair of files) {
  const at = pair.indexOf("=")
  const [engine, file] = [pair.slice(0, at), pair.slice(at + 1)]
  const measure = await load(file)
  const time = (count) => {
    const t = performance.now()
    measure(...args, count, rests, 0)
    return performance.now() - t
  }
  // 1 回目で最適化を終わらせる。短い場面は 3 回、長い場面は 2 回計り、最も短いものを採る。
  time(Math.min(steps, 60))
  let best = Infinity
  for (let k = 0, spent = 0; k < 3 && (k < 2 || spent < 3000); k++) {
    const t = time(Number(steps))
    best = Math.min(best, t)
    spent += t
  }
  const setup = Math.min(time(0), time(0), time(0))
  console.log(JSON.stringify({
    engine, name: `${suite}.${scene}${n}${rests ? "+rest" : ""}`, steps: Number(steps),
    mean_ns: Math.round(((best - setup) * 1e6) / steps), last_y: measure(...args, Number(steps), rests, 0),
  }))
}
