// The Read cards screen: photos of cards, and what their holes say.
import { html, Button, Header, Icon, Drawing, menu, useRef, useLayoutEffect, counted } from './ui.js'
import * as store from './store.js'
import { state, deck, ask, change, setDeck, refresh } from './store.js'
import { newID, say, unknownColumns, sameHoles, blank } from './cards.js'
import { isOurs, unzip } from './files.js'
import { paint, width, height } from './draw.js'

// MARK: The stack of photos

/// A sheet's id is also the id of the card it becomes, so the deck shows whether the card was added.
/// { id, name, file, corners, sensitivity, reading: { columns, holes }, fixed, message, isWaiting, hasEdges, isOurs }
const reader = { sheets: [], chosen: null, photo: null, message: null }
const sheet = () => reader.sheets.find(s => s.id === reader.chosen)
const update = (id, changes) => { reader.sheets = reader.sheets.map(s => s.id === id ? { ...s, ...changes } : s); refresh() }

const cardOn = s => s.reading && (s.reading.holes > 0 || s.hasEdges || s.fixed) ? { id: s.id, columns: s.fixed ?? s.reading.columns } : null
const oddOn = s => unknownColumns({ columns: s.reading.columns }).length
/// A photo with no holes may just be a bad photo, so only our own pictures of blank cards count.
const isGood = s => !!cardOn(s) && (!!s.fixed || s.hasEdges && (s.isOurs || !oddOn(s) && s.reading.holes > 0))

/// Takes pictures, and zip files of them, in the order of their names.
export async function openPhotos(files) {
  const all = []
  reader.message = null
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) all.push(file)
    else try { all.push(...(await unzip(new Uint8Array(await file.arrayBuffer()))).filter(f => /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i.test(f.name))) } catch { reader.message = `${file.name} could not be opened.` }
  }
  all.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (!all.length) { reader.message ??= 'There are no pictures in there.'; return refresh() }
  const made = all.map(file => ({ id: newID(), name: file.name.replace(/\.[^.]*$/, ''), file, corners: [], sensitivity: .5, isWaiting: true, hasEdges: false }))
  reader.sheets = [...reader.sheets, ...made]
  choose(made[0].id)
  readWaiting()
}

const largest = 2600
async function unpack(file) {
  // Phone photos come the right way up.
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }), by = Math.min(1, largest / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * by))
  canvas.height = Math.max(1, Math.round(picture.height * by))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height), rgb = new Uint8Array(canvas.width * canvas.height * 3)
  for (let i = 0, j = 0; i < data.length; i += 4) { rgb[j++] = data[i]; rgb[j++] = data[i + 1]; rgb[j++] = data[i + 2] }
  return { canvas, rgb, width: canvas.width, height: canvas.height }
}
const askAbout = (photo, question) => ask({ ...question, width: photo.width, height: photo.height }, photo.rgb.slice())
const readHoles = async (photo, corners, sensitivity) => { const { cards, holes } = await askAbout(photo, { ask: 'read', corners, sensitivity }); return cards && { columns: cards[0], holes: holes ?? 0 } }

/// Only the chosen photo is kept unpacked, because each takes many megabytes.
async function choose(id) {
  if (id === reader.chosen) return
  reader.chosen = id
  reader.photo = null
  refresh()
  const s = sheet()
  // A photo still waiting is shown when its turn comes.
  if (!s || s.isWaiting) return
  const photo = await unpack(s.file).catch(() => null)
  if (reader.chosen === id) { reader.photo = photo; refresh() }
}

let isReading = false
/// Reads the photos one after another, the chosen one first so there is something to look at.
async function readWaiting() {
  if (isReading) return
  isReading = true
  for (let s; (s = reader.sheets.find(s => s.isWaiting && s.id === reader.chosen) ?? reader.sheets.find(s => s.isWaiting));) {
    let photo
    try {
      photo = await unpack(s.file)
      const ours = isOurs(new Uint8Array(await s.file.arrayBuffer())), { corners } = await askAbout(photo, { ask: 'corners' })
      if (corners) update(s.id, { isWaiting: false, isOurs: ours, corners, hasEdges: true, reading: await readHoles(photo, corners, s.sensitivity) })
      else {
        const { width: w, height: h } = photo
        update(s.id, { isWaiting: false, isOurs: ours, corners: [[.1, .2], [.9, .2], [.9, .8], [.1, .8]].map(([x, y]) => [x * w, y * h]), message: 'The card’s edges did not stand out. Drag the four dots onto its corners, with dot 1 on the cut corner.' })
      }
    } catch (error) { console.error(error); photo = null; update(s.id, { isWaiting: false, message: 'That file is not a picture this browser can read.' }) }
    if (reader.chosen === s.id) { reader.photo = photo; refresh() }
  }
  isReading = false
}

let isAgain = false, mustRead = false
/// Reads the chosen photo again after its corners or sensitivity change. That drops what was fixed by hand.
async function readAgain() {
  mustRead = true
  if (isAgain) return
  isAgain = true
  while (mustRead) {
    mustRead = false
    const s = sheet(), { photo } = reader
    if (!s || !photo) break
    await store.attempt(async () => { const reading = await readHoles(photo, s.corners, s.sensitivity); update(s.id, { reading, fixed: null, ...s.hasEdges && { message: null } }) })
  }
  isAgain = false
}
const setCorner = (i, [x, y]) => { const s = sheet(), { photo } = reader; update(s.id, { hasEdges: true, corners: s.corners.with(i, [Math.max(0, Math.min(x, photo.width)), Math.max(0, Math.min(y, photo.height))]) }) }

function clear() { Object.assign(reader, { sheets: [], chosen: null, photo: null, message: null }); refresh() }
function remove(id) {
  const i = reader.sheets.findIndex(s => s.id === id), rest = reader.sheets.toSpliced(i, 1)
  if (!rest.length) return clear()
  reader.sheets = rest
  if (id === reader.chosen) choose(rest[Math.min(i, rest.length - 1)].id)
  refresh()
}

/// Puts cards from photos in the deck, next to the cards from the photos beside them.
const add = sheets => change(sheets.length === 1 ? 'Add card' : 'Add cards', () => {
  const cards = [...deck().cards], order = reader.sheets.map(s => s.id), place = id => cards.findIndex(c => c.id === id)
  for (const s of sheets) {
    const card = cardOn(s), at = order.indexOf(s.id), here = place(s.id)
    if (!card) continue
    const before = order.slice(0, at).findLast(id => place(id) >= 0), after = order.slice(at + 1).find(id => place(id) >= 0)
    if (here >= 0) cards[here] = card
    else if (before) cards.splice(place(before) + 1, 0, card)
    else if (after) cards.splice(place(after), 0, card)
    else cards.push(card)
  }
  setDeck({ cards })
})

/// The photo squared up, so its holes sit where a card's do.
function flat({ rgb, width: w, height: h }, [a, b, c, d]) {
  const canvas = document.createElement('canvas'), W = width * 2, H = height * 2
  canvas.width = W
  canvas.height = H
  const context = canvas.getContext('2d'), image = context.createImageData(W, H)
  // The one mapping that takes the corners of a square to these four points.
  const dx = [b[0] - c[0], d[0] - c[0], a[0] - b[0] + c[0] - d[0]], dy = [b[1] - c[1], d[1] - c[1], a[1] - b[1] + c[1] - d[1]], det = dx[0] * dy[1] - dx[1] * dy[0] || 1e-9
  const g = (dx[2] * dy[1] - dx[1] * dy[2]) / det, k = (dx[0] * dy[2] - dx[2] * dy[0]) / det
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const u = x / W, v = y / H, z = g * u + k * v + 1
    const px = Math.round(((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + k * d[0]) * v + a[0]) / z), py = Math.round(((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + k * d[1]) * v + a[1]) / z)
    const i = (Math.max(0, Math.min(h - 1, py)) * w + Math.max(0, Math.min(w - 1, px))) * 3
    image.data[o] = rgb[i]; image.data[o + 1] = rgb[i + 1]; image.data[o + 2] = rgb[i + 2]; image.data[o + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return canvas
}
const fix = s => store.open({ kind: 'edit', title: s.name, photo: flat(reader.photo, s.corners), card: { id: s.id, columns: s.fixed ?? s.reading.columns }, done: card => update(s.id, { fixed: sameHoles(card.columns, s.reading.columns) ? null : card.columns }) })

// MARK: Screen

function Photo({ s, photo }) {
  const ref = useRef(), held = useRef(null), canvas = useRef()
  useLayoutEffect(() => { const c = canvas.current, by = Math.min(1, 1600 / photo.width); c.width = photo.width * by; c.height = photo.height * by; c.getContext('2d').drawImage(photo.canvas, 0, 0, c.width, c.height) }, [photo])
  const at = event => { const box = ref.current.getBoundingClientRect(); return [(event.clientX - box.left) * photo.width / box.width, (event.clientY - box.top) * photo.height / box.height] }
  /// Shift moves ten times as far.
  const nudge = (i, event) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!by) return
    const step = Math.max(photo.width, photo.height) / 1000 * (event.shiftKey ? 10 : 1)
    event.preventDefault()
    event.stopPropagation()
    setCorner(i, s.corners[i].map((n, k) => n + by[k] * step))
    readAgain()
  }
  return html`<div class="photo"><div ref=${ref} style=${{ aspectRatio: `${photo.width} / ${photo.height}`, '--wide': photo.width / photo.height }}><canvas ref=${canvas} role="img" aria-label=${`Photo ${s.name}`} />
    <svg viewBox=${`0 0 ${photo.width} ${photo.height}`} aria-hidden="true"><polygon points=${s.corners.map(p => p.join()).join(' ')} /></svg>
    ${s.corners.map(([x, y], i) => html`<button type="button" class="corner" style=${{ left: x / photo.width * 100 + '%', top: y / photo.height * 100 + '%' }} aria-label=${i ? `Corner ${i + 1}` : 'Corner 1, the cut corner'}
      onKeyDown=${e => nudge(i, e)} onPointerDown=${e => { const p = at(e); held.current = [s.corners[i][0] - p[0], s.corners[i][1] - p[1]]; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove=${e => { if (held.current) { const p = at(e); setCorner(i, [p[0] + held.current[0], p[1] + held.current[1]]) } }}
      onPointerUp=${() => { if (held.current) { held.current = null; readAgain() } }} onPointerCancel=${() => { held.current = null; readAgain() }}>${i + 1}</button>`)}
  </div></div>`
}

const words = s => say(cardOn(s)).text.trim()
function note(s) {
  if (s.isWaiting) return 'Waiting'
  if (!s.hasEdges) return 'Needs a look'
  if (!cardOn(s)) return 'No holes found'
  if (s.fixed) return `Fixed: ${words(s)}`
  if (!s.reading.holes) return s.isOurs ? 'Blank card' : 'No holes found'
  return oddOn(s) ? counted(oddOn(s), 'unclear column') : words(s)
}

function detail(waiting) {
  const { sheets } = reader, s = sheet(), look = sheets.filter(s => !isGood(s)).length
  if (!sheets.length) return 'From photos or scans'
  if (sheets.length > 1) return waiting ? `Reading, ${waiting} to go` : `${sheets.length} photos${look ? `, ${look} ${look === 1 ? 'needs' : 'need'} a look` : ''}`
  if (!s?.reading) return ''
  if (s.fixed) return 'Fixed by hand'
  return s.reading.holes ? `${s.reading.holes} holes${oddOn(s) ? `, ${counted(oddOn(s), 'column')} not understood` : ''}` : 'No holes found'
}

export function Read() {
  const file = useRef(), { sheets, photo } = reader, s = sheet(), card = s && cardOn(s), there = new Map(deck().cards.map(c => [c.id, c])), waiting = sheets.filter(s => s.isWaiting).length
  const ready = sheets.filter(s => isGood(s) && !there.has(s.id)), old = card && there.get(card.id), isAdded = old && sameHoles(old.columns, card.columns), shown = s?.reading ? { columns: s.fixed ?? s.reading.columns } : null
  return html`<${Header} title="Read cards" detail=${detail(waiting)}>
      ${sheets.length > 0 && html`<${Button} onClick=${clear}>Clear<//>`}
      <${Button} main=${!sheets.length} onClick=${() => file.current.click()}>Open photos<//>
      ${card && html`<${Button} main=${sheets.length === 1} disabled=${isAdded} title=${`Goes in ${deck().name}`} onClick=${() => add([s])}>${!old ? 'Add this card' : isAdded ? 'Added' : 'Update card'}<//>`}
      ${sheets.length > 1 && ready.length > 0 && html`<${Button} main disabled=${waiting > 0} title=${`They go in ${deck().name}, in the order of the list`} onClick=${() => add(ready)}>Add ${counted(ready.length, 'good card')}<//>`}
    <//>
    <input ref=${file} type="file" accept="image/*,.zip" multiple hidden onChange=${e => { openPhotos([...e.target.files]); e.target.value = '' }} />
    <main class="desk read">${!sheets.length ? html`<div class="empty"><${Icon} name="read" /><h2>Drop photos of punch cards here</h2>
        <p>${reader.message ?? 'Put one card in each photo, flat on a dark, plain surface, with the whole card in the picture. On a phone, Open photos can take the picture too. You can bring in a stack of photos at once.'}</p></div>`
      : html`${sheets.length > 1 && html`<ul class="photos">${sheets.map(s => html`<li key=${s.id}><button type="button" aria-current=${s.id === reader.chosen} onClick=${() => choose(s.id)} onContextMenu=${e => menu(e, [['Take off the stack', () => remove(s.id)]])}>
          <span class=${isGood(s) ? 'good' : s.isWaiting ? '' : 'look'}><${Icon} name=${s.isWaiting ? 'wait' : isGood(s) ? 'good' : 'look'} /></span><span>${s.name}<small>${there.has(s.id) ? `In ${deck().name}` : note(s)}</small></span></button></li>`)}</ul>`}
        <div class="reading">
          ${photo && s ? html`<${Photo} s=${s} photo=${photo} />` : html`<div class="photo"><p>${s?.message ?? 'Reading'}</p></div>`}
          ${photo && s && html`<div class="result"><div>
            ${(reader.message ?? s.message) && html`<p class="warn">${reader.message ?? s.message}</p>`}
            <div class="row"><h2>${s.fixed ? 'The card says, as you fixed it' : 'The card says'}</h2><span class="gap"></span>
              ${sheets.length > 1 && html`<${Button} onClick=${() => remove(s.id)}>Take off<//>`}
              <${Button} disabled=${!s.reading} title="Correct single holes or characters by hand" onClick=${() => fix(s)}>Fix card<//></div>
            <div class="says" tabindex="0">${shown ? say(shown).padded : ' '}</div>
            <label class="slide">Hole sensitivity <input type="range" min="0" max="1" step="0.02" value=${s.sensitivity} onInput=${e => { update(s.id, { sensitivity: +e.target.value }); readAgain() }} /></label>
            <p class="note">Drag the dots if they miss the card’s corners. Dot 1 goes on the cut corner. Moving anything reads the card again.</p></div>
            <${Drawing} class="face" role="img" aria-label="The card that was read" draw=${c => paint(c, shown ?? blank())} of=${[shown?.columns]} /></div>`}
        </div>`}
    </main>`
}
