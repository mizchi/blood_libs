// One in-flight readback. Skip samples while a result is pending so that
// enabling the overlay never inserts a CPU wait or another GPU submission.
export function profiler(device) {
  const supported=device.features.has('timestamp-query')
  let querySet,resolve,read,busy=false,count=0,pending=0,gpu=null,active=false
  let draws=0,triangles=0,last=0
  const output=document.getElementById('profile')
  const button=document.getElementById('monitor')
  function toggle(){
    active=!active
    output.hidden=!active
    button.setAttribute('aria-pressed',String(active))
    gpu=null
    last=0
    if(active && supported && !querySet) {
      querySet=device.createQuerySet({type:'timestamp',count:16})
      resolve=device.createBuffer({size:128,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
      read=device.createBuffer({size:128,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
    }
  }
  button.onclick=toggle
  window.addEventListener('keydown',e=>{
    if(e.code==='F3'){ e.preventDefault(); if(!e.repeat) toggle() }
  })
  return {
    get active(){return active},
    start(){ draws=triangles=count=0 },
    draw(n,instances){ if(active){ draws++; triangles+=Math.floor(n/3)*instances } },
    timestamps(){
      if(!active || busy || !querySet || count>=16) return undefined
      const i=count
      count+=2
      return {querySet,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1}
    },
    finish(encoder){
      if(!count || busy) return
      busy=true
      pending=count
      count=0
      encoder.resolveQuerySet(querySet,0,pending,resolve,0)
      encoder.copyBufferToBuffer(resolve,0,read,0,pending*8)
    },
    submitted(){
      if(!pending) return
      const n=pending
      pending=0
      read.mapAsync(GPUMapMode.READ,0,n*8).then(()=>{
        const ticks=new BigUint64Array(read.getMappedRange(0,n*8))
        let total=0
        for(let i=0;i<n;i+=2) total+=Number(ticks[i+1]-ticks[i])
        gpu=total>=0?total/1e6:null
        read.unmap()
      }).catch(()=>{ gpu=null }).finally(()=>{ busy=false })
    },
    show(ms,update,render,bytes){
      const now=performance.now()
      if(last && now-last<200) return
      last=now
      const time=v=>v.toFixed(2)+' ms'
      const value=supported?(gpu===null?'pending':time(gpu)):'unsupported'
      output.textContent=[
        ['Frame',time(ms)],['CPU update',time(update)],['CPU submit',time(render)],
        ['GPU passes',value],['Draws',draws],['Triangles',triangles.toLocaleString('en')],
        ['Wasm memory',(bytes/1048576).toFixed(1)+' MiB']
      ].map(([k,v])=>k.padEnd(13)+String(v).padStart(12)).join('\n')
    }
  }
}
