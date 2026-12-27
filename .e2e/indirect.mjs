// Compare the same static scene at a fixed simulation time. Use the actual
// Wasm renderer, optional timestamp queries and rendered canvas in both runs.
import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
import {glb} from '../engine/web/studio/glb.js'
import {node} from '../engine/web/studio/scene.js'

function fixture() {
  const detail=node(5,'mesh',[0,1.1,-19])
  const points=[],faces=[]
  for(let z=0;z<=16;z++) for(let x=0;x<=16;x++){
    points.push([x/16-.5,0,z/16-.5])
    const i=x+17*z
    if(z<16 && x<16) faces.push([i,i+17,i+18,i+1])
  }
  detail.geometry={points,faces}
  const source=glb(new Uint8Array(),[],new Uint8Array(),[
    node(1,'solid',[0,-.25,0],[32,.5,44]),
    node(2,'player_spawn',[0,0,5]),node(3,'exit',[0,.04,-12]),detail,
    {...node(4,'solid',[0,.25,0],[.38,.5,.38]),color:'#df7a3e'}
  ])
  // Replicate one untagged mesh outside Studio's interactive 256-node limit.
  const size=Buffer.from(source).readUInt32LE(12)
  const doc=JSON.parse(new TextDecoder().decode(source.subarray(20,20+size)))
  const template=doc.nodes.pop()
  doc.scenes[0].nodes.pop()
  delete template.extras
  for(let i=0;i<2048;i++){
    const matrix=template.matrix.slice()
    matrix[12]=((i%64)-32)*.75
    matrix[14]=2-Math.floor(i/64)*.75
    doc.scenes[0].nodes.push(doc.nodes.length)
    doc.nodes.push({...template,matrix})
  }
  const json=Buffer.from(JSON.stringify(doc))
  const padded=(json.length+3)&~3
  const out=Buffer.concat([source.subarray(0,20),json,Buffer.alloc(padded-json.length,32),source.subarray(20+size)])
  out.writeUInt32LE(out.length,8)
  out.writeUInt32LE(padded,12)
  return out
}

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--enable-features=Vulkan',
    '--use-vulkan=swiftshader','--use-angle=swiftshader']})
const body=fixture()
async function run(mode){
  const page=await browser.newPage({viewport:{width:640,height:400}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if(m.type()==='error') errors.push(m.text()) })
  try {
    await page.route('**/tidegate.glb',route=>route.fulfill({body,contentType:'model/gltf-binary'}))
    await page.addInitScript(mode=>{
      const raf=window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame=f=>raf(()=>f(0))
      window.stats={passes:0,indirect:0}
      if(mode==='fallback') GPURenderPassEncoder.prototype.drawIndexedIndirect=undefined
      for(const [api,name,key] of [[GPUCommandEncoder,'beginComputePass','passes'],
        [GPURenderPassEncoder,'drawIndexedIndirect','indirect']]) {
        const call=api.prototype[name]
        if(call) api.prototype[name]=function(...args){ window.stats[key]++; return call.apply(this,args) }
      }
    },mode)
    const url=new URL(process.argv[2]||'http://127.0.0.1:8787/')
    if(mode!=='direct') url.searchParams.set(mode==='lod'?'lod':'indirect','')
    await page.goto(url.href)
    await page.waitForSelector('#game[data-mode=play]',{timeout:15000})
    await page.keyboard.press('F3')
    const report=page.locator('#profile')
    await page.waitForFunction(()=>/Triangles +[1-9]/.test(document.getElementById('profile').textContent),null,{timeout:6000})
    const cpu=[],gpu=[]
    let text
    for(let i=0;i<(mode==='fallback'?2:9);i++){
      await page.waitForTimeout(230)
      text=await report.textContent()
      cpu.push(Number(text.match(/CPU submit +([\d.]+)/)[1]))
      if(/GPU passes +[0-9]/.test(text)) gpu.push(Number(text.match(/GPU passes +([\d.]+)/)[1]))
    }
    const stats=await page.evaluate(()=>window.stats)
    assert.equal(stats.passes>0,mode==='indirect')
    assert.equal(stats.indirect>0,mode==='indirect')
    const triangles=text.match(/Triangles +([\d,]+)/)[1]
    const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
    console.log(mode,{triangles,submit_ms:median(cpu),gpu_ms:median(gpu),...stats})
    await page.keyboard.press('F3')
    await page.mouse.move(1,1)
    await page.waitForTimeout(300)
    const image=await page.screenshot({animations:"disabled",path:process.env.STUDIO_SHOTS?process.env.STUDIO_SHOTS+"/"+mode+".png":undefined})
    assert.deepEqual(errors,[])
    return {image,triangles}
  } catch(error) {
    console.error(errors,await page.locator('body').innerText())
    throw error
  } finally { await page.close() }
}
try {
  const direct=await run('direct')
  for(const mode of ['indirect','fallback']){
    const result=await run(mode)
    assert.equal(direct.triangles,result.triangles)
    assert.ok(direct.image.equals(result.image),'Rendered frames must match')
  }
  console.log('Direct, indirect and unsupported-device renders match')
  const lod=await run('lod')
  const count=result=>Number(result.triangles.replaceAll(',',''))
  assert.ok(count(lod)<count(direct),'Distant geometry should use fewer triangles')
} finally { await browser.close() }
