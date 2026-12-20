import 'server-only'

import { and, asc, count, desc, eq, gte, inArray, isNull, lt, max, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/db'
import {
  activities,
  auditLog,
  bookingPayments,
  commissionPayouts,
  crmTasks,
  deals,
  kycRecords,
  leadMentions,
  leadProperties,
  leads,
  messageTemplates,
  properties,
  propertyPhotos,
  protectedDocuments,
  salesTargets,
  teams,
  users,
  viewings,
  type DbUser,
} from '@/db/schema'
import {
  activityScope,
  dealScope,
  documentScope,
  leadScope,
  taskScope,
  userScope,
  viewingScope,
} from '@/lib/access'
import type {
  DailyCount,
  DealItem,
  KycCheckKey,
  KycRecord,
  LeadDetailData,
  MentionItem,
  PropertyItem,
  TeamItem,
  TemplateItem,
  ViewingItem,
} from '@/lib/crm-types'
import { emptyKyc, kycComplete } from '@/lib/compliance'
import { firstContactByLead, lastReplyByLead } from '@/lib/lead-contact-queries'
import { loadSequence, runsByLead } from '@/lib/follow-up-runner'
import { mentionExcerpt } from '@/lib/mentions'
import type { FollowUpSequence } from '@/lib/follow-up-sequence'
import { DEFAULT_TEMPLATES } from '@/lib/templates'
import { closedWindowStart } from '@/lib/lead-window'
import { dubaiDayKey, formatDateTime, formatRelative, isPast } from '@/lib/dubai-time'
import { nationalityFlag } from '@/data/countries'
import { AUTOMATIC_AUTHOR, STAGE_NOTE_SUMMARY, type StageRuleSettings } from '@/lib/stage-rules'
import { loadStageRules } from '@/lib/stage-automation'
import type { StageChange } from '@/lib/stage-time'
import { monthKey, type TargetItem } from '@/lib/targets'
import { taskGroup, type Lead, type Role, type TaskItem, type TeamMember } from '@/data/mockData'

const titleCase = (value: string) =>
  value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('-')

const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')

const OPEN_STAGES = new Set(['new', 'contacted', 'qualified', 'viewing', 'negotiation'])

export type CRMInitialData = {
  leads: Lead[]
  tasks: TaskItem[]
  teamMembers: TeamMember[]
  /** Activities per Dubai day for the last 90 days, for reports. */
  activityDaily: DailyCount[]
  /** Property inventory (shared with all staff). */
  properties: PropertyItem[]
  /** Viewings this person may see. */
  viewings: ViewingItem[]
  /** WhatsApp templates. */
  templates: TemplateItem[]
  /** Teams this person manages (admins: all; managers: their own). */
  teams: TeamItem[]
  /** Deals this person may see, with payment schedules. */
  deals: DealItem[]
  /** Which automatic stage changes are on (Settings → Pipeline & sources). */
  stageRules: StageRuleSettings
  /** Stage changes of the leads this person sees (for the stage-time report). */
  stageHistory: StageChange[]
  /** This month's and last month's targets of the people this person sees. */
  targets: TargetItem[]
  /** Won/lost leads older than the window (src/lib/lead-window.ts), not loaded up front. */
  olderClosedLeads: number
  /** Notes in the last two weeks in which a colleague mentioned this person. */
  mentions: MentionItem[]
  /** The automatic follow-up steps (Settings → Follow-ups). */
  followUpSequence: FollowUpSequence
}

export type AppSession = {
  id: string | number
  name: string
  email: string
  role: Role
  teamId: string | number | null
  /** True for one-click demo role logins: browser-only data, no server session. */
  demo?: boolean
}

export function serializeSession(user: DbUser): AppSession {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: titleCase(user.role) as Role,
    teamId: user.teamId,
  }
}

/** Where a staff member's profile picture is served, or null when they have none. */
export const avatarUrlOf = (member: Pick<DbUser, 'avatarId'>) =>
  member.avatarId ? `/api/avatars/${member.avatarId}` : null

export function toTeamMember(member: DbUser, openLeads = 0): TeamMember {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    role: titleCase(member.role) as Role,
    initials: initialsOf(member.name),
    languages: member.languages ?? [],
    active: member.active,
    openLeads,
    avatarUrl: avatarUrlOf(member),
    teamId: member.teamId,
  }
}

type LeadRow = typeof leads.$inferSelect

/** A database lead as the screens use it. */
export function toLead(
  lead: LeadRow,
  agentName: string | null,
  lastActivity: Date | null,
  firstContact: Date | null = null,
  lastReply: Date | null = null,
): Lead {
  const followUp = lead.nextFollowUp ? lead.nextFollowUp.toISOString() : null
  return {
    id: lead.id,
    name: lead.name,
    nationality: lead.nationality || 'Not specified',
    flag: nationalityFlag(lead.nationality),
    phone: lead.phone,
    whatsapp: lead.whatsapp || '',
    email: lead.email || '',
    source: lead.source,
    stage: titleCase(lead.stage) as Lead['stage'],
    budget: lead.budget ?? 0,
    budgetMin: lead.budgetMin,
    currency: lead.currency as Lead['currency'],
    purpose: titleCase(lead.purpose || 'investment') as Lead['purpose'],
    agent: agentName || '—',
    agentId: lead.assignedAgentId,
    teamId: lead.teamId,
    nextFollowUp: formatDateTime(followUp),
    nextFollowUpISO: followUp,
    lastContacted: formatRelative(lastActivity),
    lastContactedISO: lastActivity ? lastActivity.toISOString() : null,
    createdAtISO: lead.createdAt.toISOString(),
    firstContactISO: firstContact ? firstContact.toISOString() : null,
    residence: lead.residence || 'UAE',
    language: lead.language || 'English',
    area: lead.area || 'Not specified',
    bedrooms: lead.bedrooms || 'Not specified',
    financing: titleCase(lead.financing || 'unknown'),
    goldenVisa: lead.goldenVisa,
    overdue: OPEN_STAGES.has(lead.stage) && isPast(followUp),
    sourceDetail: lead.sourceDetail || '',
    lostReason: lead.lostReason,
    missedCalls: lead.missedCalls ?? 0,
    lastReplyISO: lastReply ? lastReply.toISOString() : null,
  }
}

const agentUser = alias(users, 'agent_user')

/** The latest activity per lead, for "last contacted". */
const lastActivityByLead = db
  .select({ leadId: activities.leadId, last: max(activities.occurredAt).as('last') })
  .from(activities)
  .groupBy(activities.leadId)
  .as('last_activity')

const asDate = (value: unknown) => (value ? new Date(value as string | Date) : null)

/** Open leads, and leads won or lost recently: what the screens keep in the browser. */
export const workingSetLeads = (now = new Date()) =>
  or(notInArray(leads.stage, ['won', 'lost']), gte(leads.updatedAt, closedWindowStart(now)))

/** Won or lost leads last changed before the window (fetched page by page). */
export const olderClosedLeads = (now = new Date()) =>
  and(inArray(leads.stage, ['won', 'lost']), lt(leads.updatedAt, closedWindowStart(now)))

/** How many non-archived leads this person may see match `extra`. */
export async function countScopedLeads(user: DbUser, extra?: SQL) {
  const [row] = await db
    .select({ n: count() })
    .from(leads)
    .where(and(isNull(leads.archivedAt), leadScope(user), extra))
  return Number(row?.n ?? 0)
}

/** Leads this person may see (archived ones excluded), with agent name and last contact. */
export async function scopedLeads(
  user: DbUser,
  extra?: SQL,
  page: { limit?: number; offset?: number; recentlyChangedFirst?: boolean } = {},
) {
  const rows = await db
    .select({
      lead: leads,
      agentName: agentUser.name,
      last: lastActivityByLead.last,
      first: firstContactByLead.first,
      replied: lastReplyByLead.replied,
    })
    .from(leads)
    .leftJoin(agentUser, eq(leads.assignedAgentId, agentUser.id))
    .leftJoin(lastActivityByLead, eq(lastActivityByLead.leadId, leads.id))
    .leftJoin(firstContactByLead, eq(firstContactByLead.leadId, leads.id))
    .leftJoin(lastReplyByLead, eq(lastReplyByLead.leadId, leads.id))
    .where(and(isNull(leads.archivedAt), leadScope(user), extra))
    .orderBy(page.recentlyChangedFirst ? desc(leads.updatedAt) : desc(leads.createdAt))
    .limit(page.limit ?? 5000)
    .offset(page.offset ?? 0)
  return rows.map(({ lead, agentName, last, first, replied }) =>
    toLead(lead, agentName, asDate(last), asDate(first), asDate(replied)),
  )
}

/**
 * The staff a person sees: their usual scope, and for managers also the active
 * agents nobody manages yet (no team, or a team without a manager), so they can
 * take them on.
 */
function staffListScope(user: DbUser): SQL | undefined {
  if (user.role !== 'manager') return userScope(user)
  const free = and(
    eq(users.role, 'agent'),
    eq(users.active, true),
    sql`not exists (select 1 from \`users\` as tm where tm.\`team_id\` = ${users.teamId} and tm.\`role\` = 'manager')`,
  )
  return or(userScope(user), free)
}

/** Everything the CRM screens need for one signed-in staff member. */
export async function loadCRMData(user: DbUser): Promise<CRMInitialData> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
  const now = new Date()
  const [memberRows, leadList, taskRows, dailyRows, propertyList, viewingList, templates, teamList, dealList, stageRules, stageHistory, targets, olderCount, mentions, followUpSequence] = await Promise.all([
    db.select().from(users).where(staffListScope(user)).orderBy(asc(users.name)).limit(500),
    scopedLeads(user, workingSetLeads(now)),
    db
      .select({ task: crmTasks, leadName: leads.name })
      .from(crmTasks)
      // Only show the lead's name when this person may see that lead.
      .leftJoin(leads, and(eq(crmTasks.leadId, leads.id), leadScope(user), isNull(leads.archivedAt)))
      .where(taskScope(user))
      .orderBy(asc(crmTasks.dueAt))
      .limit(5000),
    // Activities per Dubai day on leads this person can open.
    db
      .select({
        day: sql<string>`DATE(CONVERT_TZ(${activities.occurredAt}, '+00:00', '+04:00'))`.as('day'),
        count: sql<number>`COUNT(*)`.as('count'),
      })
      .from(activities)
      .innerJoin(leads, eq(activities.leadId, leads.id))
      .where(and(gte(activities.occurredAt, since), activityScope(user), leadScope(user)))
      .groupBy(sql`day`),
    loadProperties(),
    loadViewings(user),
    loadTemplates(),
    loadTeams(user),
    loadDeals(user),
    loadStageRules(),
    loadStageHistory(user),
    loadTargets(user),
    countScopedLeads(user, olderClosedLeads(now)),
    loadMentions(user, now),
    loadSequence(now),
  ])

  const openByAgent = new Map<string, number>()
  for (const lead of leadList) {
    if (lead.agentId && !['Won', 'Lost'].includes(lead.stage)) {
      const key = String(lead.agentId)
      openByAgent.set(key, (openByAgent.get(key) || 0) + 1)
    }
  }

  const tasks: TaskItem[] = taskRows.map(({ task, leadName }) => {
    const dueAt = task.dueAt.toISOString()
    const done = task.status === 'completed'
    return {
      id: task.id,
      title: task.title,
      lead: leadName || 'General',
      leadId: leadName ? task.leadId : null,
      assigneeId: task.assigneeId,
      group: taskGroup({ dueAt, done }),
      due: formatDateTime(dueAt),
      dueAt,
      done,
    }
  })

  const activityDaily: DailyCount[] = dailyRows.map((row) => ({
    date: typeof row.day === 'string' ? row.day.slice(0, 10) : dubaiDayKey(new Date(row.day)),
    count: Number(row.count),
  }))

  return {
    leads: leadList,
    tasks,
    teamMembers: memberRows.map((member) => toTeamMember(member, openByAgent.get(member.id) || 0)),
    activityDaily,
    properties: propertyList,
    viewings: viewingList,
    templates,
    teams: teamList,
    deals: dealList,
    stageRules,
    stageHistory,
    targets,
    olderClosedLeads: olderCount,
    mentions,
    followUpSequence,
  }
}

/** Notes in the last 14 days that mention this person, on leads they can still open. */
export async function loadMentions(user: DbUser, now: Date = new Date()): Promise<MentionItem[]> {
  const rows = await db
    .select({
      id: leadMentions.id,
      leadId: leadMentions.leadId,
      leadName: leads.name,
      by: authorUser.name,
      notes: activities.notes,
      at: leadMentions.createdAt,
    })
    .from(leadMentions)
    .innerJoin(activities, eq(activities.id, leadMentions.activityId))
    .innerJoin(leads, and(eq(leads.id, leadMentions.leadId), isNull(leads.archivedAt), leadScope(user)))
    .leftJoin(authorUser, eq(authorUser.id, leadMentions.authorId))
    .where(and(eq(leadMentions.userId, user.id), gte(leadMentions.createdAt, new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000))))
    .orderBy(desc(leadMentions.createdAt))
    .limit(50)
  return rows.map((row) => ({
    id: row.id,
    leadId: row.leadId,
    leadName: row.leadName,
    by: row.by || 'A former colleague',
    excerpt: mentionExcerpt(row.notes ?? ''),
    atISO: row.at.toISOString(),
  }))
}

const STAGE_NAMES = new Set(['new', 'contacted', 'qualified', 'viewing', 'negotiation', 'won', 'lost'])
const stageName = (value: unknown) =>
  typeof value === 'string' && STAGE_NAMES.has(value) ? (titleCase(value) as StageChange['from']) : null

/** Every stage change in the audit log for leads this person may see, oldest first. */
export async function loadStageHistory(user: DbUser): Promise<StageChange[]> {
  const rows = await db
    .select({ leadId: auditLog.entityId, changes: auditLog.changes, at: auditLog.createdAt })
    .from(auditLog)
    .innerJoin(leads, eq(leads.id, auditLog.entityId))
    .where(
      and(
        eq(auditLog.entityType, 'lead'),
        eq(auditLog.action, 'lead.update'),
        sql`json_contains_path(${auditLog.changes}, 'one', '$.stage')`,
        isNull(leads.archivedAt),
        leadScope(user),
      ),
    )
    .orderBy(asc(auditLog.createdAt))
    .limit(50000)
  const history: StageChange[] = []
  for (const row of rows) {
    const pair = (row.changes as Record<string, unknown> | null)?.stage
    if (!Array.isArray(pair) || !row.leadId) continue
    const from = stageName(pair[0])
    const to = stageName(pair[1])
    if (from && to && from !== to) history.push({ leadId: row.leadId, from, to, at: row.at.toISOString() })
  }
  return history
}

/** Targets for this month and last month, for the people in this person's scope. */
export async function loadTargets(user: DbUser): Promise<TargetItem[]> {
  const now = new Date()
  const thisMonth = monthKey(now)
  const lastMonth = monthKey(new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000))
  const rows = await db
    .select({ target: salesTargets })
    .from(salesTargets)
    .innerJoin(users, eq(users.id, salesTargets.userId))
    .where(and(inArray(salesTargets.month, [thisMonth, lastMonth]), userScope(user)))
  return rows.map(({ target }) => ({
    userId: target.userId,
    month: target.month,
    deals: target.deals,
    viewings: target.viewings,
    commission: Number(target.commission),
  }))
}

const authorUser = alias(users, 'author_user')

/** Timeline, documents and properties for one lead the person may see. */
export async function loadLeadDetail(user: DbUser, leadId: string): Promise<LeadDetailData | null> {
  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadScope(user)))
    .limit(1)
  if (!lead) return null

  const canViewDocuments = user.role === 'admin' || user.role === 'manager'
  const [activityRows, documentRows, propertyRows, kyc, runs] = await Promise.all([
    db
      .select({
        id: activities.id,
        type: activities.type,
        notes: activities.notes,
        summary: activities.summary,
        occurredAt: activities.occurredAt,
        author: authorUser.name,
      })
      .from(activities)
      .leftJoin(authorUser, eq(activities.authorId, authorUser.id))
      .where(eq(activities.leadId, lead.id))
      .orderBy(desc(activities.occurredAt))
      .limit(200),
    db
      .select({
        id: protectedDocuments.id,
        title: protectedDocuments.title,
        documentType: protectedDocuments.documentType,
        fileSize: protectedDocuments.fileSize,
        createdAt: protectedDocuments.createdAt,
        uploadedBy: authorUser.name,
        uploadedById: protectedDocuments.uploadedById,
      })
      .from(protectedDocuments)
      .leftJoin(authorUser, eq(protectedDocuments.uploadedById, authorUser.id))
      .where(
        and(
          eq(protectedDocuments.leadId, lead.id),
          // Agents only see their own uploads listed (without a download link).
          canViewDocuments ? documentScope(user) : eq(protectedDocuments.uploadedById, user.id),
        ),
      )
      .orderBy(desc(protectedDocuments.createdAt)),
    db
      .select()
      .from(leadProperties)
      .where(eq(leadProperties.leadId, lead.id))
      .orderBy(asc(leadProperties.createdAt)),
    loadKyc(lead.id),
    runsByLead([lead.id]),
  ])

  return {
    activities: activityRows.map((row) => ({
      id: row.id,
      type: row.type,
      notes: row.notes || row.summary,
      occurredAt: row.occurredAt.toISOString(),
      // No author = an automatic entry: a stage change, a WhatsApp reply or a portal enquiry.
      author:
        row.author ||
        (row.summary === STAGE_NOTE_SUMMARY || row.summary.startsWith('Automatic')
          ? AUTOMATIC_AUTHOR
          : row.summary.startsWith('WhatsApp from')
            ? 'WhatsApp'
            : 'Lead capture'),
    })),
    documents: documentRows.map((row) => ({
      id: row.id,
      title: row.title,
      documentType: row.documentType,
      fileSize: row.fileSize,
      createdAt: row.createdAt.toISOString(),
      uploadedBy: row.uploadedBy || 'Former staff member',
      url: canViewDocuments ? `/api/documents/${row.id}` : undefined,
    })),
    properties: propertyRows.map((row) => ({
      id: row.id,
      name: row.name,
      detail: row.detail || '',
      price: row.price || '',
    })),
    canViewDocuments,
    kyc,
    followUps: [...(runs.get(lead.id) ?? [])],
  }
}

/** Phone keys already used by any active lead in the company (duplicate checks). */
export async function existingPhoneKeys(keys: string[]) {
  if (keys.length === 0) return new Set<string>()
  const rows = await db
    .select({ key: leads.phoneKey })
    .from(leads)
    .where(and(inArray(leads.phoneKey, keys), isNull(leads.archivedAt)))
  return new Set(rows.map((row) => row.key).filter((key): key is string => Boolean(key)))
}

// --- Phase 2 loaders ----------------------------------------------------------

const creatorUser = alias(users, 'creator_user')

type PropertyRow = typeof properties.$inferSelect

export const toProperty = (row: PropertyRow, createdBy: string | null, photoIds: string[] = []): PropertyItem => ({
  id: row.id,
  title: row.title,
  developer: row.developer ?? '',
  project: row.project ?? '',
  area: row.area,
  propertyType: row.propertyType,
  bedrooms: row.bedrooms,
  bathrooms: row.bathrooms,
  sizeSqft: row.sizeSqft,
  priceAED: row.priceAED,
  market: row.market,
  status: row.status,
  handover: row.handover ?? '',
  paymentPlan: row.paymentPlan ?? '',
  permitNumber: row.permitNumber ?? '',
  description: row.description ?? '',
  publishPropertyFinder: row.publishPropertyFinder,
  publishBayut: row.publishBayut,
  createdById: row.createdById,
  createdBy: createdBy ?? '',
  photos: photoIds.map((id) => ({ id, url: `/api/property-photos/${id}` })),
})

/** The whole property inventory (shared with all staff), newest first. */
export async function loadProperties(): Promise<PropertyItem[]> {
  const rows = await db
    .select({ property: properties, createdBy: creatorUser.name })
    .from(properties)
    .leftJoin(creatorUser, eq(properties.createdById, creatorUser.id))
    .orderBy(desc(properties.createdAt))
    .limit(2000)
  const photoRows = rows.length
    ? await db
        .select({ id: propertyPhotos.id, propertyId: propertyPhotos.propertyId })
        .from(propertyPhotos)
        .orderBy(asc(propertyPhotos.sortOrder), asc(propertyPhotos.createdAt))
    : []
  const photos = new Map<string, string[]>()
  for (const photo of photoRows) photos.set(photo.propertyId, [...(photos.get(photo.propertyId) ?? []), photo.id])
  return rows.map(({ property, createdBy }) => toProperty(property, createdBy, photos.get(property.id)))
}

const viewingAgent = alias(users, 'viewing_agent')

/** Viewings this person may see, with lead, property and agent names. */
export async function loadViewings(user: DbUser, extra?: SQL): Promise<ViewingItem[]> {
  const rows = await db
    .select({
      viewing: viewings,
      leadName: leads.name,
      propertyTitle: properties.title,
      propertyArea: properties.area,
      agentName: viewingAgent.name,
    })
    .from(viewings)
    .innerJoin(leads, and(eq(viewings.leadId, leads.id), isNull(leads.archivedAt)))
    .leftJoin(properties, eq(viewings.propertyId, properties.id))
    .leftJoin(viewingAgent, eq(viewings.agentId, viewingAgent.id))
    .where(and(viewingScope(user), extra))
    .orderBy(asc(viewings.scheduledAt))
    .limit(2000)
  return rows.map(({ viewing, leadName, propertyTitle, propertyArea, agentName }) => ({
    id: viewing.id,
    leadId: viewing.leadId,
    leadName,
    propertyId: viewing.propertyId,
    propertyTitle: propertyTitle ?? '',
    location: viewing.location || (propertyTitle ? `${propertyTitle}, ${propertyArea}` : ''),
    scheduledAt: viewing.scheduledAt.toISOString(),
    agentId: viewing.agentId,
    agentName: agentName ?? '',
    status: viewing.status,
    outcome: viewing.outcome ?? '',
  }))
}

/** The company's WhatsApp templates (the defaults until an admin saves their own). */
export async function loadTemplates(): Promise<TemplateItem[]> {
  const rows = await db.select().from(messageTemplates).orderBy(asc(messageTemplates.sortOrder))
  return rows.length ? rows.map((row) => ({ id: row.id, name: row.name, body: row.body })) : DEFAULT_TEMPLATES
}

/** Teams this person can manage settings for. */
export async function loadTeams(user: DbUser): Promise<TeamItem[]> {
  if (user.role === 'agent') return []
  const rows = await db
    .select()
    .from(teams)
    .where(user.role === 'admin' ? undefined : eq(teams.id, user.teamId ?? ''))
    .orderBy(asc(teams.name))
  return rows.map((row) => ({ id: row.id, name: row.name, assignmentMode: row.assignmentMode }))
}

// --- Phase 3 loaders ----------------------------------------------------------

const dealAgent = alias(users, 'deal_agent')
const kycEditor = alias(users, 'kyc_editor')

type KycRow = typeof kycRecords.$inferSelect

const toKyc = (row: KycRow, updatedBy: string | null): KycRecord => ({
  checks: row.checks as KycRecord['checks'],
  riskLevel: row.riskLevel,
  sourceOfFunds: row.sourceOfFunds ?? '',
  pepMatch: row.pepMatch,
  sanctionsMatch: row.sanctionsMatch,
  idType: row.idType ?? null,
  idNumber: row.idNumber ?? '',
  idExpiry: row.idExpiry ?? '',
  dateOfBirth: row.dateOfBirth ?? '',
  idNationality: row.idNationality ?? '',
  updatedAt: row.updatedAt.toISOString(),
  updatedBy: updatedBy ?? '',
})

/** The KYC record of a lead (callers check the lead is in scope), or an empty one. */
export async function loadKyc(leadId: string): Promise<KycRecord> {
  const [row] = await db
    .select({ kyc: kycRecords, updatedBy: kycEditor.name })
    .from(kycRecords)
    .leftJoin(kycEditor, eq(kycRecords.updatedById, kycEditor.id))
    .where(eq(kycRecords.leadId, leadId))
    .limit(1)
  return row ? toKyc(row.kyc, row.updatedBy) : emptyKyc()
}

/** Deals this person may see, newest first, with payment schedules and KYC status. */
export async function loadDeals(user: DbUser, extra?: SQL, options: { limit?: number } = {}): Promise<DealItem[]> {
  const rows = await db
    .select({
      deal: deals,
      leadName: leads.name,
      propertyTitle: properties.title,
      agentName: dealAgent.name,
      kyc: kycRecords,
    })
    .from(deals)
    .innerJoin(leads, eq(deals.leadId, leads.id))
    .leftJoin(properties, eq(deals.propertyId, properties.id))
    .leftJoin(dealAgent, eq(deals.agentId, dealAgent.id))
    .leftJoin(kycRecords, eq(kycRecords.leadId, deals.leadId))
    .where(and(dealScope(user), extra))
    .orderBy(desc(deals.createdAt))
    .limit(options.limit ?? 2000)
  const ids = rows.map((row) => row.deal.id)
  const paymentRows = ids.length
    ? await db
        .select()
        .from(bookingPayments)
        .where(inArray(bookingPayments.dealId, ids))
        .orderBy(asc(bookingPayments.dueAt), asc(bookingPayments.createdAt))
    : []
  const payoutRows = ids.length
    ? await db
        .select({ payout: commissionPayouts, recordedBy: users.name })
        .from(commissionPayouts)
        .leftJoin(users, eq(users.id, commissionPayouts.createdById))
        .where(inArray(commissionPayouts.dealId, ids))
        .orderBy(asc(commissionPayouts.paidAt))
    : []
  return rows.map(({ deal, leadName, propertyTitle, agentName, kyc }) => ({
    id: deal.id,
    leadId: deal.leadId,
    leadName,
    propertyId: deal.propertyId,
    propertyTitle: propertyTitle ?? '',
    title: deal.title,
    dealType: deal.dealType,
    stage: deal.stage,
    priceAED: deal.priceAED,
    commissionPct: deal.commissionPct,
    commissionAED: deal.commissionAED,
    agentSharePct: deal.agentSharePct,
    commissionReceivedAED: deal.commissionReceivedAED,
    paymentMethod: deal.paymentMethod,
    cashAmountAED: deal.cashAmountAED,
    amlReportRef: deal.amlReportRef ?? '',
    agentId: deal.agentId,
    agentName: agentName ?? '',
    teamId: deal.teamId,
    expectedCloseAt: deal.expectedCloseAt ? deal.expectedCloseAt.toISOString() : null,
    closedAt: deal.closedAt ? deal.closedAt.toISOString() : null,
    cancelReason: deal.cancelReason ?? '',
    notes: deal.notes ?? '',
    createdAt: deal.createdAt.toISOString(),
    payments: paymentRows
      .filter((payment) => payment.dealId === deal.id)
      .map((payment) => ({
        id: payment.id,
        label: payment.deal,
        amountAED: payment.amount,
        dueAt: payment.dueAt ? payment.dueAt.toISOString() : null,
        status: payment.status,
        receivedAt: payment.receivedAt ? payment.receivedAt.toISOString() : null,
        reference: payment.reference,
      })),
    payouts: payoutRows
      .filter(({ payout }) => payout.dealId === deal.id)
      .map(({ payout, recordedBy }) => ({
        id: payout.id,
        amountAED: payout.amountAED,
        paidAt: payout.paidAt.toISOString(),
        reference: payout.reference ?? '',
        recordedBy: recordedBy ?? '',
      })),
    kycComplete: kycComplete(kyc ? toKyc(kyc, null) : null),
  }))
}

