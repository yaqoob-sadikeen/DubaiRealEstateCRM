import { describe, expect, it } from 'vitest'
import { parseAmount, parseCsv, parseLeadsCsv } from '@/lib/csv-import'
import { formatBudget, formatMoney, toAED } from '@/lib/money'

describe('money', () => {
  it('converts to AED with the USD peg and approximate rates', () => {
    expect(toAED(1_000_000, 'AED')).toBe(1_000_000)
    expect(toAED(1_000_000, 'USD')).toBe(3_672_500)
    // The old code divided USD by the rupee rate; make sure that can't come back.
    expect(toAED(1_000_000, 'USD')).toBeGreaterThan(1_000_000)
    expect(toAED(1_000_000, 'GBP')).toBeGreaterThan(toAED(1_000_000, 'USD'))
    expect(toAED(100_000_000, 'INR')).toBeLessThan(100_000_000)
    expect(toAED(500, 'XYZ')).toBe(500) // unknown currency: unchanged
  })

  it('formats compact amounts and budget ranges', () => {
    expect(formatMoney(2_500_000)).toBe('2.5M AED')
    expect(formatMoney(0, 'USD')).toBe('0 USD')
    expect(formatBudget(2_500_000, 'AED', 1_500_000)).toBe('1.5M–2.5M AED')
    expect(formatBudget(1_000_000, 'USD')).toBe('1M USD (≈ 3.7M AED)')
  })
})

describe('CSV import', () => {
  it('reads quoted cells, escaped quotes and line breaks in quotes', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n"multi\nline",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
      ['multi\nline', 'z'],
    ])
  })

  it('detects semicolon and tab separators from the header', () => {
    expect(parseCsv('Name;Phone\nAli;050 1')[1]).toEqual(['Ali', '050 1'])
    expect(parseCsv('Name\tPhone\nAli\t050 1')[1]).toEqual(['Ali', '050 1'])
    // A semicolon inside a comma file is just text.
    expect(parseCsv('Name,Notes\nAli,call; then email')[1]).toEqual(['Ali', 'call; then email'])
  })

  it('ignores a byte-order mark and blank lines', () => {
    expect(parseCsv('﻿Name,Phone\r\n\r\nAli,1\r\n')).toEqual([
      ['Name', 'Phone'],
      ['Ali', '1'],
    ])
  })

  it('understands amounts like 2.5M, 750k and AED 1,200,000', () => {
    expect(parseAmount('2.5M')).toBe(2_500_000)
    expect(parseAmount('750k')).toBe(750_000)
    expect(parseAmount('AED 1,200,000')).toBe(1_200_000)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('ask')).toBeNull()
  })

  it('maps common header names and reports missing required columns', () => {
    const parsed = parseLeadsCsv('Full name,Mobile,E-mail,Portal,Price\nAli,+971 50 1,a@b.co,Bayut,2M\n')
    expect(parsed.missingColumns).toEqual([])
    expect(parsed.rows[0]).toMatchObject({
      name: 'Ali',
      phone: '+971 50 1',
      email: 'a@b.co',
      source: 'Bayut',
      budget: 2_000_000,
    })
    expect(parseLeadsCsv('Email,Source\nx@y.z,Bayut').missingColumns).toEqual(['name', 'phone'])
  })
})
