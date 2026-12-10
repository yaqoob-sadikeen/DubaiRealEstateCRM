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
  text,
  varchar,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core'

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
    index('leads_stage_idx').on(t.stage),
    index('leads_follow_up_idx').on(t.nextFollowUp),
    index('leads_agent_idx').on(t.assignedAgentId),
    index('leads_team_idx').on(t.teamId),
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
    authorId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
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

export const privateNotes = mysqlTable(
  'private_notes',
  {
    id: id(),
    title: varchar({ length: 160 }).notNull().default('Private lead note'),
    body: text().notNull(),
    leadId: ref()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    ownerId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('private_notes_lead_idx').on(t.leadId), index('private_notes_owner_idx').on(t.ownerId)],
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
    deal: varchar({ length: 200 }).notNull(),
    amount: decimal({ precision: 15, scale: 2, mode: 'number' }).notNull(),
    currency: mysqlEnum(PAYMENT_CURRENCIES).notNull().default('AED'),
    status: mysqlEnum(PAYMENT_STATUSES).notNull().default('pending'),
    dueAt: datetime({ mode: 'date', fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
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
