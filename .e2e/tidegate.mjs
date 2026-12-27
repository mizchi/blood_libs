// Play the real WebGPU build from a local Worker or a deployed URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const url = process.argv[2] || 'http://127.0.0.1:8787/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--enable-features=Vulkan',
         '--use-vulkan=swiftshader','--use-angle=swiftshader']
})
// Compare the first frame against "just engine-shot 0". The native and
// browser HUDs differ, so compare the central band of the 960x540 viewport.
async function compareScene(png, reference) {
  const reader = await browser.newPage()
  const metrics = await reader.evaluate(async images => {
    const [a,b] = await Promise.all(images.map(async encoded => {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}))
      if (image.width !== 960 || image.height !== 540) throw Error('Expected 960x540')
      const ctx = new OffscreenCanvas(960,540).getContext('2d')
      ctx.drawImage(image,0,0)
      return ctx.getImageData(0,118,960,336).data
    }))
    let sum = 0, near = 0
    for (let i=0; i<a.length; i+=4) {
      const r = Math.abs(a[i]-b[i])
      const g = Math.abs(a[i+1]-b[i+1])
      const bDiff = Math.abs(a[i+2]-b[i+2])
      if (Math.max(r,g,bDiff) <= 2) near++
      sum += r+g+bDiff
    }
    return {mean:sum/(a.length/4*3), withinTwo:near/(a.length/4)}
  }, [png.toString('base64'), await readFile(reference,'base64')])
  await reader.close()
  console.log('Initial scene RGB difference', metrics)
  // Shadow filtering and MSAA sample positions can differ across drivers.
  assert.ok(metrics.mean < 3 && metrics.withinTwo > 0.90)
}

try {
  const page = await browser.newPage({viewport:{width:960,height:540}})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', line => { if (line.type() === 'error') errors.push(line.text()) })
  await page.addInitScript(() => {
    // Simulate a device without timestamp-query to cover the fallback.
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = function(descriptor) {
      return request.call(this,{...descriptor,requiredFeatures:[]})
    }
    // Count real GPU calls and advance time independently of GPU speed.
    window.stats = {pipelines:0,buffers:0,textures:0,passes:0,draws:0,submits:0}
    for (const [api, method, key] of [
      [GPUDevice,'createRenderPipeline','pipelines'], [GPUDevice,'createBuffer','buffers'],
      [GPUDevice,'createTexture','textures'], [GPUCommandEncoder,'beginRenderPass','passes'],
      [GPURenderPassEncoder,'drawIndexed','draws'], [GPUQueue,'submit','submits']
    ]) {
      const original = api.prototype[method]
      api.prototype[method] = function(...args) {
        window.stats[key]++
        return original.apply(this,args)
      }
    }
    let queue = [], time
    window.requestAnimationFrame = f => queue.push(f)
    window.advance = ticks => {
      time ??= performance.now()
      while (ticks > 0) {
        const n = Math.min(ticks,5)
        time += n * 1000 / 60 + 0.0001
        const frame = queue
        queue = []
        for (const f of frame) f(time)
        ticks -= n
      }
    }
  })
  await page.goto(url)
  await page.waitForFunction(() => document.querySelector('#game')?.dataset.mode, null, {polling:100})
  const status = () => page.evaluate(() => [
    document.querySelector('#game').dataset.mode, document.querySelector('#count').textContent
  ])
  assert.deepEqual(errors,[])
  assert.deepEqual(await status(), ['play','0 / 3'])
  if (process.argv[3]) await compareScene(await page.screenshot(), process.argv[3])
  await page.evaluate(() => window.advance(5))
  await page.keyboard.press('F3')
  await page.evaluate(() => window.advance(5))
  assert.match(await page.locator('#profile').textContent(),/GPU passes +unsupported/)
  const start = await page.evaluate(() => window.stats)
  assert.ok(start.pipelines && start.buffers && start.textures && start.draws)
  for (const [key,n] of [['a',24],['w',24],['d',48],['w',25],['a',24],['w',105]]) {
    await page.keyboard.down(key)
    await page.evaluate(ticks => window.advance(ticks), n)
    await page.keyboard.up(key)
  }
  assert.deepEqual(await status(), ['won','3 / 3'])
  await page.keyboard.press('Space')
  await page.evaluate(() => window.advance(5))
  // Wait for compositor presentation and any asynchronous validation errors.
  await page.screenshot()
  assert.deepEqual(await status(), ['play','0 / 3'])
  const end = await page.evaluate(() => window.stats)
  assert.ok(end.draws > start.draws && end.submits > start.submits)
  assert.equal(end.passes, 2 * end.submits)
  for (const k of ['pipelines','buffers','textures']) assert.equal(end[k], start[k])
  assert.deepEqual(errors,[])
  console.log('Tidegate WebGPU replay passed', end)
} finally {
  await browser.close()
}
