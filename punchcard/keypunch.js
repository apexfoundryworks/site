// The Keypunch screen: the card in the bed, the punch head, the keyboard and the help card.
import { html, Button, Header, Languages, Drawing, useKeys, useNarrow, useState, useLayoutEffect, useRef, isStill } from './ui.js'
import * as store from './store.js'
import { state, deck, change, setDeck, set, refresh, prefs } from './store.js'
import { blank, cardOf, maskFor, isBlank, newID } from './cards.js'
import { paint, hex, width, height } from './draw.js'
import * as job from './job.js'
import { play, isOn } from './sound.js'

// MARK: The machine

/// The card in the bed when the page closes is there again next time.
const saved = prefs.get('keypunch')
const machine = { card: saved?.columns?.length === 80 ? { ...cardOf(saved.columns) } : blank(), position: saved?.position ?? 0, multi: false, shift: false, pressed: '', isStamping: false, slide: 0, moves: false }
if (saved?.place) state.place = saved.place

/// The card ahead of this one, for the Dup key.
let previous = blank(), presses = 0
/// Keys pressed while a card feeds wait their turn.
let isFeeding = false
const waiting = []
const wait = ms => new Promise(done => setTimeout(done, ms))
function keep() {
  prefs.set('keypunch', isBlank(machine.card) ? undefined : { columns: machine.card.columns, position: machine.position, place: state.place })
  refresh()
}

async function press(key) {
  const mine = ++presses
  machine.pressed = key
  refresh()
  await wait(110)
  if (mine === presses) { machine.pressed = ''; refresh() }
}

function punch(mask) {
  if (isFeeding) { waiting.push(() => punch(mask)); return }
  if (machine.position >= 80) return
  const columns = [...machine.card.columns]
  columns[machine.position] |= mask
  machine.card = { ...machine.card, columns }
  if (!machine.multi) machine.position++
  machine.shift = false
  play(mask ? 'punch' : 'space')
  if (mask) {
    machine.isStamping = true
    setTimeout(() => { machine.isStamping = false; refresh() }, 55)
  }
  keep()
}

/// Returns false when the machine has no key for the character.
export function type(c, key) {
  const mask = maskFor(c)
  if (mask == null) return false
  press(key ?? c.toUpperCase())
  punch(mask)
  return true
}
const duplicate = () => { press('Dup'); copyColumn() }
function copyColumn() {
  if (isFeeding) waiting.push(copyColumn)
  else if (machine.position < 80) punch(previous.columns[machine.position])
}
/// Jumps to the next field of this card type, the way a drum card did.
const skip = () => { press('Skip'); moveOn() }
function moveOn() {
  if (isFeeding) { waiting.push(moveOn); return }
  if (machine.multi) return
  play('space')
  machine.position = (store.language(deck().language).tabStops.find(stop => stop - 1 > machine.position) ?? 81) - 1
  keep()
}
function multi() {
  press('Multi')
  if (machine.multi && machine.position < 80 && machine.card.columns[machine.position]) machine.position++
  machine.multi = !machine.multi
  keep()
}

function reset() { Object.assign(machine, { card: blank(), position: 0, multi: false, shift: false }); keep() }

async function feed(toward) {
  play('feed')
  if (isStill()) return reset()
  isFeeding = true
  Object.assign(machine, { slide: toward, moves: true })
  refresh()
  await wait(320)
  reset()
  Object.assign(machine, { slide: 1.3, moves: false })
  refresh()
  await wait(40)
  Object.assign(machine, { slide: 0, moves: true })
  refresh()
  await wait(310)
  isFeeding = false
  while (waiting.length && !isFeeding) waiting.shift()()
}

const discard = () => { press('Discard'); if (!isFeeding) feed(1.3) }

/// Sends the card to the deck.
function release() { press('Release'); send() }
function send() {
  if (isFeeding) { waiting.push(send); return }
  const card = { ...machine.card, id: newID() }, isEmpty = machine.position === 0 && isBlank(card)
  if (!isEmpty) previous = card
  feed(-1.3)
  if (isEmpty) return
  const { cards } = deck(), { at, id } = state.place ?? {}, i = cards.findIndex(c => c.id === id)
  if (cards.length >= store.mostCards && at !== 'replacing') return store.fail('This deck is full. A deck can hold 5,000 cards.')
  if (i >= 0 && at === 'replacing') {
    change('Punch again', () => setDeck({ cards: cards.with(i, { ...card, id }) }))
    state.place = null
  } else if (i >= 0) {
    change('Insert card', () => setDeck({ cards: cards.toSpliced(at === 'before' ? i : i + 1, 0, card) }))
    if (at === 'after') state.place = { at, id: card.id }
  } else {
    state.place = null
    change('Punch card', () => setDeck({ cards: [...cards, card] }))
  }
}

/// Starts a card over. A card already being punched is not thrown away without asking.
export function repunch(card) {
  previous = card
  reset()
  set({ place: { at: 'replacing', id: card.id }, tool: 'keypunch' })
}
export const isIdle = () => isBlank(machine.card)

// MARK: Keys

const pairs = { 1: '!', 2: '@', 3: '#', 4: '$', 5: '%', 7: '&', 8: '*', 9: '(', 0: ')', '-': '_', '=': '+', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?' }
const tips = {
  Multi: 'Punch several characters into one column, then press again to move on (Control-M)', Dup: 'Copy this column from the card before (Control-D, hold to copy more)',
  Skip: 'Jump to the next field for this card type (Tab)', Release: 'Send the card to the deck (Return)', Discard: 'Throw the card away (Esc)', Shift: 'The top character on the next key',
}

function onKey(event) {
  const { key } = event
  if (event.ctrlKey && !event.metaKey && !event.altKey) {
    if (key.toLowerCase() === 'd') duplicate()
    else if (key.toLowerCase() === 'm') { if (!event.repeat) multi() } else return
  } else if (event.metaKey || event.altKey && key.length !== 1) return
  else if (key === 'Enter') { if (!event.repeat) release() } else if (key === 'Escape') { if (!event.repeat) discard() } else if (key === 'Tab') { if (event.shiftKey) return; skip() }
  else if (key.length !== 1 || !type(key)) return
  event.preventDefault()
}

const Cap = ({ main, upper, act, tip, isFunction, lit, down, ...rest }) => html`<button type="button" tabindex="-1" class=${`cap ${isFunction ? 'function' : ''} ${lit ? 'lit' : ''} ${down ? 'down' : ''}`} title=${tip}
  aria-label=${upper ? `${main} or ${upper}` : main} onMouseDown=${e => e.preventDefault()} onClick=${act} ...${rest}>${upper && html`<small>${upper}</small>`}${main}</button>`

function Keyboard() {
  const { pressed, shift } = machine
  const letters = keys => [...keys].map(key => html`<${Cap} main=${key} upper=${pairs[key]} down=${pressed === key || pairs[key] && pressed === pairs[key]} act=${() => type(shift ? pairs[key] ?? key : key, key)} />`)
  const special = (id, act, lit, label = id) => html`<${Cap} isFunction key=${id} main=${label} tip=${tips[id]} lit=${lit} down=${pressed === id || lit} act=${act} aria-pressed=${lit == null ? undefined : lit} />`
  const shiftKey = () => { machine.shift = !machine.shift; refresh() }
  if (useNarrow()) return html`<div class="keys narrow">
    <div>${special('Multi', multi, machine.multi, 'Multi')}${special('Dup', duplicate)}${special('Skip', skip)}${special('Discard', discard)}</div>
    <div>${letters('1234567890-=')}</div><div>${letters('QWERTYUIOP')}</div><div>${letters("ASDFGHJKL;'")}</div><div>${letters('ZXCVBNM,./')}</div>
    <div>${special('Shift', shiftKey, shift)}<${Cap} class="cap space" main="Space" act=${() => type(' ', ' ')} down=${pressed === ' '} />${special('Release', release)}</div></div>`
  return html`<div class="keys">
    <div>${special('Multi', multi, machine.multi, 'Multi punch')}${letters('1234567890-=')}</div>
    <div>${special('Dup', duplicate)}${letters('QWERTYUIOP')}${special('Discard', discard)}</div>
    <div>${special('Skip', skip)}${letters("ASDFGHJKL;'")}${special('Release', release)}</div>
    <div>${special('Shift', shiftKey, shift)}${letters('ZXCVBNM,./')}</div>
    <div><${Cap} class=${`cap space ${pressed === ' ' ? 'down' : ''}`} main="" aria-label="Space" act=${() => type(' ', ' ')} /></div></div>`
}

// MARK: The bed

/// The card slides through a metal bed under the punch head. On a phone the bed follows the head, so the card stays big enough to read.
function Bed({ narrow }) {
  const ref = useRef(), [room, setRoom] = useState({ w: 900, h: 360 })
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => setRoom({ w: ref.current.clientWidth, h: ref.current.clientHeight }))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [])
  const scale = Math.max(.1, Math.min(narrow ? 1.1 : (room.w - 90) / width, (room.h - 46) / height)), w = width * scale, h = height * scale
  const column = Math.min(machine.position, 79.6), x = (25.1 + 8.7 * column) * scale
  const left = w + 40 <= room.w ? (room.w - w) / 2 : Math.max(room.w - w - 20, Math.min(20, room.w / 2 - x)), top = (room.h - h) / 2 - 5
  const moving = machine.moves ? `transform .3s ease-${machine.slide ? 'in' : 'out'}, left .15s` : narrow ? 'left .15s' : 'none'
  const language = store.language(deck().language)
  return html`<div class="bed" ref=${ref} role="img" aria-label=${`Card in the punch, column ${Math.min(machine.position + 1, 80)}`}>
    <div class="rail" style=${{ top: top - 7 + 'px', height: h + 14 + 'px' }}></div>
    <${Drawing} class="inbed" style=${{ left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px', transform: `translateX(${machine.slide * room.w}px)`, transition: moving }}
      draw=${canvas => paint(canvas, machine.card, { language })} of=${[machine.card, language, w]} />
    <div class="head" style=${{ left: left + x - 29 * scale + 'px', width: 58 * scale + 'px', transform: machine.isStamping ? 'translateY(4px)' : 'none', '--slot': top + 34 * scale + 'px', '--tall': h - 40 * scale + 'px', '--wide': 10 * scale + 'px' }}>
      <b>${Math.min(machine.position + 1, 80)}</b><span></span></div>
  </div>`
}

// MARK: The help card

const HelpCard = ({ language }) => html`<aside class="helpcard" aria-label=${`${language.title} help card`}>
  <h2><span class="dot" style=${{ background: hex(language.stock) }}></span>${language.title}</h2><p>${language.help.layout}</p>
  <dl>${language.help.rows.map(r => html`<dt>${r.code}</dt><dd>${r.meaning}</dd>`)}</dl>
  <h3>A whole program</h3><pre style=${{ background: hex(language.stock) }}>${language.help.example}</pre>
  <h3>Good to know</h3>${language.help.notes.map(n => html`<p>${n}</p>`)}
  <${Button} onClick=${() => store.set({ helpTopic: `language-${language.id}` })}>${`More about ${language.title}`}<//></aside>`

// MARK: Screen

function status() {
  if (machine.position >= 80) return 'Card full. Press Release'
  const { cards, name } = deck(), { at, id } = state.place ?? {}, n = cards.findIndex(c => c.id === id) + 1
  if (n) return `${{ replacing: 'Replacing', before: 'Going before', after: 'Going after' }[at]} card ${n}, column ${machine.position + 1}`
  return `Column ${machine.position + 1} of 80, next is card ${cards.length + 1} of ${name}`
}

export function Keypunch() {
  useKeys(onKey)
  // Dup copies from the card ahead of the place where new cards go.
  if (state.ahead !== undefined) { previous = state.ahead ?? blank(); delete state.ahead }
  const narrow = useNarrow(), language = store.language(deck().language), showsHelp = prefs.get('helpCard', !narrow), sound = isOn()
  return html`<${Header} title="Keypunch" detail=${status()}>
      ${state.place && html`<${Button} title="The next card goes at the end of the deck" onClick=${() => { state.place = null; keep() }}>${narrow ? 'To the end' : 'Go to the end'}<//>`}
      <${Languages} value=${deck().language} onChange=${store.setLanguage} />
      ${!narrow && html`<${Button} icon=${sound ? 'sound' : 'silent'} label=${sound ? 'Turn sound off' : 'Turn sound on'} onClick=${() => prefs.set('sound', !sound)} />`}
      ${!narrow && html`<${Button} onClick=${() => prefs.set('helpCard', !showsHelp)}>${showsHelp ? 'Hide help' : 'Help card'}<//>`}
      <${Button} main disabled=${!deck().cards.length} onClick=${() => job.start('run')}>${narrow ? 'Run' : 'Run deck'}<//>
    <//>
    <main class="keypunch"><div class="machine"><${Bed} narrow=${narrow} /><${Keyboard} /></div>${showsHelp && !narrow && html`<${HelpCard} language=${language} />`}</main>`
}
