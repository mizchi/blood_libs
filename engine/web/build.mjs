import { build } from 'esbuild'
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { sceneImports } from '../../pkgs/wgpu/browser.mjs'

const root = resolve(import.meta.dirname, '../..')
const dir = join(root, 'dist/tidegate')
await mkdir(dir, { recursive: true })
const files = ['studio.html', 'studio.css', 'studio.js', 'playtest.js', 'game.wasm', 'tidegate.glb', 'index.html', 'game.js', 'style.css', '_headers', 'LICENSE.txt']
for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (!entry.isFile() || !files.includes(entry.name)) throw Error('Unexpected public file in dist/tidegate/ ' + entry.name)
}
const env = { ...process.env }
if (!env.BLOOD_WASM_LD) {
  try {
    const lib = execFileSync('rustup', ['run','stable','rustc','--print','target-libdir'], { encoding:'utf8' }).trim()
    const ld = resolve(lib, '../bin/gcc-ld/wasm-ld')
    if (existsSync(ld)) env.BLOOD_WASM_LD = ld
  } catch { /* Blood also searches PATH for wasm-ld. */ }
}
const temp = await mkdtemp(join(tmpdir(), 'tidegate-'))
try {
  env.WEBGPU_LD = env.BLOOD_WASM_LD || 'wasm-ld'
  env.WEBGPU_IMPORTS = join(temp,'imports.txt')
  env.BLOOD_WASM_LD = join(import.meta.dirname,'wasm-ld.sh')
  await writeFile(env.WEBGPU_IMPORTS, Object.keys(sceneImports().env).join('\n') + '\n')
  execFileSync('blood', ['build','engine','--frozen','--emit','cdylib','--target','wasm32-unknown-unknown',
    '--release','--opt','2','-o',join(dir,'game.wasm')], {cwd:root,env,stdio:'inherit'})
} finally {
  await rm(temp, {recursive:true,force:true})
}
await build({
  absWorkingDir: import.meta.dirname, entryPoints: {game:'main.js', studio:'studio/main.js', playtest:'playtest.js'},
  external: ['./playtest.js'], bundle: true, format: 'esm',
  target: 'es2022', minify: true, outdir: dir, legalComments: 'inline'
})
for (const file of ['index.html','style.css','_headers','studio.html','studio.css']) {
  await copyFile(join(import.meta.dirname, file), join(dir, file))
}
await copyFile(join(root, 'engine/assets/tidegate.glb'), join(dir, 'tidegate.glb'))
await copyFile(join(root,'LICENSE'), join(dir,'LICENSE.txt'))
