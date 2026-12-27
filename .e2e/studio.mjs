// Run the studio against a local build or a Worker. No external dependencies beyond Playwright.
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const base=process.argv[2] || 'http://127.0.0.1:8787/'
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--enable-features=Vulkan',
    '--use-vulkan=swiftshader','--use-angle=swiftshader']
})
try {
  const page=await browser.newPage({viewport:{width:1320,height:860}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{ if(msg.type()==='error') errors.push(msg.text()) })
  const shot=async name=>{
    if(process.env.STUDIO_SHOTS) await page.screenshot({path:process.env.STUDIO_SHOTS+'/'+name+'.png'})
  }
  const click=selector=>page.locator(selector).click({timeout:4000})
  const wait=()=>page.waitForFunction(()=>document.querySelector('#blocks')?.textContent!=='—',null,{timeout:8000})
  await page.goto(new URL('studio.html',base).href)
  try {
    await wait()
    await page.waitForTimeout(350)
    await shot('studio')
    const blocks=()=>page.locator('#blocks').textContent()
    assert.equal(await blocks(),'1,455')
    const download=async button=>{
      const [d]=await Promise.all([page.waitForEvent('download',{timeout:5000}),click(button)])
      return readFile(await d.path())
    }
    const model=await download('#export')
    assert.equal(model.readUInt32LE(),0x46546c67)
    assert.equal(model.readUInt32LE(8),model.length)
    await click('summary')
    const original=await download('#save')
    await click('summary')
    await click('#new')
    assert.equal(await blocks(),'0')
    assert.ok(await page.locator('#export').isDisabled())
    await click('#mirror')
    const view=page.locator('#view')
    const box=await view.boundingBox()
    const x=box.x+box.width/2+65, y=box.y+box.height/2+180
    await page.mouse.click(x,y)
    assert.equal(await blocks(),'2')
    await click('#undo')
    assert.equal(await blocks(),'0')
    await click('#redo')
    assert.equal(await blocks(),'2')
    await page.reload()
    await wait()
    assert.equal(await blocks(),'2')
    await click('[data-tool=paint]')
    await click('#swatches button:first-child')
    await page.mouse.click(x,y-10)
    assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('tidegate-studio-v1')).cells.includes(1)))
    await click('[data-tool=cut]')
    await page.mouse.click(x,y-10)
    assert.equal(await blocks(),'1')
    await page.locator('#upload').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:original})
    await page.waitForFunction(()=>document.querySelector('#blocks').textContent==='1,455')
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+100,y-15,{steps:4})
    await page.mouse.up()
    assert.equal(await blocks(),'1,455')
    await click('#more')
    await page.waitForFunction(()=>document.querySelector('#zoom').textContent==='120%')
    await click('#home')
    await page.setViewportSize({width:390,height:844})
    await page.waitForTimeout(250)
    await shot('mobile')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.setViewportSize({width:960,height:640})
    await click('#play')
    await page.waitForSelector('#game[data-mode="play"]',{timeout:18000})
    await page.waitForTimeout(1000)
    await shot('play')
    await click('.studio-link')
    await wait()
    assert.equal(await blocks(),'1,455')
    assert.deepEqual(errors,[])
    console.log('Studio editing, JSON, GLB, WebGPU playtest and return passed')
  } catch (error) {
    await shot('failure')
    console.error(errors)
    throw error
  }
} finally { await browser.close() }
