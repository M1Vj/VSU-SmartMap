// Simulate at 120 Hz so a flash samples the same instant on every display.
const hz = 120
const initial = { tick: 0, angle: 0, speed: 0, danger: 0, flashes: 0, score: 0 }
const interval = flashes => flashes < 4 ? 180 : 120
const done = state => state.danger >= hz / 2 || state.flashes === 12

export function flashPoints(angle) {
  const tilt = Math.abs(angle)
  return tilt <= 5 ? 10 : tilt <= 12 ? 5 : 0
}

export function stepBalance(state = initial, direction = 0, wind) {
  if (done(state)) return state
  const tick = state.tick + 1
  const t = tick / hz
  const gust = wind ? wind(t) : (42 + 4 * t) * (Math.sin(2.7 * t) + .45 * Math.cos(4.4 * t))
  const speed = state.speed + (gust + 144 * direction + state.angle - 3 * state.speed) / hz
  const angle = state.angle + speed / hz
  const danger = Math.abs(angle) > 35 ? state.danger + 1 : 0
  let { flashes, score } = state
  if (danger < hz / 2 && tick % interval(flashes) === 0) {
    flashes++
    score += flashPoints(angle)
  }
  return { tick, angle, speed, danger, flashes, score }
}

const ink = '#163f3c'
const shelves = [0, 1, 2, 3].map(row => `
  <g transform="translate(0 ${row * 63 + 44})">
    ${['#e38652', '#39968b', '#ffc04f', '#e56b50', '#62bca1'].map((color, i) => {
      const h = 28 + (i + 2 * row) % 4 * 5
      return `<rect x="${i * 15 - 4}" y="${-h}" width="14" height="${h}" rx="3" fill="${color}"/>
        <path d="M${i * 15} -9h6" stroke="#fff1c4" stroke-width="3"/>`
    }).join('')}
    <rect x="-5" width="88" height="10" rx="3" fill="#c47e4f"/>
  </g>`).join('')

function book(x, y, width, color, flip) {
  return `<g transform="translate(${x + (flip ? width : 0)} ${y}) scale(${flip ? -1 : 1} 1)">
    <rect width="${width}" height="21" rx="6" fill="${color}"/>
    <path d="M${width} 5H31a5.5 5.5 0 0 0 0 11H${width}Z" fill="#fff6d9" stroke-width="2.5"/>
    <path d="M10 5v11m7-11v11" stroke="#fff1a3" stroke-width="3"/>
    <path d="M${width - 36} 10h24" stroke="#d8b27e" stroke-width="2"/>
  </g>`
}

const scene = `<svg viewBox="0 0 400 270" role="img" aria-label="A smiling carabao student balancing a stack of books in the library"
  stroke="${ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
  <rect width="400" height="270" fill="#ffe7a4" stroke="none"/>
  <path d="M100 270V115a100 100 0 0 1 200 0v155" fill="#fff4ce" stroke="#f4c16b" stroke-width="9"/>
  <g opacity=".77" stroke-width="2">
    ${[0, 400].map(x => `<g transform="translate(${x} 0) scale(${x ? -1 : 1} 1)">
      <path d="M0 0h79v270H0" fill="#9d6142"/>${shelves}
    </g>`).join('')}
  </g>
  <g data-lamp="">
    <circle cx="339" cy="57" r="41" fill="#fff596" opacity=".45" stroke="none"/>
    <path d="M339 0v32"/>
    <circle cx="339" cy="59" r="15" fill="#fffce0"/>
    <path d="M305 57q10-32 34-32t34 32Z" fill="#ffb623"/>
    <path d="M326 42l6-5" stroke="#fff4ac" stroke-width="5"/>
    <path data-rays="" d="M312 76l-9 10m36-2v13m26-21 9 10" stroke="#fff9bd" stroke-width="7" opacity="0"/>
  </g>
  <path d="M0 246h400v25H0" fill="#e99c54"/>
  <ellipse cx="200" cy="252" rx="123" ry="10" fill="#c68044" stroke="none"/>
  <path d="M119 250q2-60 81-60t81 60Z" fill="#159c90"/>
  <path d="M173 216l27 34 27-34" fill="#fff9dc" stroke="#ffbe27" stroke-width="8"/>
  ${[-1, 1].map(side => `<g transform="translate(200 0) scale(${side} 1)">
    <path d="M59 128Q101 113 116 72Q127 134 71 151Z" fill="#fff6d9"/>
    <path d="M73 143q24-12 52 5-24 38-54 14Z" fill="#99583d"/>
    <path d="M82 153l22-1" stroke="#ffaf80" stroke-width="7"/>
    <path d="M63 253q-4-29 20-29t23 29Z" fill="#744132"/>
    <path d="M85 253v-11"/>
  </g>`).join('')}
  <path d="M116 163q0-72 84-72t84 72q0 57-84 57t-84-57Z" fill="#a35e41"/>
  <path d="M159 109q5-20 41-20t41 20q-16-4-24 8l-6-10q-15 20-35 17l4-15Z" fill="#633b31"/>
  <g fill="none" stroke-width="6"><path d="M147 151q10-17 21 0m64 0q11-17 21 0"/></g>
  <path d="M138 165h15m94 0h15" stroke="#ff9178" stroke-width="9"/>
  <ellipse cx="200" cy="190" rx="57" ry="35" fill="#ffc28b"/>
  <path d="M169 180l5 4m57-4-5 4" stroke-width="7"/>
  <path d="M181 193q19 6 38 0-3 19-19 19t-19-19Z" fill="#fa7066"/>
  <g data-stack="">
    ${book(130, 69, 140, '#ff7050', false)}
    ${book(146, 48, 119, '#2bc1a4', true)}
    ${book(142, 27, 102, '#ffbf22', false)}
    <path d="M236 57h11v23l-5-5-6 5Z" fill="#ff7257" stroke-width="2"/>
  </g>
  <g font-size="20" text-anchor="middle" font-weight="900">
    <rect x="9" y="13" width="75" height="38" rx="14" fill="#fff9db"/>
    <text data-angle="" x="47" y="39" fill="${ink}" stroke="none">0°</text>
    <text data-points="" x="339" y="121" fill="#fff9ce" stroke-width="5" paint-order="stroke"></text>
  </g>
</svg>`

const markup = `<section class="visca-balance">
  <style>
    .visca-balance { color:${ink}; text-align:center; font-weight:800; line-height:1.25; user-select:none }
    .visca-balance .balance-row { display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:16px }
    .visca-balance svg { display:block; width:100%; height:auto; max-height:39dvh; margin:8px auto; border:3px solid ${ink}; border-radius:18px; box-sizing:border-box; background:#ffe7a4 }
    .visca-balance [data-meter] { height:8px; background:#ead6ab; overflow:hidden; border-radius:8px }
    .visca-balance [data-meter] i { display:block; height:100%; background:#f49918; transform-origin:left; transform:scaleX(0) }
    .visca-balance p { margin:10px 0; font-size:16px; line-height:1.35; color:${ink} }
    .visca-balance button { flex:1; background:#ffce37; color:${ink}; border:3px solid ${ink}; border-radius:15px; font:inherit; padding:10px 4px; min-height:48px; box-shadow:0 4px ${ink}; touch-action:none; cursor:pointer; -webkit-touch-callout:none }
    .visca-balance button[hidden] { display:none }
    .visca-balance button:focus-visible { outline:3px solid #07867b; outline-offset:4px }
    .visca-balance button.active, .visca-balance button:active { transform:translateY(3px); box-shadow:0 1px ${ink}; background:#65dcc3 }
    .visca-balance .balance-row:last-child { padding-bottom:5px }
  </style>
  <div class="balance-row"><span>Flash <b data-count>0</b> / 12</span><span><b data-score>0</b> pts</span></div>
  ${scene}
  <div data-meter><i></i></div>
  <p>Stay level when the lamp flashes!<br>Within 5° +10 pts · Within 12° +5 pts</p>
  <div class="balance-row">
    <button type="button" data-start>Start</button>
    <button type="button" data-left hidden>◀ Left</button>
    <button type="button" data-right hidden>Right ▶</button>
  </div>
</section>`

export function playBalance(container, { finish, sound, wind }) {
  container.innerHTML = wind ? markup.replace("Stay level when the lamp flashes!", "Stay level when the lamp flashes.<br>Win 3 rounds, or 2 including the finale.") : markup
  const get = selector => container.querySelector(selector)
  const start = get('[data-start]'), left = get('[data-left]'), right = get('[data-right]')
  const stack = get('[data-stack]'), meter = get('[data-meter] i'), angle = get('[data-angle]')
  const lamp = get('[data-lamp]'), rays = get('[data-rays]'), reward = get('[data-points]')
  const win = container.ownerDocument.defaultView
  const events = new AbortController()
  const held = new Map()
  let state = initial, frame, origin

  function cleanup() {
    events.abort()
    win.cancelAnimationFrame(frame)
    held.clear()
  }

  function update(now) {
    if (events.signal.aborted) return
    const values = [...held.values()]
    const direction = Number(values.includes(1)) - Number(values.includes(-1))
    left.classList.toggle('active', direction === -1)
    right.classList.toggle('active', direction === 1)
    const target = Math.floor((now - origin) * hz / 1000)
    while (!done(state) && state.tick < target) {
      const prev = state
      state = stepBalance(state, direction, wind)
      if (state.flashes !== prev.flashes) {
        const points = state.score - prev.score
        get('[data-count]').textContent = state.flashes
        get('[data-score]').textContent = state.score
        reward.textContent = points ? '+' + points : 'Miss'
        if (points) sound('coin')
      }
    }
    // Hold the last flash on screen or let the stack slide off before the host swaps views.
    let slide = 0
    if (done(state)) {
      const endBeat = (target - state.tick) / 36
      if (endBeat >= 1) {
        cleanup()
        finish({ score: state.score, won: state.flashes === 12 })
        return
      }
      if (state.danger) slide = endBeat ** 2
    }
    const elapsed = state.tick % interval(state.flashes)
    const lit = state.flashes > 0 && elapsed < 36
    rays.setAttribute('opacity', lit ? 1 : 0)
    lamp.style.filter = lit ? 'brightness(1.5)' : ''
    reward.setAttribute('opacity', elapsed < 72 ? 1 : 0)
    meter.style.transform = `scaleX(${elapsed / interval(state.flashes)})`
    const side = Math.sign(state.angle)
    stack.setAttribute('transform', `rotate(${state.angle + side * slide * 55} 200 90) translate(${side * slide * 125} ${slide * 32})`)
    angle.textContent = Math.ceil(Math.abs(state.angle)) + '°'
    angle.setAttribute('fill', state.danger ? '#ce3317' : ink)
    frame = win.requestAnimationFrame(update)
  }

  const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal })
  listen(start, 'click', () => {
    if (start.hidden) return
    start.hidden = true
    left.hidden = right.hidden = false
    get('p').textContent = 'Hold ◀ or ▶ · Arrow keys or A/D · Avoid tilting past 35°'
    left.focus({ preventScroll: true })
    for (const button of [left, right]) {
      listen(button, 'pointerdown', event => {
        if (event.button !== 0) return
        button.setPointerCapture(event.pointerId)
        held.set(event.pointerId, button === left ? -1 : 1)
      })
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        listen(button, type, event => held.delete(event.pointerId))
      }
    }
    for (const type of ['keydown', 'keyup']) {
      listen(win, type, event => {
        const key = event.key.toLowerCase()
        if (!['arrowleft', 'arrowright', 'a', 'd'].includes(key)) return
        if (type === 'keyup') return held.delete(key)
        if (event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        held.set(key, key === 'a' || key === 'arrowleft' ? -1 : 1)
      })
    }
    listen(win, 'blur', () => held.clear())
    origin = win.performance.now()
    frame = win.requestAnimationFrame(update)
  })
  return cleanup
}
