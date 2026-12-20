'use client'

// Desktop Calendar: a week (Monday to Sunday, Dubai time) of viewings, tasks and
// lead follow-ups. Agents see their own; managers and the admin can switch to
// everyone they can see. Built by buildWeek() in src/lib/week-view.ts.

import { useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import type { Lead, Role, TaskItem, TeamMember } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { calendarItems } from '@/lib/crm-insights'
import { addDaysToKey, formatClock } from '@/lib/dubai-time'
import {
  buildWeek,
  CALENDAR_KIND_LABELS,
  CALENDAR_KINDS,
  type CalendarKind,
  weekOf,
  weekSummary,
  weekTitle,
} from '@/lib/week-view'
import { PageHeader } from '@/components/desktop/shared'

const KIND_NAME: Record<CalendarKind, string> = { viewing: 'Viewing', task: 'Task', followup: 'Follow-up' }
const KIND_ICON: Record<CalendarKind, string> = { viewing: 'building', task: 'check', followup: 'phone' }

export function CalendarPage({
  leads,
  tasks,
  viewings,
  agents,
  role,
  userId,
  onOpenLead,
  onOpenTasks,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  agents: TeamMember[]
  role: Role
  userId: string | number
  onOpenLead: (leadId: string | number) => void
  /** A task with no lead opens the Tasks page. */
  onOpenTasks: () => void
}) {
  const [start, setStart] = useState(() => weekOf())
  const [scope, setScope] = useState<'mine' | 'everyone'>('mine')
  const [kinds, setKinds] = useState<CalendarKind[]>(CALENDAR_KINDS)
  const [showDone, setShowDone] = useState(true)
  const thisWeek = weekOf()
  // An agent's data is already only their own.
  const mine = role !== 'Agent' && scope === 'mine'
  const items = useMemo(() => calendarItems(leads, tasks, viewings), [leads, tasks, viewings])
  const days = buildWeek({ items, startKey: start, userId, mine, kinds, showDone })
  const summary = weekSummary(days)
  const names = useMemo(() => new Map(agents.map((member) => [String(member.id), member.name])), [agents])
  const leadIds = useMemo(() => new Set(leads.map((lead) => String(lead.id))), [leads])

  return (
    <>
      <PageHeader title="Calendar" description="Viewings, tasks and follow-ups for the week, in Dubai time.">
        <div className="cal-week-nav" role="group" aria-label="Choose week">
          <button className="outline-btn" onClick={() => setStart(addDaysToKey(start, -7))} aria-label="Previous week">
            <Icon name="chevron" size={16} className="cal-flip" />
          </button>
          <button className="outline-btn" onClick={() => setStart(thisWeek)} disabled={start === thisWeek}>
            This week
          </button>
          <button className="outline-btn" onClick={() => setStart(addDaysToKey(start, 7))} aria-label="Next week">
            <Icon name="chevron" size={16} />
          </button>
        </div>
      </PageHeader>

      <section className="panel cal-panel" aria-labelledby="cal-week-title">
        <div className="cal-toolbar">
          <div>
            <h2 id="cal-week-title">{weekTitle(start)}</h2>
            <p aria-live="polite">{summary || 'Nothing planned this week.'}</p>
          </div>
          <div className="cal-filters">
            <fieldset className="cal-kinds">
              <legend className="sr-only">Show</legend>
              {CALENDAR_KINDS.map((kind) => (
                <label key={kind} className={`cal-chip cal-chip--${kind}`}>
                  <input
                    type="checkbox"
                    checked={kinds.includes(kind)}
                    onChange={(event) =>
                      setKinds((current) =>
                        event.target.checked ? CALENDAR_KINDS.filter((k) => k === kind || current.includes(k)) : current.filter((k) => k !== kind),
                      )
                    }
                  />
                  {CALENDAR_KIND_LABELS[kind]}
                </label>
              ))}
              <label className="cal-chip">
                <input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} />
                Done
              </label>
            </fieldset>
            {role !== 'Agent' && (
              <div className="dash-day__scope" role="radiogroup" aria-label="Whose calendar">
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
        </div>

        <div className="cal-week-scroll">
          <ol className="cal-week" aria-label={`Week of ${weekTitle(start)}`}>
            {days.map((day) => (
              <li key={day.key} className={`cal-day ${day.isToday ? 'is-today' : ''}`} aria-label={`${day.weekday} ${day.date}${day.isToday ? ', today' : ''}`}>
                <header>
                  <span>{day.weekday}</span>
                  <strong>{day.date}</strong>
                  {day.isToday && <em>Today</em>}
                </header>
                {day.items.length === 0 ? (
                  <p className="cal-empty">Nothing planned</p>
                ) : (
                  <ul>
                    {day.items.map((item) => {
                      const canOpen = item.leadId != null && leadIds.has(String(item.leadId))
                      const owner = !mine && role !== 'Agent' && item.ownerId != null ? names.get(String(item.ownerId)) : undefined
                      return (
                        <li key={item.id}>
                          <button
                            className={`cal-item cal-item--${item.kind} ${item.done ? 'is-done' : ''}`}
                            onClick={() => (canOpen ? onOpenLead(item.leadId!) : item.kind === 'task' ? onOpenTasks() : undefined)}
                            disabled={!canOpen && item.kind !== 'task'}
                            aria-label={`${KIND_NAME[item.kind]} at ${formatClock(item.time)}: ${item.title}${item.subtitle ? `, ${item.subtitle}` : ''}${owner ? `, ${owner}` : ''}${item.done ? ', done' : ''}`}
                          >
                            <span className="cal-item__top">
                              <Icon name={KIND_ICON[item.kind]} size={13} />
                              <time>{formatClock(item.time)}</time>
                              <span className="cal-item__kind">{KIND_NAME[item.kind]}</span>
                            </span>
                            <strong>{item.title}</strong>
                            {item.subtitle && <small>{item.subtitle}</small>}
                            {owner && <small className="cal-item__owner">{owner}</small>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  )
}
