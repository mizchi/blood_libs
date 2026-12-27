import { openGame, LEFT, RIGHT, FORWARD, BACK, JUMP, RESET } from './simulation.js'
import { openSurface } from './surface.js'

const $ = id => document.getElementById(id)
const japanese = navigator.language.startsWith('ja')
const tr = (en,ja) => japanese ? ja : en
document.documentElement.lang = japanese ? 'ja' : 'en'
$('detail').textContent = tr('Loading the crossing…', 'ステージを読み込み中…')
$('move-label').textContent = tr('Move','移動')
$('jump-label').textContent = tr('Jump','ジャンプ')
$('reset-label').textContent = tr('Restart','リセット')
for (const [id, label] of Object.entries({
  reset: tr('Restart','やり直す'), pause: tr('Pause','一時停止'), expand:tr('Full screen','全画面'),
  pad: tr('Move','移動'), jump: tr('Jump','ジャンプ')
})) {
  $(id).title = label
  $(id).setAttribute('aria-label', label)
}
if (!document.fullscreenEnabled) $('expand').hidden = true
$('expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await $('game').requestFullscreen()
  } catch { $('expand').hidden = true }
}

async function asset(path) {
  const r = await fetch(path)
  if (!r.ok) throw Error(path + ' HTTP ' + r.status)
  return r.arrayBuffer()
}

async function play() {
  const preview = new URLSearchParams(location.search).has('playtest')
  const wasm = asset('./game.wasm')
  const level = preview ? import('./playtest.js').then(async m => m.stage(await wasm)) : asset('./tidegate.glb')
  if (preview) {
    const back = document.createElement('a')
    back.className = 'glass studio-link'
    back.href = './studio.html?resume'
    back.textContent = tr('← Studio','← 編集に戻る')
    document.querySelector('nav').prepend(back)
  }
  const [binary, glb, surface] = await Promise.all([wasm, level, openSurface($('world'), fail)])
  const {profile}=surface
  const {frame,draw,memoryBytes} = await openGame(binary,glb,surface.gpu)
  if (failed) return
  const layout = new Map([
    ['KeyA',LEFT], ['KeyD',RIGHT], ['KeyW',FORWARD], ['KeyS',BACK],
    ['ArrowLeft',LEFT], ['ArrowRight',RIGHT], ['ArrowUp',FORWARD], ['ArrowDown',BACK], ['Space',JUMP]
  ])
  let current = frame(0,0)
  let last = performance.now(), accumulator = 0
  let mode = 'play', stick = 0, stickId = null, jumping = false, pending = 0
  const bar=document.querySelector('.progress')
  bar.replaceChildren(...Array.from({length:current.total<=5?current.total:0},()=>document.createElement('i')))
  bar.hidden=!bar.childElementCount
  const held = new Set(), pad = $('pad'), dots = bar.children
  function releasePad() {
    stick = 0
    stickId = null
    pad.firstElementChild.style.transform = ''
  }
  function changeMode(next) {
    if (failed) return
    mode = next
    held.clear()
    releasePad()
    jumping = false
    pending = 0
    accumulator = 0
    last = performance.now()
    $('game').dataset.mode = mode
    $('veil').hidden = mode === 'play'
    if (mode === 'play') return
    const won = mode === 'won'
    $('message').textContent = won ? tr('Gate crossed!', 'クリア！') : tr('Paused','一時停止')
    $('detail').textContent = won ? tr('You reached the exit.', 'ゴールに到着しました。')
      : $('goal').textContent
    $('resume').hidden = false
    $('resume').textContent = won ? tr('Play again','もう一度遊ぶ') : tr('Resume','再開')
    $('resume').focus({preventScroll:true})
  }
  function updateGoal() {
    const n = current.collected, total = current.total
    $('count').textContent = n + ' / ' + total
    Array.from(dots).forEach((dot,i) => dot.classList.toggle('lit', i < n))
    $('goal').textContent = n < total ? tr('Gather the sunstones','太陽石を集めよう') : tr('Reach the exit!','ゴールを目指そう！')
  }
  function restart() {
    current = frame(RESET)
    updateGoal()
    changeMode('play')
  }
  function resume() {
    if (mode === 'won') restart()
    else changeMode('play')
  }
  $('reset').onclick = restart
  $('pause').onclick = () => changeMode('paused')
  $('resume').onclick = resume
  window.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!e.repeat && mode !== 'won') changeMode(mode === 'play' ? 'paused' : 'play')
      return
    }
    if (e.code === 'KeyR') { if (!e.repeat) restart(); return }
    if (mode !== 'play') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) resume()
      }
      return
    }
    const bit = layout.get(e.code)
    if (bit) {
      e.preventDefault()
      if (!e.repeat) pending |= bit
      held.add(e.code)
    }
  })
  window.addEventListener('keyup', e => held.delete(e.code))
  window.addEventListener('blur', () => { if (mode === 'play') changeMode('paused') })
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') changeMode('paused') })
  function steer(e) {
    if (stickId !== e.pointerId) return
    const rect = pad.getBoundingClientRect()
    const x = e.clientX - rect.left - rect.width / 2, y = e.clientY - rect.top - rect.height / 2
    const radius = Math.hypot(x,y), factor = 36 / Math.max(36,radius)
    pad.firstElementChild.style.transform = 'translate('+x*factor+'px,'+y*factor+'px)'
    const threshold = Math.max(8, radius * .37)
    stick = (x < -threshold ? LEFT : x > threshold ? RIGHT : 0) |
      (y < -threshold ? FORWARD : y > threshold ? BACK : 0)
  }
  pad.onpointerdown = e => {
    if (stickId !== null) return
    pad.setPointerCapture(e.pointerId)
    stickId = e.pointerId
    steer(e)
  }
  pad.onpointermove = steer
  pad.onlostpointercapture = releasePad
  $('jump').onpointerdown = e => {
    $('jump').setPointerCapture(e.pointerId)
    jumping = true
    pending |= JUMP
  }
  $('jump').onlostpointercapture = () => { jumping = false }
  function animate(now) {
    if (failed) return
    try { tick(now) } catch (error) { fail(error) }
  }
  function tick(now) {
    const frameMs=Math.max(0,now-last)
    const elapsed=Math.min(frameMs/1000,5/60)
    last = now
    if (mode === 'play') {
      const start=profile.active?performance.now():0
      accumulator += elapsed * 60
      let mask = stick | (jumping ? JUMP : 0)
      for (const code of held) mask |= layout.get(code)
      while (accumulator >= 1) {
        accumulator--
        const previous = current
        current = frame(mask | pending)
        pending = 0
        if (previous.collected !== current.collected) updateGoal()
        if (current.won) { changeMode('won'); break }
      }
      const submit=profile.active?performance.now():0
      if(profile.active) profile.start()
      surface.render(draw,current.won ? 1 : accumulator)
      if(profile.active) profile.show(frameMs,submit-start,performance.now()-submit,memoryBytes())
    }
    requestAnimationFrame(animate)
  }
  updateGoal()
  changeMode('play')
  animate(performance.now())
}

let failed = false
function fail(error) {
  if (failed) return
  failed = true
  $('game').dataset.mode = 'error'

  console.error(error)
  $('veil').hidden = false
  $('message').textContent = tr('Unable to start', '起動できませんでした')
  $('detail').textContent = tr('Use a WebGPU-enabled browser and check your connection.', 'WebGPU 対応ブラウザと通信環境をご確認ください。')
  const studio = document.querySelector('.studio-link')
  $('resume').textContent = studio ? studio.textContent : tr('Try again','再読み込み')
  $('resume').onclick = () => studio ? location.assign(studio.href) : location.reload()
  $('resume').hidden = false
}
play().catch(fail)
