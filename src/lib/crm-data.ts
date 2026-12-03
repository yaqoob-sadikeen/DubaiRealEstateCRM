import 'server-only'

import config from '@payload-config'
import { getPayload } from 'payload'
import type { User } from '@/payload-types'
import type { Lead, Role, TaskItem, TeamMember } from '@/data/mockData'

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' || typeof id === 'number' ? id : null
  }
  return null
}

const nameOf = (value: unknown, fallback = 'Unassigned') =>
  value && typeof value === 'object' && 'name' in value
    ? String((value as { name?: unknown }).name || fallback)
    : fallback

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

const dateLabel = (value?: string | null) => {
  if (!value) return 'Not scheduled'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not scheduled'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(date)
}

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
  /** True for one-click demo role logins: browser-only data, no Payload session. */
  demo?: boolean
}

export function serializeSession(user: User): AppSession {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: titleCase(user.role) as Role,
    teamId: idOf(user.team),
  }
}

export async function loadCRMData(user: User): Promise<CRMInitialData> {
  const payload = await getPayload({ config })
  const [usersResult, leadsResult, tasksResult] = await Promise.all([
    payload.find({
      collection: 'users',
      depth: 0,
      limit: 100,
      sort: 'name',
      overrideAccess: false,
      user,
    }),
    payload.find({
      collection: 'leads',
      depth: 1,
      limit: 100,
      sort: '-createdAt',
      overrideAccess: false,
      user,
    }),
    payload.find({
      collection: 'crm-tasks',
      depth: 1,
      limit: 100,
      sort: 'dueAt',
      overrideAccess: false,
      user,
    }),
  ])

  const openByAgent = new Map<string, number>()
  for (const lead of leadsResult.docs) {
    const agentId = idOf(lead.assignedAgent)
    if (agentId && !['won', 'lost'].includes(lead.stage || 'new')) {
      openByAgent.set(String(agentId), (openByAgent.get(String(agentId)) || 0) + 1)
    }
  }

  const teamMembers: TeamMember[] = usersResult.docs.map((member) => ({
    id: member.id,
    name: member.name,
    email: member.email,
    role: titleCase(member.role) as Role,
    initials: member.name
      .split(' ')
      .map((part) => part[0])
      .slice(0, 2)
      .join(''),
    languages: member.languages ?? [],
    active: member.active !== false,
    openLeads: openByAgent.get(String(member.id)) || 0,
  }))

  const leads: Lead[] = leadsResult.docs.map((lead) => ({
    id: lead.id,
    name: lead.name,
    nationality: lead.nationality || 'Not specified',
    flag: flagFor(lead.nationality),
    phone: lead.phone,
    email: lead.email || '',
    source: lead.source,
    stage: titleCase(lead.stage || 'new') as Lead['stage'],
    budget: lead.budget || 0,
    currency: (lead.currency || 'AED') as Lead['currency'],
    purpose: titleCase(lead.purpose || 'investment') as Lead['purpose'],
    agent: nameOf(lead.assignedAgent),
    agentId: idOf(lead.assignedAgent),
    teamId: idOf(lead.team),
    nextFollowUp: dateLabel(lead.nextFollowUp),
    nextFollowUpISO: lead.nextFollowUp || null,
    lastContacted: 'No activity yet',
    residence: lead.residence || 'UAE',
    language: lead.language || 'English',
    area: lead.area || 'Not specified',
    bedrooms: lead.bedrooms || 'Not specified',
    financing: titleCase(lead.financing || 'unknown'),
    goldenVisa: Boolean(lead.goldenVisa),
    overdue: Boolean(lead.nextFollowUp && new Date(lead.nextFollowUp) < new Date()),
    sourceDetail: lead.sourceDetail || '',
  }))

  const tasks: TaskItem[] = tasksResult.docs.map((task) => ({
    id: task.id,
    title: task.title,
    lead: nameOf(task.lead, 'General'),
    leadId: idOf(task.lead),
    group:
      task.status === 'completed'
        ? 'Completed'
        : new Date(task.dueAt) < new Date()
          ? 'Overdue'
          : 'Upcoming',
    due: dateLabel(task.dueAt),
    dueAt: task.dueAt,
    done: task.status === 'completed',
  }))

  return { leads, tasks, teamMembers }
}
