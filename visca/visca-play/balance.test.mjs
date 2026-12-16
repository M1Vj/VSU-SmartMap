import test from 'node:test'
import assert from 'node:assert/strict'
import { flashPoints, playBalance, stepBalance } from './balance.js'

test('both sides of each inclusive scoring band', () => {
  for (const sign of [-1, 1]) {
    assert.deepEqual([0, 5, 5.01, 12, 12.01].map(a => flashPoints(a * sign)), [10, 10, 5, 5, 0])
  }
})

// One decision per 100 ms, using the current lean and the direction of motion.
function nudge(state) {
  const ahead = state.angle + .2 * state.speed
  return Math.abs(ahead) < 3 ? 0 : -Math.sign(ahead)
}

test('four slow flashes then eight fast ones, ending at 14 s even if play continues', () => {
  let state = stepBalance(), direction = 0
  const flashes = []
  while (state.tick < 1680) {
    if (state.tick % 12 === 1) direction = nudge(state)
    const next = stepBalance(state, direction)
    assert.equal(next.tick, state.tick + 1)
    if (next.flashes !== state.flashes) flashes.push(next.tick / 120)
    state = next
  }
  assert.deepEqual(flashes, [1.5, 3, 4.5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  assert.equal(state.score, 120)
  assert.equal(stepBalance(state, -1), state)
})

test('only a continuous half second beyond 35° tumbles, including on the last flash', () => {
  for (const sign of [-1, 1]) {
    const edge = { ...stepBalance(), angle: sign * 36, danger: 58, tick: 1678, flashes: 11 }
    const warning = stepBalance(edge)
    assert.equal(warning.danger, 59)
    assert.equal(stepBalance({ ...warning, angle: sign * 34 }).danger, 0)
    const fallen = stepBalance(warning)
    assert.equal(fallen.danger, 60)
    assert.equal(fallen.flashes, 11)
    assert.equal(stepBalance(fallen), fallen)
  }
})

// Exercise the adapter without a browser. Keep real EventTarget/AbortSignal behavior.
function mount() {
  const win = new EventTarget(), nodes = new Map()
  let pending
  win.performance = { now: () => 0 }
  win.requestAnimationFrame = fn => {
    assert.equal(pending, undefined)
    pending = fn
    return 1
  }
  win.cancelAnimationFrame = id => { if (id === 1) pending = undefined }
  function get(selector) {
    if (!nodes.has(selector)) nodes.set(selector, Object.assign(new EventTarget(), {
      style: {}, classList: { toggle() {} }, focus() {}, setPointerCapture() {},
      setAttribute(key, value) { this[key] = value }
    }))
    return nodes.get(selector)
  }
  const results = [], sounds = []
  const cleanup = playBalance({ ownerDocument: { defaultView: win }, querySelector: get }, {
    finish: result => results.push(result), sound: cue => sounds.push(cue)
  })
  function draw(ms) {
    const callback = pending
    pending = undefined
    callback(ms)
  }
  function key(type, key) {
    return win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key }))
  }
  return { get, results, sounds, cleanup, draw, key, pending: () => pending,
    start: () => get('[data-start]').dispatchEvent(new Event('click')) }
}

test('Start gates play, pointer holds move the books, closing cancels frames and handlers', () => {
  const game = mount()
  assert.equal(game.pending(), undefined)
  game.start()
  game.start()
  const left = game.get('[data-left]')
  left.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 3 }))
  game.draw(500)
  assert.match(game.get('[data-stack]').transform, /^rotate\(-/)
  left.dispatchEvent(Object.assign(new Event('pointercancel'), { pointerId: 3 }))
  game.draw(1500)
  assert.equal(game.get('[data-count]').textContent, 1)
  const stale = game.pending()
  game.cleanup()
  game.cleanup()
  stale(15000)
  game.start()
  assert.equal(game.key('keydown', 'a'), true)
  assert.equal(game.pending(), undefined)
  assert.deepEqual(game.results, [])
})

test('a stalled frame accounts for each earned coin and one loss, then releases input', () => {
  const game = mount()
  game.start()
  game.draw(15000)
  assert.deepEqual(game.results, [{ score: 10, won: false }])
  assert.deepEqual(game.sounds, ['coin', 'coin'])
  assert.equal(game.pending(), undefined)
  assert.equal(game.key('keydown', 'ArrowLeft'), true)
})

test('alternating keyboard controls can win once and receive all twelve coins', () => {
  const game = mount()
  game.start()
  let state = stepBalance()
  game.draw(9)
  for (let i = 0; i < 140; i++) {
    const direction = nudge(state)
    const key = direction < 0 ? (i % 2 ? 'A' : 'ArrowLeft') : (i % 2 ? 'd' : 'ArrowRight')
    if (direction) assert.equal(game.key('keydown', key), false)
    for (let tick = 0; tick < 12; tick++) state = stepBalance(state, direction)
    game.draw(9 + (i + 1) * 100)
    if (direction) game.key('keyup', key)
  }
  assert.equal(game.get('[data-rays]').opacity, 1)
  assert.equal(game.get('[data-count]').textContent, 12)
  assert.deepEqual(game.results, [])
  game.draw(14300)
  assert.deepEqual(game.results, [{ score: 120, won: true }])
  assert.deepEqual(game.sounds, Array(12).fill('coin'))
  assert.equal(game.pending(), undefined)
})
