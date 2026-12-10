'use client'

import { useMemo, useState } from 'react'
import { AuditLog } from '../components/AuditLog'
import { LeadCaptureSettings, TemplatesEditor } from '../components/realestate/AdminSettings'
import { PropertiesView } from '../components/realestate/PropertiesView'
import { Icon } from '../components/Icon'
import { Lead, Role, Stage, stageColors, sources, TaskItem } from '../data/mockData'
import {
  calendarItems,
  followUpsDue,
  isOpenLead,
  lastDays,
  monthGrid,
  monthLabel,
  shiftMonth,
  type Alert,
} from '@/lib/crm-insights'
import type { DailyCount, PropertyItem, TeamItem, TemplateItem, ViewingItem } from '@/lib/crm-types'
import { addDaysToKey, dayLabel, dubaiDayKey, formatDateTime, weekStartKey } from '@/lib/dubai-time'
import { formatMoney, toAED } from '@/lib/money'

export type FeatureKey =
  | 'work'
  | 'calendar'
  | 'notifications'
  | 'reports'
  | 'properties'
  | 'audit'
  | 'templates'
  | 'leadcapture'

const featureTitles: Record<FeatureKey, string> = {
  work: "Today's work",
  calendar: 'Calendar',
  notifications: 'Notifications',
  reports: 'Reports',
  properties: 'Properties',
  audit: 'Audit log',
  templates: 'WhatsApp templates',
  leadcapture: 'Lead capture',
}

export function MobileMore({
  role,
  userName,
  unreadAlerts,
  openFeature,
  openProfile,
  openTeam,
  openPipeline,
  onLogout,
}: {
  role: Role
  userName: string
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
      ],
    },
    { title: 'PERFORMANCE', items: [['reports', 'Reports', 'pipeline']] },
    ...(role === 'Admin'
      ? [
          {
            title: 'ADMIN',
            items: [
              ['templates', 'WhatsApp templates', 'message'],
              ['leadcapture', 'Lead capture', 'upload'],
              ['audit', 'Audit log', 'lock'],
            ] as Array<[FeatureKey, string, string]>,
          },
        ]
      : []),
  ]

  return (
    <div className="m-page m-more-page">
      <button className="m-more-profile" onClick={openProfile}>
        <span className="m-profile-mark">
          {userName
            .split(' ')
            .map((part) => part[0])
            .slice(0, 2)
            .join('')}
        </span>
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

export type FeatureContext = {
  properties: PropertyItem[]
  setProperties: React.Dispatch<React.SetStateAction<PropertyItem[]>>
  viewings: ViewingItem[]
  templates: TemplateItem[]
  setTemplates: (templates: TemplateItem[]) => void
  teams: TeamItem[]
  setTeams: (teams: TeamItem[]) => void
  userId: string | number
  userName: string
  notify: (message: string) => void
}

export function FeaturePage({
  feature,
  role,
  leads,
  tasks,
  activityDaily,
  alerts,
  readIds,
  onRead,
  openLead,
  onToggleTask,
  onBack,
  context,
}: {
  feature: FeatureKey
  role: Role
  leads: Lead[]
  tasks: TaskItem[]
  activityDaily: DailyCount[]
  alerts: Alert[]
  readIds: Set<string>
  onRead: (ids: string[]) => void
  openLead: (leadId: string | number) => void
  onToggleTask: (task: TaskItem) => void
  onBack: () => void
  context: FeatureContext
}) {
  return (
    <div className="m-feature">
      <header className="m-feature-header">
        <button onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>{featureTitles[feature]}</h1>
        <span />
      </header>
      <main>
        {feature === 'notifications' && (
          <Notifications alerts={alerts} readIds={readIds} onRead={onRead} openLead={openLead} />
        )}
        {feature === 'work' && (
          <TodaysWork
            leads={leads}
            tasks={tasks}
            viewings={context.viewings}
            openLead={openLead}
            onToggleTask={onToggleTask}
          />
        )}
        {feature === 'calendar' && (
          <CalendarView leads={leads} tasks={tasks} viewings={context.viewings} openLead={openLead} />
        )}
        {feature === 'reports' && <Reports leads={leads} activityDaily={activityDaily} role={role} />}
        {feature === 'properties' && (
          <PropertiesView
            properties={context.properties}
            setProperties={context.setProperties}
            leads={leads}
            role={role}
            userId={context.userId}
            userName={context.userName}
            templates={context.templates}
            onOpenLead={openLead}
            notify={context.notify}
          />
        )}
        {feature === 'audit' && role === 'Admin' && (
          <section className="m-card p-4">
            <AuditLog />
          </section>
        )}
        {feature === 'templates' && role === 'Admin' && (
          <section className="m-card p-4">
            <TemplatesEditor templates={context.templates} onSaved={context.setTemplates} />
          </section>
        )}
        {feature === 'leadcapture' && role === 'Admin' && (
          <section className="m-card p-4">
            <LeadCaptureSettings teams={context.teams} onTeamsChanged={context.setTeams} />
          </section>
        )}
      </main>
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="m-empty px-4 py-8 text-center text-sm text-[var(--m-muted)]">{text}</p>
}

function Notifications({
  alerts,
  readIds,
  onRead,
  openLead,
}: {
  alerts: Alert[]
  readIds: Set<string>
  onRead: (ids: string[]) => void
  openLead: (leadId: string | number) => void
}) {
  const unread = alerts.filter((item) => !readIds.has(item.id))
  return (
    <>
      {unread.length > 0 && (
        <button className="m-feature-action" onClick={() => onRead(unread.map((item) => item.id))}>
          Mark all as read
        </button>
      )}
      {alerts.length === 0 && <Empty text="You’re all caught up. Follow-up and task reminders appear here." />}
      <section className="m-feature-list">
        {alerts.map((item) => (
          <button
            className={readIds.has(item.id) ? '' : 'unread'}
            onClick={() => {
              onRead([item.id])
              if (item.leadId != null) openLead(item.leadId)
            }}
            key={item.id}
          >
            <span className="m-feature-icon">
              <Icon name={item.kind.includes('task') ? 'check' : item.kind === 'unassigned' ? 'users' : 'phone'} />
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
              <time>{item.when}</time>
            </span>
            {!readIds.has(item.id) && <i />}
          </button>
        ))}
      </section>
    </>
  )
}

function TodaysWork({
  leads,
  tasks,
  viewings,
  openLead,
  onToggleTask,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  openLead: (leadId: string | number) => void
  onToggleTask: (task: TaskItem) => void
}) {
  const followUps = followUpsDue(leads)
  const dueTasks = tasks.filter((task) => task.group === 'Overdue' || task.group === 'Today')
  const todaysViewings = viewings
    .filter((v) => v.status === 'scheduled' && dubaiDayKey(new Date(v.scheduledAt)) === dubaiDayKey())
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
  const doneToday = tasks.filter(
    (task) => task.done && task.dueAt && dubaiDayKey(new Date(task.dueAt)) === dubaiDayKey(),
  ).length
  const overdue = followUps.filter((lead) => lead.overdue).length + dueTasks.filter((t) => t.group === 'Overdue').length
  return (
    <>
      <div className="m-work-summary">
        <article>
          <strong>{followUps.length + dueTasks.length + todaysViewings.length}</strong>
          <span>To do</span>
        </article>
        <article>
          <strong>{doneToday}</strong>
          <span>Done today</span>
        </article>
        <article>
          <strong>{overdue}</strong>
          <span>Overdue</span>
        </article>
      </div>
      {followUps.length + dueTasks.length + todaysViewings.length === 0 && (
        <Empty text="Nothing due today. Enjoy the calm!" />
      )}
      {todaysViewings.length > 0 && <h3 className="m-feature-label">VIEWINGS TODAY</h3>}
      <section className="m-feature-list">
        {todaysViewings.map((viewing) => (
          <button onClick={() => openLead(viewing.leadId)} key={viewing.id}>
            <span className="m-feature-icon">
              <Icon name="calendar" />
            </span>
            <span>
              <strong>Viewing · {viewing.leadName}</strong>
              <small>
                {formatDateTime(viewing.scheduledAt)} · {viewing.propertyTitle || viewing.location}
              </small>
            </span>
            <Icon name="chevron" />
          </button>
        ))}
      </section>
      {followUps.length > 0 && <h3 className="m-feature-label">FOLLOW-UPS</h3>}
      <section className="m-feature-list">
        {followUps.map((lead) => (
          <button onClick={() => openLead(lead.id)} key={lead.id}>
            <span className="m-feature-icon">
              <Icon name="phone" />
            </span>
            <span>
              <strong>Follow up with {lead.name}</strong>
              <small>
                {lead.overdue ? 'Overdue · ' : ''}
                {formatDateTime(lead.nextFollowUpISO)}
              </small>
            </span>
            <Icon name="chevron" />
          </button>
        ))}
      </section>
      {dueTasks.length > 0 && <h3 className="m-feature-label">TASKS</h3>}
      <section className="m-feature-list">
        {dueTasks.map((task) => (
          <button onClick={() => onToggleTask(task)} key={task.id} aria-label={`Complete ${task.title}`}>
            <span className="m-feature-icon">
              <Icon name="check" />
            </span>
            <span>
              <strong>{task.title}</strong>
              <small>
                {task.group === 'Overdue' ? 'Overdue · ' : ''}
                {formatDateTime(task.dueAt)} · {task.lead}
              </small>
            </span>
          </button>
        ))}
      </section>
    </>
  )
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

const PERIODS = { 'This week': 7, 'This month': 30, '90 days': 90 } as const
type Period = keyof typeof PERIODS

function Reports({ leads, activityDaily, role }: { leads: Lead[]; activityDaily: DailyCount[]; role: Role }) {
  const [period, setPeriod] = useState<Period>('This month')
  const today = dubaiDayKey()
  const since =
    period === 'This week'
      ? weekStartKey(today)
      : period === 'This month'
        ? `${today.slice(0, 7)}-01`
        : addDaysToKey(today, -89)
  const inPeriod = (iso?: string | null) => Boolean(iso && dubaiDayKey(new Date(iso)) >= since)
  const newLeads = leads.filter((lead) => inPeriod(lead.createdAtISO))
  const won = leads.filter((lead) => lead.stage === 'Won')
  const lost = leads.filter((lead) => lead.stage === 'Lost')
  const open = leads.filter(isOpenLead)
  const conversion = won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : null
  const activities = activityDaily.filter((day) => day.date >= since).reduce((sum, day) => sum + day.count, 0)
  const week = lastDays(7).map((key) => ({ key, count: activityDaily.find((d) => d.date === key)?.count ?? 0 }))
  const maxWeek = Math.max(1, ...week.map((d) => d.count))
  const sourceRows = sources
    .map((source) => ({ source, count: newLeads.filter((lead) => lead.source === source).length }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count)
  return (
    <>
      <div className="m-report-period">
        {(Object.keys(PERIODS) as Period[]).map((item) => (
          <button className={period === item ? 'active' : ''} onClick={() => setPeriod(item)} key={item}>
            {item}
          </button>
        ))}
      </div>
      <div className="m-report-stats">
        <article className="m-card">
          <span>New leads</span>
          <strong>{newLeads.length}</strong>
          <small>{period.toLowerCase()}</small>
        </article>
        <article className="m-card">
          <span>Activities logged</span>
          <strong>{activities}</strong>
          <small>Calls, messages & meetings</small>
        </article>
        <article className="m-card">
          <span>Won deals</span>
          <strong>{won.length}</strong>
          <small>≈ {formatMoney(won.reduce((sum, lead) => sum + toAED(lead.budget, lead.currency), 0))} budget</small>
        </article>
        <article className="m-card">
          <span>Win rate</span>
          <strong>{conversion === null ? '—' : `${conversion}%`}</strong>
          <small>Won ÷ (won + lost)</small>
        </article>
      </div>
      <section className="m-card m-report-chart">
        <h2>Activity · last 7 days</h2>
        <div>
          {week.map((day) => (
            <i
              style={{ height: `${Math.max(4, (day.count / maxWeek) * 100)}%` }}
              title={`${day.count} on ${dayLabel(day.key)}`}
              key={day.key}
            />
          ))}
        </div>
        <footer>
          {week.map((day) => (
            <span key={day.key}>{dayLabel(day.key).slice(0, 3)}</span>
          ))}
        </footer>
      </section>
      <section className="m-card mt-3 p-4">
        <h2 className="mb-2 text-sm font-semibold">New leads by source · {period.toLowerCase()}</h2>
        {sourceRows.length === 0 && <p className="text-xs text-[var(--m-muted)]">No new leads in this period.</p>}
        {sourceRows.map((row) => (
          <p className="flex justify-between py-1 text-sm" key={row.source}>
            <span>{row.source}</span>
            <strong>{row.count}</strong>
          </p>
        ))}
        <p className="mt-2 text-xs text-[var(--m-muted)]">
          {open.length} open lead{open.length === 1 ? '' : 's'}
          {role === 'Agent' ? ' assigned to you' : ''} · ≈{' '}
          {formatMoney(open.reduce((sum, lead) => sum + toAED(lead.budget, lead.currency), 0))} in budgets
        </p>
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
                    {stages.map((item) => (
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

