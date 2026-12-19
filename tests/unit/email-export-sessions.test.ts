// Email templates, the Excel writer and the accountant's export (pure logic).

import { describe, expect, it } from 'vitest'
import { accountingFile, accountingSheets, parsePeriod, periodOptions } from '@/lib/accounting-export'
import type { DealItem } from '@/lib/crm-types'
import {
  cleanEmailTemplates,
  cleanSubject,
  DEFAULT_EMAIL_TEMPLATES,
  emailHtml,
  fillEmailTemplate,
  mailtoUrl,
  validEmail,
} from '@/lib/email-templates'
import { columnName, crc32, excelDate, xlsxFile, xmlText, zipStored } from '@/lib/xlsx'

/** Reads a stored (uncompressed) zip: file name → text, checking each CRC. */
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files = new Map<string, string>()
  let at = 0
  while (view.getUint32(at, true) === 0x04034b50) {
    expect(view.getUint16(at + 8, true)).toBe(0)
    const crc = view.getUint32(at + 14, true)
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength))
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size)
    expect(crc32(data)).toBe(crc)
    files.set(name, new TextDecoder().decode(data))
    at += 30 + nameLength + size
  }
  // Then the central directory, then the end record pointing at it.
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  expect(view.getUint16(end + 10, true)).toBe(files.size)
  expect(view.getUint32(end + 16, true)).toBe(at)
  return files
}

describe('email templates', () => {
  it('checks addresses and keeps subjects on one line', () => {
    expect(validEmail('priya@example.com')).toBe(true)
    expect(validEmail(' priya.sharma+uae@mail.example.ae ')).toBe(true)
    expect(validEmail('priya@example')).toBe(false)
    expect(validEmail('priya example@x.com')).toBe(false)
    expect(validEmail('a@b.com\nBcc: x@y.com')).toBe(false)
    expect(cleanSubject('Hello\r\nBcc: someone@else.com')).toBe('Hello Bcc: someone@else.com')
    expect(cleanSubject('x'.repeat(300))).toHaveLength(200)
  })

  it('fills placeholders in the subject and the message', () => {
    const viewing = DEFAULT_EMAIL_TEMPLATES.find((t) => t.name === 'Viewing confirmation')!
    const filled = fillEmailTemplate(viewing, {
      client: 'Priya',
      agent: 'Leila',
      property: 'Marina Vista 1204',
      date: '20 Dec, 4:00 PM',
      location: 'Dubai Marina',
    })
    expect(filled.subject).toBe('Viewing confirmed: Marina Vista 1204, 20 Dec, 4:00 PM')
    expect(filled.body).toContain('Dear Priya,')
    expect(filled.body).toContain('Location: Dubai Marina')
    expect(filled.body).not.toMatch(/\{\w+\}/)
  })

  it('builds mailto links and a safe HTML version', () => {
    const url = mailtoUrl('priya@example.com', 'Hi & welcome', 'Line one\nLine two')
    expect(url).toBe('mailto:priya@example.com?subject=Hi%20%26%20welcome&body=Line%20one%0D%0ALine%20two')
    const html = emailHtml('Dear <b>Priya</b>,\n\nPrice: 1 & 2\nThanks')
    expect(html).toContain('&lt;b&gt;Priya&lt;/b&gt;')
    expect(html).toContain('Price: 1 &amp; 2<br>Thanks')
    expect(html).not.toContain('<b>')
  })

  it('checks templates an admin saves', () => {
    expect(cleanEmailTemplates('nope').ok).toBe(false)
    expect(cleanEmailTemplates([{ name: 'A', subject: '', body: 'x' }])).toEqual({
      ok: false,
      error: 'Every template needs a name, a subject and a message.',
    })
    expect(cleanEmailTemplates(Array.from({ length: 31 }, () => ({ name: 'a', subject: 'b', body: 'c' }))).ok).toBe(false)
    const result = cleanEmailTemplates([{ name: ' Hello\n', subject: 'Hi\r\nthere', body: 'Body\r\ntext\u0007' }])
    expect(result).toEqual({ ok: true, templates: [{ id: 'email-1', name: 'Hello', subject: 'Hi there', body: 'Body\ntext' }] })
  })
})

describe('Excel writer', () => {
  it('names columns, dates and checksums like Excel and zip do', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
    expect(excelDate('2024-01-01')).toBe(45292)
    expect(excelDate('1900-03-01')).toBe(61)
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(xmlText('a<b & "c"\u0001')).toBe('a&lt;b &amp; &quot;c&quot;')
  })

  it('makes a valid zip', () => {
    const files = unzip(zipStored([{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'b/ü.txt', data: new Uint8Array() }]))
    expect([...files.keys()]).toEqual(['a.txt', 'b/ü.txt'])
    expect(files.get('a.txt')).toBe('hello')
  })

  it('writes sheets with text that never becomes a formula', () => {
    const files = unzip(
      xlsxFile([
        {
          name: 'Deals: closed/2026',
          columns: [{ header: 'Client' }, { header: 'Amount', kind: 'money' }, { header: 'On', kind: 'date' }],
          rows: [
            ['=HYPERLINK("http://x")', 1234.5, '2026-12-19'],
            ['Ahmed & Sons <LLC>', null, null],
          ],
          totals: ['Total', 1234.5, null],
        },
      ]),
    )
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ])
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Deals  closed 2026" sheetId="1" r:id="rId1"/>')
    const sheet = files.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="A2" s="0" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;)</t></is></c>')
    expect(sheet).not.toContain('<f>')
    expect(sheet).toContain(`<c r="B2" s="2"><v>1234.5</v></c><c r="C2" s="3"><v>${excelDate('2026-12-19')}</v></c>`)
    expect(sheet).toContain('Ahmed &amp; Sons &lt;LLC&gt;')
    expect(sheet).toContain('<c r="A4" s="7" t="inlineStr"><is><t xml:space="preserve">Total</t></is></c><c r="B4" s="5"><v>1234.5</v></c>')
    expect(sheet).toContain('state="frozen"')
  })
})

describe('accountant export', () => {
  const deal = (over: Partial<DealItem>): DealItem => ({
    id: 'd1',
    leadId: 'l1',
    leadName: 'Priya Sharma',
    propertyId: null,
    propertyTitle: '',
    title: 'Marina Vista 1204',
    dealType: 'secondary',
    stage: 'completed',
    priceAED: 2_000_000,
    commissionPct: 2,
    commissionAED: 40_000,
    agentSharePct: 50,
    commissionReceivedAED: 40_000,
    paymentMethod: 'bank-transfer',
    cashAmountAED: null,
    amlReportRef: '',
    agentId: 'a1',
    agentName: 'Leila Haddad',
    teamId: 't1',
    expectedCloseAt: null,
    closedAt: '2026-12-10T08:00:00.000Z',
    cancelReason: '',
    notes: '',
    createdAt: '2026-11-01T08:00:00.000Z',
    payments: [],
    payouts: [],
    kycComplete: true,
    ...over,
  })

  it('reads months and years', () => {
    expect(parsePeriod('2026-12')).toMatchObject({ kind: 'month', label: 'December 2026', from: '2026-12-01', to: '2026-12-31' })
    expect(parsePeriod('2028-02')).toMatchObject({ to: '2028-02-29' })
    expect(parsePeriod('2026')).toMatchObject({ kind: 'year', label: '2026', from: '2026-01-01', to: '2026-12-31' })
    for (const bad of ['2026-13', '2026-1', '26', 'x', 2026, '1999', '2026-12-01']) expect(parsePeriod(bad)).toBeNull()
    const options = periodOptions(new Date('2026-12-19T10:00:00Z'))
    expect(options.months[0]).toEqual({ value: '2026-12', label: 'December 2026' })
    expect(options.months[1].value).toBe('2026-11')
    expect(options.months).toHaveLength(24)
    expect(options.years[0]).toEqual({ value: '2026', label: 'Whole year 2026' })
  })

  it('splits deals, commission and payouts by period, in Dubai time', () => {
    const deals = [
      // Closed 30 Nov 22:00 UTC = 1 Dec in Dubai: December.
      deal({
        id: 'd1',
        closedAt: '2026-11-30T22:00:00.000Z',
        payouts: [
          { id: 'p1', amountAED: 5_000, paidAt: '2026-12-05T06:00:00.000Z', reference: 'TRF-1', recordedBy: 'Vishwa' },
          { id: 'p2', amountAED: 3_000, paidAt: '2026-11-20T06:00:00.000Z', reference: '', recordedBy: '' },
        ],
      }),
      // Closed in November: not in December's deals.
      deal({ id: 'd2', title: 'JVC Studio', closedAt: '2026-11-15T08:00:00.000Z', commissionReceivedAED: 10_000 }),
      // Open, half received.
      deal({ id: 'd3', title: 'Dubai Hills Villa', stage: 'contract', closedAt: null, commissionAED: 100_000, commissionReceivedAED: 50_000 }),
      // Cancelled: nothing due or owed.
      deal({ id: 'd4', title: 'Cancelled', stage: 'cancelled', closedAt: '2026-12-02T08:00:00.000Z', commissionReceivedAED: 0 }),
    ]
    const sheets = accountingSheets(deals, parsePeriod('2026-12')!, {
      preparedBy: 'Vishwa',
      covers: 'All teams',
      now: new Date('2026-12-19T10:00:00Z'),
    })
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Deals closed', 'Commission to receive', 'Agent payouts', 'Owed to agents'])
    const [summary, closed, due, payouts, owed] = sheets
    expect(closed.rows.map((row) => row[1])).toEqual(['Marina Vista 1204'])
    expect(closed.rows[0][0]).toBe('2026-12-01')
    expect(closed.rows[0].slice(5, 13)).toEqual([2_000_000, 2, 40_000, 40_000, 0, 50, 20_000, 8_000])
    expect(due.rows.map((row) => row[0])).toEqual(['JVC Studio', 'Dubai Hills Villa'])
    expect(due.totals?.[8]).toBe(80_000)
    expect(payouts.rows).toEqual([['2026-12-05', 'Leila Haddad', 'Marina Vista 1204', 'Priya Sharma', 5_000, 'TRF-1', 'Vishwa']])
    // Owed: d1 20,000 − 8,000; d2 5,000; d3 25,000.
    expect(owed.rows.map((row) => row[5])).toEqual([12_000, 5_000, 25_000])
    expect(owed.totals?.[5]).toBe(42_000)
    const value = (label: string) => summary.rows.find((row) => String(row[0]).startsWith(label))
    expect(value('Period')?.[1]).toBe('December 2026')
    expect(value('Prepared')?.[1]).toBe('19 Dec 2026, 14:00 Dubai time')
    expect(value('Prepared by')?.[1]).toBe('Vishwa')
    expect(value('Deals closed in the period')?.slice(1)).toEqual([2_000_000, 1])
    expect(value('Paid to agents in the period')?.slice(1)).toEqual([5_000, 1])
    expect(value('Commission still to receive')?.slice(1)).toEqual([80_000, 2])
    expect(value('Owed to agents')?.slice(1)).toEqual([42_000, 1])
  })

  it('makes the file with a name for the period', () => {
    const file = accountingFile([deal({})], parsePeriod('2026')!, { preparedBy: 'Vishwa', covers: 'All teams' })
    expect(file.filename).toBe('svish-accounts-2026.xlsx')
    expect(file.deals).toBe(1)
    expect(file.payouts).toBe(0)
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))
    const files = unzip(bytes)
    expect(files.size).toBe(10)
    expect(files.get('xl/worksheets/sheet2.xml')).toContain('Marina Vista 1204')
  })
})
