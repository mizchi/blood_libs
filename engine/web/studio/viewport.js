import { normal } from './geometry.js'
import { dot, sub } from './scene.js'
import { faces, N, pick, rgb } from './mesh.js'

const vert = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
uniform vec3 rightDir, upDir, eye, pivot;
uniform vec2 scale, offset;
out vec3 world, norm, tint;
void main(){
  vec3 p = point - pivot;
  vec2 xy = vec2(dot(p,rightDir), dot(p,upDir));
  gl_Position = vec4(xy*scale + offset, -dot(p,eye)/512., 1.);
  world = point;
  norm = normal;
  tint = color;
}`
const frag = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D volume;
uniform bool voxels;
in vec3 world, norm, tint;
out vec4 pixel;
bool blocked(vec3 p){
  if(any(lessThan(p,vec3(0))) || any(greaterThanEqual(p,vec3(20)))) return false;
  return texelFetch(volume,ivec3(p),0).r > 0.;
}
void main(){
  vec3 light = normalize(vec3(-.55,1.,.45));
  vec3 p = world + norm * .01;
  float sun = max(0.,dot(norm,light));
  if(voxels && sun>0.) {
    for(int i=0; i<36; i++){
      p+=light*.65;
      if(p.y>20.) break;
      if(blocked(p)){ sun=0.; break; }
    }
  }
  vec3 shade = vec3(.71,.77,.87) + .10*norm.y + vec3(.32,.27,.18)*sun;
  pixel=vec4(tint*shade,1.);
}`

function renderer(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true})
  if (!gl) throw Error('WebGL 2 is required for the modeling viewport')
  const program=gl.createProgram()
  for (const [type,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]) {
    const shader=gl.createShader(type)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.CULL_FACE)
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  for (let i=0;i<3;i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,i*12)
  }
  const tex=gl.TEXTURE_3D
  gl.bindTexture(tex,gl.createTexture())
  gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(tex,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texStorage3D(tex,1,gl.R8,N,N,N)
  const loc=k=>gl.getUniformLocation(program,k)
  let count=0
  return {
    upload(data,project) {
      const coords=new Float32Array(data.length/8*6*9)
      let i=0
      faces(data,(id,n,points)=>{
        const c=rgb(project.palette[id-1])
        for(const j of [0,1,2,0,2,3]) {
          coords.set(points[j],i)
          coords.set(n,i+3)
          coords.set(c,i+6)
          i+=9
        }
      })
      count=coords.length/9
      gl.bufferData(gl.ARRAY_BUFFER,coords,gl.DYNAMIC_DRAW)
      gl.texSubImage3D(tex,0,0,0,0,N,N,N,gl.RED,gl.UNSIGNED_BYTE,project.cells)
    },
    uploadScene(tris){
      const vertices=new Float32Array(tris.length*27)
      let i=0
      for(const {points,color} of tris){
        const n=normal(points), c=rgb(color)
        for(const v of points){
          vertices.set(v,i)
          vertices.set(n,i+3)
          vertices.set(c,i+6)
          i+=9
        }
      }
      count=vertices.length/9
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.DYNAMIC_DRAW)
    },
    render({r,u,e},sx,sy,ox,oy,center,voxels) {
      gl.uniform1i(loc('voxels'),voxels?1:0)
      gl.uniform3fv(loc('pivot'),center)
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      for(const [name,v] of [['rightDir',r],['upDir',u],['eye',e]]) gl.uniform3fv(loc(name),v)
      gl.uniform2f(loc('scale'),sx,sy)
      gl.uniform2f(loc('offset'),ox,oy)
      gl.drawArrays(gl.TRIANGLES,0,count)
    }
  }
}

export function viewport(area, onZoom) {
  const [ground,canvas,cursor]=area.querySelectorAll('canvas')
  const bg=ground.getContext('2d'), fg=cursor.getContext('2d')
  const gpu=renderer(canvas)
  let center=[10,8,10], layer=null
  let size=1, width=0, height=0, cx, cy, yaw, pitch, zoom, dx, dy
  let basis, bytes=new Uint8Array(), grid=true, scheduled=false
  function home() {
    center=layer?.center||[10,8,10]
    yaw=.62; pitch=layer?.mode==='scene' ? .66 : .49; zoom=1; dx=0; dy=0
    redraw()
  }
  function project(p) {
    let x=cx,y=cy
    for (let i=0;i<3;i++) {
      x+=(p[i]-center[i])*basis.r[i]*size
      y-=(p[i]-center[i])*basis.u[i]*size
    }
    return [x,y]
  }
  function line(ctx,a,b,stroke,w=1) {
    ctx.strokeStyle=stroke
    ctx.lineWidth=w
    ctx.beginPath()
    ctx.moveTo(...a)
    ctx.lineTo(...b)
    ctx.stroke()
  }
  function draw() {
    scheduled=false
    width=area.clientWidth; height=area.clientHeight
    const ratio=Math.min(devicePixelRatio,2)
    for (const c of [ground,canvas,cursor]) {
      const w=Math.round(width*ratio), h=Math.round(height*ratio)
      if(c.width!==w || c.height!==h){ c.width=w; c.height=h }
    }
    fg.setTransform(ratio,0,0,ratio,0,0)
    bg.setTransform(ratio,0,0,ratio,0,0)
    fg.clearRect(0,0,width,height)
    bg.clearRect(0,0,width,height)
    const s=Math.sin(yaw), c=Math.cos(yaw), h=Math.sin(pitch), t=Math.cos(pitch)
    basis={r:[c,0,-s],u:[-s*h,t,-c*h],e:[s*t,h,c*t]}
    if(!width || !height) return
    const span=layer?.span||30
    size=Math.min(width/1.06,height)/span*zoom
    cx=width/2+dx
    cy=height/2+dy
    onZoom(Math.round(zoom*100))
    if(grid && h>0) {
      for(let i=-64;i<=84;i++) {
        const ink=i%5===0?'#77839c44':'#8991a32b'
        line(bg,project([i,0,-64]),project([i,0,84]),ink)
        line(bg,project([-64,0,i]),project([84,0,i]),ink)
      }
      if(!layer) for (const i of [0,N]) {
        line(bg,project([i,0,0]),project([i,0,N]),'#66719099',1.5)
        line(bg,project([0,0,i]),project([N,0,i]),'#66719099',1.5)
      }
    }
    if(!layer && bytes.length && h>0) {
      bg.save()
      bg.translate(...project([10,0,10]))
      bg.scale(size,size*h)
      const shadow=bg.createRadialGradient(0,0,0,0,0,14)
      shadow.addColorStop(0,'#29365188')
      shadow.addColorStop(1,'#29365100')
      bg.fillStyle=shadow
      bg.fillRect(-14,-14,28,28)
      bg.restore()
    }
    gpu.render(basis,2*size/width,2*size/height,2*dx/width,-2*dy/height,center,!layer)
    // Positive world axes in screen coordinates.
    const origin=[width-60,60]
    for(const i of [0,1,2].sort((a,b)=>basis.e[a]-basis.e[b])) {
      const end=[origin[0]+basis.r[i]*34,origin[1]-basis.u[i]*34]
      const ink=['#d35453','#23865e','#466bc0'][i]
      line(bg,origin,end,ink,2)
      bg.fillStyle=ink
      bg.beginPath(); bg.arc(...end,9,0,Math.PI*2); bg.fill()
      bg.font='bold 10px system-ui'; bg.textAlign='center'; bg.fillStyle='white'
      bg.fillText('XYZ'[i],end[0],end[1]+3.5)
    }
    layer?.overlay(fg,project,basis,size)
  }
  function redraw() {
    if(!scheduled){ scheduled=true; requestAnimationFrame(draw) }
  }
  home()
  new ResizeObserver(redraw).observe(area)
  return {
    home,
    setGrid(show){ grid=show; redraw() },
    update(v,project){
      if(layer){ layer=null; home() }
      bytes=v
      gpu.upload(v,project)
      redraw()
    },
    display(next){
      const reset=next.mode!==layer?.mode
      layer=next
      if(reset) home()
      gpu.uploadScene(layer.tris)
      redraw()
    },
    focus(p){ center=p; dx=dy=0; redraw() },
    project, redraw,
    select(x,y){
      let hit=null, best=-Infinity
      for(const tri of layer.tris) {
        const [a,b,c]=tri.points.map(project)
        const det=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if(det>=-1e-8) continue
        const u=((x-a[0])*(c[1]-a[1])-(y-a[1])*(c[0]-a[0]))/det
        const v=((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]))/det
        if(u<0 || v<0 || u+v>1) continue
        const t=tri.points.reduce((z,p,i)=>z+[1-u-v,u,v][i]*dot(sub(p,center),basis.e),0)
        if(t>best){ best=t; hit=tri }
      }
      return hit
    },
    orbit(x,y){ yaw-=x*.009; pitch=Math.max(-1.55,Math.min(1.55,pitch+y*.009)); redraw() },
    pan(x,y){ dx+=x; dy+=y; redraw() },
    zoom(factor){ zoom=Math.min(4,Math.max(.45,zoom*factor)); redraw() },
    hit(x,y){
      const rect=area.getBoundingClientRect()
      if(!basis) return null
      const origin=center.map((c,i)=>c+basis.e[i]*48+
        ((x-rect.left-cx)*basis.r[i]-(y-rect.top-cy)*basis.u[i])/size)
      return pick(bytes,origin,basis.e)
    },
    highlight(cell,ink){
      fg.clearRect(0,0,width,height)
      if(!cell) return
      for(let i=0;i<3;i++) {
        const u=(i+1)%3, v=(i+2)%3
        for(let j=0;j<4;j++) {
          const a=[...cell]
          a[u]+=j&1
          a[v]+=j>>1
          const b=[...a]
          b[i]++
          line(fg,project(a),project(b),'#1d2638aa',3)
          line(fg,project(a),project(b),ink,1.6)
        }
      }
    }
  }
}
