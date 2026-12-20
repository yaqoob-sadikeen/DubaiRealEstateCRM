'use client'

// Desktop dashboard: "My day" (the same list as the phone's home screen, from
// src/lib/my-day.ts) and the hottest open leads (src/lib/lead-score.ts).

import { useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import type { Lead, Role, TaskItem } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { isOpenLead } from '@/lib/crm-insights'
import { rememberCall } from '@/lib/call-log'
import { dayLabel, dubaiDayKey, dubaiParts, formatClock, formatDateTime, formatRelative, longDayLabel } from '@/lib/dubai-time'
import { buildMyDay, daySummary, type DayEntry } from '@/lib/my-day'
import { byScore, scoreMap, WARM_FROM, type LeadScore } from '@/lib/lead-score'
import { Avatar, Badge, EmptyState, whatsappLink } from '@/components/desktop/shared'

const ICONS: Record<DayEntry['kind'], string> = {
  viewing: 'calendar',
  followup: 'phone',
  task: 'check',
  'new-lead': 'users',
  'cold-lead': 'bell',
}

/** "2:30 PM" today, "Yesterday" / "Tue, 8 Dec" for earlier days, "3 h ago" for new or cold leads. */
function when(entry: DayEntry) {
  if (!entry.at) return ''
  if (entry.kind === 'new-lead' || entry.kind === 'cold-lead') return formatRelative(entry.at)
  const { date, time } = dubaiParts(new Date(entry.at))
  return date === dubaiDayKey() ? formatClock(time) : dayLabel(date)
}

export function DesktopMyDay({
  leads,
  tasks,
  viewings,
  role,
  userId,
  coldReminders,
  onOpenLead,
  onToggleTask,
  onFollowUpTomorrow,
  overdueAction,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  role: Role
  userId: string | number
  coldReminders: boolean
  onOpenLead: (lead: Lead) => void
  onToggleTask: (task: TaskItem) => void
  /** "Still interested?": plan a follow-up for tomorrow morning. */
  onFollowUpTomorrow: (lead: Lead) => void
  /** "Move all overdue to tomorrow", under the Overdue heading. */
  overdueAction?: React.ReactNode
}) {
  const [scope, setScope] = useState<'mine' | 'everyone'>('mine')
  const [showAll, setShowAll] = useState<Record<string, boolean>>({})
  // An agent's data is already only their own.
  const everyone = role === 'Agent' || scope === 'everyone'
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  const day = buildMyDay({ leads, tasks, viewings, userId, everyone, coldReminders, scores })
  const leadById = new Map(leads.map((lead) => [String(lead.id), lead]))
  const summary = daySummary(day)
  const empty = !day.overdue.length && !day.today.length && !day.newLeads.length && !day.cold.length

  const group = (key: string, title: string, entries: DayEntry[], limit: number, hint = '') => {
    if (!entries.length) return null
    const shown = showAll[key] ? entries : entries.slice(0, limit)
    return (
      <section className="dash-day__group" aria-label={title} data-group={key}>
        <h3 className={key === 'overdue' ? 'is-overdue' : ''}>
          {title} <span>{entries.length}</span>
        </h3>
        {hint && <p className="dash-day__hint">{hint}</p>}
        {key === 'overdue' && overdueAction}
        <ul>
          {shown.map((entry) => {
            const lead = entry.leadId != null ? leadById.get(String(entry.leadId)) : undefined
            const score = entry.kind === 'new-lead' || entry.kind === 'cold-lead' ? scores.get(String(entry.leadId)) : undefined
            return (
              <li key={entry.id} className={`dash-day__row ${key === 'overdue' ? 'is-overdue' : ''}`} data-kind={entry.kind}>
                <span className="dash-day__icon" aria-hidden="true">
                  <Icon name={ICONS[entry.kind]} size={15} />
                </span>
                <button className="dash-day__main" onClick={() => lead && onOpenLead(lead)} disabled={!lead}>
                  <strong>
                    {entry.title} {score && <LeadScoreBadge score={score} className="ml-1 align-middle" />}
                  </strong>
                  <small>{entry.detail}</small>
                </button>
                <time className={key === 'overdue' ? 'danger' : ''}>{when(entry)}</time>
                <div className="dash-day__actions">
                  {entry.task && (
                    <button aria-label={`Mark “${entry.task.title}” done`} title="Mark done" onClick={() => onToggleTask(entry.task!)}>
                      <Icon name="check" size={16} />
                    </button>
                  )}
                  {lead && entry.kind === 'cold-lead' && (
                    <button
                      aria-label={`Follow up with ${lead.name} tomorrow`}
                      title="Follow up tomorrow"
                      onClick={() => onFollowUpTomorrow(lead)}
                    >
                      <Icon name="calendar" size={16} />
                    </button>
                  )}
                  {lead && !entry.task && entry.kind !== 'cold-lead' && (
                    <>
                      <a href={`tel:${lead.phone.replace(/\s/g, '')}`} aria-label={`Call ${lead.name}`} title="Call" onClick={() => rememberCall(lead)}>
                        <Icon name="phone" size={16} />
                      </a>
                      <a
                        className="whatsapp"
                        href={whatsappLink(lead)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`WhatsApp ${lead.name}`}
                        title="WhatsApp"
                      >
                        <Icon name="message" size={16} />
                      </a>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {entries.length > limit && (
          <button className="text-btn dash-day__more" onClick={() => setShowAll((s) => ({ ...s, [key]: !s[key] }))}>
            {showAll[key] ? 'Show less' : `Show all ${entries.length}`}
          </button>
        )}
      </section>
    )
  }

  return (
    <section className="panel dash-day" aria-labelledby="dash-day-title">
      <div className="panel-head">
        <div>
          <h2 id="dash-day-title">My day</h2>
          <p>
            {longDayLabel()}
            {summary ? ` · ${summary}` : ''}
          </p>
        </div>
        {role !== 'Agent' && (
          <div className="dash-day__scope" role="radiogroup" aria-label="Whose day">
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
      </div>
      {empty ? (
        <EmptyState
          title="All clear"
          text={
            everyone
              ? 'Nothing due today and no new leads waiting.'
              : 'Nothing assigned to you today. Choose Everyone to see the team’s day.'
          }
        />
      ) : (
        <div className="dash-day__groups">
          {group('overdue', 'Overdue', day.overdue, 5)}
          {group('today', 'Today', day.today, 8)}
          {group('new', 'New leads to contact', day.newLeads, 5)}
          {group('cold', 'Still interested?', day.cold, 3, 'No reply for a while. Plan a follow-up for tomorrow, or open the lead to mark it lost.')}
        </div>
      )}
    </section>
  )
}

/** The open leads most likely to close, hottest first. */
export function HotLeads({
  leads,
  viewings,
  role,
  onOpenLead,
  limit = 5,
}: {
  leads: Lead[]
  viewings: ViewingItem[]
  role: Role
  onOpenLead: (lead: Lead) => void
  limit?: number
}) {
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  const top = byScore(leads.filter(isOpenLead), scores)
    .filter((lead) => (scores.get(String(lead.id))?.score ?? 0) >= WARM_FROM)
    .slice(0, limit)
  return (
    <section className="panel hot-leads" aria-labelledby="hot-leads-title">
      <div className="panel-head">
        <div>
          <h2 id="hot-leads-title">Hot leads</h2>
          <p>{role === 'Agent' ? 'Your open leads most likely to close' : 'Open leads most likely to close'}</p>
        </div>
      </div>
      {top.length === 0 ? (
        <EmptyState title="No warm leads right now" text="Replies, budgets, viewings and recent contact raise a lead’s score." />
      ) : (
        <ol className="hot-leads__list">
          {top.map((lead) => {
            const score = scores.get(String(lead.id)) as LeadScore
            return (
              <li key={lead.id}>
                <button className="hot-leads__row" onClick={() => onOpenLead(lead)}>
                  <Avatar name={lead.name} size="sm" />
                  <span className="hot-leads__who">
                    <strong>{lead.name}</strong>
                    <small>
                      {score.reasons[0] ?? lead.stage}
                      {role !== 'Agent' && lead.agent ? ` · ${lead.agent}` : ''}
                    </small>
                  </span>
                  <span className="hot-leads__meta">
                    <LeadScoreBadge score={score} />
                    <Badge stage={lead.stage} />
                  </span>
                  {lead.nextFollowUpISO && (
                    <small className={`hot-leads__next ${lead.overdue ? 'danger' : ''}`}>Next: {formatDateTime(lead.nextFollowUpISO)}</small>
                  )}
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
