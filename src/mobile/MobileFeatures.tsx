'use client'

import { useMemo, useState } from 'react'
import { PersonAvatar } from '@/components/realestate/ProfilePhoto'
import { Icon } from '@/components/Icon'
import { Lead, Role, Stage, stageColors, TaskItem } from '@/data/mockData'
import { calendarItems, monthGrid, monthLabel, shiftMonth } from '@/lib/crm-insights'
import { type ViewingItem } from '@/lib/crm-types'
import { addDaysToKey, dayLabel, dubaiDayKey, formatDateTime } from '@/lib/dubai-time'

export type FeatureKey =
  | 'work'
  | 'calendar'
  | 'notifications'
  | 'reports'
  | 'deals'
  | 'properties'
  | 'audit'
  | 'templates'
  | 'email'
  | 'leadcapture'
  | 'portals'
  | 'stages'
  | 'archived'
  | 'followups'
  | 'health'

export function MobileMore({
  role,
  userName,
  avatarUrl,
  unreadAlerts,
  openFeature,
  openProfile,
  openTeam,
  openPipeline,
  onLogout,
}: {
  role: Role
  userName: string
  avatarUrl: string | null
  unreadAlerts: number
  openFeature: (feature: FeatureKey) => void
  openProfile: () => void
  openTeam: () => void
  openPipeline: () => void
  onLogout: () => void
}) {
  const groups: Array<{ title: string; items: Array<[FeatureKey, string, string]> }> = [
    {
      title: 'WORKSPACE',
      items: [
        ['work', "Today's work", 'check'],
        ['calendar', 'Calendar', 'calendar'],
        ['notifications', 'Notifications', 'bell'],
        ['properties', 'Properties', 'building'],
        ['stages', 'Automatic stages', 'pipeline'],
        ...(role !== 'Agent' ? ([['archived', 'Archived leads', 'archive']] as Array<[FeatureKey, string, string]>) : []),
      ],
    },
    {
      title: 'PERFORMANCE',
      items: [
        ['deals', 'Deals', 'deal'],
        ['reports', 'Reports', 'chart'],
      ],
    },
    ...(role === 'Admin'
      ? [
          {
            title: 'ADMIN',
            items: [
              ['templates', 'WhatsApp templates', 'message'],
              ['email', 'Email', 'message'],
              ['followups', 'Automatic follow-ups', 'calendar'],
              ['leadcapture', 'Lead capture', 'upload'],
              ['portals', 'Portal listings', 'building'],
              ['health', 'System health', 'chart'],
              ['audit', 'Audit log', 'lock'],
            ] as Array<[FeatureKey, string, string]>,
          },
        ]
      : []),
  ]

  return (
    <div className="m-page m-more-page">
      <button className="m-more-profile" onClick={openProfile}>
        <PersonAvatar name={userName} src={avatarUrl} className="m-profile-mark" />
        <span>
          <strong>{userName}</strong>
          <small>{role}</small>
        </span>
        <Icon name="chevron" />
      </button>
      <button className="m-more-team-link" onClick={openPipeline}>
        <Icon name="pipeline" /> Pipeline <Icon name="chevron" />
      </button>
      {role !== 'Agent' && (
        <button className="m-more-team-link" onClick={openTeam}>
          <Icon name="briefcase" /> Manage team <Icon name="chevron" />
        </button>
      )}
      {groups.map((group) => (
        <section className="m-more-group" key={group.title}>
          <h2>{group.title}</h2>
          <div className="m-card">
            {group.items.map(([key, label, icon]) => (
              <button onClick={() => openFeature(key)} key={key}>
                <span>
                  <Icon name={icon} />
                </span>
                <strong>{label}</strong>
                {key === 'notifications' && unreadAlerts > 0 && <em>{unreadAlerts}</em>}
                <Icon name="chevron" />
              </button>
            ))}
          </div>
        </section>
      ))}
      <button className="m-more-logout" onClick={onLogout}>
        <Icon name="logout" /> Sign out
      </button>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="m-empty px-4 py-8 text-center text-sm text-[var(--m-muted)]">{text}</p>
}

/** Month view of follow-ups and tasks; also used as the "Calendar" mode of the Leads tab. */
export function CalendarView({
  leads,
  tasks,
  viewings = [],
  openLead,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings?: ViewingItem[]
  openLead: (leadId: string | number) => void
}) {
  const today = dubaiDayKey()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selected, setSelected] = useState(today)
  const [view, setView] = useState<'Month' | 'Agenda'>('Month')
  const items = useMemo(() => calendarItems(leads, tasks, viewings), [leads, tasks, viewings])
  const byDay = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of items) map.set(item.dayKey, (map.get(item.dayKey) ?? 0) + 1)
    return map
  }, [items])
  const shown =
    view === 'Month'
      ? items.filter((item) => item.dayKey === selected)
      : items.filter((item) => item.dayKey >= today && item.dayKey <= addDaysToKey(today, 13) && !item.done)
  return (
    <>
      <div className="m-calendar-switch">
        {(['Month', 'Agenda'] as const).map((item) => (
          <button className={view === item ? 'active' : ''} onClick={() => setView(item)} key={item}>
            {item}
          </button>
        ))}
      </div>
      {view === 'Month' && (
        <section className="m-calendar-card m-card">
          <header>
            <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
              ‹
            </button>
            <strong>{monthLabel(month)}</strong>
            <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
              ›
            </button>
          </header>
          <div className="m-calendar-grid">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (
              <b key={`${day}-${index}`}>{day}</b>
            ))}
            {monthGrid(month).map((key) => (
              <button
                className={key === selected ? 'active' : key.slice(0, 7) !== month ? 'muted' : ''}
                onClick={() => {
                  setSelected(key)
                  if (key.slice(0, 7) !== month) setMonth(key.slice(0, 7))
                }}
                aria-label={`${dayLabel(key)}${byDay.get(key) ? `, ${byDay.get(key)} items` : ''}`}
                aria-current={key === today ? 'date' : undefined}
                key={key}
              >
                {Number(key.slice(8))}
                {byDay.has(key) && <i />}
              </button>
            ))}
          </div>
        </section>
      )}
      <h3 className="m-feature-label">
        {view === 'Month' ? dayLabel(selected).toUpperCase() : 'NEXT 14 DAYS'} · {shown.length}{' '}
        {shown.length === 1 ? 'ITEM' : 'ITEMS'}
      </h3>
      {shown.length === 0 && <Empty text="Nothing scheduled." />}
      <section className="m-feature-list">
        {shown.map((item) => (
          <button
            className={item.done ? 'is-done' : ''}
            onClick={() => item.leadId != null && openLead(item.leadId)}
            key={item.id}
          >
            <span className="m-feature-icon">
              <Icon name={item.kind === 'task' ? 'check' : item.kind === 'viewing' ? 'calendar' : 'phone'} />
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>
                {view === 'Agenda' ? formatDateTime(item.at) : formatDateTime(item.at).split(', ').pop()} ·{' '}
                {item.subtitle}
              </small>
            </span>
            {item.leadId != null && <Icon name="chevron" />}
          </button>
        ))}
      </section>
    </>
  )
}

export function LeadBoard({
  leads,
  openLead,
  moveLead,
}: {
  leads: Lead[]
  openLead: (lead: Lead) => void
  moveLead: (lead: Lead, stage: Stage) => void
}) {
  const stages = (Object.keys(stageColors) as Stage[]).filter((stage) => stage !== 'Lost')
  const [expanded, setExpanded] = useState<Stage | null>(null)
  return (
    <div className="m-compact-board">
      {stages.map((stage) => {
        const stageLeads = leads.filter((lead) => lead.stage === stage)
        const visible = expanded === stage ? stageLeads : stageLeads.slice(0, 4)
        return (
          <section key={stage}>
            <header>
              <i style={{ background: stageColors[stage] }} />
              <h2>{stage}</h2>
              <span>{stageLeads.length}</span>
            </header>
            <div className="m-card">
              {visible.map((lead) => (
                <article key={lead.id}>
                  <button onClick={() => openLead(lead)}>
                    <span className="m-feature-flag">{lead.flag}</span>
                    <span>
                      <strong>{lead.name}</strong>
                      <small>{lead.source}</small>
                    </span>
                    <Icon name="chevron" />
                  </button>
                  <select
                    aria-label={`Move ${lead.name}`}
                    value={lead.stage}
                    onChange={(event) => moveLead(lead, event.target.value as Stage)}
                  >
                    {/* Won comes from "Convert to deal". */}
                    {stages
                      .filter((item) => item !== 'Won' || item === lead.stage)
                      .map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                  </select>
                </article>
              ))}
              {stageLeads.length === 0 && <p>No leads</p>}
              {stageLeads.length > 4 && (
                <button className="m-load-more" onClick={() => setExpanded(expanded === stage ? null : stage)}>
                  {expanded === stage ? 'Show fewer' : `Show all ${stageLeads.length}`}
                </button>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
