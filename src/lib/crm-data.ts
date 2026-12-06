import 'server-only'

import { and, asc, desc, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/db'
import { crmTasks, leads, users, type DbUser } from '@/db/schema'
import { leadScope, taskScope, userScope } from '@/lib/access'
import type { Lead, Role, TaskItem, TeamMember } from '@/data/mockData'

const titleCase = (value: string) =>
  value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('-')

const flagFor = (nationality?: string | null) => {
  if (nationality === 'Indian') return '🇮🇳'
  if (nationality === 'Sri Lankan') return '🇱🇰'
  if (nationality === 'British') return '🇬🇧'
  if (nationality === 'Russian') return '🇷🇺'
  return '🇦🇪'
}

const dateLabel = (value?: Date | null) => {
  if (!value || Number.isNaN(value.getTime())) return 'Not scheduled'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(value)
}

const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')

export type CRMInitialData = {
  leads: Lead[]
  tasks: TaskItem[]
  teamMembers: TeamMember[]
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

const agentUser = alias(users, 'agent_user')

/** Everything the CRM screens need for one signed-in staff member. */
export async function loadCRMData(user: DbUser): Promise<CRMInitialData> {
  const [memberRows, leadRows, taskRows] = await Promise.all([
    db.select().from(users).where(userScope(user)).orderBy(asc(users.name)).limit(500),
    db
      .select({ lead: leads, agentName: agentUser.name })
      .from(leads)
      .leftJoin(agentUser, eq(leads.assignedAgentId, agentUser.id))
      .where(leadScope(user))
      .orderBy(desc(leads.createdAt))
      .limit(2000),
    db
      .select({ task: crmTasks, leadName: leads.name })
      .from(crmTasks)
      // Only show the lead's name when this person may see that lead.
      .leftJoin(leads, and(eq(crmTasks.leadId, leads.id), leadScope(user)))
      .where(taskScope(user))
      .orderBy(asc(crmTasks.dueAt))
      .limit(2000),
  ])

  const openByAgent = new Map<string, number>()
  for (const { lead } of leadRows) {
    if (lead.assignedAgentId && lead.stage !== 'won' && lead.stage !== 'lost') {
      openByAgent.set(lead.assignedAgentId, (openByAgent.get(lead.assignedAgentId) || 0) + 1)
    }
  }

  const now = new Date()
  const teamMembers = memberRows.map((member) =>
    toTeamMember(member, openByAgent.get(member.id) || 0),
  )

  const leadsOut: Lead[] = leadRows.map(({ lead, agentName }) => ({
    id: lead.id,
    name: lead.name,
    nationality: lead.nationality || 'Not specified',
    flag: flagFor(lead.nationality),
    phone: lead.phone,
    email: lead.email || '',
    source: lead.source,
    stage: titleCase(lead.stage) as Lead['stage'],
    budget: lead.budget ?? 0,
    currency: lead.currency as Lead['currency'],
    purpose: titleCase(lead.purpose || 'investment') as Lead['purpose'],
    agent: agentName || 'Unassigned',
    agentId: lead.assignedAgentId,
    teamId: lead.teamId,
    nextFollowUp: dateLabel(lead.nextFollowUp),
    nextFollowUpISO: lead.nextFollowUp ? lead.nextFollowUp.toISOString() : null,
    lastContacted: 'No activity yet',
    residence: lead.residence || 'UAE',
    language: lead.language || 'English',
    area: lead.area || 'Not specified',
    bedrooms: lead.bedrooms || 'Not specified',
    financing: titleCase(lead.financing || 'unknown'),
    goldenVisa: lead.goldenVisa,
    overdue: Boolean(lead.nextFollowUp && lead.nextFollowUp < now),
    sourceDetail: lead.sourceDetail || '',
  }))

  const tasks: TaskItem[] = taskRows.map(({ task, leadName }) => ({
    id: task.id,
    title: task.title,
    lead: leadName || 'General',
    leadId: leadName ? task.leadId : null,
    group: task.status === 'completed' ? 'Completed' : task.dueAt < now ? 'Overdue' : 'Upcoming',
    due: dateLabel(task.dueAt),
    dueAt: task.dueAt.toISOString(),
    done: task.status === 'completed',
  }))

  return { leads: leadsOut, tasks, teamMembers }
}
