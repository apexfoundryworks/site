// The 3D print screen. The preview draws the same triangles that go in the STL file.
import { html, Button, Header, Choice, useState, useEffect, useLayoutEffect, useRef, useMemo } from './ui.js'
import * as store from './store.js'
import { state, deck, ask, prefs, set } from './store.js'
import { punched, say, usedColumns, clean } from './cards.js'
import { save } from './files.js'

const filaments = [['Blue', '#2d72cc'], ['Card stock', '#e9d7a0'], ['Charcoal', '#3a4c55'], ['Orange', '#e57a2e'], ['White', '#f2f2ee']]

// MARK: Preview

const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0)
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => a.map(n => n / Math.hypot(...a))

/// Looks at the middle of the card from `turn` around it and `tilt` above it.
function view({ turn, tilt, far }, aspect) {
  const eye = [Math.sin(turn) * Math.cos(tilt), -Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)].map(n => n * far), back = unit(eye)
  const right = unit([Math.cos(turn), Math.sin(turn), 0]), up = cross(back, right), f = 1 / Math.tan(.45), near = 1, end = 2000
  const row = (v, k) => [v[0] * k, v[1] * k, v[2] * k, -dot(v, eye) * k], z = row(back, 1)
  const fit = f * Math.min(1, aspect / 1.3) // Keeps the whole card in a tall window.
  const a = (end + near) / (near - end), b = 2 * end * near / (near - end)
  const rows = [row(right, fit / aspect), row(up, fit), [z[0] * a, z[1] * a, z[2] * a, z[3] * a + b], z.map(n => -n)]
  return { matrix: new Float32Array([0, 1, 2, 3].flatMap(c => rows.map(r => r[c]))), eye }
}

function makeScene(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true })
  if (!gl) return null
  const program = gl.createProgram()
  const shader = (kind, text) => { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s) }
  shader(gl.VERTEX_SHADER, 'attribute vec3 p, n; uniform mat4 m; varying vec3 v, w; void main() { v = n; w = p; gl_Position = m * vec4(p, 1.); }')
  shader(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec3 v, w; uniform vec3 color, eye; void main() { vec3 n = normalize(v), e = normalize(eye - w); float key = max(dot(n, normalize(vec3(-.4, -.5, .9))), 0.), front = abs(dot(n, e)); gl_FragColor = vec4(color * (.34 + .5 * key + .26 * front), 1.); }')
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  const place = { p: gl.getAttribLocation(program, 'p'), n: gl.getAttribLocation(program, 'n') }, spot = name => gl.getUniformLocation(program, name)
  for (const [name, at] of [['n', 0], ['p', 12]]) { gl.enableVertexAttribArray(place[name]); gl.vertexAttribPointer(place[name], 3, gl.FLOAT, false, 24, at) }
  let count = 0
  return {
    load(points) { count = points.length / 6; gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW) },
    draw(camera, color) {
      const sharp = Math.min(2, devicePixelRatio || 1)
      canvas.width = canvas.clientWidth * sharp
      canvas.height = canvas.clientHeight * sharp
      const { matrix, eye } = view(camera, canvas.width / Math.max(1, canvas.height))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.enable(gl.DEPTH_TEST)
      gl.clearColor(.8, .84, .85, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(spot('m'), false, matrix)
      gl.uniform3fv(spot('eye'), eye)
      gl.uniform3fv(spot('color'), [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255))
      gl.drawArrays(gl.TRIANGLES, 0, count)
    },
  }
}

/// A binary STL has 50 bytes for each triangle: its normal, three corners and two bytes to spare. Every shape is made the same size on screen.
function points(stl, { width, height }) {
  const v = new DataView(stl.buffer, stl.byteOffset), count = v.getUint32(80, true), out = new Float32Array(count * 18), fit = 100 / Math.max(width, height)
  for (let t = 0, o = 0; t < count; t++) for (let corner = 1; corner < 4; corner++) {
    const at = 84 + t * 50, f = (i, k) => v.getFloat32(at + i * 12 + k * 4, true)
    out[o++] = f(0, 0); out[o++] = f(0, 1); out[o++] = f(0, 2)
    out[o++] = (f(corner, 0) - width / 2) * fit; out[o++] = (f(corner, 1) - height / 2) * fit; out[o++] = f(corner, 2) * fit
  }
  return out
}

function Model({ stl, shape, color }) {
  const ref = useRef(), scene = useRef(), camera = useRef({ turn: -.25, tilt: .8, far: 140 }), held = useRef(new Map()), [works, setWorks] = useState(true)
  const draw = () => scene.current?.draw(camera.current, color), latest = useRef(draw)
  latest.current = draw
  useLayoutEffect(() => {
    scene.current = makeScene(ref.current)
    setWorks(!!scene.current)
    const watch = new ResizeObserver(() => latest.current())
    watch.observe(ref.current)
    const zoom = e => { e.preventDefault(); move(0, 0, Math.exp(e.deltaY / 500)) }
    ref.current.addEventListener('wheel', zoom, { passive: false })
    return () => watch.disconnect()
  }, [])
  useLayoutEffect(() => { if (stl && scene.current) { scene.current.load(points(stl, shape)); draw() } }, [stl])
  useLayoutEffect(draw, [color])
  const move = (x, y, zoom = 1) => { const c = camera.current; c.turn -= x / 150; c.tilt = Math.max(-1.5, Math.min(1.5, c.tilt + y / 150)); c.far = Math.max(40, Math.min(500, c.far * zoom)); latest.current() }
  const go = e => {
    const all = held.current, old = all.get(e.pointerId)
    if (!old) return
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1], now = [e.clientX, e.clientY]
    if (other) move(0, 0, Math.hypot(old[0] - other[0], old[1] - other[1]) / Math.max(1, Math.hypot(now[0] - other[0], now[1] - other[1])))
    else move(now[0] - old[0], now[1] - old[1])
    all.set(e.pointerId, now)
  }
  const keys = e => { const by = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, -15], ArrowDown: [0, 15], '+': [0, 0, .9], '=': [0, 0, .9], '-': [0, 0, 1.1] }[e.key]; if (by) { e.preventDefault(); move(...by) } }
  const letGo = e => held.current.delete(e.pointerId)
  return html`<div class="model"><canvas ref=${ref} tabindex="0" role="img" aria-label="The card in 3D. The arrow keys turn it, and plus and minus zoom." onKeyDown=${keys}
    onPointerDown=${e => { e.currentTarget.setPointerCapture(e.pointerId); held.current.set(e.pointerId, [e.clientX, e.clientY]) }} onPointerMove=${go} onPointerUp=${letGo} onPointerCancel=${letGo} />
    <p>${works ? 'Drag to turn. Scroll or pinch to zoom.' : 'This browser cannot show the card in 3D. The file still works.'}</p></div>`
}

// MARK: Screen

const size = s => `${Math.round(s.width)} x ${Math.round(s.height)}`

export function Print() {
  const shape = state.shapes.find(s => s.id === prefs.get('printShape', 'business')) ?? state.shapes[0], thickness = prefs.get('printThickness', 1.2), color = filaments[prefs.get('printColor', 0)] ?? filaments[0]
  const text = prefs.get('printText', 'HELLO'), fromDeck = !!state.printsDeckCard, { cards, name } = deck(), index = Math.max(0, cards.findIndex(c => c.id === state.printCardID)), card = fromDeck ? cards[index] : null
  const [stl, setSTL] = useState(null), columns = useMemo(() => fromDeck ? card?.columns ?? [] : punched(text).columns, [fromDeck, card, text])
  useEffect(() => { let isOld; ask({ ask: 'print', columns, shape: shape.id, thickness }).then(a => { if (!isOld) setSTL(a.file) }, e => store.fail(e.message)); return () => { isOld = true } }, [columns, shape, thickness])
  const trim = (words, s) => prefs.set('printText', clean(words, s.columns)), go = by => set({ printCardID: cards[index + by].id })
  const title = fromDeck ? `${name} ${index + 1}` : text.trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase())
  return html`<${Header} title="3D print" detail=${`${size(shape)} x ${thickness.toFixed(1)} mm`}>
      <${Button} main disabled=${!stl || fromDeck && !card} onClick=${() => store.attempt(() => save(`${title || 'Punch card'} ${shape.label.toLowerCase()}.stl`, stl, 'model/stl'))}>Save STL<//><//>
    <main class="print"><${Model} stl=${stl} shape=${shape} color=${color[1]} />
      <div class="controls">
        <section><h2>Punch this in</h2><${Choice} label="Punch this in" value=${fromDeck} onChange=${v => set({ printsDeckCard: v })} options=${[[false, 'Words'], [true, 'Card from deck']]} />
          ${!fromDeck ? html`<input class="field mono" aria-label="Words" value=${text} autocomplete="off" autocapitalize="characters" spellcheck=${false} onInput=${e => { const made = clean(e.target.value, shape.columns); if (made !== e.target.value) e.target.value = made; trim(made, shape) }} /><p>${text.length} of ${shape.columns} columns</p>`
            : card ? html`<div class="row"><${Button} icon="left" label="Card before" disabled=${!index} onClick=${() => go(-1)} /><span>Card ${index + 1} of ${cards.length}</span><${Button} icon="right" label="Next card" disabled=${index === cards.length - 1} onClick=${() => go(1)} /></div>
              <code>${say(card).text || 'A blank card'}</code>${usedColumns(card) > shape.columns && html`<p class="bad">This shape holds the first ${shape.columns} columns, and the card uses ${usedColumns(card)}. Full-size card holds them all.</p>`}`
            : html`<p>${name} has no cards yet.</p>`}</section>
        <section><h2>Shape</h2>${state.shapes.map(s => html`<button type="button" class="shape" aria-pressed=${s.id === shape.id} onClick=${() => { prefs.set('printShape', s.id); trim(text, s) }}><b>${s.label}</b><span>${size(s)}</span></button>`)}</section>
        <section><h2>Thickness: ${thickness.toFixed(1)} mm</h2><input type="range" aria-label="Thickness" min="0.6" max="4" step="0.2" value=${thickness} onInput=${e => prefs.set('printThickness', +e.target.value)} /></section>
        <section><h2>Preview color</h2><div class="row">${filaments.map(([label, c], i) => html`<button type="button" class="color" aria-label=${label} title=${label} aria-pressed=${color[1] === c} style=${{ background: c }} onClick=${() => prefs.set('printColor', i)}></button>`)}</div></section>
        <p>${shape.id === 'full' ? 'This is as big as a real card, so check that it fits your printer. The bars between holes are under 1 mm wide. Print it flat with no supports.' : 'Holes are bigger than on a real card so a 0.4 mm nozzle prints them cleanly. Print it flat with no supports.'}</p>
      </div></main>`
}
