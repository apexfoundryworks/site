// The files the page makes and opens: pictures, zip files and PDFs.

const utf8 = text => new TextEncoder().encode(text)
const join = parts => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return all
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n })
const crc = bytes => { let c = ~0; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0 }

// MARK: Saving

let downloads
/// On claude.ai a page saves files through the viewer. Anywhere else a link does it.
const ready = globalThis.claude?.use ? claude.use('downloads').then(found => { downloads = found }, () => {}) : null

/// Returns false when someone decided not to save.
export async function save(name, data, type = 'application/octet-stream') {
  name = name.replace(/[/\\:]/g, '-')
  const blob = new Blob([data], { type })
  if (ready) {
    await ready
    if (!downloads) throw new Error('This page cannot save files here.')
    try { await downloads.save({ filename: name, data: blob }); return true } catch (error) {
      if (/declin|cancel|denied|abort/i.test(`${error.code} ${error.name} ${error.message}`)) return false
      throw error
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return true
}

// MARK: Pictures

const maker = 'Punch Card'

/// Writes inside a PNG who made it, so that Read cards does not take a blank card for a bad photo.
export function sign(png) {
  const words = utf8(`tEXtSoftware\0${maker}`), chunk = new Uint8Array(words.length + 8), view = new DataView(chunk.buffer)
  view.setUint32(0, words.length - 4)
  chunk.set(words, 4)
  view.setUint32(words.length + 4, crc(words))
  // It goes behind the signature and the header, which are always 33 bytes.
  return join([png.subarray(0, 33), chunk, png.subarray(33)])
}

export function isOurs(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.length)
  if (png.length < 33 || view.getUint32(0) !== 0x89504e47) return false
  for (let at = 8; at + 12 <= png.length;) {
    const size = view.getUint32(at), body = png.subarray(at + 4, at + 8 + Math.min(size, 200)), text = new TextDecoder('latin1').decode(body)
    if (/^[it](TXt|EXt)Software\0/.test(text) && text.endsWith(maker)) return true
    if (text.startsWith('IEND')) return false
    at += size + 12
  }
  return false
}

// MARK: Zip

/// Packs files as they are. Pictures are already as small as they get.
export function zip(files) {
  const parts = [], list = []
  let at = 0
  for (const { name, bytes } of files) {
    const title = utf8(name), sum = crc(bytes)
    const head = (signature, extra) => {
      const room = new Uint8Array(extra ? 46 : 30), v = new DataView(room.buffer), o = extra ? 2 : 0
      v.setUint32(0, signature, true)
      if (extra) v.setUint16(4, 20, true)
      v.setUint16(4 + o, 20, true)
      v.setUint16(6 + o, 0x800, true)
      v.setUint16(12 + o, 0x21, true) // 1980, the first date a zip can have
      v.setUint32(14 + o, sum, true)
      v.setUint32(18 + o, bytes.length, true)
      v.setUint32(22 + o, bytes.length, true)
      v.setUint16(26 + o, title.length, true)
      if (extra) v.setUint32(42, at, true)
      return room
    }
    list.push(head(0x02014b50, true), title)
    parts.push(head(0x04034b50), title, bytes)
    at += 30 + title.length + bytes.length
  }
  const directory = join(list), end = new Uint8Array(22), v = new DataView(end.buffer)
  v.setUint32(0, 0x06054b50, true)
  v.setUint16(8, files.length, true)
  v.setUint16(10, files.length, true)
  v.setUint32(12, directory.length, true)
  v.setUint32(16, at, true)
  return join([...parts, directory, end])
}

/// The files in a zip, without folders and the hidden files that Macs add.
export async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), out = []
  let end = bytes.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip file')
  let at = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), titleSize = v.getUint16(at + 28, true), start = v.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + titleSize))
    at += 46 + titleSize + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    if (/\/$|^__MACOSX|(^|\/)\./.test(name)) continue
    const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), packed = bytes.subarray(from, from + size)
    const plain = method ? new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : packed
    out.push(new File([plain], name.split('/').pop()))
  }
  return out
}

// MARK: PDF

const number = n => +n.toFixed(3)
const rgb = color => [1, 3, 5].map(i => number(parseInt(color.slice(i, i + 2), 16) / 255)).join(' ')

/// A page to draw on, with y running down as on a screen. `draw.js` draws cards on it and on a canvas alike.
class Page {
  constructor(height) { this.out = [`1 0 0 -1 0 ${height} cm`] }
  rect(x, y, w, h, color) { this.out.push(`${rgb(color)} rg ${[x, y, w, h].map(number).join(' ')} re f`) }
  circle(x, y, r, color) {
    const k = r * .5523, p = (...list) => list.map(number).join(' ')
    this.out.push(`${rgb(color)} RG .5 w ${p(x + r, y)} m ${p(x + r, y + k, x + k, y + r, x, y + r)} c ${p(x - k, y + r, x - r, y + k, x - r, y)} c ${p(x - r, y - k, x - k, y - r, x, y - r)} c ${p(x + k, y - r, x + r, y - k, x + r, y)} c s`)
  }
  /// `steps` is a list of M, L, Q and Z with their points. Shapes inside shapes are holes.
  fill(steps, color) {
    let x = 0, y = 0
    const ops = steps.map(([step, ...p]) => {
      if (step === 'Z') return 'h'
      const from = [x, y];
      [x, y] = p.slice(-2)
      if (step !== 'Q') return `${p.map(number).join(' ')} ${step === 'M' ? 'm' : 'l'}`
      const near = (a, b) => number(a + (b - a) * 2 / 3)
      return `${near(from[0], p[0])} ${near(from[1], p[1])} ${near(x, p[0])} ${near(y, p[1])} ${number(x)} ${number(y)} c`
    })
    this.out.push(`${rgb(color)} rg ${ops.join(' ')} f*`)
  }
  /// `y` is the line the letters stand on. Every letter is 0.6 of the size wide.
  text(words, x, y, size, color, { bold = true, center = false } = {}) {
    // Letters that PDF's own fonts do not have become a question mark.
    const safe = [...words].map(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) > 126 ? '?' : '()\\'.includes(c) ? '\\' + c : c).join('')
    if (center) x -= words.length * size * .3
    this.out.push(`BT ${rgb(color)} rg /${bold ? 'B' : 'R'} ${size} Tf 1 0 0 -1 ${number(x)} ${number(y)} Tm (${safe}) Tj ET`)
  }
  scale(x, y, by) { this.out.push(`q ${by} 0 0 ${by} ${number(x)} ${number(y)} cm`) }
  done() { this.out.push('Q') }
}

/// `pages` is a list of functions that each draw one page.
export function pdf(width, height, pages, title) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>',
    `<< /Title <feff${[...title].map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}> /Producer (${maker}) >>`]
  pages.forEach((draw, i) => {
    const page = new Page(height)
    draw(page)
    const content = page.out.join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${7 + i * 2} 0 R /Resources << /Font << /R 3 0 R /B 4 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const places = objects.map((object, i) => { const at = out.length; out += `${i + 1} 0 obj\n${object}\nendobj\n`; return at })
  const start = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  return utf8(out + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`)
}
