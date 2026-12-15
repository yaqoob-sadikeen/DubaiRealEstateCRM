// Know-your-customer (KYC) checklist shared by the server and the screens.
// The CRM keeps the record of who checked what and when; the brokerage's
// compliance officer decides the policy.

import type { IdType, KycCheckKey, KycIdDetails, KycRecord } from '@/lib/crm-types'
import { daysToExpiry, formatEmiratesId } from '@/lib/mrz'

export const KYC_CHECKS: Array<{ key: KycCheckKey; label: string; hint: string }> = [
  { key: 'id-document', label: 'ID checked', hint: 'Passport or Emirates ID copy checked against the original' },
  { key: 'proof-of-address', label: 'Proof of address', hint: 'Utility bill, tenancy contract or bank statement' },
  { key: 'source-of-funds', label: 'Source of funds', hint: 'Evidence of where the money comes from' },
  { key: 'pep-screening', label: 'PEP screening', hint: 'Checked whether the client is a politically exposed person' },
  { key: 'sanctions-screening', label: 'Sanctions screening', hint: 'Checked against the UN and UAE local terrorist lists' },
]

export const KYC_KEYS = KYC_CHECKS.map((check) => check.key)

export const emptyKyc = (): KycRecord => ({
  checks: {},
  riskLevel: null,
  sourceOfFunds: '',
  pepMatch: false,
  sanctionsMatch: false,
  idType: null,
  idNumber: '',
  idExpiry: '',
  dateOfBirth: '',
  idNationality: '',
  updatedAt: null,
  updatedBy: '',
})

export const kycDoneCount = (record: KycRecord | null | undefined) =>
  record ? KYC_KEYS.filter((key) => record.checks[key]).length : 0

/** All checks ticked and a risk level chosen. */
export const kycComplete = (record: KycRecord | null | undefined) =>
  Boolean(record && kycDoneCount(record) === KYC_KEYS.length && record.riskLevel)

/** A PEP or sanctions hit, or high risk: a manager should review before the deal goes ahead. */
export const kycNeedsReview = (record: KycRecord | null | undefined) =>
  Boolean(record && (record.pepMatch || record.sanctionsMatch || record.riskLevel === 'high'))

const DATE = /^\d{4}-\d{2}-\d{2}$/
const realDate = (value: string) => {
  if (!DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/**
 * Checks and tidies the ID details typed in or read from a scan (server and
 * screens): upper-case number, Emirates ID as 784-YYYY-NNNNNNN-C, real dates.
 */
export function validateIdDetails(
  input: { idType: string | null; idNumber: string; idExpiry: string; dateOfBirth: string; idNationality: string },
  types: readonly string[],
  now = new Date(),
): { ok: true; data: KycIdDetails } | { ok: false; error: string } {
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const idType = input.idType ? text(input.idType, 20) : null
  if (idType !== null && !types.includes(idType)) return { ok: false, error: 'Choose Emirates ID, passport or other ID card.' }
  let idNumber = text(input.idNumber, 40).toUpperCase().replace(/\s+/g, '')
  if (idNumber && !/^[A-Z0-9-]{4,30}$/.test(idNumber)) return { ok: false, error: 'The ID number can only have letters, digits and dashes.' }
  if (idType === 'emirates-id' && idNumber) {
    const digits = idNumber.replace(/-/g, '')
    if (!/^784\d{12}$/.test(digits)) return { ok: false, error: 'An Emirates ID number has 15 digits and starts with 784.' }
    idNumber = formatEmiratesId(digits)
  }
  const idExpiry = text(input.idExpiry, 10)
  if (idExpiry && !realDate(idExpiry)) return { ok: false, error: 'Choose a valid ID expiry date.' }
  const dateOfBirth = text(input.dateOfBirth, 10)
  if (dateOfBirth && (!realDate(dateOfBirth) || dateOfBirth > now.toISOString().slice(0, 10))) {
    return { ok: false, error: 'Choose a valid date of birth.' }
  }
  const idNationality = text(input.idNationality, 3).toUpperCase()
  if (idNationality && !/^[A-Z]{3}$/.test(idNationality)) return { ok: false, error: 'Nationality is a 3-letter code, e.g. IND.' }
  return { ok: true, data: { idType: idType as IdType | null, idNumber, idExpiry, dateOfBirth, idNationality } }
}

/** "expired" / "soon" (within 30 days) / null, for the ID on a KYC record. */
export function idExpiryStatus(record: Pick<KycRecord, 'idExpiry'> | null | undefined, now = new Date()) {
  const days = daysToExpiry(record?.idExpiry, now)
  if (days === null) return null
  if (days < 0) return { state: 'expired' as const, days }
  if (days <= 30) return { state: 'soon' as const, days }
  return null
}
