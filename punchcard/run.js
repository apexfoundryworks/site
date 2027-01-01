// The Run a deck screen: cards in the hopper on the left, green-bar paper on the right.
import { html, Button, Header, Languages, Choice, Icon, menu, useKeys, useNarrow, useState, useEffect, useLayoutEffect, useRef, useMemo, counted } from './ui.js'
import * as store from './store.js'
import { state, deck, change, setDeck, set, refresh, prefs } from './store.js'
import * as machine from './job.js'
import { job, isBusy } from './job.js'
import { say, isNumbered, trayOf, trayCount, cleanLines, clean } from './cards.js'
import { hex, greenBar } from './draw.js'
import { save } from './files.js'
import { play } from './sound.js'

const scale = () => prefs.get('textScale', 1)
const stock = () => hex(store.language(deck().language).stock)

// MARK: Actions

function drop() {
  const before = deck().cards
  let cards = before
  for (let n = 0; n < 5 && cards.every((c, i) => c === before[i]); n++) {
    cards = [...before]
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]] }
  }
  change('Drop deck', () => setDeck({ cards }))
  job.beforeDrop = before
  play('feed')
}
const paper = () => job.lines.map(l => l.text).join('\n') + '\n'
export const savePDF = () => store.attempt(() => save(`${deck().name} printout.pdf`, greenBar(job.lines, deck().name), 'application/pdf'))
const saveText = () => store.attempt(() => save(`${deck().name} printout.txt`, paper(), 'text/plain'))
const printoutItems = () => [
  ['Save as PDF, to print or keep', savePDF], ['Save as text', saveText], ['Copy the text', () => store.copyText(paper())],
]

function Tools() {
  const narrow = useNarrow(), { cards } = deck(), none = !cards.length, busy = isBusy()
  if (job.state === 'stepping') return html`
    <${Button} main disabled=${job.isPlaying || job.isAsking} onClick=${machine.step} title="Runs one statement">Step<//>
    <${Button} disabled=${job.isAsking} onClick=${machine.togglePlay} title="Steps by itself, about twice a second">${job.isPlaying ? 'Pause' : 'Play'}<//>
    <${Button} disabled=${job.isAsking} onClick=${machine.runToEnd}>Run to end<//>
    <${Button} onClick=${machine.stop}>Stop<//>`
  const dropping = job.beforeDrop ? ['Undo drop', () => { const cards = job.beforeDrop; change('Pick up deck', () => setDeck({ cards })); job.beforeDrop = null; refresh() }, busy]
    : ['Drop', drop, cards.length < 2 || busy, 'Drops the deck on the floor. Sort puts a numbered deck back in order']
  const actions = [dropping, ['Sort', () => store.engineChange('Sort deck', { ask: 'sort' }), !isNumbered(deck()) || busy, 'Puts the cards in order by columns 73 to 80'],
    ['Number', () => store.engineChange('Number cards', { ask: 'number' }), none || busy, 'Punches a sequence number in columns 73 to 80 of every card']]
  const check = ['Check', () => machine.start('check'), none, 'Looks for bad cards without running the program'], noPaper = !job.lines.length || busy
  return html`
    ${!narrow && actions.map(([name, act, off, title]) => html`<${Button} disabled=${off} onClick=${act} title=${title}>${name}<//>`)}
    ${!narrow && html`<${Button} disabled=${noPaper} aria-haspopup="menu" onClick=${e => menu(e, printoutItems())}>Printout<//>`}
    ${busy ? html`<${Button} main onClick=${machine.stop}>Stop<//>` : html`
      ${!narrow && html`<${Button} disabled=${none} onClick=${check[1]} title=${check[3]}>Check<//>`}
      <${Button} disabled=${none} onClick=${machine.step} title="Runs one statement at a time and shows the variables">Step<//>
      <${Button} main onClick=${() => machine.start('run')}>Run job<//>`}
    ${narrow && html`<${Button} icon="more" label="More for this deck" aria-haspopup="menu" onClick=${e => menu(e, [...[check, ...actions].map(a => a.slice(0, 3)), null, ...printoutItems().map(i => [...i, noPaper])])} />`}`
}

// MARK: The strip

/// Counts columns the way old coding forms did: a number ends in its own column.
export const ruler = (() => { const line = Array(80).fill('.'); for (let n = 5; n <= 80; n += 5) [...String(n)].forEach((d, i, all) => { line[n - all.length + i] = d }); return line.join('') })()
export const Line = ({ card }) => { const { text } = say(card); return html`<div class="line">${text.slice(0, 72) || ' '}<i>${text.slice(72)}</i></div>` }

/// All 80 columns of one card. It follows the chosen card, and the job while it steps.
function Strip() {
  const { cards } = deck(), last = useRef({})
  // While stepping, a click shows another card until the next step.
  if (last.current.card !== job.current) last.current.follows = true
  else if (last.current.chosen !== state.selection) last.current.follows = false
  Object.assign(last.current, { card: job.current, chosen: state.selection })
  const next = last.current.follows && job.current != null ? job.current : state.selection.size === 1 ? cards.findIndex(c => state.selection.has(c.id)) : -1
  const card = cards[next]
  if (!card) return html`<div class="strip idle">${!cards.length ? 'The whole line of a card shows here.' : state.selection.size > 1 ? 'Choose one card to see its whole line.' : 'Choose a card to see its whole line.'}</div>`
  return html`<div class="strip" style=${{ background: stock() }}><b>${next + 1}</b><div class="columns"><div class="ruler" aria-hidden="true">${ruler}</div><${Line} card=${card} /></div></div>`
}

// MARK: Long lists

/// Draws only the rows in view. `tops` has the top of every row and the height of them all.
function useRows(tops) {
  const ref = useRef(), [view, setView] = useState({ top: 0, height: 600 })
  useLayoutEffect(() => {
    const box = ref.current, look = () => setView(old => old.top === box.scrollTop && old.height === box.clientHeight ? old : { top: box.scrollTop, height: box.clientHeight })
    look()
    const watch = new ResizeObserver(look)
    watch.observe(box)
    box.addEventListener('scroll', look, { passive: true })
    return () => { watch.disconnect(); box.removeEventListener('scroll', look) }
  }, [])
  const at = y => { let a = 0, b = tops.length - 1; while (a < b) { const m = a + b + 1 >> 1; tops[m] <= y ? a = m : b = m - 1 } return a }
  const from = Math.max(0, at(view.top) - 8), to = Math.min(tops.length - 1, at(view.top + view.height) + 9)
  return { ref, view, at, shown: Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i) }
}

// MARK: The hopper

const showWhole = card => store.open({ kind: 'whole', card })
function repunch(card) { state.sheet = { kind: 'repunch', card }; refresh() }

function Hopper() {
  const narrow = useNarrow()
  const { cards } = deck(), busy = isBusy(), list = store.chosen(), one = list.length === 1 ? list[0] : null, [picks, setPicks] = useState(false)
  useEffect(() => setPicks(false), [state.deckID])
  return html`<section class="hopper">
    <div class="row">
      <${Languages} value=${deck().language} disabled=${busy} onChange=${store.setLanguage} />
      <span class="gap"></span>
      ${one && html`<${Button} disabled=${busy} onClick=${() => store.edit(one)}>${narrow ? 'Edit' : 'Edit card'}<//>`}
      ${list.length ? html`<${Button} disabled=${busy} onClick=${store.removeChosen}>${one ? 'Remove' : `Remove ${list.length} cards`}<//>` : html`<${Button} onClick=${() => set({ place: null, tool: 'keypunch' })}>Punch a card<//>`}
      ${one && html`<${Button} icon="more" label="More for this card" aria-haspopup="menu" onClick=${e => menu(e, cardItems(one, cards.indexOf(one)))} />`}
    </div>
    ${cards.length ? html`<${Stack} picks=${picks} />` : html`<p class="nothing">The hopper is empty. Punch some cards, paste a program, or drop a program file here.</p>`}
    <div class="row note">
      ${one ? html`${!narrow && html`<span>New cards here:</span>`}<${Button} onClick=${() => insert('before', one)}>Insert before<//><${Button} onClick=${() => insert('after', one)}>Insert after<//>`
        : html`<span>${list.length ? `${list.length} cards chosen. Drag one to move them all, or cut, copy and paste them.` : 'Drag the bars to move a card.'}</span>`}
      <span class="gap"></span>
      ${cards.length > 1 && html`<button type="button" class="link" aria-pressed=${picks} onClick=${() => setPicks(!picks)}>${picks ? 'Done choosing' : 'Choose several'}</button>`}
    </div>
    <${Data} />
  </section>`
}

function insert(at, card) {
  const { cards } = deck(), i = cards.indexOf(card)
  state.ahead = at === 'after' ? card : cards[i - 1]
  store.insertAt(at, card.id)
}

/// A menu works on all the chosen cards when it opens on one of them, and on its own card otherwise.
function cardItems(card, i) {
  const busy = isBusy(), many = state.selection.has(card.id) && state.selection.size > 1, { cards } = deck(), reach = () => { if (!state.selection.has(card.id)) set({ selection: new Set([card.id]) }) }
  return [
    ['Show whole card', () => showWhole(card)], ['Copy line', () => store.copyText(say(card).text)], ['3D print card', () => store.print3D(card)], null,
    ['Edit card', () => store.edit(card), busy], ['Punch again', () => repunch(card)], ['Insert before', () => insert('before', card)], ['Insert after', () => insert('after', card)], null,
    ['Move up', () => store.moveCards(new Set([card.id]), i - 1), i === 0 || busy], ['Move down', () => store.moveCards(new Set([card.id]), i + 2), i === cards.length - 1 || busy], null,
    ['Copy', () => { reach(); store.copyText(store.copyChosen()) }], [many ? `Remove ${state.selection.size} cards` : 'Remove', () => { reach(); store.removeChosen() }, busy],
  ]
}

let anchor, cursor
/// Chooses one card, or every card from the last one chosen to this one.
function choose(id, reaches) {
  const { cards } = deck(), a = cards.findIndex(c => c.id === anchor && state.selection.has(c.id)), b = cards.findIndex(c => c.id === id)
  cursor = id
  if (reaches && a >= 0) set({ selection: new Set(cards.slice(Math.min(a, b), Math.max(a, b) + 1).map(c => c.id)) })
  else { anchor = id; set({ selection: new Set([id]) }) }
}
function toggle(id) {
  const selection = new Set(state.selection)
  if (!selection.delete(id)) selection.add(id)
  anchor = cursor = id
  set({ selection })
}

function Stack({ picks }) {
  const { cards, id } = deck(), height = Math.round(40 * scale()), bad = job.badCards, [drag, setDrag] = useState(null), held = useRef(null)
  const tops = useMemo(() => { const out = [0]; cards.forEach((_, i) => out.push(out[i] + height + (bad[i] ? Math.round(20 * scale()) : 0))); return out }, [cards, bad, height])
  const { ref, shown, at } = useRows(tops)
  const reveal = i => {
    const box = ref.current
    if (!box || i < 0 || i >= cards.length) return
    if (tops[i] < box.scrollTop) box.scrollTop = tops[i]
    else if (tops[i + 1] > box.scrollTop + box.clientHeight) box.scrollTop = tops[i + 1] - box.clientHeight
  }
  useLayoutEffect(() => { if (job.current != null) reveal(job.current) }, [job.current])
  useLayoutEffect(() => { const first = Object.keys(bad)[0]; if (first != null) reveal(+first) }, [bad])
  useLayoutEffect(() => { reveal(cards.findIndex(c => state.selection.has(c.id))) }, [cards, id])

  useKeys(event => {
    const key = event.key, command = event.metaKey || event.ctrlKey
    if (command && key.toLowerCase() === 'a') set({ selection: new Set(cards.map(c => c.id)) })
    else if (command) return
    else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const step = key === 'ArrowUp' ? -1 : 1
      if (event.altKey) { if (!isBusy()) store.moveChosen(step) } else {
        const now = cards.findIndex(c => c.id === cursor && state.selection.has(c.id)), next = now < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, now + step))
        choose(cards[next].id, event.shiftKey)
        reveal(next)
      }
    } else if (key === 'Backspace' || key === 'Delete') { if (!isBusy()) store.removeChosen() }
    else if (key === 'Escape') set({ selection: new Set() })
    else if (key === 'Enter' && state.selection.size === 1 && !isBusy()) store.edit(store.chosen()[0])
    else return
    event.preventDefault()
  })

  // Dragging. A mouse can hold any part of a card, and a finger holds its bars, so that the list still scrolls.
  const aim = () => {
    const d = held.current, box = ref.current.getBoundingClientRect(), y = d.y - box.top + ref.current.scrollTop, i = at(Math.max(0, y))
    d.to = y > (tops[i] + tops[i + 1]) / 2 ? i + 1 : i
    setDrag({ ids: d.ids, to: Math.min(d.to, cards.length), top: y - d.grip, from: d.from })
  }
  const down = event => {
    const row = event.target.closest('[data-i]')
    if (!row || event.button || isBusy() || event.pointerType !== 'mouse' && !event.target.closest('.grip')) return
    const i = +row.dataset.i, card = cards[i]
    held.current = { from: i, x: event.clientX, startY: event.clientY, y: event.clientY, grip: event.clientY - row.getBoundingClientRect().top, ids: state.selection.has(card.id) ? state.selection : new Set([card.id]), pointer: event.pointerId }
  }
  const go = event => {
    const d = held.current
    if (!d) return
    d.y = event.clientY
    if (!d.isMoving) {
      if (Math.hypot(event.clientX - d.x, d.y - d.startY) < 5) return
      d.isMoving = true
      ref.current.setPointerCapture(d.pointer)
      // Keeps a long deck moving while the card is held near the top or bottom.
      d.roll = setInterval(() => {
        const box = ref.current.getBoundingClientRect(), by = d.y < box.top + 28 ? -14 : d.y > box.bottom - 28 ? 14 : 0
        if (by) { ref.current.scrollTop += by; aim() }
      }, 30)
    }
    aim()
  }
  const up = event => {
    const d = held.current
    held.current = null
    if (!d?.isMoving) return
    clearInterval(d.roll)
    setDrag(null)
    dropped.current = Date.now()
    if (event.type === 'pointerup') { set({ selection: d.ids }); store.moveCards(d.ids, Math.min(d.to, cards.length)) }
  }
  const dropped = useRef(0)
  useEffect(() => () => clearInterval(held.current?.roll), [])

  const row = (i, floats) => {
    const card = cards[i], words = say(card), isNext = job.current === i, problem = bad[i]
    return html`<div key=${floats ? 'floating' : card.id} data-i=${i} role=${floats ? null : 'option'} aria-selected=${state.selection.has(card.id)}
      aria-label=${`Card ${i + 1}: ${words.text || 'blank'}${problem ? `. Error: ${problem}` : ''}`}
      class=${`card ${state.selection.has(card.id) ? 'chosen' : ''} ${isNext ? 'next' : ''} ${floats ? 'floating' : drag?.ids.has(card.id) ? 'lifted' : ''}`}
      style=${{ top: (floats ? drag.top : tops[i]) + 'px', height: tops[i + 1] - tops[i] + 'px' }}>
      <div class="face"><b>${isNext ? '▶' : i + 1}</b><span class="words">${words.program || ' '}</span><i>${words.sequence}</i>
        <span class="grip" title="Drag to move this card"><${Icon} name="menu" /></span>
        ${problem && html`<em>${problem}</em>`}</div>
      ${floats && drag.ids.size > 1 && html`<strong>${drag.ids.size}</strong>`}</div>`
  }
  const find = event => { const row = event.target.closest('[data-i]'); return row && cards[+row.dataset.i] }
  return html`<div class="stack" ref=${ref} role="listbox" aria-multiselectable="true" aria-label="Cards in the deck" tabindex="0"
      style=${{ '--stock': stock() }} onPointerDown=${down} onPointerMove=${go} onPointerUp=${up} onPointerCancel=${up}
      onClick=${e => { const card = find(e); if (!card || Date.now() - dropped.current < 300) return; e.metaKey || e.ctrlKey || picks ? toggle(card.id) : choose(card.id, e.shiftKey) }}
      onDblClick=${e => { const card = find(e); if (card && !isBusy() && !picks) store.edit(card) }}
      onContextMenu=${e => { const card = find(e); if (card) menu(e, cardItems(card, cards.indexOf(card))) }}>
    <div style=${{ height: tops.at(-1) + 'px' }}>
      ${shown.map(i => row(i))}
      ${drag && html`<div class="landing" style=${{ top: tops[drag.to] - 2 + 'px' }}></div>`}
      ${drag && cards[drag.from] && row(drag.from, true)}
    </div></div>`
}

// MARK: Data

function Data() {
  const d = deck(), tray = trayOf(d), busy = isBusy(), [start, setStart] = useState(null)
  useEffect(() => { let isOld; store.ask({ ask: 'whole', deck: { ...d, trays: [], trayID: undefined } }).then(a => { if (!isOld) setStart(a.dataStart ?? null) }, () => {}); return () => { isOld = true } }, [d.cards, d.language])
  const count = tray ? trayCount(tray) : 0
  const items = [['New tray', store.newTray], ['Move the deck’s data cards to a tray', store.dataToTray, start == null], null,
    ['Rename tray', () => store.open({ kind: 'name', title: 'Rename data tray', value: tray.name, button: 'Rename', done: store.renameTray }), !tray], ['Delete tray', store.deleteTray, !tray]]
  return html`<div class="data">
    <div class="row"><label class="labelled">Data <select value=${tray?.id ?? ''} disabled=${busy} title="What the program reads when it runs" onChange=${e => store.chooseTray(e.target.value)}>
      <option value="">Cards in the deck</option>${d.trays.map(t => html`<option value=${t.id}>${t.name}</option>`)}</select></label>
      <${Button} disabled=${busy} aria-haspopup="menu" title="A tray keeps a set of data beside the deck" onClick=${e => menu(e, items)}>Tray<//></div>
    ${tray && html`<textarea key=${tray.id} aria-label="Data cards" spellcheck=${false} autocapitalize="characters" disabled=${busy} value=${tray.text} onBlur=${store.endTrayEdit}
      onInput=${e => { const box = e.target, made = cleanLines(box.value); if (made !== box.value) { const end = box.value.length - box.selectionEnd; box.value = made; box.selectionStart = box.selectionEnd = Math.max(0, made.length - end) } store.editTray(made) }}></textarea>
      <p class="note">${count ? `${counted(count, 'data card')}${start == null ? '' : ', used instead of the data cards in the deck'}` : 'Type one card on each line. An empty tray lets you answer while the program runs.'}</p>`}
  </div>`
}

// MARK: The printout

const rowHeight = 25
function Paper() {
  const lines = job.lines.slice(0, job.printed), [width, setWidth] = useState(600), count = Math.max(lines.length + 3, 60)
  const tops = useMemo(() => Array.from({ length: count + 1 }, (_, i) => i * rowHeight), [count])
  const { ref, view, shown } = useRows(tops)
  useLayoutEffect(() => { setWidth(ref.current.clientWidth) }, [view])
  const longest = useMemo(() => Math.max(44, ...lines.map(l => l.text.length)), [job.lines, job.printed])
  const size = Math.min(14 * scale(), Math.max(9, (width - 92) / (longest * .605)))
  useLayoutEffect(() => { const box = ref.current; box.scrollTop = job.printed ? Math.max(0, (job.printed + 3) * rowHeight - box.clientHeight) : 0 }, [job.printed, job.lines.length])
  return html`<div class="printer"><div class="slot"></div>
    <div class="paper" ref=${ref} tabindex="0" role="log" aria-label="Printout">
      <div style=${{ height: tops.at(-1) + 'px', minWidth: Math.ceil(longest * size * .605 + 76) + 'px' }}>
        ${shown.map(i => html`<div key=${i} class=${`printed ${i % 2 ? 'green' : ''} ${lines[i]?.page ? 'page' : ''} ${lines[i]?.error ? 'error' : ''}`} style=${{ top: tops[i] + 'px' }}><span style=${{ fontSize: size + 'px' }}>${lines[i]?.text}</span></div>`)}
      </div></div></div>`
}

function Answer() {
  const ref = useRef()
  useLayoutEffect(() => { ref.current.focus({ preventScroll: true }); ref.current.scrollIntoView({ block: 'nearest' }) }, [])
  return html`<form class="answer" onSubmit=${e => { e.preventDefault(); machine.reply(clean(ref.current.value)) }}>
    <input ref=${ref} aria-label="Your answer" placeholder="Your answer" autocomplete="off" autocapitalize="characters" spellcheck=${false} enterkeyhint="send" onInput=${e => { const made = clean(e.target.value); if (made !== e.target.value) e.target.value = made }} />
    <button type="submit" class="button main">Enter</button><${Button} title="Tells the program it has read the last card" onClick=${() => machine.reply()}>No more data<//></form>`
}

const Variables = () => html`<section class="variables" aria-label="Variables"><h2>Variables</h2>
  ${job.variables.length ? html`<dl>${job.variables.map(v => html`<div class=${job.changed.has(v.name) ? 'changed' : ''}><dt>${v.name}</dt><dd>${v.value}</dd></div>`)}</dl>` : html`<p>None yet</p>`}</section>`

// MARK: Screen

export function Run() {
  const narrow = useNarrow(), [side, setSide] = useState('cards')
  useEffect(() => { if (isBusy()) setSide('paper') }, [job.number])
  useEffect(() => { if (Object.keys(job.badCards).length && job.state === 'checked') setSide('cards') }, [job.badCards])
  return html`<${Header} title=${deck().name} detail=${machine.status()}><${Tools} /><//>
    <main class="desk run">
      <${Strip} />
      ${narrow && html`<${Choice} label="Show" value=${side} onChange=${setSide} options=${[['cards', `Cards (${deck().cards.length})`], ['paper', 'Printout']]} />`}
      <div class="rooms">
        ${(!narrow || side === 'cards') && html`<${Hopper} />`}
        ${(!narrow || side === 'paper') && html`<section class="output"><${Paper} />
          ${job.isAsking && html`<${Answer} />`}
          ${(job.state === 'stepping' || job.variables.length > 0) && html`<${Variables} />`}</section>`}
      </div>
    </main>`
}
