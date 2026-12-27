// One in-flight readback. Skip samples while a result is pending so that
// enabling the overlay never inserts a CPU wait or another GPU submission.
export function profiler(device) {
  const supported=device.features.has('timestamp-query')
  let querySet,resolve,read,busy=false,count=0,pending=0,gpu=null,active=false
  let draws=0,triangles=0,last=0,capacity=0,generation=0,sampled=null
  const indirect=[]
  const output=document.getElementById('profile')
  const button=document.getElementById('monitor')
  function toggle(){
    active=!active
    output.hidden=!active
    button.setAttribute('aria-pressed',String(active))
    generation++
    sampled=gpu=null
    last=0
    if(active && supported && !querySet) {
      querySet=device.createQuerySet({type:'timestamp',count:16})
      resolve=device.createBuffer({size:128,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
    }
  }
  button.onclick=toggle
  window.addEventListener('keydown',e=>{
    if(e.code==='F3'){ e.preventDefault(); if(!e.repeat) toggle() }
  })
  return {
    get active(){return active},
    start(){ draws=triangles=count=indirect.length=0 },
    indirect(buffer,offset){
      if(active){ draws++; indirect.push({buffer,offset}) }
    },
    draw(n,instances){ if(active){ draws++; triangles+=Math.floor(n/3)*instances } },
    timestamps(){
      if(!active || busy || !querySet || count>=16) return undefined
      const i=count
      count+=2
      return {querySet,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1}
    },
    finish(encoder){
      if(busy || (!count && !indirect.length)) return
      const size=(count+indirect.length)*8
      if(capacity<size){
        read?.destroy()
        capacity=size
        read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
      }
      if(count) {
        encoder.resolveQuerySet(querySet,0,count,resolve,0)
        encoder.copyBufferToBuffer(resolve,0,read,0,count*8)
      }
      // The first two words of DrawIndexedIndirect are index and instance counts.
      for(const [i,call] of indirect.entries())
        encoder.copyBufferToBuffer(call.buffer,call.offset,read,(count+i)*8,8)
      pending={n:count,size,epoch:generation,direct:triangles}
      busy=true
    },
    submitted(){
      if(!pending) return
      const {n,size,epoch,direct}=pending
      pending=0
      read.mapAsync(GPUMapMode.READ,0,size).then(()=>{
        try {
          if(epoch!==generation) return
          const data=read.getMappedRange(0,size)
          const ticks=new BigUint64Array(data,0,n),args=new Uint32Array(data,n*8)
          let total=0
          for(let i=0;i<n;i+=2) total+=Number(ticks[i+1]-ticks[i])
          gpu=n && total>=0?total/1e6:null
          sampled=direct
          for(let i=0;i<args.length;i+=2) sampled+=Math.floor(args[i]/3)*args[i+1]
        } finally { read.unmap() }
      }).catch(()=>{ gpu=sampled=null }).finally(()=>{ busy=false })
    },
    show(ms,update,render,bytes){
      const now=performance.now()
      if(last && now-last<200) return
      last=now
      const time=v=>v.toFixed(2)+' ms'
      const value=supported?(gpu===null?'pending':time(gpu)):'unsupported'
      output.textContent=[
        ['Frame',time(ms)],['CPU update',time(update)],['CPU submit',time(render)],
        ['GPU passes',value],['Draws',draws],['Triangles',indirect.length?(sampled?.toLocaleString('en')??'pending'):triangles.toLocaleString('en')],
        ['Wasm memory',(bytes/1048576).toFixed(1)+' MiB']
      ].map(([k,v])=>k.padEnd(13)+String(v).padStart(12)).join('\n')
    }
  }
}
