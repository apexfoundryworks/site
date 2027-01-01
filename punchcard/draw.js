// Draws cards, on the screen, in pictures and on PDF pages, in card units of 1/100 inch.

import { say } from './cards.js'
import { pdf, sign } from './files.js'

export const colors = {
  ink: '#16242b', muted: '#50626b', panel: '#f7f9f9', desk: '#22343d', sidebar: '#1b2a32', pale: '#c3d0d5', line: '#a9b8be', blue: '#1b57a6',
  card: '#ebdcae', print: '#7a4a2e', greenBar: '#d3ead8', paper: '#fbfcfa', alarm: '#a32a1f', light: '#4c9bff',
}
export const hex = number => '#' + number.toString(16).padStart(6, '0')

export const width = 738, height = 325
export const columnX = c => 25.1 + 8.7 * c, rowY = r => 25 + 25 * r
/// The column and row at a point in card units.
export function spot(x, y) {
  const column = Math.round((x - 25.1) / 8.7), row = Math.round((y - 25) / 25)
  return column >= 0 && column < 80 && row >= 0 && row < 12 ? { column, row } : null
}

const outline = [['M', 24, 0], ['L', width - 8, 0], ['Q', width, 0, width, 8], ['L', width, height - 8], ['Q', width, height, width - 8, height], ['L', 8, height], ['Q', 0, height, 0, height - 8], ['L', 0, 42], ['Z']]
const box = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']]
const mono = 'ui-monospace, Menlo, Consolas, monospace', sans = '-apple-system, "Segoe UI", Roboto, sans-serif'

/// Lets a canvas draw the way a PDF page does.
class Pen {
  constructor(context) { this.context = context }
  fill(steps, color) {
    const c = this.context
    c.beginPath()
    for (const [step, ...p] of steps) step === 'M' ? c.moveTo(...p) : step === 'L' ? c.lineTo(...p) : step === 'Q' ? c.quadraticCurveTo(...p) : c.closePath()
    c.fillStyle = color
    c.fill('evenodd')
  }
  rect(x, y, w, h, color) { this.context.fillStyle = color; this.context.fillRect(x, y, w, h) }
  text(words, x, y, size, color, { bold = true, center = false, plain = false } = {}) {
    const c = this.context
    c.font = `${bold ? 600 : 500} ${size}px ${plain ? sans : mono}`
    c.textAlign = center ? 'center' : 'left'
    c.fillStyle = color
    c.fillText(words, x, y)
  }
}

/// A card with see-through holes. `language` prints its fields and colors the stock. Plain cards have none.
export function drawCard(pen, card, { showsText = true, language } = {}) {
  const holes = card.columns.flatMap((mask, c) => Array.from({ length: 12 }, (_, r) => mask & 1 << r ? box(columnX(c) - 2.75, rowY(r) - 6.25, 5.5, 12.5) : []).flat())
  pen.fill([...outline, ...holes], language ? hex(language.stock) : colors.card)
  for (const field of language?.fields ?? []) {
    const left = columnX(field.from - 1) - 4.35, right = columnX(field.to - 1) + 4.35
    if (field.from > 1) pen.rect(left - .35, 58, .5, 262, colors.print)
    // Long names are left off fields too narrow to hold them.
    if (right - left > field.name.length * 3.8) pen.text(field.name, (left + right) / 2, 64.5, 6, colors.print, { center: true })
  }
  for (let digit = 0; digit < 10; digit++) {
    for (let c = 0; c < 80; c++) if (!(card.columns[c] & 4 << digit)) pen.text(String(digit), columnX(c), rowY(digit + 2) + 3.7, 10.5, colors.print, { center: true, plain: true })
  }
  for (const n of [1, ...Array.from({ length: 16 }, (_, i) => i * 5 + 5)]) for (const y of [89.8, 318.3]) pen.text(String(n), columnX(n - 1), y, 6.5, colors.print, { center: true, plain: true })
  if (showsText) [...say(card).padded].forEach((c, i) => { if (c !== ' ') pen.text(c, columnX(i), 13.8, 12.5, colors.ink, { center: true, bold: false }) })
}

/// Sets a canvas up for a drawing `w` by `h` units, as sharp as the screen can show.
export function prepare(canvas, w, h) {
  const scale = canvas.clientWidth / w * (globalThis.devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * scale)) { canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale) }
  const context = canvas.getContext('2d')
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, w, h)
  return context
}
export const paint = (canvas, card, options) => { if (canvas?.clientWidth) drawCard(new Pen(prepare(canvas, width, height)), card, options) }

/// A picture of a card on a dark desk, the way Read cards likes it.
export async function picture(card, showsText = true) {
  const canvas = document.createElement('canvas')
  canvas.width = (width + 72) * 2
  canvas.height = (height + 72) * 2
  const context = canvas.getContext('2d')
  context.fillStyle = colors.desk
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.setTransform(2, 0, 0, 2, 72, 72)
  drawCard(new Pen(context), card, { showsText })
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new Error('The picture could not be made.')
  return sign(new Uint8Array(await blob.arrayBuffer()))
}

/// Letter pages on their side, with a card at its true size, 7 3/8 by 3 1/4 inches, in the middle of each.
export const cardPages = (cards, showsText) => pdf(792, 612, cards.map(card => page => {
  page.scale((792 - width * .72) / 2, (612 - height * .72) / 2, .72)
  drawCard(page, card, { showsText })
  page.done()
}), 'Punch card')

const linesPerPage = 60
/// A job on pages of 14 7/8 by 11 inch green-bar paper. A new page starts where the program asked for one, and when the page before is full.
export function greenBar(lines, title) {
  const sheets = [[]]
  for (const line of lines) {
    if (line.page && sheets.at(-1).length || sheets.at(-1).length === linesPerPage) sheets.push([])
    sheets.at(-1).push(line)
  }
  return pdf(1071, 792, sheets.map(sheet => page => {
    page.rect(0, 0, 1071, 792, colors.paper)
    for (let bar = 3; bar < linesPerPage; bar += 6) page.rect(36, 36 + bar * 12, 999, 36, colors.greenBar)
    for (const x of [36, 1035]) page.rect(x - .25, 0, .5, 792, colors.line)
    for (let y = 18; y < 792; y += 36) for (const x of [18, 1053]) page.circle(x, y, 5.5, colors.line)
    sheet.forEach((line, i) => { if (line.text) page.text(line.text, 58, 36 + (i + 1) * 12 - 3, 11.5, line.error ? colors.alarm : colors.ink, { bold: !!line.error }) })
  }), title)
}
