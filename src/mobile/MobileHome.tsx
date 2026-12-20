'use client'

import { useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import { Lead, Role, sources, stageColors, TaskItem, TeamMember } from '@/data/mockData'
import { dashboardStats, sourceCounts, stageCounts } from '@/lib/crm-insights'
import { type ViewingItem } from '@/lib/crm-types'
import { dayLabel, dubaiDayKey, dubaiHour, dubaiParts, formatClock, formatRelative, longDayLabel } from '@/lib/dubai-time'
import { rememberCall } from '@/lib/call-log'
import { buildMyDay, type DayEntry, daySummary } from '@/lib/my-day'
import { type LeadScore, scoreMap } from '@/lib/lead-score'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import { ALL_STAGES, InstallBanner, type MobilePage, telLink, whatsappLink } from '@/mobile/parts'

export const greeting = (now = new Date()) => {
  const hour = dubaiHour(now)
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

/** "2:30 PM" for today; "Yesterday" or "Tue, 8 Dec" for earlier days; "3 h ago" for new leads. */
export function dayEntryWhen(entry: DayEntry) {
  if (!entry.at) return ''
  if (entry.kind === 'new-lead' || entry.kind === 'cold-lead') return formatRelative(entry.at)
  const { date, time } = dubaiParts(new Date(entry.at))
  return date === dubaiDayKey() ? formatClock(time) : dayLabel(date)
}

export const DAY_ICONS: Record<DayEntry['kind'], string> = {
  viewing: 'calendar',
  followup: 'phone',
  task: 'check',
  'new-lead': 'users',
  'cold-lead': 'bell',
}

export function DayRow({
  entry,
  lead,
  overdue,
  openLead,
  onToggleTask,
  cold,
  score,
}: {
  entry: DayEntry
  lead: Lead | undefined
  overdue?: boolean
  openLead: (lead: Lead) => void
  onToggleTask: (task: TaskItem) => void
  /** "Still interested?" answers for a lead going cold. */
  cold?: ColdActions
  score?: LeadScore
}) {
  return (
    <li className={`m-day-row ${overdue ? 'is-overdue' : ''}`} data-kind={entry.kind}>
      <span className="m-day-icon" aria-hidden="true">
        <Icon name={DAY_ICONS[entry.kind]} size={16} />
      </span>
      <button className="m-day-main" onClick={() => lead && openLead(lead)} disabled={!lead}>
        <strong>
          {entry.title} {score && <LeadScoreBadge score={score} className="ml-1 align-middle" />}
        </strong>
        <small>
          <time>{dayEntryWhen(entry)}</time> · {entry.detail}
        </small>
      </button>
      <div className="m-day-actions">
        {entry.task && (
          <button aria-label={`Mark “${entry.task.title}” done`} onClick={() => onToggleTask(entry.task!)}>
            <Icon name="check" size={18} />
          </button>
        )}
        {lead && entry.kind === 'cold-lead' && cold && (
          <>
            <button aria-label={`Follow up with ${lead.name} tomorrow`} onClick={() => cold.followUp(lead)}>
              <Icon name="calendar" size={18} />
            </button>
            <button className="is-lost" aria-label={`Mark ${lead.name} as lost`} onClick={() => cold.markLost(lead)}>
              <Icon name="x" size={18} />
            </button>
          </>
        )}
        {lead && !entry.task && entry.kind !== 'cold-lead' && (
          <>
            <a href={telLink(lead)} aria-label={`Call ${lead.name}`} onClick={() => rememberCall(lead)}>
              <Icon name="phone" size={18} />
            </a>
            <a href={whatsappLink(lead)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${lead.name}`}>
              <Icon name="message" size={18} />
            </a>
          </>
        )}
      </div>
    </li>
  )
}

export type ColdActions = { followUp: (lead: Lead) => void; markLost: (lead: Lead) => void }

/** Overdue items, today's agenda in time order, uncontacted new leads and leads going cold. */
export function MyDayPanel({
  leads,
  tasks,
  viewings,
  role,
  userId,
  userName,
  openLead,
  onToggleTask,
  coldReminders,
  cold,
  overdueAction,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  role: Role
  userId: string | number
  userName: string
  openLead: (lead: Lead) => void
  onToggleTask: (task: TaskItem) => void
  coldReminders: boolean
  cold: ColdActions
  /** "Move all overdue to tomorrow", under the Overdue heading. */
  overdueAction?: React.ReactNode
}) {
  const [scope, setScope] = useState<'mine' | 'everyone'>('mine')
  const [showAll, setShowAll] = useState<Record<string, boolean>>({})
  // An agent only ever sees their own leads and tasks.
  const everyone = role === 'Agent' || scope === 'everyone'
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  const day = buildMyDay({ leads, tasks, viewings, userId, everyone, coldReminders, scores })
  const leadById = new Map(leads.map((lead) => [String(lead.id), lead]))
  const summary = daySummary(day)
  const empty = !day.overdue.length && !day.today.length && !day.newLeads.length && !day.cold.length
  const group = (key: string, title: string, entries: DayEntry[], limit: number, overdue = false, hint = '') => {
    if (!entries.length) return null
    const shown = showAll[key] ? entries : entries.slice(0, limit)
    return (
      <section className="m-day-group" aria-label={title}>
        <h3 className={overdue ? 'is-overdue' : ''}>
          {title} <span>{entries.length}</span>
        </h3>
        {hint && <p className="m-day-hint">{hint}</p>}
        {key === 'overdue' && overdueAction}
        <ul>
          {shown.map((entry) => (
            <DayRow
              key={entry.id}
              entry={entry}
              lead={entry.leadId != null ? leadById.get(String(entry.leadId)) : undefined}
              overdue={overdue}
              openLead={openLead}
              onToggleTask={onToggleTask}
              cold={cold}
              score={entry.kind === 'new-lead' || entry.kind === 'cold-lead' ? scores.get(String(entry.leadId)) : undefined}
            />
          ))}
        </ul>
        {entries.length > limit && (
          <button className="m-day-more" onClick={() => setShowAll((s) => ({ ...s, [key]: !s[key] }))}>
            {showAll[key] ? 'Show less' : `Show all ${entries.length}`}
          </button>
        )}
      </section>
    )
  }
  return (
    <section className="m-my-day" id="my-day" aria-labelledby="my-day-title">
      <header>
        <div>
          <span>MY DAY</span>
          <h2 id="my-day-title">
            {greeting()}, {userName.split(' ')[0]}
          </h2>
          <p>
            {longDayLabel()}
            {summary ? ` · ${summary}` : ''}
          </p>
        </div>
        {role !== 'Agent' && (
          <div className="m-day-scope" role="radiogroup" aria-label="Whose day">
            {(['mine', 'everyone'] as const).map((value) => (
              <button
                key={value}
                role="radio"
                aria-checked={scope === value}
                className={scope === value ? 'active' : ''}
                onClick={() => setScope(value)}
              >
                {value === 'mine' ? 'Mine' : 'Everyone'}
              </button>
            ))}
          </div>
        )}
      </header>
      {empty ? (
        <p className="m-day-empty">
          {everyone
            ? 'Nothing due today and no new leads waiting. All clear.'
            : 'Nothing assigned to you today. Tap Everyone to see the team’s day.'}
        </p>
      ) : (
        <>
          {group('overdue', 'Overdue', day.overdue, 4, true)}
          {group('today', 'Today', day.today, 8)}
          {group('new', 'New leads to contact', day.newLeads, 4)}
          {group(
            'cold',
            'Still interested?',
            day.cold,
            3,
            false,
            'No reply for a while. Plan a follow-up for tomorrow, or mark the lead as lost.',
          )}
        </>
      )}
    </section>
  )
}

export function MobileHome({
  leads,
  tasks,
  viewings,
  role,
  userId,
  userName,
  agents,
  pins,
  openLead,
  onToggleTask,
  goTo,
  coldReminders,
  cold,
  targetsPanel,
  overdueAction,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  role: Role
  userId: string | number
  userName: string
  coldReminders: boolean
  cold: ColdActions
  /** This month's targets and leaderboard. */
  targetsPanel: React.ReactNode
  overdueAction?: React.ReactNode
  onToggleTask: (task: TaskItem) => void
  agents: TeamMember[]
  pins: string[]
  openLead: (lead: Lead) => void
  goTo: (page: MobilePage) => void
}) {
  const stats = dashboardStats(leads, new Date(), viewings)
  const stages = stageCounts(leads, ALL_STAGES.filter((stage) => stage !== 'Lost'))
  const maxStage = Math.max(1, ...stages.map((s) => s.count))
  const bySource = sourceCounts(leads, sources)
  const maxSource = Math.max(1, ...bySource.bySource.map((s) => s.count))
  const pinned = pins.map((id) => leads.find((lead) => String(lead.id) === id)).filter(Boolean) as Lead[]
  return (
    <div className="m-page">
      {leads.length === 0 && (
        <section className="m-card mb-3 p-5 text-center">
          <h2 className="text-base font-semibold">Welcome to Svish CRM</h2>
          <p className="mt-1 text-sm text-[var(--m-muted)]">Tap the + button below to add your first lead.</p>
        </section>
      )}
      <MyDayPanel
        leads={leads}
        tasks={tasks}
        viewings={viewings}
        role={role}
        userId={userId}
        userName={userName}
        openLead={openLead}
        onToggleTask={onToggleTask}
        coldReminders={coldReminders}
        cold={cold}
        overdueAction={overdueAction}
      />
      <div className="m-home-targets">{targetsPanel}</div>
      <div className="m-stat-row">
        {(
          [
            ['New this week', stats.newThisWeek, 'users'],
            ['Overdue', stats.overdue, 'phone'],
            ['Viewings this week', stats.viewingsThisWeek, 'calendar'],
            ['Negotiating', stats.negotiating, 'briefcase'],
          ] as const
        ).map(([label, value, icon]) => (
          <article key={label}>
            <Icon name={icon} />
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <section className="m-home-block">
        <header>
          <h2>Pinned leads</h2>
          <span>{pinned.length} pinned</span>
        </header>
        {pinned.length === 0 ? (
          <div className="m-empty-favorite">
            <span>
              <Icon name="plus" />
            </span>
            <div>
              <strong>Pin your key clients</strong>
              <small>Open a lead and tap ☆ to keep it one tap away.</small>
            </div>
          </div>
        ) : (
          <div className="m-favorite-row">
            {pinned.map((lead) => (
              <button onClick={() => openLead(lead)} key={lead.id}>
                <span className="m-flag">{lead.flag}</span>
                <strong>{lead.name}</strong>
              </button>
            ))}
          </div>
        )}
      </section>
      <section className="m-card m-pipeline-mini">
        <div className="m-card-title">
          <div>
            <h2>Pipeline snapshot</h2>
            <p>Leads in each stage</p>
          </div>
          <button className="text-xs font-semibold" onClick={() => goTo('pipeline')}>
            Open
          </button>
        </div>
        {stages.map(({ stage, count }) => (
          <div className="m-pipeline-row" key={stage}>
            <span>{stage}</span>
            <div>
              <i style={{ width: `${Math.max(4, (count / maxStage) * 100)}%`, background: stageColors[stage] }} />
            </div>
            <strong>{count}</strong>
          </div>
        ))}
      </section>
      <section className="m-card m-source-mini">
        <div className="m-card-title">
          <div>
            <h2>Leads by source</h2>
            <p>Added in the last 30 days · {bySource.total}</p>
          </div>
        </div>
        <div className="m-source-bars">
          {bySource.bySource.map(({ source, count }, index) => (
            <div key={source}>
              <i
                style={{
                  height: `${8 + (count / maxSource) * 72}px`,
                  background: index < 2 ? '#b8923a' : '#8390a3',
                }}
                title={`${count} from ${source}`}
              />
              <span>{source === 'Property Finder' ? 'PF' : source.split(' ')[0]}</span>
            </div>
          ))}
        </div>
      </section>
      <InstallBanner />
    </div>
  )
}
