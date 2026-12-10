// Lead ↔ property matching on budget (in AED), bedrooms, type and area.

import type { Lead } from '@/data/mockData'
import type { PropertyItem } from '@/lib/crm-types'
import { toAED } from '@/lib/money'

type BedroomWish = { min: number; max: number } | null

/** "Studio" → 0, "2 BR" → 2, "5+ BR" → 5 or more, anything else → no preference. */
export function bedroomWish(text?: string | null): BedroomWish {
  const value = (text ?? '').toLowerCase()
  if (value.includes('studio')) return { min: 0, max: 0 }
  const plus = value.match(/(\d+)\s*\+/)
  if (plus) return { min: Number(plus[1]), max: 99 }
  const exact = value.match(/(\d+)/)
  return exact ? { min: Number(exact[1]), max: Number(exact[1]) } : null
}

/** Property types implied by the lead's bedroom choice ("Villa / townhouse", "Office / retail"). */
function typeWish(text?: string | null): string[] | null {
  const value = (text ?? '').toLowerCase()
  if (value.includes('villa')) return ['villa', 'townhouse']
  if (value.includes('office') || value.includes('retail')) return ['office', 'retail']
  return null
}

const areasOf = (lead: Lead) =>
  !lead.area || lead.area === 'Not specified'
    ? []
    : lead.area
        .split(',')
        .map((area) => area.trim().toLowerCase())
        .filter(Boolean)

export type Match<T> = { item: T; score: number; reasons: string[] }

/**
 * How well a property fits a lead, or null when it clearly doesn't
 * (unavailable, over budget by more than 10%, wrong bedrooms or type).
 */
export function scoreMatch(lead: Lead, property: PropertyItem): Match<PropertyItem> | null {
  if (property.status !== 'available') return null
  const reasons: string[] = []
  let score = 0

  const max = lead.budget > 0 ? toAED(lead.budget, lead.currency) : 0
  const min = lead.budgetMin && lead.budgetMin > 0 ? toAED(lead.budgetMin, lead.currency) : 0
  if (max) {
    if (property.priceAED > max * 1.1) return null
    if (min && property.priceAED < min * 0.8) return null
    // Closer to the top of the budget usually means a better fit.
    score += 30 * Math.max(0, 1 - Math.abs(max - property.priceAED) / max)
    reasons.push(property.priceAED <= max ? 'Within budget' : 'Slightly over budget')
  }

  const types = typeWish(lead.bedrooms)
  if (types && !types.includes(property.propertyType)) return null
  const beds = bedroomWish(lead.bedrooms)
  if (beds) {
    if (property.bedrooms < beds.min || property.bedrooms > beds.max) return null
    score += 20
    reasons.push(property.bedrooms === 0 ? 'Studio' : `${property.bedrooms} BR`)
  }

  const areas = areasOf(lead)
  if (areas.length) {
    if (areas.includes(property.area.toLowerCase())) {
      score += 50
      reasons.push(property.area)
    } else score -= 10
  }
  // A lead with no budget, bedrooms or matching area isn't a match for everything.
  if (reasons.length === 0) return null
  return { item: property, score, reasons }
}

/** Best available properties for a lead. */
export const matchPropertiesForLead = (lead: Lead, properties: PropertyItem[], limit = 5) =>
  properties
    .map((property) => scoreMatch(lead, property))
    .filter((match): match is Match<PropertyItem> => match !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

const OPEN = new Set(['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation'])

/** Open leads that fit a property. */
export const matchLeadsForProperty = (property: PropertyItem, leads: Lead[], limit = 8) =>
  leads
    .filter((lead) => OPEN.has(lead.stage))
    .map((lead) => {
      const match = scoreMatch(lead, property)
      return match ? { item: lead, score: match.score, reasons: match.reasons } : null
    })
    .filter((match): match is Match<Lead> => match !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

/** "2 BR apartment · 1,148 sq ft" */
export function propertySummary(property: PropertyItem) {
  const beds = property.bedrooms === 0 ? 'Studio' : `${property.bedrooms} BR`
  const size = property.sizeSqft ? ` · ${property.sizeSqft.toLocaleString('en-US')} sq ft` : ''
  return `${beds} ${property.propertyType}${size}`
}
