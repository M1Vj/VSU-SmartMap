import test from 'node:test'
import assert from 'node:assert/strict'
import { createRoom } from './network.js'

const player = { x: 0, z: 0, air: 0, yaw: 0, speed: 0, wave: false,
  name: 'Tala', color: '#ff744d', hat: 2, score: 4 }
const project = { room: 'court', url: 'https://example.supabase.co/', key: 'sb_publishable_fixture' }

test('same-room tabs exchange state, text at 25 m and leave over native BroadcastChannel',
  { timeout: 3000 }, async t => {
    const room = crypto.randomUUID()
    const aSeen = Promise.withResolvers(), bSeen = Promise.withResolvers()
    const message = Promise.withResolvers(), left = Promise.withResolvers()
    const statuses = [], other = []
    const a = createRoom({ room, onPeer: (...args) => bSeen.resolve(args),
      onLeave: left.resolve, onMessage: (...args) => message.resolve(args),
      onStatus: value => statuses.push(value) })
    const b = createRoom({ room, onPeer: (...args) => aSeen.resolve(args) })
    const c = createRoom({ room: room + '-other', onPeer: id => other.push(id) })
    t.after(() => { a.close(); b.close(); c.close() })
    assert.deepEqual(statuses, ['local'])
    assert.notEqual(a.id, b.id)
    a.update({ ...player, privateField: 'omitted' })
    const state = { ...player, x: 15, z: 20, name: 'Sam', wave: true }
    b.update(state)
    assert.deepEqual(await aSeen.promise, [a.id, player])
    assert.deepEqual(await bSeen.promise, [b.id, state])
    b.update({ ...state, air: 1 })
    assert.equal(b.say('too far'), false)
    b.update(state)
    assert.equal(b.say(' hello! '), true)
    assert.equal(b.say('again'), false)
    assert.deepEqual(await message.promise, [b.id, 'hello!'])
    b.update({ ...state, x: NaN }) // An invalid final sample must not suppress departure.
    b.close()
    assert.equal(await left.promise, b.id)
    assert.equal(b.say('closed'), false)
    assert.deepEqual(other, [])
  })

function simulate(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1800000000000 })
  const sockets = []
  class Socket {
    frames = []
    readyState = 0
    bufferedAmount = 0
    constructor(url) { this.url = new URL(url); sockets.push(this) }
    open() { this.readyState = 1; this.onopen(); return this.frames[0] }
    send(data) { this.frames.push(JSON.parse(data)) }
    receive(frame) { this.onmessage({ data: JSON.stringify(frame) }) }
    reply({ topic, ref }, status = 'ok') { this.receive({ topic, ref, event: 'phx_reply', payload: { status } }) }
    close() { this.readyState = 3 }
  }
  const original = globalThis.WebSocket
  globalThis.WebSocket = Socket
  t.after(() => { globalThis.WebSocket = original })
  return { sockets, tick: ms => t.mock.timers.tick(ms) }
}

function online(t) {
  const { sockets, tick } = simulate(t)
  const statuses = [], peers = [], messages = [], leaves = []
  const client = createRoom({ ...project, onStatus: s => statuses.push(s),
    onPeer: (...args) => peers.push(args), onMessage: (...args) => messages.push(args),
    onLeave: id => leaves.push(id) })
  t.after(() => client.close())
  const socket = sockets[0]
  client.update(player)
  const join = socket.open()
  assert.equal(socket.frames.length, 1)
  socket.reply({ ...join, ref: 'wrong' })
  assert.deepEqual(statuses, ['connecting'])
  socket.reply(join)
  assert.deepEqual(statuses, ['connecting', 'online'])
  return { client, socket, sockets, tick, join, statuses, peers, messages, leaves }
}

test('hosted join, latest sample at 2 Hz, idle refresh, heartbeat and fresh join after timeout', t => {
  const { client, socket, sockets, tick, join, statuses } = online(t)
  assert.equal(socket.url.origin + socket.url.pathname, 'wss://example.supabase.co/realtime/v1/websocket')
  assert.equal(socket.url.searchParams.get('vsn'), '1.0.0')
  assert.equal(socket.url.searchParams.get('apikey'), project.key)
  assert.equal(join.event, 'phx_join')
  assert.equal(join.topic, 'realtime:visca-play:v1:court')
  assert.equal(join.join_ref, join.ref)
  assert.deepEqual(join.payload, { config: { broadcast: { ack: false, self: false },
    presence: { enabled: false }, private: false } })
  const states = () => socket.frames.filter(f => f.event === 'broadcast')
  assert.equal(states()[0].payload.type, 'broadcast')
  assert.equal(states()[0].payload.event, 'play')
  assert.deepEqual(states()[0].payload.payload.data, player)
  for (let x = 1; x <= 60; x++) client.update({ ...player, x })
  tick(499)
  assert.equal(states().length, 1)
  tick(1)
  assert.equal(states()[1].payload.payload.data.x, 60)
  tick(4999)
  assert.equal(states().length, 2)
  tick(1)
  assert.equal(states().length, 3)
  tick(9500)
  const beat = socket.frames.find(f => f.event === 'heartbeat')
  assert.equal(beat.topic, 'phoenix')
  assert.deepEqual(beat.payload, {})
  socket.reply(beat)
  tick(15000)
  assert.equal(socket.frames.filter(f => f.event === 'heartbeat').length, 2)
  socket.reply(beat) // Old reply cannot acknowledge the new heartbeat.
  tick(10000)
  assert.equal(statuses.at(-1), 'offline')
  assert.equal(socket.readyState, 3)
  client.update({ ...player, x: 99 })
  tick(1000)
  const second = sockets[1], rejoin = second.open()
  assert.notEqual(rejoin.ref, join.ref)
  second.reply(rejoin)
  assert.equal(second.frames[1].payload.payload.data.x, 99)
  assert.equal(statuses.at(-1), 'online')
  second.receive({ event: 'phx_error', topic: join.topic })
  client.close()
  tick(60000)
  assert.equal(sockets.length, 2)
})

test('bad join and stalled socket back off without accepting stale callbacks', t => {
  const { sockets, tick } = simulate(t)
  const client = createRoom(project)
  t.after(() => client.close())
  const first = sockets[0], join = first.open(), stale = first.onmessage
  first.reply(join, 'error')
  tick(799)
  assert.equal(sockets.length, 1)
  tick(201)
  stale({ data: JSON.stringify({ ...join, event: 'phx_reply', payload: { status: 'ok' } }) })
  assert.equal(sockets[1].frames.length, 0)
  tick(10000)
  assert.equal(sockets[1].readyState, 3)
  tick(1300)
  assert.equal(sockets.length, 2)
  tick(700)
  assert.equal(sockets.length, 3)
  client.close()
  tick(60000)
  assert.equal(sockets.length, 3)
})

test('untrusted state, replay, chat origin, receiver distance, expiry and leave tombstones', t => {
  const { socket, client, peers, messages, leaves, tick } = online(t)
  const frame = socket.frames[1], id = 'b'.repeat(32)
  const push = (seq, data = player, kind = 'state', patch = {}, envelope = {}) => {
    const packet = { id, seq, at: Date.now(), kind, data, ...patch }
    socket.receive({ ...frame, payload: { ...frame.payload, payload: packet }, ...envelope })
  }
  const chat = { x: 0, z: 0, air: 0, text: 'hi' }
  for (const data of ['{', 'null', 'x'.repeat(4097), new Uint8Array(5)]) socket.onmessage({ data })
  for (const patch of [{ x: '0' }, { z: 1e9 }, { wave: 1 }, { air: -1 }, { yaw: null },
    { name: '<img>' }, { color: 'url(a)' }, { hat: {} }, { score: -1 }, { extra: 0 }]) {
    push(99, { ...player, ...patch })
  }
  for (const patch of [{ id: client.id }, { id: '*' }, { seq: 1.5 }, { at: Date.now() - 15000 },
    { at: Date.now() + 5001 }, { kind: 'unknown' }]) push(99, player, 'state', patch)
  push(99, player, 'state', {}, { topic: 'another-room' })
  push(99, player, 'state', {}, { join_ref: 'wrong' })
  push(99, chat, 'chat')
  assert.deepEqual(peers, [])
  push(1)
  push(1)
  assert.deepEqual(peers, [[id, player]])
  peers[0][1].x = 500 // The UI does not own the internal distance check.
  client.update({ ...player, x: 26 })
  push(2, chat, 'chat')
  client.update(player)
  push(2, chat, 'chat')
  push(3, { ...chat, z: 25.01 }, 'chat')
  push(4, { ...chat, text: 'a'.repeat(161) }, 'chat')
  push(5, { ...chat, text: '\u202e' }, 'chat')
  push(6, chat, 'chat', { at: Date.now() - 5000 })
  assert.deepEqual(messages, [])
  push(7, chat, 'chat')
  push(7, chat, 'chat')
  push(8, chat, 'chat')
  assert.deepEqual(messages, [[id, 'hi']])
  tick(1000)
  push(9, { ...player, x: 26 })
  push(10, chat, 'chat')
  assert.equal(messages.length, 1)
  tick(15000)
  assert.deepEqual(leaves, [id])
  push(9)
  push(11, chat, 'chat')
  assert.equal(peers.length, 2)
  assert.equal(messages.length, 1)
  push(12)
  push(13, null, 'leave')
  push(12)
  assert.equal(peers.length, 3)
  assert.deepEqual(leaves, [id, id])
})

test('invalid URL, non-publishable keys and invalid rooms stay offline', t => {
  const { sockets } = simulate(t)
  for (const patch of [{ room: 'bad:name' }, { key: 'unknown' }, { url: '' }, { key: '' },
    { url: 'https://example.supabase.co.evil.invalid' }, { url: 'https://example.supabase.co/?query' }]) {
    const statuses = []
    const client = createRoom({ ...project, ...patch, onStatus: value => statuses.push(value) })
    assert.deepEqual(statuses, ['offline'])
    client.close()
  }
  assert.equal(sockets.length, 0)
})
