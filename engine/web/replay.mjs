import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { openGame, LEFT, RIGHT, FORWARD, BACK, RESET, JUMP } from './simulation.js'

const asset = name => readFile(new URL('../../dist/tidegate/' + name, import.meta.url))
const {frame} = await openGame(await asset('game.wasm'), await asset('tidegate.glb'))
function run(mask, ticks) {
  let end
  for (let t = 0; t < ticks; t += 5) end = frame(mask, Math.min(5, ticks - t))
  return end
}
const start = frame(0, 0)
assert.equal(start.collected, 0)
assert.equal(start.total, 3)
assert.equal(start.won, false)
run(0, 10)
assert.ok(run(JUMP, 8).y > 0.5)
frame(RESET)
const blocked = run(FORWARD, 180)
assert.ok(Math.abs(blocked.z + 4.555) < 0.01)
assert.equal(blocked.collected, 1)
assert.equal(blocked.won, false)
frame(RESET)
for (const [mask, ticks] of [[LEFT,24],[FORWARD,24],[RIGHT,48],[FORWARD,25],[LEFT,24],[FORWARD,105]]) run(mask,ticks)
const win = frame(0, 0)
assert.equal(win.collected, 3)
assert.equal(win.won, true)
assert.deepEqual(frame(RESET), start)
const fall = run(BACK,70)
assert.ok(fall.y < -0.5)
const respawn = run(BACK,50)
assert.ok(respawn.y >= -1e-5)
assert.equal(respawn.collected, 0)
assert.equal(respawn.won, false)
console.log('Tidegate Wasm replay passed')
