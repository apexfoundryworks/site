// The Paper tape screen: a Teletype that punches, a reader and its lights.
import { html, Button, Header, Drawing, useKeys, useNarrow, useEffect, useLayoutEffect, useRef, menu } from './ui.js'
import * as store from './store.js'
import { state, deck, set, refresh } from './store.js'
import { tape, say } from './cards.js'
import { save } from './files.js'
import { colors } from './draw.js'
import { play } from './sound.js'

/// `position` is the row under the reader and punch. It equals the count of rows when the tape is ready to punch.
/// `back` is what the reader has typed on the paper since it started.
const strip = { rows: null, position: 0, isReading: false, back: null, speed: 10, switches: 0, language: undefined }
let timer, streak

export function start() {
  strip.rows = state.tape ?? tape.encode('HELLO FROM 1975\n')
  strip.position = strip.rows.length
}

function stop() { clearInterval(timer); strip.isReading = false; refresh() }

const snapshot = () => ({ rows: strip.rows, position: strip.position, language: strip.language })
const back = (to, name) => () => {
  const now = snapshot()
  stop()
  streak = null
  Object.assign(strip, to, { back: null })
  store.keepTape(strip.rows)
  set({ tool: 'tape' })
  return { name, go: back(now, name) }
}
/// Every change to the tape goes through here. With `joins` it is one step to undo with others like it.
function change(name, joins, rows, position, language = strip.language) {
  stop()
  const before = snapshot()
  Object.assign(strip, { rows, position, language, back: null })
  if (!joins || streak !== name) store.canUndo(name, back(before, name))
  streak = joins ? name : null
  store.keepTape(rows)
  refresh()
}

export const load = (rows, language, name) => change(name, false, rows.slice(0, tape.limit), 0, language)
/// Punching always adds to the end. Holes cannot be filled in.
function punch(rows) {
  if (strip.rows.length + rows.length > tape.limit) return
  const all = [...strip.rows, ...rows]
  change('Punch tape', true, all, all.length)
  play('punch')
}
/// Backs up and punches every hole, which readers skip. That is how a typo was fixed.
function rubOut() {
  const i = strip.rows.findLastIndex(row => row !== tape.rubout)
  if (i < 0) return
  change('Rub out', true, strip.rows.with(i, tape.rubout), strip.rows.length)
  play('punch')
}
function rewind() { stop(); Object.assign(strip, { back: null, position: 0 }); play('feed'); refresh() }

function read() {
  stop()
  const { rows, speed } = strip
  if (!rows.length) return
  if (strip.position >= rows.length) strip.position = 0
  Object.assign(strip, { isReading: true, back: '' })
  const from = strip.position, step = speed === 10 ? 1 : 10 // The high-speed reader moves several rows for each picture on screen.
  timer = setInterval(() => {
    strip.position = Math.min(rows.length, strip.position + step)
    strip.back = tape.decode(rows.slice(from, strip.position))
    play('line')
    if (strip.position === rows.length) stop()
    refresh()
  }, 1000 * step / speed)
  refresh()
}

/// Columns 1 to 72. Sequence numbers are no use on tape, which cannot get out of order.
export function deckToTape() {
  const rows = tape.encode(deck().cards.map(c => say(c).program + '\n').join(''))
  if (rows.length > tape.limit) return store.fail(`This deck needs ${rows.length.toLocaleString()} rows of tape. A tape can hold ${tape.limit.toLocaleString()}.`)
  load(rows, deck().language, 'Deck to tape')
  set({ tool: 'tape' })
}
function tapeToDeck() {
  const text = tape.decode(strip.rows)
  text.trim() ? store.tapeToDeck(text, strip.language) : store.fail('The tape has nothing to read yet.')
}
export const openTape = file => store.attempt(async () => {
  const rows = [...new Uint8Array(await file.arrayBuffer())]
  if (rows.length > tape.limit) throw new Error(`That tape could not be opened. A tape can hold ${tape.limit.toLocaleString()} rows.`)
  load(tape.trim(rows), undefined, 'Open tape')
  set({ tool: 'tape' })
})
const saveTape = () => store.attempt(() => { const end = Array(tape.leader).fill(0); return save('Paper tape.ptap', new Uint8Array([...end, ...strip.rows, ...end])) })

function onKey(event) {
  if (event.metaKey || event.ctrlKey) return
  if (event.key === 'Enter') { punch(tape.encode('\n')); streak = null } // Each line is a step to undo.
  else if (event.key === 'Backspace') rubOut()
  else { const row = event.key.length === 1 && tape.row(event.key); if (!row) return; punch([row]) }
  event.preventDefault()
}

// MARK: Drawing

/// Only the rows on screen are drawn, so long tapes stay quick.
function draw(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, sharp = devicePixelRatio || 1, { rows, position } = strip
  canvas.width = w * sharp
  canvas.height = h * sharp
  const c = canvas.getContext('2d'), pitch = Math.min(22, (h - 30) / 10), wide = pitch * 10, top = (h - wide) / 2, head = w / 2, size = pitch / 22
  const box = (color, ...at) => { c.fillStyle = color; c.fillRect(...at) }, x = row => head + (row - position) * pitch
  c.scale(sharp, sharp)
  box('#aeb9bd', 0, 0, w, h)
  box('#46565d', 0, top - 12, w, wide + 24)
  const near = Math.ceil(head / pitch) + 2, from = Math.max(position - near, -tape.leader), to = Math.min(position + near, rows.length + tape.leader)
  const dot = (cx, cy, r) => { c.moveTo(cx + r, cy); c.arc(cx, cy, r, 0, 7) }
  c.beginPath()
  c.rect(x(from) - pitch / 2, top, (to - from) * pitch, wide)
  for (let row = from; row < to; row++) {
    const byte = rows[row] ?? 0
    dot(x(row), top + pitch * 6, 4.8 * size) // The sprocket holes sit between channels 4 and 3. Channel 8 is at the top.
    for (let bit = 0; bit < 8; bit++) if (byte & 1 << bit) dot(x(row), top + pitch * (bit < 3 ? 9 - bit : 8 - bit), 7.9 * size)
  }
  c.fillStyle = '#f0de8b'
  c.fill('evenodd')
  // Fanfold paper creases every 8.5 inches.
  for (let row = from; row < to; row++) if ((row + tape.leader) % 85 === 0) box('#c9b25c', x(row) - pitch / 2, top, 1.5, wide)
  // The reader head, with a slot over the row under it.
  const frame = (color, outer, inner) => { c.beginPath(); c.rect(...outer); c.rect(...inner); c.fillStyle = color; c.fill('evenodd') }
  frame('#8e9ca2', [head - 34, 0, 68, h], [head - 15, top - 2, 30, wide + 4])
  frame(colors.blue, [head - 16.5, top - 3.5, 33, wide + 7], [head - 13.5, top - .5, 27, wide + 1])
}

const padded = (n, radix, count) => n.toString(radix).padStart(count, '0')
/// Sixteen lamps in groups of three, for reading octal.
const Lights = ({ name, value }) => html`<div class="lights" role="img" aria-label=${`${name} ${padded(value & 65535, 8, 6)} octal`}><span>${name}  ${padded(value & 65535, 8, 6)}</span>
  <div>${Array.from({ length: 16 }, (_, i) => 15 - i).map(bit => html`<i class=${`${value & 1 << bit ? 'lit' : ''} ${Math.floor(bit / 3) % 2 ? 'pale' : ''}`}></i>`)}</div></div>`

export function Tape() {
  useKeys(onKey)
  useEffect(() => stop, [])
  const { rows, position, isReading } = strip, now = rows[position] ?? 0, feet = rows.length / 120, file = useRef(), paper = useRef(), narrow = useNarrow(), none = !rows.length
  useLayoutEffect(() => { paper.current.scrollTop = paper.current.scrollHeight }, [rows, position])
  const moves = [['Deck to tape', deckToTape, !deck().cards.length], ['Tape to deck', tapeToDeck, none], ['Open', () => file.current.click()], ['Save', saveTape, none], ['Rewind', rewind, !position]]
  // For a phone, which has no keys until a box asks for them.
  const typed = e => { for (const c of e.target.value) { const row = tape.row(c); if (row) punch([row]) } e.target.value = '' }
  return html`<${Header} title="Paper tape" detail=${`${rows.length.toLocaleString()} rows${feet >= 1 ? `, ${feet.toFixed(1)} feet` : ''}`}>
      ${narrow ? html`<${Button} icon="more" label="More for this tape" aria-haspopup="menu" onClick=${e => menu(e, moves)} />` : moves.map(([name, act, off]) => html`<${Button} disabled=${off} onClick=${act}>${name}<//>`)}
      ${isReading ? html`<${Button} main onClick=${stop}>Stop<//>` : html`<${Button} main disabled=${none} onClick=${read}>Read tape<//>`}
    <//>
    <input ref=${file} type="file" hidden onChange=${e => { const [f] = e.target.files; if (f) openTape(f); e.target.value = '' }} />
    <main class="desk tape"><${Drawing} class="strip-of-tape" role="img" aria-label=${`Paper tape, row ${Math.min(position + 1, rows.length)} of ${rows.length}`} draw=${draw} of=${[rows, position]} />
      <div class="rooms">
        <section><div class="row"><h2>Teletype</h2><span class="gap"></span><${Button} disabled=${none} title="Punches out the last character (Delete)" onClick=${rubOut}>Rub out<//><${Button} disabled=${none} onClick=${() => change('New tape', false, [], 0, undefined)}>New tape<//></div>
          <div class="typed" ref=${paper}>${(strip.back ?? tape.decode(rows)).slice(-6000)}${!isReading && html`<b>▌</b>`}</div>
          ${narrow && html`<div class="row"><input class="field mono" aria-label="Type to punch" placeholder="Type here to punch" autocomplete="off" autocapitalize="characters" spellcheck=${false} enterkeyhint="enter" onInput=${typed} onKeyDown=${e => { if (e.key === 'Enter') { punch(tape.encode('\n')); streak = null } else if (e.key === 'Backspace' && !e.target.value) rubOut() }} /></div>`}
          <p class="note">${narrow ? '' : 'Just type. '}Return punches a carriage return and a line feed. Delete rubs out the last row.</p></section>
        <section class="computer"><h2>Reader</h2><div class="panel">
            <${Lights} name="Address" value=${0o1000 + position} /><${Lights} name="Data" value=${now} />
            <span>Punch a row by hand</span>
            <div class="switches">${[7, 6, 5, 4, 3, 2, 1, 0].map(bit => html`<button type="button" class=${Math.floor(bit / 3) % 2 ? 'pale' : ''} aria-pressed=${!!(strip.switches & 1 << bit)} aria-label=${`Channel ${bit + 1}`} onClick=${() => { strip.switches ^= 1 << bit; refresh() }}></button>`)}
              <${Button} onClick=${() => punch([strip.switches])}>Punch row<//></div></div>
          <div class="row"><strong>${position < rows.length ? tape.name(now) : 'END'}</strong><span>Row ${Math.min(position + 1, rows.length).toLocaleString()} of ${rows.length.toLocaleString()}<br />Octal ${padded(now, 8, 3)}, binary ${padded(now, 2, 8)}</span></div>
          <label class="labelled">Reader speed <select value=${strip.speed} onChange=${e => { strip.speed = +e.target.value; if (isReading) read(); refresh() }}><option value="10">Teletype, 10 a second</option><option value="300">High speed, 300 a second</option></select></label>
        </section></div></main>`
}
