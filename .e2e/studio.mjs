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
    await click('[data-mode=scene]')
    await click('#tree [data-id="4"]')
    await page.setViewportSize({width:1320,height:860})
    await page.waitForTimeout(250)
    await shot('scene')
    const project=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tidegate-studio-v1')))
    const field=async (id,value)=>{
      await page.locator(id).fill(String(value))
      await page.locator(id).press('Tab')
    }
    await page.locator('#tree [data-id="5"]').click({modifiers:['Control']})
    await field('#position-0',-3.5)
    assert.deepEqual((await project()).scene.slice(3,5).map(n=>n.position[0]),[-3.5,-3.5])
    await click('#undo')
    await page.selectOption('#new-kind','group')
    await click('#add-node')
    await field('#object-name','Parent')
    await page.selectOption('#new-kind','enemy')
    await click('#add-node')
    await page.selectOption('#parent','9')
    await click('#tree [data-id="9"]')
    assert.equal(await page.locator('#parent option[value="10"]').count(),0)
    await click('#store-prefab')
    await click('#insert-prefab')
    assert.equal((await project()).scene.at(-1).parent,11)
    await click('#remove-node')
    await click('#tree [data-id="9"]')
    await click('#remove-node')
    await click('#tree [data-id="3"]')
    await click('#duplicate')
    await click('#play')
    assert.match(await page.locator('#notice').textContent(),/one Spawn/)
    await click('#undo')
    await click('[data-mode=mesh]')
    await click('#add-node')
    await page.waitForTimeout(250)
    const rect=await view.boundingBox()
    const mid=[rect.x+rect.width/2,rect.y+rect.height/2]
    await page.mouse.click(...mid)
    await click('#extrude')
    assert.equal((await project()).scene.at(-1).geometry.faces.length,10)
    await click('#split')
    assert.equal((await project()).scene.at(-1).geometry.faces.length,13)
    await click('#flip')
    await page.waitForTimeout(200)
    await shot('mesh')
    for(const [part,count] of [['edge',2],['vertex',1],['face',4]]) {
      await click('[data-part='+part+']')
      await page.mouse.click(...mid)
      const geometry=async ()=>(await project()).scene.at(-1).geometry
      const before=await geometry()
      const x=Number(await page.locator('#part-0').inputValue())
      await field('#part-0',x+.01)
      const moved=(await geometry()).points.filter((p,i)=>p[0]!==before.points[i][0])
      assert.ok(moved.length===count || (part==='face' && moved.length===3),part+' moved '+moved.length)
      await click('#undo')
      assert.deepEqual(await geometry(),before)
    }
    const polygon=await download('#export')
    assert.equal(polygon.readUInt32LE(),0x46546c67)
    await click('#to-scene')
    await page.waitForTimeout(200)
    const obj=(await project()).scene.at(-1)
    const r=await view.boundingBox()
    const scale=Math.min(r.width/1.06,r.height)/22
    const [x0,y0,z0]=obj.position
    const startX=r.x+r.width/2+(x0*Math.cos(.62)-z0*Math.sin(.62))*scale
    const startY=r.y+r.height/2+(x0*Math.sin(.62)*Math.sin(.66)-(y0-1)*Math.cos(.66)+z0*Math.cos(.62)*Math.sin(.66))*scale
    const drag=async ()=>{
      await page.mouse.move(startX,startY-70)
      await page.mouse.down()
      await page.mouse.move(startX,startY-110,{steps:4})
      await page.mouse.up()
    }
    for(const [key,step] of [['position',.25],['rotation',15],['scale',.1]]) {
      await click('[data-trs="'+key+'"]')
      await page.waitForTimeout(100)
      await drag()
      const delta=(await project()).scene.at(-1)[key][1]-obj[key][1]
      assert.ok(delta>0 && Math.abs(delta/step-Math.round(delta/step))<1e-6,key+' delta '+delta)
      await click('#undo')
      assert.deepEqual((await project()).scene.at(-1)[key],obj[key])
    }
    await page.setViewportSize({width:390,height:844})
    await page.waitForTimeout(200)
    await shot('scene-mobile')
    await page.setViewportSize({width:960,height:640})

    await click('#play')
    await page.waitForSelector('#game[data-mode="play"]',{timeout:18000})
    await page.waitForTimeout(1000)
    await shot('play')
    await click('#monitor')
    await page.waitForFunction(()=>/Draws +[1-9]/.test(document.getElementById('profile').textContent),null,{timeout:8000})
    await page.waitForTimeout(800)
    const report=await page.locator('#profile').textContent()
    console.log(report)
    assert.match(report,/Triangles +[1-9]/)
    assert.match(report,/GPU passes +(unsupported|[0-9.]+ ms)/)
    await shot('profile')
    await page.keyboard.press('F3')
    assert.ok(await page.locator('#profile').isHidden())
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
