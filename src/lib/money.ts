// Money formatting and approximate AED conversion, shared by every screen.

export const CURRENCIES = ['AED', 'USD', 'GBP', 'EUR', 'INR', 'LKR'] as const
export type Currency = (typeof CURRENCIES)[number]

/**
 * AED per one unit of each currency. USD is pegged (3.6725). The others move
 * daily, so conversions are labelled "≈" and are for rough comparison only.
 */
const AED_PER_UNIT: Record<Currency, number> = {
  AED: 1,
  USD: 3.6725,
  GBP: 4.65,
  EUR: 3.95,
  INR: 0.0425,
  LKR: 0.0123,
}

export const isCurrency = (value: string): value is Currency =>
  (CURRENCIES as readonly string[]).includes(value)

/** Approximate value in AED. */
export const toAED = (value: number, currency: string) =>
  Math.round(value * (isCurrency(currency) ? AED_PER_UNIT[currency] : 1))

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** "2.5M AED" */
export const formatMoney = (value: number, currency = 'AED') => `${compact.format(value || 0)} ${currency}`

/** "2.5M AED (≈ 9.2M AED)" for non-AED budgets. */
export const formatBudget = (value: number, currency = 'AED', min?: number | null) => {
  const range = min && min > 0 && min < value ? `${compact.format(min)}–` : ''
  const main = `${range}${formatMoney(value, currency)}`
  return currency === 'AED' ? main : `${main} (≈ ${formatMoney(toAED(value, currency))})`
}
