// The property brochure: a one-page A4 PDF with the logo, photos, price and
// details, to send to a client on WhatsApp or by email. Pure layout (the photos
// arrive as JPEGs already cropped to the boxes below; src/lib/brochure-images.ts
// prepares them in the browser), so it can be unit-tested.
//
// Only what may go to a client: never owner details, notes or matching leads.
// Dubai rules: adverts show the permit (Trakheesi) number when there is one.

import { DUBAI_TZ } from './dubai-time'
import { PROPERTY_MARKET_LABELS, PROPERTY_STATUS_LABELS, PROPERTY_TYPE_LABELS, type PropertyItem } from './crm-types'
import { clampLines, PdfDocument, rgb, textWidth, wrapText, type PdfPage } from './pdf'

export type BrochureImage = { bytes: Uint8Array; width: number; height: number }

const PAGE = { width: 595.28, height: 841.89 }
const MARGIN = 40
const CONTENT = PAGE.width - MARGIN * 2

/** Boxes the photos are cropped to (points; the images may have more pixels). */
export const HERO_BOX = { width: CONTENT, height: 290 }
export const THUMB_GAP = 8
export const THUMB_BOX = { width: (CONTENT - THUMB_GAP * 2) / 3, height: 104 }
export const MAX_THUMBS = 3
/** Logo box (the artwork is about 612 × 546). */
export const LOGO_HEIGHT = 46

// The brochure is printed on white: the official artwork's burgundy and black.
const BRAND = rgb('#62101E')
const INK = rgb('#1A1A1A')
const MUTED = rgb('#5C5C5C')
const LINE = rgb('#D9D4D5')
const SOFT = rgb('#F6F3F4')

/** "20 December 2026" (Dubai): a document keeps its date, so never "Today". */
export const brochureDate = (now: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: DUBAI_TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(now)

const aed = (value: number) => `AED ${Math.round(value).toLocaleString('en-US')}`

/** The facts shown in the grid (empty ones left out). */
export function brochureFacts(property: PropertyItem): Array<[string, string]> {
  const facts: Array<[string, string]> = [
    ['Type', PROPERTY_TYPE_LABELS[property.propertyType]],
    ['Bedrooms', property.bedrooms === 0 ? 'Studio' : String(property.bedrooms)],
    ['Bathrooms', property.bathrooms ? String(property.bathrooms) : ''],
    ['Size', property.sizeSqft ? `${property.sizeSqft.toLocaleString('en-US')} sq ft` : ''],
    ['Developer', property.developer],
    ['Handover', property.handover],
    ['Payment plan', property.paymentPlan],
    ['Permit no.', property.permitNumber],
  ]
  return facts.filter(([, value]) => value && value.trim())
}

/** "svish-realty-marina-vista-tower-2.pdf" */
export function brochureFileName(property: Pick<PropertyItem, 'title'>) {
  const slug = property.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `svish-realty-${slug || 'property'}.pdf`
}

function placeholder(page: PdfPage, x: number, top: number, width: number, height: number, label: string) {
  page.rect(x, top, width, height, SOFT)
  page.text(x + width / 2, top + height / 2 + 4, label, { size: 10, color: MUTED, align: 'center' })
}

export function brochurePdf(input: {
  property: PropertyItem
  agentName: string
  agentEmail?: string
  logo?: BrochureImage | null
  hero?: BrochureImage | null
  thumbs?: BrochureImage[]
  now?: Date
}): Uint8Array {
  const { property } = input
  const now = input.now ?? new Date()
  const doc = new PdfDocument({ title: `${property.title} · Svish Realty`, author: input.agentName, creationDate: now })
  const page = doc.addPage(PAGE.width, PAGE.height)
  const right = PAGE.width - MARGIN

  // Header: logo, and the date on the right.
  let top = MARGIN
  if (input.logo) {
    const width = (LOGO_HEIGHT * input.logo.width) / input.logo.height
    page.image(doc.addJpeg(input.logo.bytes, input.logo.width, input.logo.height), MARGIN, top, width, LOGO_HEIGHT)
  } else {
    page.text(MARGIN, top + 28, 'Svish Realty', { size: 20, bold: true, color: BRAND })
  }
  page.text(right, top + 18, 'Property details', { size: 9, color: MUTED, align: 'right' })
  page.text(right, top + 32, brochureDate(now), { size: 9, color: MUTED, align: 'right' })
  top += LOGO_HEIGHT + 12
  page.rect(MARGIN, top, CONTENT, 2, BRAND)
  top += 14

  // Main photo.
  if (input.hero) {
    page.image(doc.addJpeg(input.hero.bytes, input.hero.width, input.hero.height), MARGIN, top, HERO_BOX.width, HERO_BOX.height)
  } else {
    placeholder(page, MARGIN, top, HERO_BOX.width, HERO_BOX.height, 'Photos on request')
  }
  top += HERO_BOX.height + 22

  // Title, place, price.
  const titleLines = clampLines(wrapText(property.title, 19, CONTENT * 0.66, true), 2, 19, CONTENT * 0.66, true)
  page.lines(MARGIN, top, titleLines, { size: 19, bold: true, color: INK, leading: 23 })
  const price = aed(property.priceAED)
  page.text(right, top, price, { size: 18, bold: true, color: BRAND, align: 'right' })
  const tags = [PROPERTY_MARKET_LABELS[property.market], PROPERTY_STATUS_LABELS[property.status]].join(' · ')
  page.text(right, top + 16, tags, { size: 9, color: MUTED, align: 'right' })
  top += titleLines.length * 23
  const place = [property.project && !property.title.includes(property.project) ? property.project : '', property.area]
    .filter(Boolean)
    .join(', ')
  if (place) {
    page.text(MARGIN, top - 4, place, { size: 11, color: MUTED })
    top += 14
  }
  top += 8

  // Facts grid: four per row.
  const facts = brochureFacts(property)
  if (facts.length) {
    const rows = Math.ceil(facts.length / 4)
    const cell = CONTENT / 4
    page.rect(MARGIN, top, CONTENT, rows * 40 + 8, SOFT)
    facts.forEach(([label, value], index) => {
      const x = MARGIN + 12 + (index % 4) * cell
      const y = top + 18 + Math.floor(index / 4) * 40
      page.text(x, y, label.toUpperCase(), { size: 7.5, bold: true, color: MUTED })
      const shown = clampLines(wrapText(value, 10.5, cell - 18, true), 1, 10.5, cell - 18, true)[0]
      page.text(x, y + 15, shown, { size: 10.5, bold: true, color: INK })
    })
    top += rows * 40 + 8 + 18
  }

  // Extra photos (fixed position above the footer), then the description in the space left.
  const thumbs = (input.thumbs ?? []).slice(0, MAX_THUMBS)
  const footerTop = PAGE.height - MARGIN - 46
  const thumbsTop = thumbs.length ? footerTop - 16 - THUMB_BOX.height : footerTop
  if (property.description.trim()) {
    const size = 9.5
    const leading = 13.5
    const room = Math.floor((thumbsTop - 14 - top) / leading)
    if (room > 0) {
      const lines = clampLines(wrapText(property.description.trim(), size, CONTENT, false), room, size, CONTENT, false)
      page.lines(MARGIN, top, lines, { size, color: INK, leading })
    }
  }
  thumbs.forEach((thumb, index) => {
    const x = MARGIN + index * (THUMB_BOX.width + THUMB_GAP)
    page.image(doc.addJpeg(thumb.bytes, thumb.width, thumb.height), x, thumbsTop, THUMB_BOX.width, THUMB_BOX.height)
  })

  // Footer: who to contact, the permit number and a short note.
  page.line(MARGIN, footerTop, right, footerTop, LINE, 0.75)
  const contact = `Presented by ${input.agentName}, Svish Realty`
  page.text(MARGIN, footerTop + 16, contact, { size: 10, bold: true, color: INK })
  if (input.agentEmail) {
    page.text(MARGIN + textWidth(contact, 10, true) + 8, footerTop + 16, input.agentEmail, { size: 10, color: MUTED })
  }
  if (property.permitNumber.trim()) {
    page.text(right, footerTop + 16, `Permit no. ${property.permitNumber.trim()}`, { size: 9, bold: true, color: BRAND, align: 'right' })
  }
  page.text(MARGIN, footerTop + 32, 'Prices, payment plans and availability may change. Please ask for the latest details before deciding.', {
    size: 7.5,
    color: MUTED,
  })
  // A thin brand bar along the bottom edge.
  page.rect(0, PAGE.height - 6, PAGE.width, 6, BRAND)
  return doc.build()
}
