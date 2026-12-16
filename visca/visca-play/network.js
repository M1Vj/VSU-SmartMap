// Stateless room broadcasts. Only the latest sample survives a reconnect.
const MOVE = 500, IDLE = 5000, TTL = 15000, CHAT = 1000
const noop = () => {}
const bounded = (value, max) => Number.isFinite(value) && Math.abs(value) <= max
const integer = (value, max) => Number.isInteger(value) && value >= 0 && value <= max
const clean = (value, max) => typeof value === 'string' && value.length <= max &&
  value.trim().length > 0 && !/[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069<>]/u.test(value)
const position = p => p && bounded(p.x, 100000) && bounded(p.z, 100000) &&
  bounded(p.air, 1000) && p.air >= 0
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z, a.air - b.air) <= 25

// Copy only the public fields, even when update receives a larger game object.
function sample(s) {
  if (!position(s)) return null
  const { x, z, yaw, air, speed, wave, name, color, hat, score } = s
  if (!bounded(yaw, 1e6) || !bounded(speed, 1000) || typeof wave !== 'boolean' ||
      !clean(name, 32) || !integer(score, 1e9) ||
      !(integer(color, 0xffffff) || (typeof color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color))) ||
      !integer(hat, 3)) return null
  const state = { x, z, yaw, air, speed, wave, name, color, hat, score }
  if ('species' in s || 'outfit' in s) {
    if (!integer(s.species, 8) || !integer(s.outfit, 7)) return null
    state.species = s.species
    state.outfit = s.outfit
  }
  return state
}

function parse(data) {
  if (typeof data !== 'string' || data.length > 4096) return null
  try { return JSON.parse(data) } catch { return null }
}

export function validPacket(packet, now = Date.now()) {
  if (!packet || typeof packet !== 'object' || Object.keys(packet).length !== 5) return false
  const { id, seq, at, kind, data } = packet
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) ||
      !Number.isSafeInteger(seq) || seq < 1 || !Number.isSafeInteger(at) ||
      at > now + 5000 || now - at >= (kind === 'chat' ? 5000 : TTL)) return false
  if (kind === 'state') {
    const state = sample(data)
    return !!state && Object.keys(data).length === Object.keys(state).length
  }
  if (kind === 'chat') return !!position(data) && Object.keys(data).length === 4 && clean(data.text, 160)
  return kind === 'leave' && data === null
}

function party(room, receive, status) {
  if (typeof EventSource !== 'function' || typeof fetch !== 'function') return null
  const path = '/visca-play/rooms/' + room
  let source, retry, pending = 0, tail = Promise.resolve()

  function disconnect() {
    clearTimeout(retry)
    source?.close()
    source = null
  }
  function reconnect() {
    disconnect()
    retry = setTimeout(connect, 2000)
    status('offline')
  }
  function connect() {
    try { source = new EventSource(path) } catch { reconnect(); return }
    const current = source
    source.onopen = () => { if (source === current) status('online') }
    source.onmessage = e => { if (source === current) receive(parse(e.data)) }
    source.onerror = () => { if (source === current) reconnect() }
    status('connecting')
  }
  connect()
  return {
    send(packet) {
      if (source?.readyState !== 1 || pending >= 4) return false
      const current = source
      const leave = packet.kind === 'leave'
      // Serialize POSTs so a newer movement sample cannot overtake a chat.
      pending++
      tail = tail.then(async () => {
        if (!leave && source !== current) return
        const response = await fetch(path, {
          method: 'POST', mode: 'same-origin', redirect: 'error', keepalive: leave,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet),
          signal: AbortSignal.timeout(4000),
        })
        if (!response.ok) throw new Error('Relay unavailable')
      }).catch(() => { if (source === current) reconnect() }).finally(() => { pending-- })
      return true
    },
    close: disconnect,
  }
}

function local(topic, receive, status) {
  let channel
  try { channel = new BroadcastChannel(topic) } catch { return null }
  channel.onmessage = ({ data }) => receive(parse(data))
  status('local')
  return {
    send(packet) {
      try { channel.postMessage(JSON.stringify(packet)); return true }
      catch { status('offline'); return false }
    },
    close() { channel.onmessage = null; channel.close() },
  }
}

function hosted(topic, url, key, receive, status) {
  if (typeof WebSocket !== 'function' || typeof url !== 'string' ||
      !/^https:\/\/[a-z0-9-]{1,63}\.supabase\.co\/?$/i.test(url) ||
      typeof key !== 'string' || !/^sb_publishable_[\w-]{1,256}$/.test(key)) return null
  const endpoint = 'wss://' + new URL(url).host +
    '/realtime/v1/websocket?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0'
  let socket, timer, join, joined = false, retry = 1000, ref = 0
  const next = () => String(++ref)

  function disconnect() {
    clearTimeout(timer)
    joined = false
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
    socket.close()
    socket = null
  }

  function reconnect() {
    disconnect()
    timer = setTimeout(connect, retry * (0.8 + Math.random() * 0.2))
    retry = Math.min(retry * 2, 30000)
    status('offline')
  }

  function send(frame) {
    if (socket?.readyState !== 1 || socket.bufferedAmount > 16384) return false
    try { socket.send(JSON.stringify(frame)); return true }
    catch { return false }
  }

  function connect() {
    try { socket = new WebSocket(endpoint) } catch { reconnect(); return }
    const current = socket
    join = next()
    let pending
    timer = setTimeout(reconnect, 10000)
    socket.onclose = socket.onerror = () => { if (socket === current) reconnect() }
    socket.onopen = () => {
      if (socket !== current) return
      const config = { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false }
      if (!send({ topic, event: 'phx_join', ref: join, join_ref: join, payload: { config } })) reconnect()
    }
    function heartbeat() {
      pending = next()
      timer = setTimeout(reconnect, 10000)
      if (!send({ topic: 'phoenix', event: 'heartbeat', ref: pending, payload: {} })) reconnect()
    }
    socket.onmessage = ({ data }) => {
      if (socket !== current) return
      const frame = parse(data)
      if (!frame) return
      const { event, payload, ref } = frame
      if (frame.topic === 'phoenix' && pending && event === 'phx_reply' && ref === pending) {
        if (payload?.status !== 'ok') return reconnect()
        pending = null
        retry = 1000
        clearTimeout(timer)
        timer = setTimeout(heartbeat, 15000)
        return
      }
      if (frame.topic !== topic || (frame.join_ref != null && frame.join_ref !== join)) return
      if (event === 'phx_close' || event === 'phx_error' ||
          (event === 'system' && payload?.status === 'error')) return reconnect()
      if (!joined && event === 'phx_reply' && ref === join) {
        if (payload?.status !== 'ok') return reconnect()
        joined = true
        clearTimeout(timer)
        timer = setTimeout(heartbeat, 15000)
        status('online')
      } else if (joined && event === 'broadcast' && payload?.type === 'broadcast' &&
                 payload.event === 'play') receive(payload.payload)
    }
    status('connecting')
  }

  connect()
  return {
    send(packet) {
      return joined && send({ topic, event: 'broadcast', ref: next(), join_ref: join,
        payload: { type: 'broadcast', event: 'play', payload: packet } })
    },
    close: disconnect,
  }
}

export function createRoom({ room = 'campus', lan = false, url, key, onPeer = noop, onLeave = noop,
  onMessage = noop, onStatus = noop } = {}) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('')
  const peers = new Map()
  let link, interval, closed = false, status, me, sent, seq = 0
  let last = -Infinity, spoken = -Infinity

  function report(value) {
    if (closed || status === value) return
    status = value
    if (value === 'online') { sent = null; flush() }
    onStatus(value)
  }

  function send(kind, data) {
    return link?.send({ id, seq: ++seq, at: Date.now(), kind, data }) ?? false
  }

  function flush() {
    const now = Date.now()
    if (!me || closed || (status !== 'online' && status !== 'local') || now - last < MOVE) return
    if (sent && now - last < IDLE && Object.keys(me).every(k => me[k] === sent[k])) return
    if (send('state', me)) { sent = me; last = now }
  }

  function receive(packet) {
    const now = Date.now()
    if (closed || !validPacket(packet, now) || packet.id === id) return
    const { id: from, seq, kind, data } = packet
    const peer = peers.get(from)
    if (peer && seq <= peer.seq) return
    if (kind === 'state') {
      if (!peer && peers.size >= 128) return
      if (!peer?.state) sent = null // Let a new arrival see us on the next permitted frame.
      peers.set(from, { state: data, seq, seen: now, chat: peer?.chat ?? -Infinity })
      onPeer(from, { ...data })
      return
    }
    if (!peer?.state) return
    if (kind === 'leave' && data === null) {
      peers.set(from, { seq, seen: now })
      onLeave(from)
    } else if (kind === 'chat') {
      peer.seq = seq // A distant message must stay discarded if replayed after moving closer.
      if (!me || now - peer.seen >= TTL || now - peer.chat < CHAT ||
          !near(me, peer.state) || !near(me, data)) return
      peer.chat = now
      onMessage(from, data.text)
    }
  }

  function tick() {
    const now = Date.now()
    for (const [from, peer] of peers) {
      if (now - peer.seen < TTL) continue
      if (peer.state) {
        peers.set(from, { seq: peer.seq, seen: now })
        onLeave(from)
      } else if (now - peer.seen >= TTL + 5000) peers.delete(from)
    }
    flush()
  }

  if (typeof room === 'string' && /^[\w-]{1,48}$/.test(room)) {
    const topic = 'realtime:visca-play:v1:' + room
    link = lan === true ? party(room, receive, report) :
      url || key ? hosted(topic, url, key, receive, report) : local(topic, receive, report)
  }
  if (link) interval = setInterval(tick, MOVE)
  else report('offline')

  return {
    id,
    update(state) {
      if (closed) return
      me = sample(state)
      flush()
    },
    say(text) {
      const now = Date.now()
      if (closed || !me || !clean(text, 160) || now - spoken < CHAT) return false
      if (![...peers.values()].some(p => p.state && now - p.seen < TTL && near(me, p.state))) return false
      const { x, z, air } = me
      if (!send('chat', { x, z, air, text: text.trim() })) return false
      spoken = now
      return true
    },
    close() {
      if (closed) return
      closed = true
      clearInterval(interval)
      if (last !== -Infinity) send('leave', null)
      link?.close()
      peers.clear()
    },
  }
}
