// Data shapes shared by the server (src/lib/crm-data.ts, actions) and the UI.

export type ActivityKind = 'note' | 'call' | 'whatsapp' | 'email' | 'meeting' | 'viewing'

export type LeadActivity = {
  id: string
  type: ActivityKind
  notes: string
  occurredAt: string
  author: string
}

export type LeadDocument = {
  id: string
  title: string
  documentType: string
  fileSize: number
  createdAt: string
  uploadedBy: string
  /** Download link; only present for people allowed to open documents. */
  url?: string
}

export type LeadProperty = { id: string; name: string; detail: string; price: string }

/** Everything shown on one lead's detail screen beyond the lead itself. */
export type LeadDetailData = {
  activities: LeadActivity[]
  documents: LeadDocument[]
  properties: LeadProperty[]
  /** Whether this person may open documents (admins and managers). */
  canViewDocuments: boolean
  /** Know-your-customer checks for this client. */
  kyc: KycRecord
  /** Automatic follow-up steps already done for this lead ("day-7"), and "stopped". */
  followUps?: string[]
}

/** A note in which a colleague mentioned the signed-in person (for the bell). */
export type MentionItem = {
  id: string
  leadId: string
  leadName: string
  by: string
  /** The start of the note. */
  excerpt: string
  atISO: string
}

export const ACTIVITY_LABELS: Record<ActivityKind, string> = {
  note: 'Note',
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  meeting: 'Meeting',
  viewing: 'Viewing',
}

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  passport: 'Passport',
  'emirates-id': 'Emirates ID',
  visa: 'Visa',
  'proof-of-funds': 'Proof of funds',
  'reservation-form': 'Reservation form',
  spa: 'SPA',
  'project-file': 'Project file',
  other: 'Other',
}

/** Activities per Dubai day, for reports. */
export type DailyCount = { date: string; count: number }

// --- Phase 2: inventory, viewings, templates, integrations ------------------

export type PropertyType = 'apartment' | 'villa' | 'townhouse' | 'penthouse' | 'office' | 'retail' | 'plot'
export type PropertyStatus = 'available' | 'reserved' | 'sold' | 'off-market'
export type PropertyMarket = 'off-plan' | 'ready' | 'resale'

export type PropertyItem = {
  id: string
  title: string
  developer: string
  project: string
  area: string
  propertyType: PropertyType
  /** 0 = studio. */
  bedrooms: number
  bathrooms: number | null
  sizeSqft: number | null
  priceAED: number
  market: PropertyMarket
  status: PropertyStatus
  handover: string
  paymentPlan: string
  permitNumber: string
  description: string
  /** Sent to Property Finder through the portal feed (while available, with a permit). */
  publishPropertyFinder: boolean
  /** Sent to Bayut & dubizzle through the portal feed. */
  publishBayut: boolean
  createdById: string | null
  createdBy: string
  photos: PropertyPhoto[]
}

export type ViewingStatus = 'scheduled' | 'completed' | 'cancelled' | 'no-show'

export type ViewingItem = {
  id: string
  leadId: string
  leadName: string
  propertyId: string | null
  propertyTitle: string
  location: string
  scheduledAt: string
  agentId: string
  agentName: string
  status: ViewingStatus
  outcome: string
}

export type TemplateItem = { id: string; name: string; body: string }

export type IntegrationKeyItem = {
  id: string
  name: string
  source: string
  teamId: string
  teamName: string
  keyPrefix: string
  active: boolean
  lastUsedAt: string | null
  createdAt: string
}

export type AssignmentMode = 'off' | 'round-robin' | 'least-busy'
export type TeamItem = { id: string; name: string; assignmentMode: AssignmentMode }

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  apartment: 'Apartment',
  villa: 'Villa',
  townhouse: 'Townhouse',
  penthouse: 'Penthouse',
  office: 'Office',
  retail: 'Retail',
  plot: 'Plot',
}
export const PROPERTY_STATUS_LABELS: Record<PropertyStatus, string> = {
  available: 'Available',
  reserved: 'Reserved',
  sold: 'Sold',
  'off-market': 'Off market',
}
export const PROPERTY_MARKET_LABELS: Record<PropertyMarket, string> = {
  'off-plan': 'Off-plan',
  ready: 'Ready',
  resale: 'Resale',
}
export const VIEWING_STATUS_LABELS: Record<ViewingStatus, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
  'no-show': 'No-show',
}

// --- Phase 3: deals, commissions, compliance, photos -------------------------

export type DealType = 'off-plan' | 'secondary' | 'rental'
export type DealStage = 'reserved' | 'contract' | 'transfer' | 'completed' | 'cancelled'
export type PaymentMethod = 'bank-transfer' | 'mortgage' | 'cheque' | 'cash' | 'virtual-assets' | 'mixed'

/** A client payment in a deal's schedule (booking deposit, instalment, ...). */
export type DealPayment = {
  id: string
  label: string
  amountAED: number
  dueAt: string | null
  status: 'pending' | 'received'
  receivedAt: string | null
  reference: string
}

/** Commission paid to the agent on a deal. */
export type DealPayout = {
  id: string
  amountAED: number
  paidAt: string
  reference: string
  /** Who recorded it. */
  recordedBy: string
}

export type DealItem = {
  id: string
  leadId: string
  leadName: string
  propertyId: string | null
  propertyTitle: string
  title: string
  dealType: DealType
  stage: DealStage
  /** Sale price, or annual rent for rentals. */
  priceAED: number
  commissionPct: number
  commissionAED: number
  agentSharePct: number
  commissionReceivedAED: number
  paymentMethod: PaymentMethod | null
  cashAmountAED: number | null
  amlReportRef: string
  agentId: string
  agentName: string
  teamId: string
  expectedCloseAt: string | null
  closedAt: string | null
  cancelReason: string
  notes: string
  createdAt: string
  payments: DealPayment[]
  /** Commission paid to the agent so far. */
  payouts: DealPayout[]
  /** Whether the client's KYC checklist is complete. */
  kycComplete: boolean
}

export type KycCheckKey = 'id-document' | 'proof-of-address' | 'source-of-funds' | 'pep-screening' | 'sanctions-screening'
export type RiskLevel = 'low' | 'medium' | 'high'
export type IdType = 'emirates-id' | 'passport' | 'id-card'
export const ID_TYPE_LABELS: Record<IdType, string> = {
  'emirates-id': 'Emirates ID',
  passport: 'Passport',
  'id-card': 'Other ID card',
}

/** The client's ID document, as recorded for KYC. Dates are YYYY-MM-DD. */
export type KycIdDetails = {
  idType: IdType | null
  idNumber: string
  idExpiry: string
  dateOfBirth: string
  /** ISO 3166 alpha-3, e.g. "IND". */
  idNationality: string
}

export type KycRecord = {
  checks: Partial<Record<KycCheckKey, { at: string; by: string }>>
  riskLevel: RiskLevel | null
  sourceOfFunds: string
  pepMatch: boolean
  sanctionsMatch: boolean
  updatedAt: string | null
  updatedBy: string
} & KycIdDetails

export type PropertyPhoto = { id: string; url: string }

export const DEAL_TYPE_LABELS: Record<DealType, string> = {
  'off-plan': 'Off-plan sale',
  secondary: 'Secondary sale',
  rental: 'Rental',
}
export const DEAL_STAGE_LABELS: Record<DealStage, string> = {
  reserved: 'Reserved',
  contract: 'Contract signed',
  transfer: 'Transfer / handover',
  completed: 'Completed',
  cancelled: 'Cancelled',
}
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  'bank-transfer': 'Bank transfer',
  mortgage: 'Mortgage',
  cheque: 'Cheque',
  cash: 'Cash',
  'virtual-assets': 'Virtual assets (crypto)',
  mixed: 'Mixed (part cash)',
}
export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = { low: 'Low', medium: 'Medium', high: 'High' }

/** An archived lead, as the Archived leads list shows it (managers and the admin). */
export type ArchivedLead = {
  id: string
  name: string
  phone: string
  source: string
  stage: string
  agent: string
  archivedAtISO: string
  /** Who archived it (from the audit log), when known. */
  archivedBy: string | null
  /** The lead it was merged into, for duplicates archived by a merge. Those cannot be restored. */
  mergedInto: string | null
}
