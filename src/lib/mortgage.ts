// Mortgage and payment-plan calculator (on a property or a deal). Pure, shared by
// desktop, phone and the demo logins. Every figure is an estimate for a first
// conversation; the screens say so and agents confirm with the bank and DLD.
//
// UAE Central Bank limits on how much of the price a bank may lend (loan-to-value):
//   UAE nationals, first home: 85% up to AED 5M, 75% above; other homes: 65%
//   Residents (expats), first home: 80% up to AED 5M, 70% above; other homes: 60%
//   Off-plan (not yet completed): 50% for everyone
// Fees for a ready / resale purchase (Dubai):
//   DLD transfer fee 4% of the price + AED 580 title deed fee
//   Trustee office: AED 4,000 + VAT (AED 2,000 + VAT under AED 500,000)
//   Mortgage registration: 0.25% of the loan + AED 290
//   Bank arrangement fee: up to 1% of the loan + VAT; valuation about AED 3,000 + VAT
//   Agency commission: usually 2% + VAT

export const VAT = 0.05
export const MAX_YEARS = 25
export const FIVE_MILLION = 5_000_000

export type Buyer = 'resident' | 'national'

export type MortgageInput = {
  price: number
  /** Percent of the price paid by the buyer (at least the minimum). */
  downPct: number
  /** Yearly interest rate, percent. */
  ratePct: number
  years: number
  buyer: Buyer
  firstHome: boolean
  offPlan: boolean
  /** Agency commission, percent of the price (0 for none). */
  agencyPct: number
}

/** The largest share of the price a bank may lend, in percent. */
export function maxLoanToValue(price: number, buyer: Buyer, firstHome: boolean, offPlan: boolean) {
  if (offPlan) return 50
  if (!firstHome) return buyer === 'national' ? 65 : 60
  const high = price > FIVE_MILLION
  if (buyer === 'national') return high ? 75 : 85
  return high ? 70 : 80
}

export const minDownPct = (input: Pick<MortgageInput, 'price' | 'buyer' | 'firstHome' | 'offPlan'>) =>
  100 - maxLoanToValue(input.price, input.buyer, input.firstHome, input.offPlan)

/** Monthly repayment of a loan (equal payments). */
export function monthlyPayment(loan: number, ratePct: number, years: number) {
  const months = Math.max(1, Math.round(years * 12))
  if (loan <= 0) return 0
  const rate = ratePct / 100 / 12
  if (rate === 0) return loan / months
  return (loan * rate) / (1 - Math.pow(1 + rate, -months))
}

export type FeeLine = { label: string; amount: number }

const round = (value: number) => Math.round(value)

/** One-off costs on top of the down payment (estimates). */
export function purchaseFees(input: MortgageInput, loan: number): FeeLine[] {
  const fees: FeeLine[] = [{ label: 'DLD transfer fee (4%)', amount: round(input.price * 0.04) }]
  if (!input.offPlan) {
    fees.push({ label: 'DLD title deed fee', amount: 580 })
    fees.push({ label: 'Trustee office fee (incl. VAT)', amount: round((input.price < 500_000 ? 2000 : 4000) * (1 + VAT)) })
  }
  if (loan > 0) {
    fees.push({ label: 'Mortgage registration (0.25% + AED 290)', amount: round(loan * 0.0025 + 290) })
    fees.push({ label: 'Bank arrangement fee (up to 1% + VAT)', amount: round(loan * 0.01 * (1 + VAT)) })
    if (!input.offPlan) fees.push({ label: 'Valuation (approx., incl. VAT)', amount: round(3000 * (1 + VAT)) })
  }
  if (input.agencyPct > 0) {
    fees.push({ label: `Agency commission (${input.agencyPct}% + VAT)`, amount: round(input.price * (input.agencyPct / 100) * (1 + VAT)) })
  }
  return fees
}

export type MortgageResult = {
  /** Percent actually used (raised to the minimum when lower). */
  downPct: number
  minDownPct: number
  downPayment: number
  loan: number
  years: number
  monthly: number
  totalInterest: number
  fees: FeeLine[]
  feesTotal: number
  /** Down payment plus fees: the cash needed up front. */
  cashNeeded: number
}

export function calculateMortgage(input: MortgageInput): MortgageResult {
  const price = Math.max(0, input.price || 0)
  const least = minDownPct({ ...input, price })
  const downPct = Math.min(100, Math.max(least, Number.isFinite(input.downPct) ? input.downPct : least))
  const years = Math.min(MAX_YEARS, Math.max(1, Math.round(input.years || MAX_YEARS)))
  const downPayment = round((price * downPct) / 100)
  const loan = Math.max(0, price - downPayment)
  const monthly = monthlyPayment(loan, Math.max(0, input.ratePct || 0), years)
  const fees = purchaseFees({ ...input, price }, loan)
  const feesTotal = fees.reduce((sum, fee) => sum + fee.amount, 0)
  return {
    downPct,
    minDownPct: least,
    downPayment,
    loan,
    years,
    monthly: round(monthly),
    totalInterest: round(Math.max(0, monthly * years * 12 - loan)),
    fees,
    feesTotal,
    cashNeeded: downPayment + feesTotal,
  }
}

// --- Off-plan payment plans --------------------------------------------------

export type PlanRow = { label: string; pct: number }

/**
 * A starting plan from the property's "Payment plan" text: "60/40" means 60%
 * during construction (10% of it on booking) and 40% on handover; a third number
 * is paid after handover. Anything else starts as 20% booking / 80% handover.
 */
export function planFromText(text: string): PlanRow[] {
  const parts = (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((value) => value > 0 && value <= 100)
  const total = parts.reduce((sum, value) => sum + value, 0)
  if (parts.length >= 2 && parts.length <= 3 && Math.abs(total - 100) < 0.01) {
    const [construction, handover, after] = parts
    const booking = Math.min(construction, 10)
    const rows: PlanRow[] = [{ label: 'On booking', pct: booking }]
    if (construction - booking > 0) rows.push({ label: 'During construction', pct: construction - booking })
    rows.push({ label: 'On handover', pct: handover })
    if (after) rows.push({ label: 'After handover', pct: after })
    return rows
  }
  return [
    { label: 'On booking', pct: 20 },
    { label: 'On handover', pct: 80 },
  ]
}

export function planAmounts(price: number, rows: PlanRow[]) {
  const total = rows.reduce((sum, row) => sum + (row.pct || 0), 0)
  return {
    rows: rows.map((row) => ({ ...row, amount: round((price * (row.pct || 0)) / 100) })),
    totalPct: Math.round(total * 100) / 100,
    complete: Math.abs(total - 100) < 0.01,
  }
}

// --- Sharing -----------------------------------------------------------------

const aed = (value: number) => `AED ${Math.round(value).toLocaleString('en-US')}`

/** The text the agent can send the client (WhatsApp or email). */
export function calculatorText(input: {
  title: string
  price: number
  mortgage?: { input: MortgageInput; result: MortgageResult } | null
  plan?: PlanRow[] | null
}) {
  const lines = [`${input.title}: ${aed(input.price)}`]
  if (input.mortgage) {
    const { input: m, result: r } = input.mortgage
    lines.push(
      '',
      'Mortgage estimate',
      `Down payment ${r.downPct}%: ${aed(r.downPayment)}`,
      `Loan: ${aed(r.loan)} over ${r.years} years at ${m.ratePct}%`,
      `Monthly payment: about ${aed(r.monthly)}`,
      `Fees and charges: about ${aed(r.feesTotal)}`,
      `Cash needed up front: about ${aed(r.cashNeeded)}`,
    )
  }
  if (input.plan?.length) {
    const plan = planAmounts(input.price, input.plan)
    lines.push('', 'Payment plan', ...plan.rows.map((row) => `${row.label} (${row.pct}%): ${aed(row.amount)}`))
  }
  lines.push('', 'Estimates only. Bank approval, rates and fees may differ.')
  return lines.join('\n')
}
