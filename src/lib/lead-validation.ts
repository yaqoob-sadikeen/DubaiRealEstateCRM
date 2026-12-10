import 'server-only'

// Shared checks for lead data from every entry point: the screens, CSV import
// and the inbound-lead API. Returns an error message or the database values.

import { FINANCING, LEAD_CURRENCIES, LEAD_SOURCES, LEAD_STAGES, PURPOSES } from '@/db/schema'
import { phoneKey } from '@/lib/phone'

export const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

export const lowerChoice = (value: unknown) => cleanText(value, 40).toLowerCase()

export const oneOf = <T extends readonly string[]>(values: T, value: string): value is T[number] =>
  values.includes(value)

export const optionalDate = (value: unknown): Date | null | 'invalid' => {
  if (value === null || value === undefined || value === '') return null
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? 'invalid' : date
}

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)

export const optionalAmount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

export type LeadInput = {
  name: string
  phone: string
  whatsapp?: string
  email?: string
  nationality?: string
  residence?: string
  language?: string
  source: string
  sourceDetail?: string
  stage: string
  budget?: number | null
  budgetMin?: number | null
  currency: string
  purpose: string
  area?: string
  bedrooms?: string
  financing: string
  goldenVisa?: boolean
  nextFollowUpISO?: string | null
  agentId?: string | number | null
  lostReason?: string | null
}

/** Checks and normalises lead fields; returns an error message or the row values. */
export function validateLead(input: LeadInput) {
  const name = cleanText(input.name, 120)
  const phone = cleanText(input.phone, 40)
  const source = cleanText(input.source, 40)
  const stage = lowerChoice(input.stage)
  const currency = cleanText(input.currency, 8).toUpperCase()
  const purpose = lowerChoice(input.purpose)
  const financing = lowerChoice(input.financing || 'unknown')
  const nextFollowUp = optionalDate(input.nextFollowUpISO)
  const email = cleanText(input.email, 254).toLowerCase()
  if (!name) return 'Enter the client’s name.'
  if (!/\d{5,}/.test(phone.replace(/\D/g, ''))) return 'Enter a valid phone number.'
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.'
  if (!oneOf(LEAD_SOURCES, source)) return 'Choose a valid lead source.'
  if (!oneOf(LEAD_STAGES, stage)) return 'Choose a valid pipeline stage.'
  if (!oneOf(LEAD_CURRENCIES, currency)) return 'Choose a valid currency.'
  if (!oneOf(PURPOSES, purpose)) return 'Choose a valid purpose.'
  if (!oneOf(FINANCING, financing)) return 'Choose a valid financing option.'
  if (nextFollowUp === 'invalid') return 'Choose a valid follow-up date.'
  const budget = optionalAmount(input.budget)
  const budgetMin = optionalAmount(input.budgetMin)
  if (budget && budgetMin && budgetMin > budget) return 'The minimum budget is higher than the maximum.'
  const whatsapp = cleanText(input.whatsapp, 40)
  return {
    name,
    phone,
    phoneKey: phoneKey(phone),
    whatsapp: whatsapp && whatsapp !== phone ? whatsapp : null,
    email: email || null,
    nationality: cleanText(input.nationality, 80) || null,
    residence: cleanText(input.residence, 80) || null,
    language: cleanText(input.language, 50) || null,
    source,
    sourceDetail: cleanText(input.sourceDetail, 200) || null,
    stage,
    budget,
    budgetMin,
    currency,
    purpose,
    area: cleanText(input.area, 255) || null,
    bedrooms: cleanText(input.bedrooms, 40) || null,
    financing,
    goldenVisa: Boolean(input.goldenVisa),
    nextFollowUp,
    lostReason: stage === 'lost' ? cleanText(input.lostReason, 200) || null : null,
  }
}
