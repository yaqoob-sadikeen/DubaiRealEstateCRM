// A small PDF writer (no dependencies), for the property brochure. Works in the
// browser and on the server, like src/lib/xlsx.ts. It supports what a one-page
// brochure needs: text in Helvetica / Helvetica-Bold (Windows-1252 characters),
// filled rectangles, lines and JPEG photos. Positions are in points (1/72 inch)
// from the TOP-left corner; the writer turns them into PDF's bottom-left ones.

export type Rgb = readonly [number, number, number]

/** "#62101E" → [0.38, 0.06, 0.12] */
export function rgb(hex: string): Rgb {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as unknown as Rgb
}

// Glyph widths (per 1000 units of font size) of the standard Helvetica fonts for
// characters 32–126, from Adobe's font metrics.
// prettier-ignore
const HELVETICA = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]
// prettier-ignore
const HELVETICA_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]

/** Characters outside ASCII that Windows-1252 (the fonts' encoding) has, with their widths. */
const EXTRA: Record<string, { code: number; width: number; bold?: number }> = {
  '€': { code: 0x80, width: 556 },
  '‚': { code: 0x82, width: 222, bold: 278 },
  '…': { code: 0x85, width: 1000 },
  '‘': { code: 0x91, width: 222, bold: 278 },
  '’': { code: 0x92, width: 222, bold: 278 },
  '“': { code: 0x93, width: 333, bold: 500 },
  '”': { code: 0x94, width: 333, bold: 500 },
  '•': { code: 0x95, width: 350 },
  '–': { code: 0x96, width: 556 },
  '—': { code: 0x97, width: 1000 },
  '™': { code: 0x99, width: 1000 },
}

/** Windows-1252 byte and width for one character ('?' when the font can't show it). */
function glyph(char: string, bold: boolean): { code: number; width: number } {
  const point = char.codePointAt(0) ?? 63
  if (point >= 32 && point <= 126) return { code: point, width: (bold ? HELVETICA_BOLD : HELVETICA)[point - 32] }
  const extra = EXTRA[char]
  if (extra) return { code: extra.code, width: bold ? (extra.bold ?? extra.width) : extra.width }
  if (point === 0xa0) return { code: 0xa0, width: 278 }
  // Latin-1 letters (é, ü, ç…) and signs (©, °, ², ·): about the width of a lowercase letter.
  if (point >= 0xa1 && point <= 0xff) return { code: point, width: point === 0xb7 ? 278 : 556 }
  return { code: 63, width: bold ? 611 : 556 }
}

/** Width of text in points. */
export function textWidth(text: string, size: number, bold = false) {
  let units = 0
  for (const char of text) units += glyph(char, bold).width
  return (units * size) / 1000
}

/** Splits text into lines no wider than `maxWidth` (words longer than a line are cut). */
export function wrapText(text: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = []
  for (const paragraph of text.replace(/\r\n/g, '\n').split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (textWidth(candidate, size, bold) <= maxWidth) {
        line = candidate
        continue
      }
      if (line) lines.push(line)
      let rest = word
      while (textWidth(rest, size, bold) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1
        while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > maxWidth) cut--
        lines.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      line = rest
    }
    lines.push(line)
  }
  return lines
}

/** Cuts lines to `max`, ending the last one with "…" when text was dropped. */
export function clampLines(lines: string[], max: number, size: number, maxWidth: number, bold = false) {
  if (lines.length <= max) return lines
  const kept = lines.slice(0, max)
  let last = kept[max - 1]
  while (last && textWidth(`${last}…`, size, bold) > maxWidth) last = last.slice(0, -1)
  kept[max - 1] = `${last.trimEnd()}…`
  return kept
}

/** A PDF string literal: Windows-1252 bytes, with ( ) \ and non-ASCII escaped. */
function pdfString(text: string, bold: boolean) {
  let out = '('
  for (const char of text) {
    const { code } = glyph(char, bold)
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${String.fromCharCode(code)}`
    else if (code < 32 || code > 126) out += `\\${code.toString(8).padStart(3, '0')}`
    else out += String.fromCharCode(code)
  }
  return `${out})`
}

const num = (value: number) => (Math.round(value * 100) / 100).toString()

export type TextOptions = { size?: number; bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center' }

export class PdfPage {
  readonly ops: string[] = []
  readonly images = new Set<string>()
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  private y(top: number) {
    return this.height - top
  }

  /** Text whose first baseline is `top` points from the top of the page. */
  text(x: number, top: number, text: string, options: TextOptions = {}) {
    const size = options.size ?? 10
    const bold = options.bold ?? false
    const width = textWidth(text, size, bold)
    const left = options.align === 'right' ? x - width : options.align === 'center' ? x - width / 2 : x
    const [r, g, b] = options.color ?? [0, 0, 0]
    this.ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(r)} ${num(g)} ${num(b)} rg ${num(left)} ${num(this.y(top))} Td ${pdfString(text, bold)} Tj ET`,
    )
    return width
  }

  /** Several lines, `leading` points apart; returns the height used. */
  lines(x: number, top: number, lines: string[], options: TextOptions & { leading?: number } = {}) {
    const leading = options.leading ?? (options.size ?? 10) * 1.4
    lines.forEach((line, index) => this.text(x, top + index * leading, line, options))
    return lines.length * leading
  }

  rect(x: number, top: number, width: number, height: number, fill: Rgb) {
    this.ops.push(`${num(fill[0])} ${num(fill[1])} ${num(fill[2])} rg ${num(x)} ${num(this.y(top + height))} ${num(width)} ${num(height)} re f`)
  }

  line(x1: number, top1: number, x2: number, top2: number, color: Rgb, width = 1) {
    this.ops.push(
      `${num(color[0])} ${num(color[1])} ${num(color[2])} RG ${num(width)} w ${num(x1)} ${num(this.y(top1))} m ${num(x2)} ${num(this.y(top2))} l S`,
    )
  }

  /** Draws an image added with PdfDocument.addJpeg, stretched to the box. */
  image(name: string, x: number, top: number, width: number, height: number) {
    this.images.add(name)
    this.ops.push(`q ${num(width)} 0 0 ${num(height)} ${num(x)} ${num(this.y(top + height))} cm /${name} Do Q`)
  }
}

type Jpeg = { name: string; bytes: Uint8Array; width: number; height: number }

const encoder = new TextEncoder()

export class PdfDocument {
  private readonly pages: PdfPage[] = []
  private readonly jpegs: Jpeg[] = []

  constructor(private readonly info: { title: string; author?: string; creationDate?: Date } = { title: 'Document' }) {}

  /** A4 portrait by default (595 × 842 points). */
  addPage(width = 595.28, height = 841.89) {
    const page = new PdfPage(width, height)
    this.pages.push(page)
    return page
  }

  /** Adds a JPEG (baseline or progressive, RGB) and returns its name for PdfPage.image. */
  addJpeg(bytes: Uint8Array, width: number, height: number) {
    const name = `Im${this.jpegs.length + 1}`
    this.jpegs.push({ name, bytes, width, height })
    return name
  }

  /** The finished file. */
  build(): Uint8Array {
    const chunks: Uint8Array[] = []
    const offsets: number[] = []
    let length = 0
    const push = (part: string | Uint8Array) => {
      const bytes = typeof part === 'string' ? encoder.encode(part) : part
      chunks.push(bytes)
      length += bytes.length
    }
    // Object numbers: 1 catalog, 2 pages, 3–4 fonts, 5 info, then images, then page + content pairs.
    const imageStart = 6
    const pageStart = imageStart + this.jpegs.length
    const pageIds = this.pages.map((_, index) => pageStart + index * 2)
    const object = (id: number, body: string | Uint8Array[]) => {
      offsets[id] = length
      push(`${id} 0 obj\n`)
      if (typeof body === 'string') push(body)
      else body.forEach(push)
      push('\nendobj\n')
    }
    push('%PDF-1.4\n')
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])) // binary marker
    object(1, '<< /Type /Catalog /Pages 2 0 R >>')
    object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
    const when = this.info.creationDate ?? new Date()
    const stamp = when.toISOString().replace(/[-:T]/g, '').slice(0, 14)
    object(
      5,
      `<< /Title ${pdfString(this.info.title, false)}${this.info.author ? ` /Author ${pdfString(this.info.author, false)}` : ''} /Producer (Svish Realty CRM) /CreationDate (D:${stamp}Z) >>`,
    )
    this.jpegs.forEach((jpeg, index) => {
      object(imageStart + index, [
        encoder.encode(
          `<< /Type /XObject /Subtype /Image /Width ${jpeg.width} /Height ${jpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.bytes.length} >>\nstream\n`,
        ),
        jpeg.bytes,
        encoder.encode('\nendstream'),
      ])
    })
    this.pages.forEach((page, index) => {
      const id = pageIds[index]
      const images = this.jpegs.filter((jpeg) => page.images.has(jpeg.name))
      const xobjects = images.length
        ? ` /XObject << ${images.map((jpeg) => `/${jpeg.name} ${imageStart + this.jpegs.indexOf(jpeg)} 0 R`).join(' ')} >>`
        : ''
      object(
        id,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${id + 1} 0 R >>`,
      )
      const content = encoder.encode(page.ops.join('\n'))
      object(id + 1, [encoder.encode(`<< /Length ${content.length} >>\nstream\n`), content, encoder.encode('\nendstream')])
    })
    const xref = length
    const count = pageStart + this.pages.length * 2
    push(`xref\n0 ${count}\n0000000000 65535 f \n`)
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
    const out = new Uint8Array(length)
    let at = 0
    for (const chunk of chunks) {
      out.set(chunk, at)
      at += chunk.length
    }
    return out
  }
}

/** Width and height of a JPEG from its header (SOF marker), or null if it isn't one. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1]
    const size = (bytes[at + 2] << 8) | bytes[at + 3]
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
    }
    at += 2 + size
  }
  return null
}
