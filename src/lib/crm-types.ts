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
