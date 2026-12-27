// Measure fixed updates with no GPU work. Pass a previous game.wasm for A/B.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { openGame, LEFT, RIGHT, FORWARD, RESET, BACK } from './simulation.js'

const asset = name => new URL('../../dist/tidegate/' + name, import.meta.url)
const glb = await readFile(asset('tidegate.glb'))
const paths = [...process.argv.slice(2), asset('game.wasm')]
const games = await Promise.all(paths.map(async file => openGame(await readFile(file), glb)))
const sequence = [[RESET,1],[FORWARD,180],[RESET,1],[LEFT,24],[FORWARD,24],
  [RIGHT,48],[FORWARD,25],[LEFT,24],[FORWARD,105],[RESET,1],[BACK,120]]
const inputs = sequence.flatMap(([key,n]) => Array(n).fill(key))

// Compare every tick, including the gate, pickups, win, fall and resets.
for (const key of inputs) {
  const state = games[0].frame(key)
  for (const g of games.slice(1)) assert.deepEqual(g.frame(key), state)
}

const batches = sequence.flatMap(([key,n]) =>
  Array.from({length:Math.ceil(n/5)}, (_,i) => [key, Math.min(5, n-5*i)]))
function time({frame}) {
  const start = performance.now()
  for (let r=0; r<20; r++) for (const [key,n] of batches) frame(key,n)
  return (performance.now() - start) * 1000 / (20 * inputs.length)
}
const samples = games.map(() => [])
for (let r=-3; r<11; r++) {
  for (let j=0; j<games.length; j++) {
    const i = (r+3+j) % games.length
    const us = time(games[i])
    if (r >= 0) samples[i].push(us)
  }
}
for (const [i,values] of samples.entries()) {
  values.sort((a,b) => a-b)
  console.log(paths[i].toString(), values[5].toFixed(3), 'µs/tick (median, 11 runs)')
}
