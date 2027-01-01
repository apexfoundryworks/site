// The boxes that open over a screen.
import { html, Button, Submit, Sheet, Languages, Choice, Drawing, useState, useEffect, useLayoutEffect, useRef, useMemo, counted } from './ui.js'
import * as store from './store.js'
import { state, deck, open } from './store.js'
import { say, editText, cleanEdit, edited, unknown, unknownColumns, sameHoles } from './cards.js'
import { paint, prepare, hex, width, height, columnX, rowY, spot, colors } from './draw.js'
import { ruler, Line } from './run.js'
import * as keypunch from './keypunch.js'

const close = () => open(null)
const Cancel = () => html`<${Button} onClick=${close}>Cancel<//>`

function Name({ title, value, button, done }) {
  const ref = useRef()
  useLayoutEffect(() => { ref.current.focus(); ref.current.select() }, [])
  return html`<${Sheet} title=${title} onClose=${close} onDone=${() => { close(); done(ref.current.value) }} buttons=${[html`<${Cancel} />`, html`<${Submit}>${button}<//>`]}>
    <input ref=${ref} class="field" aria-label="Name" value=${value} maxlength="100" autocomplete="off" /><//>`
}

const Ask = ({ title, text, button, done }) => html`<${Sheet} title=${title} onClose=${close} onDone=${() => { close(); done() }} buttons=${[html`<${Cancel} />`, html`<${Submit}>${button}<//>`]}><p>${text}</p><//>`

function Repunch({ card }) {
  const start = () => { close(); keypunch.repunch(card) }, idle = keypunch.isIdle()
  useLayoutEffect(() => { if (idle) start() }, [])
  return idle ? null : html`<${Ask} title="Throw away the card on the keypunch?" text="You are still punching a card. To keep it, go to the Keypunch and press Release first." button="Throw it away" done=${start} />`
}

// MARK: One card

function Whole({ card }) {
  const i = deck().cards.findIndex(c => c.id === card.id), [copied, setCopied] = useState(false), language = store.language(deck().language)
  return html`<${Sheet} wide title=${i < 0 ? 'Card' : `Card ${i + 1}`} onClose=${close} buttons=${[html`<${Button} onClick=${() => { store.copyText(say(card).text); setCopied(true) }}>${copied ? 'Copied' : 'Copy line'}<//>`, html`<${Submit}>Done<//>`]}>
    <div class="tray"><${Drawing} class="face" role="img" aria-label=${`Punch card: ${say(card).text}`} draw=${c => paint(c, card, { language })} of=${[card]} /></div>
    <div class="wholeline"><div class="ruler" aria-hidden="true">${ruler}</div><${Line} card=${card} /></div><//>`
}

/// Outlines the holes on a photo, and the columns that spell nothing.
function marks(context, card, showsHoles) {
  if (showsHoles) {
    context.strokeStyle = '#1e7bff'
    context.lineWidth = 1.5
    card.columns.forEach((mask, c) => { for (let r = 0; r < 12; r++) if (mask & 1 << r) context.strokeRect(columnX(c) - 3.6, rowY(r) - 7.5, 7.2, 15) })
  }
  context.strokeStyle = colors.alarm
  context.lineWidth = 1.4
  for (const c of unknownColumns(card)) context.strokeRect(columnX(c) - 4.6, 14, 9.2, 297)
}

/// Some of a card's columns as text. Typing changes only the columns it touches.
function Columns({ name, from, to, card, onEdit, first }) {
  const now = editText(card, from, to), done = useRef(now), [text, setText] = useState(now), ref = useRef()
  // After a hole was clicked the box shows what the card says now. Blanks being typed at the end do not count as a difference.
  if (done.current.trimEnd() !== now) { done.current = now; if (text !== now) setText(now) }
  useLayoutEffect(() => { if (first) { ref.current.focus(); ref.current.setSelectionRange(now.length, now.length) } }, [])
  return html`<label class=${first ? 'long' : 'short'}>${name}<input ref=${ref} class="field mono" value=${text} autocomplete="off" autocapitalize="characters" spellcheck=${false} onInput=${e => {
    const made = cleanEdit(e.target.value, to - from), at = e.target.selectionStart - (e.target.value.length - made.length)
    if (made !== e.target.value) { e.target.value = made; e.target.setSelectionRange(at, at) }
    onEdit(edited(card, from, to, done.current, made))
    done.current = made
    setText(made)
  }} /></label>`
}

/// Changes one card in place: type over its line, or click its holes. It opens for a card in a deck and for a photo.
function Edit({ card: old, title, photo, done }) {
  const [card, setCard] = useState(old), [showsPhoto, setShows] = useState(!!photo), odd = unknownColumns(card).map(c => c + 1), isSame = sameHoles(card.columns, old.columns)
  const draw = canvas => {
    if (showsPhoto) { const c = prepare(canvas, width, height); c.drawImage(photo, 0, 0, width, height); marks(c, card, true) } else { paint(canvas, card, { language: photo ? null : store.language(deck().language) }); marks(canvas.getContext('2d'), card) }
  }
  const click = event => {
    const box = event.currentTarget.getBoundingClientRect(), at = spot((event.clientX - box.left) * width / box.width, (event.clientY - box.top) * height / box.height)
    if (at) setCard({ ...card, columns: card.columns.with(at.column, card.columns[at.column] ^ 1 << at.row) })
  }
  const note = odd.length ? `The holes in ${odd.length === 1 ? 'column' : 'columns'} ${odd.slice(0, 12).join(', ')}${odd.length > 12 ? ' and more' : ''} spell nothing. They show as ${unknown} and are outlined in red.` : 'Type over the line, or click a spot on the card to punch it or fill it in.'
  return html`<${Sheet} wide title=${title} onClose=${close} onDone=${() => { close(); if (!isSame) done(card) }}
    buttons=${[html`<${Button} disabled=${isSame} onClick=${() => setCard(old)}>Start over<//>`, html`<${Cancel} />`, html`<${Submit}>Save<//>`]}>
    ${photo && html`<${Choice} label="Show" value=${showsPhoto} onChange=${setShows} options=${[[true, 'Photo'], [false, 'Card']]} />`}
    <div class="tray"><${Drawing} class="face clicks" role="img" aria-label=${`Punch card: ${say(card).text}`} onClick=${click} draw=${draw} of=${[card, showsPhoto]} /></div>
    <div class="boxes"><${Columns} first name="Columns 1 to 72" from=${0} to=${72} card=${card} onEdit=${setCard} /><${Columns} name="73 to 80" from=${72} to=${80} card=${card} onEdit=${setCard} /></div>
    <p>${note}</p><//>`
}

// MARK: Programs coming in

function Import({ pending: given }) {
  const [pending, setPending] = useState(given), [lost, setLost] = useState([]), joins = store.canJoin(pending), { files } = pending, name = deck().name, takes = pending.place === 'current' && !pending.fitsDeck
  useEffect(() => { let isOld; store.problemsIn(pending).then(found => { if (!isOld) setLost(found) }, () => {}); return () => { isOld = true } }, [pending])
  const count = lost.reduce((n, list) => n + list.length, 0), cards = f => f.text.replace(/\s+$/, '').split('\n').length
  const all = lost.flatMap((list, i) => list.map(p => ({ ...p, file: files[i]?.name })))
  return html`<${Sheet} title=${files.length === 1 ? `Bring in ${files[0].name}` : `Bring in ${files.length} programs`} onClose=${close} onDone=${() => store.attempt(() => store.accept(pending))}
    buttons=${[html`<${Cancel} />`, html`<${Submit}>${count ? 'Bring in anyway' : 'Bring in'}<//>`]}>
    <label>Put the cards in <select value=${pending.place} onChange=${e => setPending({ ...pending, place: e.target.value })}>
      ${joins && html`<option value="one">One new deck</option>`}<option value="new">${files.length === 1 ? 'A new deck' : joins ? 'A new deck for each file' : 'New decks'}</option><option value="current">${name}</option></select></label>
    <ul class="files">${files.map((f, i) => html`<li><span>${f.name}</span><small>${counted(cards(f), 'card')}</small>
      ${takes ? html`<b>${store.language(deck().language).title}</b>` : html`<${Languages} label=${`Language of ${f.name}`} value=${f.language} onChange=${language => setPending({ ...pending, files: files.with(i, { ...f, language }) })} />`}</li>`)}</ul>
    ${count > 0 && html`<h3>${count === 1 ? 'One line does not fit on its card' : `${count} lines do not fit on their cards`}</h3>
      <p>A card holds 80 characters, and programs use the first 72. You can go on, or cancel and fix the text first.</p>
      <div class="lost">${all.slice(0, 200).map(p => html`<div><b>${files.length === 1 ? `Line ${p.card}` : `${p.file}, line ${p.card}`}</b><code>${p.text}</code>${p.reasons.map(r => html`<em>${r}</em>`)}</div>`)}</div>`}
  <//>`
}

/// For a phone, which has no paste key.
function Paste() {
  const ref = useRef()
  useLayoutEffect(() => ref.current.focus(), [])
  const isNew = () => ref.current.form.elements.place.value === 'new'
  return html`<${Sheet} title="Paste a program" onClose=${close} onDone=${() => { const text = ref.current.value, makes = isNew(); close(); makes ? store.pasteAsNew(text) : store.paste(text) }} buttons=${[html`<${Cancel} />`, html`<${Submit}>Punch the cards<//>`]}>
    <textarea ref=${ref} class="field mono" rows="9" aria-label="Program" placeholder="Paste or type the program here. Each line becomes a card." spellcheck=${false} autocapitalize="off"></textarea>
    <label>Put the cards in <select name="place"><option value="new">A new deck</option><option value="current">${deck().name}</option></select></label><//>`
}

// MARK: Backups

function Backups() {
  const [rows, setRows] = useState(null), [chosen, setChosen] = useState(null), [replaces, setReplaces] = useState(false), [note, setNote] = useState(null), file = useRef()
  useEffect(() => { store.backups().then(list => { const made = list.map(b => ({ id: b.key, title: b.date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), decks: b.decks })); setRows(now => [...(now ?? []), ...made]); setChosen(now => now ?? made[0]?.id) }, () => setRows(now => now ?? [])) }, [])
  const row = rows?.find(r => r.id === chosen), gone = row ? store.missing(row.decks).length : 0
  const take = async event => {
    const [picked] = event.target.files
    if (!picked) return
    const decks = store.readDeckFile(await picked.text())
    if (!decks) return setNote(`${picked.name} is not a deck file this version can read.`)
    setNote(null)
    setRows(now => [{ id: picked.name, title: picked.name, decks }, ...(now ?? []).filter(r => r.id !== picked.name)])
    setChosen(picked.name)
  }
  return html`<${Sheet} title="Restore decks" onClose=${close} onDone=${() => { if (row && (replaces || gone)) { close(); store.restore(row.decks, replaces) } }}
    buttons=${[html`<${Button} onClick=${() => file.current.click()}>Choose a file<//>`, html`<span class="gap"></span>`, html`<${Cancel} />`, html`<${Submit} disabled=${!row || !replaces && !gone}>Restore<//>`]}>
    <p>Punch Card keeps copies of your decks in this browser as you work. The newest 12 are here, and the last one from each day for a month.</p>
    <input ref=${file} type="file" hidden onChange=${take} />
    <div class="copies" role="radiogroup" aria-label="Copies">${rows?.map(r => html`<button type="button" role="radio" aria-checked=${r.id === chosen} onClick=${() => setChosen(r.id)}><span>${r.title}</span><small>${counted(r.decks.length, 'deck')}</small></button>`)}
      ${!rows?.length && html`<p>${rows ? 'There are no copies yet.' : 'Looking'}</p>`}</div>
    <label class="pick"><input type="radio" name="how" checked=${!replaces} onChange=${() => setReplaces(false)} /> Only decks that are gone${row ? ` (${gone})` : ''}</label>
    <label class="pick"><input type="radio" name="how" checked=${replaces} onChange=${() => setReplaces(true)} /> Everything, in place of the decks here now</label>
    ${note && html`<p class="bad">${note}</p>`}<//>`
}

const Busy = ({ title, done, total, stop }) => html`<${Sheet} title=${title} onClose=${stop} buttons=${html`<${Button} onClick=${stop}>Stop<//>`}><progress max=${total} value=${done}></progress><p>${done} of ${total}</p><//>`

const kinds = { name: Name, ask: Ask, repunch: Repunch, whole: Whole, edit: Edit, import: Import, paste: Paste, backups: Backups, busy: Busy }
export function Sheets() {
  const { sheet } = state, Kind = kinds[sheet?.kind]
  return html`${Kind && html`<${Kind} key=${sheet.kind + (sheet.card?.id ?? '')} ...${sheet} />`}
    ${state.problem && html`<${Sheet} title="Something went wrong" onClose=${() => store.fail(null)} buttons=${html`<${Submit}>OK<//>`}><p>${state.problem}</p><//>`}`
}
