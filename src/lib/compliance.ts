// Know-your-customer (KYC) checklist shared by the server and the screens.
// The CRM keeps the record of who checked what and when; the brokerage's
// compliance officer decides the policy.

import type { KycCheckKey, KycRecord } from '@/lib/crm-types'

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
