// What a card is: an id and 80 columns. A column is a 12-bit mask, where bit 0 is row 12, bit 1 is
// row 11 and bits 2 to 11 are rows 0 to 9. The card code comes from the engine.

const masks = new Map(), characters = new Map()
export function learn(code) { for (const [c, mask] of Object.entries(code)) { masks.set(c, mask); characters.set(mask, c) } }

/// The punches for a character, or nothing when the keypunch has no such key.
export const maskFor = c => masks.get(c) ?? masks.get([...c.toUpperCase()][0])
export const characterFor = mask => characters.get(mask)

export function newID() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = b[6] & 15 | 64
  b[8] = b[8] & 63 | 128
  return [...b].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export const blank = () => ({ id: newID(), columns: Array(80).fill(0) })
export const cardOf = columns => ({ id: newID(), columns: Array.from({ length: 80 }, (_, i) => columns[i] & 4095) })
export const punched = text => cardOf([...text].slice(0, 80).map(c => maskFor(c) ?? 0))
export const isBlank = card => card.columns.every(mask => !mask)
export const sameHoles = (a, b) => a === b || a.every((mask, i) => mask === b[i])

/// The text of a card in the forms the screens need. Each card is only read once.
const read = new WeakMap()
export function say(card) {
  let text = read.get(card)
  if (!text) {
    // A column whose holes spell nothing prints as a blank.
    const padded = card.columns.map(mask => characters.get(mask) ?? ' ').join('')
    text = { padded, text: padded.trimEnd(), program: padded.slice(0, 72).trimEnd(), sequence: padded.slice(72).trim() }
    read.set(card, text)
  }
  return text
}

/// Text as the keypunch would punch it, leaving out what it has no key for.
export function clean(text, limit = 80) {
  const plain = text.replace(/\n/g, ' ').replace(/\t/g, '    ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  return [...plain].filter(c => masks.has(c)).slice(0, limit).join('')
}
export const cleanLines = text => text.replace(/\r\n?/g, '\n').split('\n').slice(0, 5000).map(line => clean(line)).join('\n')

// MARK: Editing

/// Stands for a column whose holes spell nothing, so that someone can see it and leave it alone.
export const unknown = '\u25A1'
export const unknownColumns = card => card.columns.flatMap((mask, i) => characters.has(mask) ? [] : [i])
export const usedColumns = card => card.columns.findLastIndex(mask => mask) + 1

/// Columns `from` up to `to` as text to type over. Blanks at the end are left off.
export const editText = (card, from, to) => card.columns.slice(from, to).map(mask => characters.get(mask) ?? unknown).join('').replace(/ +$/, '')
export const cleanEdit = (text, limit) => text.split(unknown).map(part => clean(part, Infinity)).join(unknown).slice(0, limit)

/// Makes the change someone typed. Columns on both sides of it keep their exact holes, even holes that spell nothing.
export function edited(card, from, to, old, now) {
  const a = [...old], b = [...now].slice(0, to - from), least = Math.min(a.length, b.length)
  let start = 0, end = 0
  while (start < least && a[start] === b[start]) start++
  while (end < least - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const holes = card.columns.slice(from, to)
  // Odd holes that only moved keep their holes too.
  const odd = holes.slice(start, a.length - end).filter((_, i) => a[start + i] === unknown)
  const middle = b.slice(start, b.length - end).map(c => c === unknown ? odd.shift() ?? 0 : maskFor(c) ?? 0)
  const made = [...holes.slice(0, start), ...middle, ...holes.slice(a.length - end, a.length)]
  const columns = [...card.columns]
  for (let i = 0; i < to - from; i++) columns[from + i] = made[i] ?? 0
  return { ...card, columns }
}

// MARK: Decks

export const trayOf = deck => deck.trays.find(tray => tray.id === deck.trayID)
export const isNumbered = deck => deck.cards.length > 0 && deck.cards.every(card => say(card).sequence)
/// How many cards a tray holds. Empty lines at its end do not count.
export const trayCount = tray => tray.text.trim() ? tray.text.replace(/\s+$/, '').split('\n').length : 0
export const sourceOf = cards => cards.map(card => say(card).text).join('\n') + '\n'

// MARK: Paper tape

/// One-inch, 8-channel tape. Each row is a byte: 7 bits of ASCII and even parity in channel 8.
export const tape = {
  rubout: 255, leader: 40, limit: 200_000,
  parity(code) {
    let ones = 0
    for (let c = code & 127; c; c >>= 1) ones += c & 1
    return code & 127 | (ones & 1) << 7
  },
  /// The row a Teletype punches for a key. It has capital letters only, and ! stands in for a bar.
  row(c) {
    const code = (c === '|' ? '!' : c).toUpperCase().charCodeAt(0)
    return code >= 32 && code < 96 ? tape.parity(code) : undefined
  },
  encode: text => [...text.replace(/\r\n/g, '\n')].flatMap(c => c === '\n' ? [13, 10].map(tape.parity) : tape.row(c) ?? []),
  /// Blank rows and rubouts are skipped. Tapes without parity read the same way.
  decode(rows) {
    let out = ''
    for (const b of rows) {
      const c = b & 127
      if (b === tape.rubout) continue
      if (c === 10) out += '\n'
      else if (c >= 32 && c < 127) out += String.fromCharCode(c)
    }
    return out
  },
  name(row) {
    if (!row) return 'BLANK'
    if (row === tape.rubout) return 'RUBOUT'
    const c = row & 127
    return { 7: 'BELL', 10: 'LF', 13: 'CR', 32: 'SPACE' }[c] ?? (c < 32 || c === 127 ? 'CTRL' : String.fromCharCode(c))
  },
  /// Drops the leader and trailer from a tape file.
  trim: rows => rows.slice(Math.max(0, rows.findIndex(b => b)), rows.findLastIndex(b => b) + 1),
}
