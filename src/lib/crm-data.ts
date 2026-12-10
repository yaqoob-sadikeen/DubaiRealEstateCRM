import 'server-only'

import { and, asc, desc, eq, gte, inArray, isNull, max, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/db'
import {
  activities,
  crmTasks,
  leadProperties,
  leads,
  privateNotes,
  protectedDocuments,
  users,
  type DbUser,
} from '@/db/schema'
import { activityScope, documentScope, leadScope, privateNoteScope, taskScope, userScope } from '@/lib/access'
import type { DailyCount, LeadDetailData } from '@/lib/crm-types'
import { dubaiDayKey, formatDateTime, formatRelative, isPast } from '@/lib/dubai-time'
import { nationalityFlag } from '@/data/countries'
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
  }
}

type LeadRow = typeof leads.$inferSelect

/** A database lead as the screens use it. */
export function toLead(lead: LeadRow, agentName: string | null, lastActivity: Date | null): Lead {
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
    agent: agentName || 'Unassigned',
    agentId: lead.assignedAgentId,
    teamId: lead.teamId,
    nextFollowUp: formatDateTime(followUp),
    nextFollowUpISO: followUp,
    lastContacted: formatRelative(lastActivity),
    lastContactedISO: lastActivity ? lastActivity.toISOString() : null,
    createdAtISO: lead.createdAt.toISOString(),
    residence: lead.residence || 'UAE',
    language: lead.language || 'English',
    area: lead.area || 'Not specified',
    bedrooms: lead.bedrooms || 'Not specified',
    financing: titleCase(lead.financing || 'unknown'),
    goldenVisa: lead.goldenVisa,
    overdue: OPEN_STAGES.has(lead.stage) && isPast(followUp),
    sourceDetail: lead.sourceDetail || '',
    lostReason: lead.lostReason,
  }
}

const agentUser = alias(users, 'agent_user')

/** The latest activity per lead, for "last contacted". */
const lastActivityByLead = db
  .select({ leadId: activities.leadId, last: max(activities.occurredAt).as('last') })
  .from(activities)
  .groupBy(activities.leadId)
  .as('last_activity')

/** Leads this person may see (archived ones excluded), with agent name and last contact. */
export async function scopedLeads(user: DbUser, extra?: SQL) {
  const rows = await db
    .select({ lead: leads, agentName: agentUser.name, last: lastActivityByLead.last })
    .from(leads)
    .leftJoin(agentUser, eq(leads.assignedAgentId, agentUser.id))
    .leftJoin(lastActivityByLead, eq(lastActivityByLead.leadId, leads.id))
    .where(and(isNull(leads.archivedAt), leadScope(user), extra))
    .orderBy(desc(leads.createdAt))
    .limit(5000)
  return rows.map(({ lead, agentName, last }) =>
    toLead(lead, agentName, last ? new Date(last as unknown as string | Date) : null),
  )
}

/** Everything the CRM screens need for one signed-in staff member. */
export async function loadCRMData(user: DbUser): Promise<CRMInitialData> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
  const [memberRows, leadList, taskRows, dailyRows] = await Promise.all([
    db.select().from(users).where(userScope(user)).orderBy(asc(users.name)).limit(500),
    scopedLeads(user),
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
  }
}

const authorUser = alias(users, 'author_user')

/** Timeline, private notes, documents and properties for one lead the person may see. */
export async function loadLeadDetail(user: DbUser, leadId: string): Promise<LeadDetailData | null> {
  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadScope(user)))
    .limit(1)
  if (!lead) return null

  const canViewDocuments = user.role === 'admin' || user.role === 'manager'
  const [activityRows, noteRows, documentRows, propertyRows] = await Promise.all([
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
      .select({ id: privateNotes.id, body: privateNotes.body, createdAt: privateNotes.createdAt })
      .from(privateNotes)
      .where(and(eq(privateNotes.leadId, lead.id), privateNoteScope(user)))
      .orderBy(desc(privateNotes.createdAt))
      .limit(100),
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
  ])

  return {
    activities: activityRows.map((row) => ({
      id: row.id,
      type: row.type,
      notes: row.notes || row.summary,
      occurredAt: row.occurredAt.toISOString(),
      author: row.author || 'Former staff member',
    })),
    notes: noteRows.map((row) => ({ id: row.id, body: row.body, createdAt: row.createdAt.toISOString() })),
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
  }
}

/** Phones already used by leads this person can see (for duplicate checks on import). */
export async function existingPhones(user: DbUser, phones: string[]) {
  if (phones.length === 0) return new Set<string>()
  const rows = await db
    .select({ phone: leads.phone })
    .from(leads)
    .where(and(inArray(leads.phone, phones), leadScope(user)))
  return new Set(rows.map((row) => row.phone))
}
