// Reads a CSV export (Excel, Google Sheets, portals) into lead rows for
// importLeadsAction. Column names are matched loosely ("Full name", "Mobile"...).

import type { ImportRow } from '@/app/(frontend)/actions'

/** Splits CSV text into rows of cells, honouring quotes, escaped quotes and line breaks in quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const input = text.replace(/^﻿/, '')
  // Excel uses ';' in some regions and TSV files use tabs: pick whichever the header row uses most.
  const firstLine = input.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [',', ';', '\t'].reduce((best, candidate) =>
    firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best,
  )
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''))
}

const HEADERS: Record<keyof ImportRow, string[]> = {
  name: ['name', 'full name', 'client', 'client name', 'lead', 'lead name', 'customer'],
  phone: ['phone', 'mobile', 'phone number', 'mobile number', 'contact', 'contact number', 'whatsapp'],
  email: ['email', 'email address', 'e-mail'],
  source: ['source', 'lead source', 'channel', 'portal'],
  budget: ['budget', 'max budget', 'budget max', 'price', 'amount'],
  currency: ['currency'],
  nationality: ['nationality', 'country'],
  area: ['area', 'areas', 'location', 'community', 'preferred area'],
  notes: ['notes', 'note', 'comments', 'message'],
}

const normalise = (header: string) => header.trim().toLowerCase().replace(/[_-]+/g, ' ')

/** Turns "AED 2,500,000" / "2.5M" / "1.2m" into a number. */
export function parseAmount(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/[, ]|aed|usd|inr|gbp|eur|lkr/g, '')
  if (!text) return null
  const match = text.match(/^(\d+(?:\.\d+)?)(k|m)?$/)
  if (!match) return null
  const base = Number(match[1])
  const factor = match[2] === 'm' ? 1_000_000 : match[2] === 'k' ? 1_000 : 1
  return Math.round(base * factor)
}

export type ParsedImport = { rows: ImportRow[]; missingColumns: string[] }

export function parseLeadsCsv(text: string): ParsedImport {
  const [header, ...body] = parseCsv(text)
  if (!header) return { rows: [], missingColumns: ['name', 'phone'] }
  const columns = header.map(normalise)
  const indexOf = (field: keyof ImportRow) =>
    columns.findIndex((column) => HEADERS[field].some((alias) => normalise(alias) === column))
  const map = Object.fromEntries(
    (Object.keys(HEADERS) as (keyof ImportRow)[]).map((field) => [field, indexOf(field)]),
  ) as Record<keyof ImportRow, number>
  const missingColumns = (['name', 'phone'] as const).filter((field) => map[field] < 0)
  if (missingColumns.length) return { rows: [], missingColumns: [...missingColumns] }

  const cell = (cells: string[], field: keyof ImportRow) =>
    map[field] >= 0 ? (cells[map[field]] ?? '').trim() : ''
  const rows = body.map((cells) => ({
    name: cell(cells, 'name'),
    phone: cell(cells, 'phone'),
    email: cell(cells, 'email'),
    source: cell(cells, 'source'),
    budget: parseAmount(cell(cells, 'budget')),
    currency: cell(cells, 'currency'),
    nationality: cell(cells, 'nationality'),
    area: cell(cells, 'area'),
    notes: cell(cells, 'notes'),
  }))
  return { rows, missingColumns: [] }
}

/** A ready-to-fill template for staff. */
export const CSV_TEMPLATE =
  'Name,Phone,Email,Source,Budget,Currency,Nationality,Area\n' +
  'Priya Sharma,+971 50 123 4567,priya@example.com,Bayut,2500000,AED,India,Dubai Marina\n'
