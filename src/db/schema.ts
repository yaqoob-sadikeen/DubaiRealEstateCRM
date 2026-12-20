// MySQL schema for the Svish Realty CRM (Drizzle ORM).
//
// Column names are written in camelCase here and stored as snake_case in MySQL
// (see `casing` in src/db/index.ts and drizzle.config.ts). IDs are UUID strings.
//
// Change a table here, then run `npm run db:generate` to create a migration and
// `npm run db:migrate` to apply it.

import { sql } from 'drizzle-orm'
import {
  boolean,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core'
import type { NotificationPrefs, QuietHours } from '../lib/notifications'

// ---------------------------------------------------------------------------
// Allowed values (shared by the schema and the server-side validation)
// ---------------------------------------------------------------------------

export const ROLES = ['admin', 'manager', 'agent'] as const
export const LANGUAGES = ['English', 'Arabic', 'Hindi', 'Sinhala', 'Tamil', 'Gujarati', 'Russian'] as const
export const LEAD_STAGES = ['new', 'contacted', 'qualified', 'viewing', 'negotiation', 'won', 'lost'] as const
export const LEAD_SOURCES = [
  'Bayut',
  'Property Finder',
  'Meta Ads',
  'Social Media',
  'Events',
  'Referral',
  'Roadshow',
] as const
export const LEAD_CURRENCIES = ['AED', 'INR', 'LKR', 'USD', 'GBP', 'EUR'] as const
export const PURPOSES = ['end-use', 'investment', 'both'] as const
export const FINANCING = ['cash', 'mortgage', 'unknown'] as const
export const ACTIVITY_TYPES = ['note', 'call', 'whatsapp', 'email', 'meeting', 'viewing'] as const
export const TASK_STATUSES = ['open', 'completed'] as const
export const DOCUMENT_TYPES = [
  'passport',
  'emirates-id',
  'visa',
  'proof-of-funds',
  'reservation-form',
  'spa',
  'project-file',
  'other',
] as const
export const ANNOUNCEMENT_AUDIENCES = ['company', 'team'] as const
export const PAYMENT_CURRENCIES = ['AED', 'USD', 'INR', 'LKR'] as const
export const PAYMENT_STATUSES = ['pending', 'received'] as const
export const PROJECT_STATUSES = ['active', 'sold-out', 'archived'] as const
export const ASSIGNMENT_MODES = ['off', 'round-robin', 'least-busy'] as const
export const PROPERTY_TYPES = ['apartment', 'villa', 'townhouse', 'penthouse', 'office', 'retail', 'plot'] as const
export const PROPERTY_STATUSES = ['available', 'reserved', 'sold', 'off-market'] as const
export const PROPERTY_MARKETS = ['off-plan', 'ready', 'resale'] as const
export const VIEWING_STATUSES = ['scheduled', 'completed', 'cancelled', 'no-show'] as const
export const DEAL_TYPES = ['off-plan', 'secondary', 'rental'] as const
/** Reserved (EOI / booking) → contract (SPA / MOU / tenancy) → transfer or handover → completed. */
export const DEAL_STAGES = ['reserved', 'contract', 'transfer', 'completed', 'cancelled'] as const
export const PAYMENT_METHODS = ['bank-transfer', 'mortgage', 'cheque', 'cash', 'virtual-assets', 'mixed'] as const
export const RISK_LEVELS = ['low', 'medium', 'high'] as const
export const ID_TYPES = ['emirates-id', 'passport', 'id-card'] as const
/** Listing portals that read the CRM's feed. */
export const PORTALS = ['property-finder', 'bayut'] as const
export const WHATSAPP_DIRECTIONS = ['in', 'out'] as const
/** Outgoing: sent → delivered → read (or failed). Incoming: received. */
export const WHATSAPP_STATUSES = ['sent', 'delivered', 'read', 'failed', 'received'] as const

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const id = () => varchar({ length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID())
const ref = () => varchar({ length: 36 })
const createdAt = () =>
  datetime({ mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`)
const updatedAt = () =>
  datetime({ mode: 'date', fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdate(() => new Date())

// ---------------------------------------------------------------------------
// Staff and teams
// ---------------------------------------------------------------------------

export const teams = mysqlTable('teams', {
  id: id(),
  name: varchar({ length: 120 }).notNull(),
  /** How new portal/inbound leads are given to agents. */
  assignmentMode: mysqlEnum(ASSIGNMENT_MODES).notNull().default('off'),
  /** Round-robin position: the agent who received the last lead. */
  lastAssignedUserId: varchar({ length: 36 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const users = mysqlTable(
  'users',
  {
    id: id(),
    /** Firebase Authentication user id. Set the first time the person signs in. */
    firebaseUid: varchar({ length: 128 }).unique(),
    email: varchar({ length: 254 }).notNull().unique(),
    name: varchar({ length: 120 }).notNull(),
    role: mysqlEnum(ROLES).notNull().default('agent'),
    teamId: ref().references((): AnyMySqlColumn => teams.id, { onDelete: 'set null' }),
    /** Inactive accounts (including new sign-ups awaiting approval) cannot sign in. */
    active: boolean().notNull().default(false),
    languages: json().$type<string[]>().notNull().default([]),
    /** Which push notifications the person wants; empty means all of them. */
    notificationPrefs: json().$type<Partial<NotificationPrefs>>(),
    /** No notifications in these hours or on these days, except new leads and security alerts. */
    quietHours: json().$type<QuietHours>(),
    /**
     * Profile picture: the file lives in private storage at `avatars/<avatarId>`
     * and is served by /api/avatars/<avatarId>. A new upload gets a new id, so
     * browsers may cache each picture for good.
     */
    avatarId: varchar({ length: 36 }),
    avatarType: varchar({ length: 20 }),
    /**
     * Two-step sign-in (admins): the authenticator-app secret, encrypted with
     * MFA_SECRET_KEY (src/lib/mfa.ts). Set but not yet confirmed while
     * `mfaEnabledAt` is empty.
     */
    mfaSecret: varchar({ length: 200 }),
    mfaEnabledAt: datetime({ mode: 'date', fsp: 3 }),
    /** SHA-256 hashes of the unused one-time recovery codes. */
    mfaRecoveryCodes: json().$type<string[]>(),
    /** The last 30-second step a code was accepted for, so a code works only once. */
    mfaLastStep: int(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('users_name_idx').on(t.name), index('users_team_idx').on(t.teamId)],
)

// ---------------------------------------------------------------------------
// CRM
// ---------------------------------------------------------------------------

export const leads = mysqlTable(
  'leads',
  {
    id: id(),
    name: varchar({ length: 120 }).notNull(),
    phone: varchar({ length: 40 }).notNull(),
    /** Last 9 digits of the phone, for duplicate detection ("050 123 4567" = "+971 50 123 4567"). */
    phoneKey: varchar({ length: 20 }),
    /** Only when different from `phone`. */
    whatsapp: varchar({ length: 40 }),
    email: varchar({ length: 254 }),
    nationality: varchar({ length: 80 }),
    residence: varchar({ length: 80 }),
    language: varchar({ length: 50 }),
    source: mysqlEnum(LEAD_SOURCES).notNull(),
    sourceDetail: varchar({ length: 200 }),
    stage: mysqlEnum(LEAD_STAGES).notNull().default('new'),
    /** Minimum budget (optional); `budget` is the maximum. */
    budgetMin: decimal({ precision: 15, scale: 2, mode: 'number' }),
    budget: decimal({ precision: 15, scale: 2, mode: 'number' }),
    currency: mysqlEnum(LEAD_CURRENCIES).notNull().default('AED'),
    purpose: mysqlEnum(PURPOSES),
    /** Preferred areas, comma-separated. */
    area: varchar({ length: 255 }),
    bedrooms: varchar({ length: 40 }),
    financing: mysqlEnum(FINANCING),
    goldenVisa: boolean().notNull().default(false),
    nextFollowUp: datetime({ mode: 'date', fsp: 3 }),
    /** Unanswered calls in a row since the client last took part (for going-cold reminders). */
    missedCalls: smallint().notNull().default(0),
    /** Why the lead was lost (set when the stage is Lost). */
    lostReason: varchar({ length: 200 }),
    /** Archived leads are hidden from every list but kept for records. */
    archivedAt: datetime({ mode: 'date', fsp: 3 }),
    assignedAgentId: ref().references(() => users.id, { onDelete: 'set null' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('leads_name_idx').on(t.name),
    index('leads_phone_idx').on(t.phone),
    index('leads_phone_key_idx').on(t.phoneKey),
    index('leads_email_idx').on(t.email),
    index('leads_stage_idx').on(t.stage),
    index('leads_follow_up_idx').on(t.nextFollowUp),
    index('leads_agent_idx').on(t.assignedAgentId),
    index('leads_team_idx').on(t.teamId),
    // The screens load open leads and recently closed ones (src/lib/lead-window.ts).
    index('leads_stage_updated_idx').on(t.stage, t.updatedAt),
  ],
)

/** Properties or projects a lead is interested in. */
export const leadProperties = mysqlTable(
  'lead_properties',
  {
    id: id(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    /** Set when the property comes from the inventory. */
    propertyId: ref().references((): AnyMySqlColumn => properties.id, { onDelete: 'set null' }),
    name: varchar({ length: 160 }).notNull(),
    detail: varchar({ length: 200 }),
    price: varchar({ length: 80 }),
    createdById: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('lead_properties_lead_idx').on(t.leadId)],
)

export const activities = mysqlTable(
  'activities',
  {
    id: id(),
    summary: varchar({ length: 200 }).notNull(),
    type: mysqlEnum(ACTIVITY_TYPES).notNull(),
    notes: text(),
    occurredAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    /** Empty for automatic entries (e.g. an enquiry from a portal). */
    authorId: ref().references(() => users.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('activities_lead_idx').on(t.leadId),
    index('activities_team_idx').on(t.teamId),
    index('activities_occurred_idx').on(t.occurredAt),
  ],
)

export const crmTasks = mysqlTable(
  'crm_tasks',
  {
    id: id(),
    title: varchar({ length: 160 }).notNull(),
    leadId: ref().references(() => leads.id, { onDelete: 'set null' }),
    assigneeId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    dueAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    status: mysqlEnum(TASK_STATUSES).notNull().default('open'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('crm_tasks_team_idx').on(t.teamId),
    index('crm_tasks_assignee_idx').on(t.assigneeId),
    index('crm_tasks_due_idx').on(t.dueAt),
  ],
)

export const bookingPayments = mysqlTable(
  'booking_payments',
  {
    id: id(),
    reference: varchar({ length: 80 }).notNull(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    /** What the payment is for, e.g. "Booking deposit 10%". */
    deal: varchar({ length: 200 }).notNull(),
    /** The deal this payment belongs to (Phase 3 payment schedules). */
    dealId: ref().references((): AnyMySqlColumn => deals.id, { onDelete: 'cascade' }),
    amount: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    currency: mysqlEnum(PAYMENT_CURRENCIES).notNull().default('AED'),
    status: mysqlEnum(PAYMENT_STATUSES).notNull().default('pending'),
    dueAt: datetime({ mode: 'date', fsp: 3 }),
    receivedAt: datetime({ mode: 'date', fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('booking_payments_deal_idx').on(t.dealId),
    index('booking_payments_reference_idx').on(t.reference),
    index('booking_payments_lead_idx').on(t.leadId),
    index('booking_payments_team_idx').on(t.teamId),
  ],
)

export const announcements = mysqlTable('announcements', {
  id: id(),
  title: varchar({ length: 160 }).notNull(),
  message: text().notNull(),
  audience: mysqlEnum(ANNOUNCEMENT_AUDIENCES).notNull().default('company'),
  teamId: ref().references(() => teams.id, { onDelete: 'cascade' }),
  authorId: ref()
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

// ---------------------------------------------------------------------------
// Developer portfolio
// ---------------------------------------------------------------------------

export const developers = mysqlTable('developers', {
  id: id(),
  name: varchar({ length: 160 }).notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const projects = mysqlTable(
  'projects',
  {
    id: id(),
    name: varchar({ length: 160 }).notNull(),
    developerId: ref()
      .notNull()
      .references(() => developers.id, { onDelete: 'restrict' }),
    area: varchar({ length: 120 }),
    status: mysqlEnum(PROJECT_STATUSES).notNull().default('active'),
    summary: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('projects_name_idx').on(t.name), index('projects_developer_idx').on(t.developerId)],
)

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** Client documents (passports, SPAs, ...). The file bytes live in private storage. */
export const protectedDocuments = mysqlTable(
  'protected_documents',
  {
    id: id(),
    title: varchar({ length: 160 }).notNull(),
    documentType: mysqlEnum(DOCUMENT_TYPES).notNull(),
    leadId: ref().references(() => leads.id, { onDelete: 'set null' }),
    projectId: ref().references(() => projects.id, { onDelete: 'set null' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    uploadedById: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fileName: varchar({ length: 255 }).notNull(),
    mimeType: varchar({ length: 120 }).notNull(),
    fileSize: int().notNull(),
    /** Where the bytes are stored (see src/lib/storage.ts). Never sent to the browser. */
    storageKey: varchar({ length: 255 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('protected_documents_lead_idx').on(t.leadId), index('protected_documents_team_idx').on(t.teamId)],
)

// ---------------------------------------------------------------------------
// Property inventory, viewings, WhatsApp templates, integrations (Phase 2)
// ---------------------------------------------------------------------------

/** Listings and off-plan units the brokerage can offer. Visible to all staff. */
export const properties = mysqlTable(
  'properties',
  {
    id: id(),
    title: varchar({ length: 160 }).notNull(),
    developer: varchar({ length: 120 }),
    project: varchar({ length: 160 }),
    /** Community, e.g. Dubai Marina. */
    area: varchar({ length: 120 }).notNull(),
    propertyType: mysqlEnum(PROPERTY_TYPES).notNull().default('apartment'),
    /** 0 = studio. */
    bedrooms: int().notNull().default(1),
    bathrooms: int(),
    sizeSqft: int(),
    priceAED: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    market: mysqlEnum(PROPERTY_MARKETS).notNull().default('ready'),
    status: mysqlEnum(PROPERTY_STATUSES).notNull().default('available'),
    /** e.g. "Q4 2027" for off-plan. */
    handover: varchar({ length: 40 }),
    paymentPlan: varchar({ length: 120 }),
    /** DLD / Trakheesi advertising permit number. */
    permitNumber: varchar({ length: 40 }),
    description: text(),
    /** Listed on Property Finder through the portal feed (while available, with a permit). */
    publishPropertyFinder: boolean().notNull().default(false),
    /** Listed on Bayut (and dubizzle) through the portal feed. */
    publishBayut: boolean().notNull().default(false),
    createdById: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('properties_area_idx').on(t.area),
    index('properties_status_idx').on(t.status),
    index('properties_price_idx').on(t.priceAED),
  ],
)

/** Property viewings with a lead. */
export const viewings = mysqlTable(
  'viewings',
  {
    id: id(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    propertyId: ref().references(() => properties.id, { onDelete: 'set null' }),
    /** Free-text place when not an inventory property. */
    location: varchar({ length: 200 }),
    scheduledAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    agentId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    status: mysqlEnum(VIEWING_STATUSES).notNull().default('scheduled'),
    /** Client feedback after the viewing. */
    outcome: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('viewings_lead_idx').on(t.leadId),
    index('viewings_team_idx').on(t.teamId),
    index('viewings_agent_idx').on(t.agentId),
    index('viewings_scheduled_idx').on(t.scheduledAt),
  ],
)

/** WhatsApp message templates (admins edit; everyone uses). */
export const messageTemplates = mysqlTable('message_templates', {
  id: id(),
  name: varchar({ length: 80 }).notNull(),
  /** Text with placeholders like {client}, {agent}, {property}, {date}. */
  body: text().notNull(),
  sortOrder: int().notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Keys that let a portal or Zapier send leads to /api/leads/inbound. */
export const integrationKeys = mysqlTable('integration_keys', {
  id: id(),
  name: varchar({ length: 80 }).notNull(),
  /** Lead source recorded on leads that arrive with this key. */
  source: mysqlEnum(LEAD_SOURCES).notNull(),
  teamId: ref()
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  /** SHA-256 of the key; the key itself is shown only once. */
  keyHash: varchar({ length: 64 }).notNull().unique(),
  /** First characters, to recognise the key in the list. */
  keyPrefix: varchar({ length: 12 }).notNull(),
  active: boolean().notNull().default(true),
  lastUsedAt: datetime({ mode: 'date', fsp: 3 }),
  createdById: ref().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
})

/**
 * Monthly targets per person (managers and agents), set by their manager or the
 * admin. `month` is the Dubai month, YYYY-MM. Zero means no target for that measure.
 */
export const salesTargets = mysqlTable(
  'sales_targets',
  {
    id: id(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    month: varchar({ length: 7 }).notNull(),
    deals: smallint().notNull().default(0),
    viewings: smallint().notNull().default(0),
    commission: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull().default(0),
    setById: ref().references(() => users.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('sales_targets_user_month_idx').on(t.userId, t.month)],
)

/**
 * Workspace-wide settings the admin changes in Settings, one row per setting
 * (e.g. `stage_rules`: which automatic stage changes are on).
 */
export const workspaceSettings = mysqlTable('workspace_settings', {
  key: varchar({ length: 60 }).primaryKey(),
  value: json().notNull(),
  updatedById: ref().references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
})

/**
 * Secret links that Property Finder and Bayut read to copy the listings. Only a
 * SHA-256 of the link's token is stored; one active link per portal.
 */
export const portalFeeds = mysqlTable('portal_feeds', {
  id: id(),
  portal: mysqlEnum(PORTALS).notNull(),
  tokenHash: varchar({ length: 64 }).notNull().unique(),
  /** First characters, to recognise the link in Settings. */
  tokenPrefix: varchar({ length: 12 }).notNull(),
  active: boolean().notNull().default(true),
  /** When the portal last read the feed. */
  lastReadAt: datetime({ mode: 'date', fsp: 3 }),
  createdById: ref().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
})

/**
 * WhatsApp messages sent from the CRM and replies received through the
 * WhatsApp Business Platform (Cloud API). Each one is also on the lead's timeline.
 */
export const whatsappMessages = mysqlTable(
  'whatsapp_messages',
  {
    id: id(),
    /** Empty when a message comes from a number that matches no lead. */
    leadId: ref().references(() => leads.id, { onDelete: 'cascade' }),
    teamId: ref().references(() => teams.id, { onDelete: 'set null' }),
    direction: mysqlEnum(WHATSAPP_DIRECTIONS).notNull(),
    /** The client's number, digits only with country code (e.g. 971501234567). */
    phone: varchar({ length: 20 }).notNull(),
    body: text().notNull(),
    /** WhatsApp's id for the message; replies and status updates refer to it. */
    waMessageId: varchar({ length: 128 }).unique(),
    status: mysqlEnum(WHATSAPP_STATUSES).notNull(),
    /** Why sending failed (WhatsApp's error title). */
    error: varchar({ length: 200 }),
    authorId: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('whatsapp_messages_lead_idx').on(t.leadId, t.createdAt),
    index('whatsapp_messages_phone_idx').on(t.phone),
  ],
)

// ---------------------------------------------------------------------------
// Deals, commissions, compliance and property photos (Phase 3)
// ---------------------------------------------------------------------------

/** A sale or rental in progress or closed, with the brokerage's commission. */
export const deals = mysqlTable(
  'deals',
  {
    id: id(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'restrict' }),
    propertyId: ref().references(() => properties.id, { onDelete: 'set null' }),
    /** e.g. "Marina Vista T2 · Unit 1204". */
    title: varchar({ length: 200 }).notNull(),
    dealType: mysqlEnum(DEAL_TYPES).notNull().default('secondary'),
    stage: mysqlEnum(DEAL_STAGES).notNull().default('reserved'),
    /** Sale price, or annual rent for rentals. */
    priceAED: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    commissionPct: decimal({ precision: 5, scale: 2, mode: 'number' }).notNull(),
    /** Company commission = price × commissionPct (kept in step on every save). */
    commissionAED: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    /** The agent's share of the commission, in percent. */
    agentSharePct: decimal({ precision: 5, scale: 2, mode: 'number' }).notNull().default(50),
    commissionReceivedAED: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull().default(0),
    paymentMethod: mysqlEnum(PAYMENT_METHODS),
    /** Cash part of the price, for anti-money-laundering reporting. */
    cashAmountAED: decimal({ precision: 15, scale: 2, mode: 'number' }),
    /** goAML report reference once a Real Estate Activity Report has been filed. */
    amlReportRef: varchar({ length: 60 }),
    agentId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    expectedCloseAt: datetime({ mode: 'date', fsp: 3 }),
    closedAt: datetime({ mode: 'date', fsp: 3 }),
    cancelReason: varchar({ length: 200 }),
    notes: text(),
    createdById: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('deals_lead_idx').on(t.leadId),
    index('deals_team_idx').on(t.teamId),
    index('deals_agent_idx').on(t.agentId),
    index('deals_stage_idx').on(t.stage),
  ],
)

/**
 * Commission paid to the agent on a deal (one row per payment; a share can be
 * paid in parts as the company receives its commission). Kept with the deal:
 * a deal with payouts cannot be deleted, only cancelled.
 */
export const commissionPayouts = mysqlTable(
  'commission_payouts',
  {
    id: id(),
    dealId: ref()
      .notNull()
      .references(() => deals.id, { onDelete: 'restrict' }),
    agentId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'restrict' }),
    amountAED: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    paidAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    /** e.g. bank transfer reference. */
    reference: varchar({ length: 80 }),
    createdById: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('commission_payouts_deal_idx').on(t.dealId),
    index('commission_payouts_agent_idx').on(t.agentId),
    index('commission_payouts_paid_idx').on(t.paidAt),
  ],
)

/**
 * A person's private calendar link (viewings they run), for Google, Apple or
 * Outlook Calendar to subscribe to. Only a SHA-256 hash of the secret is kept.
 */
export const calendarFeeds = mysqlTable('calendar_feeds', {
  id: id(),
  userId: ref()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: varchar({ length: 64 }).notNull().unique(),
  /** When a calendar app last read it. */
  lastReadAt: datetime({ mode: 'date', fsp: 3 }),
  createdAt: createdAt(),
})

/** Know-your-customer checks for a lead (one record per lead). */
export const kycRecords = mysqlTable('kyc_records', {
  id: id(),
  leadId: ref()
    .notNull()
    .unique()
    .references(() => leads.id, { onDelete: 'cascade' }),
  /** Ticked checklist items: { "id-document": { at, by }, ... } (see src/lib/compliance.ts). */
  checks: json().$type<Record<string, { at: string; by: string }>>().notNull(),
  riskLevel: mysqlEnum(RISK_LEVELS),
  /** e.g. "Salary and savings, bank statements seen". */
  sourceOfFunds: varchar({ length: 300 }),
  /** Politically exposed person, or a sanctions-list hit: needs a manager's review. */
  pepMatch: boolean().notNull().default(false),
  sanctionsMatch: boolean().notNull().default(false),
  /** The ID document seen (typed in, or read from its machine-readable lines on the phone). */
  idType: mysqlEnum(ID_TYPES),
  /** Emirates ID number (784-…) or passport number. */
  idNumber: varchar({ length: 30 }),
  /** Calendar dates as YYYY-MM-DD: no time zone, so they never shift a day. */
  idExpiry: varchar({ length: 10 }),
  dateOfBirth: varchar({ length: 10 }),
  /** ISO 3166 alpha-3 code from the ID, e.g. "IND". */
  idNationality: varchar({ length: 3 }),
  updatedById: ref().references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Photos of inventory properties (files live in private storage). */
export const propertyPhotos = mysqlTable(
  'property_photos',
  {
    id: id(),
    propertyId: ref()
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    storageKey: varchar({ length: 255 }).notNull(),
    mimeType: varchar({ length: 100 }).notNull(),
    fileSize: int().notNull(),
    sortOrder: int().notNull().default(0),
    uploadedById: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('property_photos_property_idx').on(t.propertyId)],
)

// ---------------------------------------------------------------------------
// Signed-in devices
// ---------------------------------------------------------------------------

/**
 * One row per sign-in (browser or phone). The session cookie is only accepted
 * while its row exists, so a device can be signed out from another one
 * (Settings → Security) or by an admin. Only a SHA-256 hash of the cookie is kept.
 */
export const userSessions = mysqlTable(
  'user_sessions',
  {
    id: id(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionHash: varchar({ length: 64 }).notNull().unique(),
    /** e.g. "Chrome on Windows". */
    device: varchar({ length: 120 }),
    ip: varchar({ length: 45 }),
    lastSeenAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    expiresAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    /** Signed in from a browser this person had not used before (they were alerted). */
    newDevice: boolean().notNull().default(false),
    /** The browser (known_devices), so "This wasn't me" can forget it too. */
    knownDeviceId: ref().references((): AnyMySqlColumn => knownDevices.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('user_sessions_user_idx').on(t.userId), index('user_sessions_expires_idx').on(t.expiresAt)],
)

/**
 * Browsers a person has signed in on before, recognised by a long-lived random
 * cookie (only its SHA-256 is kept). A sign-in from a browser not on this list
 * alerts the person (src/lib/sign-in-alerts.ts).
 */
export const knownDevices = mysqlTable(
  'known_devices',
  {
    id: id(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceHash: varchar({ length: 64 }).notNull(),
    /** e.g. "Chrome on Windows". */
    device: varchar({ length: 120 }),
    lastSeenAt: datetime({ mode: 'date', fsp: 3 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('known_devices_user_device_idx').on(t.userId, t.deviceHash)],
)

// ---------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------

/** Browsers/phones that agreed to receive push notifications for a staff member. */
export const pushSubscriptions = mysqlTable(
  'push_subscriptions',
  {
    id: id(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The push service address (Google, Apple, Mozilla...). */
    endpoint: text().notNull(),
    /** SHA-256 of the endpoint, so one device is stored once. */
    endpointHash: varchar({ length: 64 }).notNull().unique(),
    p256dh: varchar({ length: 255 }).notNull(),
    auth: varchar({ length: 255 }).notNull(),
    /** e.g. "Chrome on Android", shown in Settings. */
    device: varchar({ length: 120 }),
    /**
     * The sign-in that last registered this device, so signing that device out
     * from elsewhere also stops its notifications. Kept (set null) when the
     * session simply runs out: reminders still arrive between sign-ins.
     */
    sessionId: ref().references(() => userSessions.id, { onDelete: 'set null' }),
    lastSentAt: datetime({ mode: 'date', fsp: 3 }),
    createdAt: createdAt(),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
)

/** Each reminder sent once: the key names the item and its time (e.g. task:<id>:<due>). */
export const pushDeliveries = mysqlTable(
  'push_deliveries',
  {
    id: id(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: varchar({ length: 160 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('push_deliveries_user_key_idx').on(t.userId, t.key),
    index('push_deliveries_created_idx').on(t.createdAt),
  ],
)

// ---------------------------------------------------------------------------
// Mentions, automatic follow-ups and system health
// ---------------------------------------------------------------------------

/** A colleague mentioned in a timeline note ("@Leila call him before 5"). */
export const leadMentions = mysqlTable(
  'lead_mentions',
  {
    id: id(),
    activityId: ref()
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    /** Who was mentioned. */
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorId: ref().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('lead_mentions_user_idx').on(t.userId, t.createdAt), index('lead_mentions_lead_idx').on(t.leadId)],
)

/**
 * Steps of the automatic follow-up sequence already done for a lead (each step
 * once), or `stopped` when someone turned the sequence off for that lead.
 */
export const followUpRuns = mysqlTable(
  'follow_up_runs',
  {
    id: id(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    /** The step's id (see src/lib/follow-up-sequence.ts) or "stopped". */
    step: varchar({ length: 40 }).notNull(),
    /** reminder, email, skipped or stopped. */
    outcome: varchar({ length: 20 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('follow_up_runs_lead_step_idx').on(t.leadId, t.step)],
)

/**
 * When each outside service (email, WhatsApp, push, the reminder timer...) last
 * worked or failed, for the admin's System health page. Never client data.
 */
export const serviceStatus = mysqlTable('service_status', {
  service: varchar({ length: 40 }).primaryKey(),
  lastOkAt: datetime({ mode: 'date', fsp: 3 }),
  lastErrorAt: datetime({ mode: 'date', fsp: 3 }),
  /** A short, plain description of the last problem (no client details). */
  lastError: varchar({ length: 200 }),
  updatedAt: updatedAt(),
})

// ---------------------------------------------------------------------------
// Audit log: who did what, when (append-only; never stores note or file contents)
// ---------------------------------------------------------------------------

export const auditLog = mysqlTable(
  'audit_log',
  {
    id: id(),
    actorId: ref().references(() => users.id, { onDelete: 'set null' }),
    /** Name at the time, so the entry stays readable if the account changes. */
    actorName: varchar({ length: 120 }).notNull(),
    /** e.g. lead.update, document.download, auth.sign_in */
    action: varchar({ length: 60 }).notNull(),
    entityType: varchar({ length: 40 }).notNull(),
    entityId: varchar({ length: 36 }),
    summary: varchar({ length: 300 }).notNull(),
    /** Field changes for updates: { field: [before, after] }. */
    changes: json().$type<Record<string, [unknown, unknown]>>(),
    teamId: ref().references(() => teams.id, { onDelete: 'set null' }),
    ip: varchar({ length: 45 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_log_created_idx').on(t.createdAt),
    index('audit_log_entity_idx').on(t.entityType, t.entityId),
    index('audit_log_actor_idx').on(t.actorId),
  ],
)

export type DbUser = typeof users.$inferSelect
export type Role = (typeof ROLES)[number]
