// The parts every screen is made of.
import { html, render, h, useState, useEffect, useLayoutEffect, useRef, useMemo } from './vendor/preact-htm.js'
import { state, refresh } from './store.js'
export { html, render, h, useState, useEffect, useLayoutEffect, useRef, useMemo }

const paths = {
  read: 'M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M8 12h8',
  keypunch: 'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8',
  run: 'M7 3h12v15a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-1h10v1a3 3 0 0 0 3 3M7 3a2 2 0 0 0-2 2v12M10 8h6M10 12h6',
  tape: 'M2 7h20v10H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M14 14h.01',
  secret: 'M3 6h18v12H3zM3 7l9 7 9-7',
  print: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', menu: 'M4 7h16M4 12h16M4 17h16', right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01', undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6', help: 'M9 9a3 3 0 1 1 4 2.800c-.8.4-1 1-1 2.200M12 18h.01',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6a8 8 0 0 1 0 12', silent: 'M4 9v6h4l5 4V5L8 9zM16 9l6 6M22 9l-6 6', good: 'M5 13l4 4L19 7', look: 'M12 4l9 16H3zM12 10v4M12 17h.01', wait: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
}
export const Icon = ({ name }) => html`<svg class=${`icon ${name === 'more' ? 'dotted' : ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d=${paths[name]} /></svg>`

export const Button = ({ main, icon, label, children, ...rest }) =>
  html`<button type="button" class=${`button ${main ? 'main' : ''} ${icon && !children?.length && !children ? 'round' : ''}`} aria-label=${label} title=${rest.title ?? label} ...${rest}>${icon && html`<${Icon} name=${icon} />`}${children}</button>`

/// The bar across the top of a screen. `more` is a menu for what does not fit on a phone.
export const Header = ({ title, detail, children }) => html`<header class="bar">
  <button type="button" class="drawer" aria-label="Screens and decks" onClick=${() => { state.showsDrawer = true; refresh() }}><${Icon} name="menu" /></button>
  <div class="titles"><h1>${title}</h1><p>${detail}</p></div>
  <div class="tools">${children}</div>
</header>`

/// The choice of card type, which is also the language that runs.
export const Languages = ({ value, onChange, label = 'Card type', ...rest }) => html`<select aria-label=${label} value=${value} onChange=${e => onChange(e.target.value)} ...${rest}>
  ${state.languages.map(l => html`<option value=${l.id}>${l.title}</option>`)}</select>`

export const Choice = ({ value, onChange, options, label }) => html`<div class="choice" role="group" aria-label=${label}>
  ${options.map(([id, name]) => html`<button type="button" aria-pressed=${value === id} onClick=${() => onChange(id)}>${name}</button>`)}</div>`

// MARK: Menus

/// Opens a menu at a point or under a button. An item is [name, action, isOff, shortcut], and null is a line.
export function menu(at, items) {
  const from = at.currentTarget ?? at.target, box = from.getBoundingClientRect?.()
  const point = at.type === 'contextmenu' && at.clientX ? { x: at.clientX, y: at.clientY } : { x: box.left, y: box.bottom + 4, top: box.top }
  at.preventDefault()
  state.menu = { ...point, items: items.filter(i => i !== false), back: document.activeElement }
  refresh()
}
export function closeMenu(returns) {
  if (!state.menu) return
  if (returns) state.menu.back?.focus?.()
  state.menu = null
  refresh()
}
export function Menu({ x, y, top, items }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const box = ref.current.getBoundingClientRect()
    ref.current.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px'
    const fits = y + box.height <= innerHeight - 8
    ref.current.style.top = (fits ? y : Math.max(8, (top ?? innerHeight - 8) - box.height - 4)) + 'px'
    ref.current.querySelector('button:not(:disabled)')?.focus()
  }, [items])
  const keys = event => {
    const all = [...ref.current.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') all[(i + 1) % all.length].focus()
    else if (event.key === 'ArrowUp') all.at(i - 1).focus()
    else if (event.key === 'Escape' || event.key === 'Tab') closeMenu(true)
    else return
    event.preventDefault()
  }
  return html`<div class="cover" onPointerDown=${() => closeMenu()} onContextMenu=${e => { e.preventDefault(); closeMenu() }}>
    <div class="menu" role="menu" ref=${ref} onKeyDown=${keys} onPointerDown=${e => e.stopPropagation()}>
      ${items.map(item => item === null ? html`<hr />` : html`<button type="button" role="menuitem" disabled=${item[2]} onClick=${() => { closeMenu(true); state.showsDrawer = false; item[1]() }}><span>${item[0]}</span>${item[3] && html`<kbd>${item[3]}</kbd>`}</button>`)}
    </div></div>`
}

// MARK: Sheets

/// A box over the screen. Escape closes it and Return presses its main button.
export function Sheet({ title, wide, onClose, onDone, children, buttons }) {
  const ref = useRef()
  useLayoutEffect(() => { ref.current.showModal(); return () => ref.current?.close() }, [])
  return html`<dialog ref=${ref} class=${wide ? 'wide' : ''} aria-label=${title} onCancel=${e => { e.preventDefault(); onClose() }}>
    <form onSubmit=${e => { e.preventDefault(); (onDone ?? onClose)() }}>
      <h2>${title}</h2>${children}
      <div class="buttons">${buttons}</div>
    </form></dialog>`
}
export const Submit = ({ children, ...rest }) => html`<button type="submit" class="button main" ...${rest}>${children}</button>`

/// A canvas that is drawn again when what it shows or its size changes.
export function Drawing({ draw, of, ...rest }) {
  const ref = useRef(), latest = useRef(draw)
  latest.current = draw
  useLayoutEffect(() => { latest.current(ref.current) }, of)
  useEffect(() => {
    const watch = new ResizeObserver(() => latest.current(ref.current))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [])
  return html`<canvas ref=${ref} ...${rest} />`
}

/// Calls the screen that is open with every key that no text box, menu or sheet wants.
let listener
export const useKeys = body => { useLayoutEffect(() => { listener = body; return () => { if (listener === body) listener = null } }) }
export const pressKey = event => listener?.(event)

/// True on a screen too narrow for two columns.
export function useNarrow() {
  const query = useMemo(() => matchMedia('(max-width: 820px)'), []), [is, setIs] = useState(query.matches)
  useEffect(() => { const look = () => setIs(query.matches); query.addEventListener('change', look); return () => query.removeEventListener('change', look) }, [])
  return is
}
export const counted = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
export const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches
