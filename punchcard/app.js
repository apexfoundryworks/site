// Punch Card for the web: loads the engine, then draws the list of decks and the screen that is open.
import { html, render, Button, Choice, Icon, Menu, menu, pressKey, useLayoutEffect, useRef, counted } from './ui.js'
import * as store from './store.js'
import { state, deck, set, refresh, prefs, open } from './store.js'
import * as job from './job.js'
import { sourceOf } from './cards.js'
import { save } from './files.js'
import { hex } from './draw.js'
import { isOn } from './sound.js'
import { Run, savePDF } from './run.js'
import { Keypunch } from './keypunch.js'
import { Read, openPhotos } from './read.js'
import { Tape, openTape, start as startTape } from './tape.js'
import { Secret } from './secret.js'
import { Print } from './print.js'
import { Help, Alt } from './help.js'
import { Sheets } from './sheets.js'
import { saveDeckPictures, wholeDeck } from './pictures.js'

const tools = [['read', 'Read cards', Read], ['keypunch', 'Keypunch', Keypunch], ['run', 'Run a deck', Run], ['tape', 'Paper tape', Tape], ['secret', 'Secret message', Secret], ['print', '3D print', Print]]
const go = tool => set({ tool, showsDrawer: false })

// MARK: The menu

const pick = toDeck => {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true })
  input.onchange = () => store.openPrograms([...input.files], toDeck, false)
  input.click()
}
const scales = [1, 1.15, 1.3]
const resize = by => { const at = scales.indexOf(prefs.get('textScale', 1)) + by; if (scales[at]) prefs.set('textScale', scales[at]) }
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-') }
const saveDecks = (decks, name) => store.attempt(() => save(`${name}.punchdecks`, store.deckFile(decks), 'application/json'))
const mainMenu = () => {
  const busy = job.isBusy(), none = !deck().cards.length, at = scales.indexOf(prefs.get('textScale', 1))
  return [['New deck', store.newDeck, busy, `${Alt}-N`], ['Paste a program', () => open({ kind: 'paste' }), busy], ['Import decks or programs', () => pick(false), busy], ['Add a file to this deck', () => pick(true), busy], null,
    ['Export deck as text', () => store.attempt(async () => save(`${deck().name}.txt`, sourceOf(await wholeDeck()), 'text/plain')), none], ['Export deck with its data', () => saveDecks([deck()], deck().name)], ['Export card pictures', saveDeckPictures, none], ['Save printout as PDF', savePDF, !job.job.lines.length || busy], null,
    ['Back up all decks', () => saveDecks(state.decks, `Punch Card backup ${today()}`)], ['Restore decks', () => open({ kind: 'backups' }), busy], ['Restore sample decks', store.restoreSamples, busy], null,
    ['Bigger text', () => resize(1), at === scales.length - 1], ['Smaller text', () => resize(-1), !at], [isOn() ? 'Turn sound off' : 'Turn sound on', () => prefs.set('sound', !isOn())], ['Help', () => set({ helpTopic: 'start', showsDrawer: false })]]
}

// MARK: The list of decks

const ui = { finds: false, search: '' }
function find() { Object.assign(ui, { finds: true }); set({ showsDrawer: true }); requestAnimationFrame(() => document.getElementById('find')?.focus()) }
const endFind = () => { Object.assign(ui, { finds: false, search: '' }); refresh() }

const deckItems = d => [['Rename', () => open({ kind: 'name', title: 'Rename deck', value: d.name, button: 'Rename', done: name => store.renameDeck(d.id, name) })],
  ['Delete', () => open({ kind: 'ask', title: `Delete ${d.name}?`, text: 'Undo brings it back until you close the page. After that, look in Restore decks in the menu.', button: 'Delete', done: () => store.deleteDeck(d.id) })]]

function Decks() {
  const shown = prefs.get('shownDecks', 'all'), closed = prefs.get('closedLanguages', []), wanted = ui.search.trim().toLowerCase(), last = useRef()
  const now = `${state.deckID} ${deck().language}`
  // The current deck is never hidden when it changes.
  useLayoutEffect(() => { if (last.current && last.current !== now && closed.includes(deck().language)) prefs.set('closedLanguages', closed.filter(l => l !== deck().language)); last.current = now }, [now])
  const rows = state.decks.map(d => ({ d, isSample: store.isSample(d) })).filter(({ d, isSample }) => (!wanted || d.name.toLowerCase().includes(wanted) || store.language(d.language).title.toLowerCase().includes(wanted))
    // The current deck stays in sight when the first change turns a sample into your own.
    && (shown === 'all' || isSample === (shown === 'samples') || d.id === state.deckID))
  const row = ({ d, isSample }) => { const isOpen = d.id === state.deckID; return html`<div key=${d.id} class=${`deck ${isSample ? 'sample' : ''} ${isOpen ? 'open' : ''}`}><button type="button" aria-current=${isOpen} title=${d.name} onClick=${() => { store.select(d.id); set({ showsDrawer: false, helpTopic: null }) }} onContextMenu=${e => menu(e, deckItems(d))}><span>${d.name}</span><small>${d.cards.length}</small></button>
    ${isOpen && html`<button type="button" class="dots" aria-label=${`Rename or delete ${d.name}`} aria-haspopup="menu" onClick=${e => menu(e, deckItems(d))}><${Icon} name="more" /></button>`}</div>` }
  return html`<div class="row decks-title"><h2>Decks</h2><span class="gap"></span>
      <button type="button" class="plain" aria-label="Find a deck" title="Find a deck" onClick=${() => ui.finds ? endFind() : find()}><${Icon} name="search" /></button>
      <button type="button" class="plain" aria-label="New deck" title="New deck" disabled=${job.isBusy()} onClick=${() => { store.newDeck(); set({ showsDrawer: false }) }}><${Icon} name="plus" /></button></div>
    ${ui.finds && html`<div class="row find"><input id="find" aria-label="Find a deck" placeholder="Find a deck" autocomplete="off" value=${ui.search} onInput=${e => { ui.search = e.target.value; refresh() }} onKeyDown=${e => { if (e.key === 'Escape') endFind(); if (e.key === 'Enter') e.target.blur() }} /><button type="button" class="plain" aria-label="Close search" onClick=${endFind}><${Icon} name="close" /></button></div>`}
    <${Choice} label="Show" value=${shown} onChange=${v => prefs.set('shownDecks', v)} options=${[['all', 'All'], ['mine', 'Mine'], ['samples', 'Samples']]} />
    <div class="list">${state.languages.map(l => {
      const decks = rows.filter(r => r.d.language === l.id), mine = decks.filter(r => !r.isSample), samples = decks.filter(r => r.isSample), isClosed = closed.includes(l.id) && !wanted
      return decks.length > 0 && html`<button type="button" key=${l.id} class="group" aria-expanded=${!isClosed} aria-label=${`${l.title}, ${counted(decks.length, 'deck')}`} onClick=${() => prefs.set('closedLanguages', isClosed ? closed.filter(c => c !== l.id) : [...closed, l.id])}
        onContextMenu=${e => menu(e, [['Collapse all', () => prefs.set('closedLanguages', state.languages.map(l => l.id))], ['Expand all', () => prefs.set('closedLanguages', [])]])}><${Icon} name="right" /><i style=${{ background: hex(l.stock) }}></i><span>${l.title}</span><small>${decks.length}</small></button>
        ${!isClosed && html`${mine.map(row)}${mine.length > 0 && samples.length > 0 && html`<p class="samples">Samples</p>`}${samples.map(row)}`}`
    })}${!rows.length && html`<p>${wanted ? 'No deck matches' : 'No decks here'}</p>`}</div>`
}

const usual = 216
function Sidebar() {
  const width = prefs.get('sidebar', usual), held = useRef(false), fit = w => Math.max(180, Math.min(480, Math.round(w)))
  return html`<nav class=${`sidebar ${state.showsDrawer ? 'shown' : ''}`} style=${{ '--sidebar': width + 'px' }} aria-label="Screens and decks">
    <div class="row top"><button type="button" class="plain wordy" aria-haspopup="menu" onClick=${e => menu(e, mainMenu())}><${Icon} name="menu" />Menu</button><span class="gap"></span>
      <button type="button" class="plain" aria-label="Undo" title=${store.undoName() ? `Undo ${store.undoName().toLowerCase()}` : 'Undo'} disabled=${!store.undoName() || job.isBusy()} onClick=${store.undo}><${Icon} name="undo" /></button>
      <button type="button" class="plain" aria-label="Redo" title=${store.redoName() ? `Redo ${store.redoName().toLowerCase()}` : 'Redo'} disabled=${!store.redoName() || job.isBusy()} onClick=${store.redo}><${Icon} name="redo" /></button>
      <button type="button" class="plain" aria-label="Help" title="Help" onClick=${() => set({ helpTopic: state.helpTopic ? null : tools.some(t => t[0] === state.tool) ? state.tool : 'start', showsDrawer: false })}><${Icon} name="help" /></button></div>
    ${tools.map(([id, title]) => html`<button type="button" class="tool" aria-current=${state.tool === id && !state.helpTopic ? 'page' : null} onClick=${() => go(id)}><${Icon} name=${id} />${title}</button>`)}
    <${Decks} />
    ${state.cannotKeep && html`<p class="warn">This browser is not letting the page keep your decks. Choose Back up all decks in the menu before you leave.</p>`}
    <div class="row share"><claude-share></claude-share></div>
    <div class="edge" role="separator" aria-orientation="vertical" aria-label="Width of the list" tabindex="0" onDblClick=${() => prefs.set('sidebar', usual)}
      onPointerDown=${e => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove=${e => { if (held.current) prefs.set('sidebar', fit(e.clientX)) }} onPointerUp=${() => { held.current = false }}
      onKeyDown=${e => { const by = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); prefs.set('sidebar', fit(width + by)) } }}></div>
  </nav>${state.showsDrawer && html`<div class="shade" onClick=${() => set({ showsDrawer: false })}></div>`}`
}

// MARK: The page

function App() {
  const Screen = tools.find(([id]) => id === state.tool)[2]
  const scale = prefs.get('textScale', 1)
  useLayoutEffect(() => { prefs.set('tool', state.tool) }, [state.tool])
  useLayoutEffect(() => { document.documentElement.style.fontSize = 16 * scale + 'px'; refresh() }, [scale])
  return html`<${Sidebar} /><div class="screen">${state.helpTopic ? html`<${Help} tools=${tools} />` : html`<${Screen} key=${state.tool} />`}</div>
    <${Sheets} />${state.menu && html`<${Menu} ...${state.menu} />`}`
}

const isTyping = target => target.matches?.('input:not([type=checkbox], [type=radio], [type=range]), textarea, select')
const shortcuts = {
  KeyR: () => job.start('run'), KeyK: () => job.start('check'), KeyT: job.step, Period: job.stop, KeyN: () => job.isBusy() || store.newDeck(), KeyF: find,
  ...Object.fromEntries(tools.map(([id], i) => [`Digit${i + 1}`, () => go(id)])),
}
function listen() {
  addEventListener('keydown', event => {
    if (state.menu || document.querySelector('dialog[open]')) return
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && shortcuts[event.code]) { event.preventDefault(); if (!event.repeat) { state.helpTopic = null; shortcuts[event.code]() } return }
    if (isTyping(event.target)) return
    if ((event.metaKey || event.ctrlKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); if (!job.isBusy()) event.shiftKey || event.key.toLowerCase() === 'y' ? store.redo() : store.undo(); return }
    if (event.key === 'Escape' && state.showsDrawer) return set({ showsDrawer: false })
    // A button someone reached with the keyboard keeps the keys that press it and move on from it.
    if (['Enter', ' ', 'Tab'].includes(event.key) && event.target.matches?.('button:focus-visible, summary, a')) return
    if (!state.helpTopic) pressKey(event)
  })
  // A clicked button gives the keys back to the machines.
  addEventListener('click', event => { if (event.detail && !event.target.closest?.('dialog, .menu')) { const b = event.target.closest?.('button'); if (b && document.activeElement === b) b.blur() } })

  const ours = event => !state.helpTopic && !state.sheet && !isTyping(event.target) && ['run', 'keypunch'].includes(state.tool)
  const copy = event => {
    if (!ours(event) || state.tool !== 'run' || !store.chosen().length || !getSelection().isCollapsed) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', store.copyChosen())
    if (event.type === 'cut' && !job.isBusy()) store.removeChosen()
  }
  addEventListener('copy', copy)
  addEventListener('cut', copy)
  addEventListener('paste', event => { const text = event.clipboardData?.getData('text/plain'); if (ours(event) && text && !job.isBusy()) { event.preventDefault(); store.paste(text) } })

  // Files dropped anywhere on the page: pictures of cards, paper tapes or programs.
  let over = 0
  const hasFiles = event => event.dataTransfer?.types.includes('Files'), mark = by => { over = Math.max(0, over + by); document.body.classList.toggle('dropping', over > 0) }
  addEventListener('dragenter', event => { if (hasFiles(event)) { event.preventDefault(); mark(1) } })
  addEventListener('dragleave', event => { if (hasFiles(event)) mark(-1) })
  addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault() })
  addEventListener('drop', event => {
    if (!hasFiles(event)) return
    event.preventDefault()
    mark(-over)
    const entries = [...event.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...event.dataTransfer.files]
    store.attempt(async () => {
      if (job.isBusy() || state.sheet) return
      const files = entries.length ? (await Promise.all(entries.map(inside))).flat() : plain
      const pictures = files.filter(store.isPicture), tapes = files.filter(store.isTape), programs = files.filter(f => !pictures.includes(f) && !tapes.includes(f))
      state.helpTopic = null
      if (programs.length) await store.openPrograms(programs, false, true)
      else if (pictures.length || !tapes.length) { go('read'); await openPhotos(pictures) }
      else await openTape(tapes[0])
    })
  })
}
/// The files in a dropped folder, or the file itself.
async function inside(entry) {
  if (entry.name.startsWith('.')) return []
  if (entry.isFile) return [await new Promise((done, failed) => entry.file(done, failed))]
  const reader = entry.createReader(), all = []
  for (;;) {
    const some = await new Promise((done, failed) => reader.readEntries(done, failed))
    if (!some.length) break
    all.push(...some)
  }
  return (await Promise.all(all.map(inside))).flat()
}

// MARK: Start

const note = document.getElementById('loading')
async function load() {
  const answer = await fetch('punchcard.wasm')
  if (!answer.ok) throw new Error(`The engine did not load (${answer.status}).`)
  let size = 0
  const bar = note.querySelector('progress'), counted = answer.body.pipeThrough(new TransformStream({ transform(part, out) { size += part.length; bar.value = size / 15.5e6; out.enqueue(part) } }))
  const module = await WebAssembly.compileStreaming(new Response(counted, { headers: { 'Content-Type': 'application/wasm' } }))
  await store.start(module)
  job.prepare(module)
  startTape()
  const last = prefs.get('tool')
  if (tools.some(t => t[0] === last)) state.tool = last
  const root = document.getElementById('app')
  note.remove()
  listen()
  let count = 0
  const draw = () => render(html`<${App} count=${count++} />`, root)
  store.onChange(draw)
  draw()
}
load().catch(error => { console.error(error); note.querySelector('p').textContent = `Punch Card can’t run in this browser. ${error.message}` })
