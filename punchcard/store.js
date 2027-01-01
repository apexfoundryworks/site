// Everything the screens share: the decks, which one is on the table, and undo. The decks are kept
// in this browser. Cards, decks and trays are never changed in place, only replaced, so that undo
// can hold on to old ones.

import { learn, newID, sameHoles, cardOf, say, clean, sourceOf, trayOf, isBlank } from './cards.js'

export const state = {
  tool: 'keypunch', decks: [], deckID: null, selection: new Set(),
  languages: [], shapes: [], samples: [],
  /// What is open over the screen, such as { kind: 'edit', card }.
  sheet: null, problem: null,
}

// MARK: Drawing again

let draw = () => {}, isWaiting = false
export const onChange = body => { draw = body }
/// Draws the page again, once, however many things change before then.
export function refresh() {
  if (isWaiting) return
  isWaiting = true
  queueMicrotask(() => { isWaiting = false; draw() })
}
/// Going to a screen closes the help over it.
export const set = changes => { Object.assign(state, 'tool' in changes ? { helpTopic: null } : null, changes); refresh() }
export const open = sheet => set({ sheet })
export const fail = problem => set({ problem })
/// Runs something that may fail, and says so if it does.
export const attempt = body => Promise.resolve().then(body).catch(error => { console.error(error); fail(error.message) })

// MARK: Small settings

export const prefs = {
  get(key, usual) { try { return JSON.parse(localStorage.getItem('punchcard.' + key)) ?? usual } catch { return usual } },
  set(key, value) {
    try { if (value === undefined) localStorage.removeItem('punchcard.' + key); else localStorage.setItem('punchcard.' + key, JSON.stringify(value)) } catch {}
    refresh()
  },
}

// MARK: The engine

let engine, lastID = 0
const waiting = new Map()
export const newWorker = module => {
  const worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' })
  worker.postMessage({ module })
  return worker
}
/// Asks the engine something. The questions are in Web/Engine/Calls.swift.
export const ask = (question, picture) => new Promise((done, failed) => {
  waiting.set(++lastID, { done, failed })
  engine.postMessage({ id: lastID, question, picture }, picture ? [picture.buffer] : [])
})

export async function start(module) {
  engine = newWorker(module)
  engine.onmessage = ({ data }) => {
    const { done, failed } = waiting.get(data.id)
    waiting.delete(data.id)
    data.error ? failed(new Error(data.error)) : done(data.answer)
  }
  engine.onerror = error => { error.preventDefault(); for (const { failed } of waiting.values()) failed(new Error(`The engine stopped. ${error.message ?? ''}`)); waiting.clear() }
  const about = await ask({ ask: 'about' })
  learn(about.characters)
  state.languages = about.languages
  state.shapes = about.shapes
  state.samples = about.decks
  await loadDecks()
}

export const language = id => state.languages.find(l => l.id === id) ?? state.languages[0]

// MARK: The browser's own storage

let store, lastBackup = Date.now()
const finished = request => new Promise((done, failed) => { request.onsuccess = () => done(request.result); request.onerror = () => failed(request.error) })

async function openStore() {
  const request = indexedDB.open('punchcard', 1)
  request.onupgradeneeded = () => { request.result.createObjectStore('kept'); request.result.createObjectStore('backups') }
  store = await finished(request)
}
const read = (name, key) => finished(store.transaction(name).objectStore(name).get(key))

const checked = list => list.map(deck => ({ ...deck, trays: deck.trays ?? [] }))

async function loadDecks() {
  let saved
  try {
    await openStore()
    saved = await read('kept', 'decks')
    // How things were when the page opened.
    if (saved?.length) await keepBackup(saved)
  } catch (error) { console.error(error); state.cannotKeep = true }
  state.decks = saved?.length ? checked(saved) : state.samples
  const last = prefs.get('currentDeck')
  state.deckID = state.decks.some(d => d.id === last) ? last : state.decks[0].id
  state.tape = (await keptTape().catch(() => null)) ?? undefined
  // Samples that came after this browser's first visit.
  const seen = prefs.get('samplesSeen', saved?.length ? [] : null)
  if (seen) state.decks = [...state.decks, ...state.samples.filter(s => !seen.includes(s.name) && !state.decks.some(d => d.name === s.name))]
  prefs.set('samplesSeen', state.samples.map(s => s.name))
}

let saving, isUnsaved = false
const otherPages = globalThis.BroadcastChannel ? new BroadcastChannel('punchcard') : null
function save() {
  isUnsaved = true
  clearTimeout(saving)
  saving = setTimeout(saveNow, 400)
}
export async function saveNow() {
  clearTimeout(saving)
  if (!isUnsaved || !store) return
  isUnsaved = false
  try {
    if (Date.now() - lastBackup > 900_000) {
      const old = await read('kept', 'decks')
      if (old) await keepBackup(old)
      lastBackup = Date.now()
    }
    const change = store.transaction('kept', 'readwrite')
    change.objectStore('kept').put(state.decks, 'decks')
    await new Promise((done, failed) => { change.oncomplete = done; change.onabort = change.onerror = () => failed(change.error) })
    otherPages?.postMessage('saved')
  } catch (error) {
    isUnsaved = true
    fail(`Your decks could not be saved in this browser. Choose Back up all decks in the menu to keep them. ${error?.message ?? ''}`)
  }
}
addEventListener('visibilitychange', () => { if (document.hidden) saveNow() })
addEventListener('pagehide', saveNow)
// Two pages open at once work on the same decks, so each takes over what the other saves.
if (otherPages) otherPages.onmessage = async () => {
  if (isUnsaved || !store) return
  const decks = checked(await read('kept', 'decks') ?? [])
  if (!decks.length) return
  undoList = []
  redoList = []
  state.decks = decks
  if (!decks.some(d => d.id === state.deckID)) select(decks[0].id)
  refresh()
}

export const keepTape = rows => store?.transaction('kept', 'readwrite').objectStore('kept').put(rows, 'tape')
const keptTape = async () => store ? read('kept', 'tape') : null

// MARK: Backups

/// Every copy, newest first. Keys are dates, which sort by themselves.
export async function backups() {
  if (!store) return []
  const shelf = store.transaction('backups').objectStore('backups')
  const [keys, values] = await Promise.all([finished(shelf.getAllKeys()), finished(shelf.getAll())])
  return keys.map((key, i) => ({ date: new Date(key), key, decks: checked(values[i]) })).reverse()
}

/// Keeps a copy unless it is the same as the last one. The newest 12 stay, and the last one of each day for a month.
async function keepBackup(decks) {
  const all = await backups()
  if (all[0] && JSON.stringify(all[0].decks) === JSON.stringify(checked(decks))) return
  const shelf = store.transaction('backups', 'readwrite').objectStore('backups')
  await finished(shelf.put(decks, new Date().toISOString()))
  const days = new Set()
  all.forEach((copy, i) => {
    const day = copy.date.toDateString(), isLast = !days.has(day)
    days.add(day)
    if (i >= 11 && !(isLast && Date.now() - copy.date < 30 * 86_400_000)) shelf.delete(copy.key)
  })
}

/// Puts saved decks in place of the ones here, or only adds the ones that are gone.
export async function restore(saved, replacing) {
  if (replacing) {
    try { await keepBackup(state.decks) } catch (error) { return fail(`Nothing was restored, because the decks you have now could not be backed up first. ${error.message}`) }
  }
  change('Restore decks', () => {
    state.decks = replacing ? saved : [...state.decks, ...missing(saved)]
    if (!state.decks.some(d => d.id === state.deckID)) select(state.decks[0].id)
  })
  set({ selection: new Set() })
}
export const missing = saved => saved.filter(deck => !state.decks.some(d => d.id === deck.id))

/// The Mac app reads and writes the same files.
export const deckFile = decks => JSON.stringify({ app: 'Punch Card', decks, version: 1 })
export function readDeckFile(text) {
  try {
    const file = JSON.parse(text), decks = Array.isArray(file) ? file : file.decks
    if (!decks.length) return null
    return decks.map(d => {
      const columns = d.cards.map(c => c.columns)
      if (typeof d.id !== 'string' || typeof d.name !== 'string' || !columns.every(c => Array.isArray(c) && c.length === 80 && c.every(Number.isInteger))) throw new Error()
      const known = d.language ?? 'fortran'
      if (!state.languages.some(l => l.id === known)) throw new Error()
      const made = { id: d.id, name: d.name, language: known, cards: d.cards.map(c => ({ id: String(c.id), columns: c.columns.map(m => m & 4095) })), trays: (d.trays ?? []).map(t => ({ id: String(t.id), name: String(t.name), text: String(t.text) })) }
      if (d.trayID) made.trayID = d.trayID
      return made
    })
  } catch { return null }
}

// MARK: The deck on the table

export const deck = () => state.decks.find(d => d.id === state.deckID) ?? state.decks[0]
export const setDeck = changes => { const old = deck(); state.decks = state.decks.map(d => d === old ? { ...d, ...changes } : d) }

const watchers = []
/// Calls back when another deck is on the table or its cards or language change. A printout belongs to the deck it came from.
export const onDeckChange = body => watchers.push(body)
const deckChanged = old => { const now = deck(); if (old.id !== now.id || old.cards !== now.cards || old.language !== now.language) watchers.forEach(body => body(old)) }

export function select(id) {
  if (id === state.deckID) return
  const old = deck()
  state.deckID = id
  prefs.set('currentDeck', id)
  state.selection = new Set()
  state.place = null
  deckChanged(old)
  refresh()
}

// MARK: Undo

/// Where the next card from the keypunch goes: nothing for the end, or { at: 'before', 'after' or 'replacing', id }.
state.place = null
let undoList = [], redoList = [], changes = 0
const snapshot = () => ({ decks: state.decks, deckID: state.deckID, place: state.place?.at === 'replacing' ? null : state.place })

function back(to, name) {
  return () => {
    const now = snapshot(), old = deck()
    state.decks = to.decks
    state.deckID = to.deckID
    state.place = to.place
    state.selection = new Set([...state.selection].filter(id => deck().cards.some(c => c.id === id)))
    prefs.set('currentDeck', to.deckID)
    deckChanged(old)
    save()
    return { name, go: back(now, name) }
  }
}

/// Every change to the decks goes through here, so that Undo can take it back.
export function change(name, body) {
  const before = snapshot(), old = deck()
  body()
  if (state.decks !== before.decks) {
    deckChanged(old)
    canUndo(name, back(before, name))
    save()
  }
  refresh()
}
/// `go` takes the change back and returns what takes that back.
export function canUndo(name, go) {
  changes++
  undoList = [...undoList.slice(-99), { name, go }]
  redoList = []
}
function move(from, to) { const step = from.pop(); if (step) { to.push(step.go()); changes++ } refresh() }
export const undo = () => move(undoList, redoList)
export const redo = () => move(redoList, undoList)
export const undoName = () => undoList.at(-1)?.name
export const redoName = () => redoList.at(-1)?.name

// MARK: Decks

const sampleNotes = new WeakMap()
/// True for a sample that nobody has changed.
export function isSample(d) {
  if (!sampleNotes.has(d)) sampleNotes.set(d, matchesSample(d))
  return sampleNotes.get(d)
}
const matchesSample = d => {
  const original = state.samples.find(s => s.name === d.name)
  return !!original && original.language === d.language && original.cards.length === d.cards.length && !d.trays.length
    && original.cards.every((card, i) => sameHoles(card.columns, d.cards[i].columns))
}

export function freeName(base) {
  let n = 1
  while (state.decks.some(d => d.name === `${base} ${n}`)) n++
  return `${base} ${n}`
}
const emptyDeck = () => ({ id: newID(), name: freeName('My deck'), language: deck()?.language ?? 'fortran', cards: [], trays: [] })

export function addDecks(name, decks) {
  change(name, () => { state.decks = [...state.decks, ...decks]; select(decks[0].id) })
}
export function newDeck() { addDecks('New deck', [emptyDeck()]); set({ tool: 'keypunch' }) }
export const renameDeck = (id, name) => name.trim() && change('Rename deck', () => { state.decks = state.decks.map(d => d.id === id ? { ...d, name: name.trim() } : d) })
export const deleteDeck = id => change('Delete deck', () => {
  const rest = state.decks.filter(d => d.id !== id), old = state.deckID
  if (!rest.length) rest.push({ ...emptyDeck(), name: 'My deck 1' })
  if (id === old) select(rest[0].id)
  state.decks = rest
})
export const restoreSamples = () => attempt(async () => {
  const { decks } = await ask({ ask: 'restore', decks: state.decks })
  change('Restore sample decks', () => {
    state.decks = decks
    if (!decks.some(d => d.id === state.deckID)) select(decks[0].id)
  })
})
export const setLanguage = id => change('Change card type', () => setDeck({ language: id }))

/// Has the engine change the deck, unless something else changed it first.
export const engineChange = (name, question) => attempt(async () => {
  const before = deck(), answer = await ask({ ...question, deck: before })
  if (deck() === before) change(name, () => setDeck(answer.deck))
})

// MARK: Cards

export const mostCards = 5000
export const chosen = () => deck().cards.filter(card => state.selection.has(card.id))

export function removeChosen() {
  const gone = state.selection
  if (!chosen().length) return
  change(chosen().length === 1 ? 'Remove card' : 'Remove cards', () => setDeck({ cards: deck().cards.filter(c => !gone.has(c.id)) }))
  set({ selection: new Set() })
}

/// Moves cards together, so the first sits in front of the card now at `to`. The count of cards means the end.
export function moveCards(ids, to) {
  const { cards } = deck(), moving = cards.filter(c => ids.has(c.id)), stays = c => !ids.has(c.id)
  const moved = [...cards.slice(0, to).filter(stays), ...moving, ...cards.slice(to).filter(stays)]
  if (moved.every((card, i) => card === cards[i])) return
  change(moving.length === 1 ? 'Move card' : 'Move cards', () => setDeck({ cards: moved }))
}
/// Moves the chosen cards one place up or down, together.
export function moveChosen(step) {
  const { cards } = deck(), first = cards.findIndex(c => state.selection.has(c.id)), last = cards.findLastIndex(c => state.selection.has(c.id))
  if (first >= 0) moveCards(state.selection, step < 0 ? Math.max(0, first - 1) : Math.min(cards.length, last + 2))
}

/// What was copied here last, hole for hole. Text from anywhere else is pasted as a program.
let copied
export const copyText = text => attempt(() => navigator.clipboard.writeText(text).catch(() => { throw new Error('This browser did not let the page copy. Try Command-C or Control-C.') }))
/// Notes what the chosen cards say and returns it as text.
export function copyChosen() {
  const cards = chosen(), text = sourceOf(cards)
  copied = { text: text.trim(), holes: cards.map(c => c.columns) }
  return text
}

/// Pasted cards go behind the chosen ones, or where the keypunch would put its next card.
function pasteIndex() {
  const { cards } = deck()
  if (state.tool === 'run') { const last = cards.findLastIndex(c => state.selection.has(c.id)); return last < 0 ? cards.length : last + 1 }
  const i = cards.findIndex(c => c.id === state.place?.id)
  return i < 0 ? cards.length : state.place.at === 'before' ? i : i + 1
}

export function put(cards, name, languageID) {
  const all = deck().cards, i = pasteIndex()
  if (all.length + cards.length > mostCards) return fail(`That would make ${(all.length + cards.length).toLocaleString()} cards. A deck can hold 5,000.`)
  change(name, () => setDeck({ cards: [...all.slice(0, i), ...cards, ...all.slice(i)], ...languageID && { language: languageID } }))
  set({ selection: new Set(cards.map(c => c.id)), place: null, tool: 'run' })
}

// MARK: Bringing programs in

const tidy = text => text.replace(/\r\n?/g, '\n')
const guess = async (text, ending) => { const found = await ask({ ask: 'guess', text, name: ending }); return { sure: found.named, language: found.named ?? found.language } }

export const paste = text => attempt(async () => {
  if (!text.trim()) return
  if (copied && tidy(text).trim() === copied.text) return put(copied.holes.map(cardOf), 'Paste cards')
  const { language } = await guess(text), isNew = !deck().cards.length
  // Text in another language may belong in a deck of its own, so ask.
  await bringIn({ files: [{ name: freeName('Pasted'), text: tidy(text), language: language ?? deck().language }], place: 'current', fitsDeck: isNew, asksAnyway: !isNew && !!language && language !== deck().language })
})
export const pasteAsNew = text => attempt(async () => {
  if (!text.trim()) return
  const { language } = await guess(text)
  await bringIn({ files: [{ name: freeName('Pasted'), text: tidy(text), language: language ?? deck().language }], place: 'new', asksAnyway: !language })
})
export const tapeToDeck = (text, languageID) => attempt(async () => {
  await bringIn({ files: [{ name: freeName('Tape'), text: tidy(text), language: languageID ?? (await guess(text)).language ?? deck().language }], place: 'new' })
})

/// Programs waiting for someone to choose a language or a deck, or to agree to what would be lost.
/// `place` is "new", "current", or "one" for a new deck with every file in it.
export const canJoin = pending => pending.files.length > 1 && pending.files.every(f => f.language === 'ada')
export const filesAsPunched = pending => pending.place === 'current' && !pending.fitsDeck ? pending.files.map(f => ({ ...f, language: deck().language })) : pending.files
export const problemsIn = async pending => (await ask({ ask: 'problems', files: filesAsPunched(pending) })).problems

async function bringIn(pending) {
  for (const file of pending.files) {
    const count = file.text.split('\n').length
    if (count > mostCards + 1) return fail(`${file.name} has ${count.toLocaleString()} lines. A deck can hold 5,000 cards.`)
  }
  if (pending.asksAnyway || (await problemsIn(pending)).some(list => list.length)) open({ kind: 'import', pending })
  else await accept(pending)
}

export async function accept(pending) {
  open(null)
  const joins = pending.place === 'one' && canJoin(pending)
  const { decks } = await ask({ ask: joins ? 'join' : 'punch', files: filesAsPunched(pending) })
  if (pending.place === 'current') put(decks.flatMap(d => d.cards), 'Add cards', pending.fitsDeck ? pending.files[0].language : undefined)
  else {
    addDecks(decks.length === 1 ? 'Import deck' : 'Import decks', decks)
    set({ tool: 'run' })
  }
}

function addDeckFile(name, text) {
  const found = readDeckFile(text)
  if (!found) throw new Error(`${name} is not a deck file this version can read.`)
  // A deck that is already here comes in as a copy.
  const there = new Set(state.decks.map(d => d.id))
  const fresh = found.map(d => { const made = there.has(d.id) ? { ...d, id: newID() } : d; there.add(made.id); return made })
  addDecks(fresh.length === 1 ? 'Import deck' : 'Import decks', fresh)
  set({ tool: 'run' })
}

const ending = name => name.includes('.') ? name.split('.').pop().toLowerCase() : ''
export const isPicture = file => file.type.startsWith('image/') || ['zip', 'heic', 'heif'].includes(ending(file.name))
export const isTape = file => ['ptap', 'tap'].includes(ending(file.name))

export const openPrograms = (all, toDeck, asksAnyway) => attempt(async () => {
  const files = []
  let isSure = true
  for (const file of all) {
    if (file.size > 10_000_000 && ending(file.name) !== 'punchdecks') throw new Error(`${file.name} is too big to be a program.`)
    const bytes = new Uint8Array(await file.arrayBuffer())
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('latin1').decode(bytes) }
    if (ending(file.name) === 'punchdecks') { addDeckFile(file.name, text); continue }
    if (bytes.includes(0)) throw new Error(`${file.name} could not be read as text.`)
    if (!text.trim()) throw new Error(`${file.name} is empty.`)
    const found = await guess(text, ending(file.name))
    isSure &&= !!found.sure
    files.push({ name: file.name.replace(/\.[^.]*$/, '') || file.name, text: tidy(text), language: found.language ?? deck().language })
  }
  if (!files.length) return
  const pending = { files, place: toDeck ? 'current' : 'new', fitsDeck: toDeck && !deck().cards.length, asksAnyway: asksAnyway || !isSure && !toDeck }
  if (!toDeck && canJoin(pending)) Object.assign(pending, { place: 'one', asksAnyway: true })
  await bringIn(pending)
})

// MARK: Data trays

const nextTrayName = () => { let n = deck().trays.length + 1; while (deck().trays.some(t => t.name === `Data ${n}`)) n++; return `Data ${n}` }
const setTray = changes => setDeck({ trays: deck().trays.map(t => t.id === deck().trayID ? { ...t, ...changes } : t) })
export const newTray = () => change('New data tray', () => { const tray = { id: newID(), name: nextTrayName(), text: '' }; setDeck({ trays: [...deck().trays, tray], trayID: tray.id }) })
export const chooseTray = id => change('Change data', () => setDeck({ trayID: id || undefined }))
export const deleteTray = () => change('Delete data tray', () => setDeck({ trays: deck().trays.filter(t => t.id !== deck().trayID), trayID: undefined }))
export const renameTray = name => name.trim() && change('Rename data tray', () => setTray({ name: name.trim() }))
export const dataToTray = () => engineChange('Move data cards', { ask: 'dataToTray', name: nextTrayName() })

/// Typing in a tray is one step to undo, until something else changes.
let trayEdit
export function editTray(text) {
  if (trayOf(deck())?.text === text) return
  if (trayEdit?.tray === deck().trayID && trayEdit.changes === changes) { setTray({ text }); save(); refresh() } else {
    change('Edit data', () => setTray({ text }))
    trayEdit = { tray: deck().trayID, changes }
  }
}
export const endTrayEdit = () => { trayEdit = null }

// MARK: From one screen to another

export function edit(card) {
  const i = deck().cards.findIndex(c => c.id === card.id)
  if (i >= 0) open({ kind: 'edit', card, title: `Card ${i + 1} of ${deck().name}`, done: made => change('Edit card', () => setDeck({ cards: deck().cards.map(c => c.id === made.id ? made : c) })) })
}
export const insertAt = (at, id) => { set({ place: { at, id }, tool: 'keypunch' }) }
export function print3D(card) { prefs.set('printShape', 'full'); set({ printsDeckCard: true, printCardID: card.id, tool: 'print' }) }
export { clean, say, isBlank }
