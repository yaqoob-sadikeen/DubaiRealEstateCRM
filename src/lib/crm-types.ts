// Data shapes shared by the server (src/lib/crm-data.ts, actions) and the UI.

export type ActivityKind = 'note' | 'call' | 'whatsapp' | 'email' | 'meeting' | 'viewing'

export type LeadActivity = {
  id: string
  type: ActivityKind
  notes: string
  occurredAt: string
  author: string
}

export type PrivateNote = { id: string; body: string; createdAt: string }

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
  notes: PrivateNote[]
  documents: LeadDocument[]
  properties: LeadProperty[]
  /** Whether this person may open documents (admins and managers). */
  canViewDocuments: boolean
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
  createdById: string | null
  createdBy: string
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
