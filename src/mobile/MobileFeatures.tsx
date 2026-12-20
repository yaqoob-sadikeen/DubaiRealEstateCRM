'use client'

import { useMemo, useState } from 'react'
import { AuditLog } from '../components/AuditLog'
import { ArchivedLeads } from '../components/realestate/ArchivedLeads'
import { EmailSettings } from '../components/realestate/EmailSettings'
import { FollowUpSettings } from '../components/realestate/FollowUpSettings'
import { SystemHealth } from '../components/realestate/SystemHealth'
import { LeadCaptureSettings, PortalListingsSettings, TemplatesEditor, WhatsAppConnection } from '../components/realestate/AdminSettings'
import { DealsView, type DealsShared } from '../components/realestate/DealsView'
import { PersonAvatar } from '../components/realestate/ProfilePhoto'
import { PropertiesView } from '../components/realestate/PropertiesView'
import { ReportsView } from '../components/realestate/ReportsView'
import { Icon } from '../components/Icon'
import SwipeRow from '../components/SwipeRow'
import { Lead, Role, Stage, stageColors, TaskItem } from '../data/mockData'
import {
  calendarItems,
  followUpsDue,
  monthGrid,
  monthLabel,
  shiftMonth,
  type Alert,
} from '@/lib/crm-insights'
import type { DailyCount, PropertyItem, TeamItem, TemplateItem, ViewingItem } from '@/lib/crm-types'
import { addDaysToKey, dayLabel, dubaiDayKey, formatDateTime } from '@/lib/dubai-time'
import type { StageRuleSettings } from '@/lib/stage-rules'
import type { StageChange } from '@/lib/stage-time'
import { StageRulesSettings } from '../components/realestate/StageRulesSettings'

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

const featureTitles: Record<FeatureKey, string> = {
  work: "Today's work",
  calendar: 'Calendar',
  notifications: 'Notifications',
  reports: 'Reports',
  deals: 'Deals',
  properties: 'Properties',
  audit: 'Audit log',
  templates: 'WhatsApp templates',
  email: 'Email',
  leadcapture: 'Lead capture',
  portals: 'Portal listings',
  stages: 'Automatic stages',
  archived: 'Archived leads',
  followups: 'Automatic follow-ups',
  health: 'System health',
}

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
  userEmail: string
  notify: (message: string) => void
  deals: DealsShared
  stageRules: StageRuleSettings
  onStageRulesSaved: (rules: StageRuleSettings) => void
  stageHistory: StageChange[]
  onLeadRestored: (lead: Lead) => void
  olderClosed: number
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
  onDelete,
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
  onDelete: (id: string) => void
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
          <Notifications alerts={alerts} readIds={readIds} onRead={onRead} onDelete={onDelete} openLead={openLead} />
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
        {feature === 'reports' && (
          <ReportsView
            leads={leads}
            viewings={context.viewings}
            deals={context.deals.deals}
            activityDaily={activityDaily}
            role={role}
            stageHistory={context.stageHistory}
            olderClosed={context.olderClosed}
          />
        )}
        {feature === 'deals' && <DealsView {...context.deals} />}
        {feature === 'stages' && (
          <div className="m-card p-4">
            <StageRulesSettings
              rules={context.stageRules}
              canEdit={role === 'Admin'}
              onSaved={context.onStageRulesSaved}
            />
          </div>
        )}
        {feature === 'properties' && (
          <PropertiesView
            properties={context.properties}
            setProperties={context.setProperties}
            leads={leads}
            role={role}
            userId={context.userId}
            userName={context.userName}
            userEmail={context.userEmail}
            templates={context.templates}
            onOpenLead={openLead}
            notify={context.notify}
          />
        )}
        {feature === 'archived' && role !== 'Agent' && (
          <section className="m-card p-4">
            <ArchivedLeads onRestored={context.onLeadRestored} />
          </section>
        )}
        {feature === 'audit' && role === 'Admin' && (
          <section className="m-card p-4">
            <AuditLog />
          </section>
        )}
        {feature === 'templates' && role === 'Admin' && (
          <section className="m-card p-4">
            <WhatsAppConnection />
            <TemplatesEditor templates={context.templates} onSaved={context.setTemplates} />
          </section>
        )}
        {feature === 'email' && role === 'Admin' && (
          <section className="m-card p-4">
            <EmailSettings />
          </section>
        )}
        {feature === 'followups' && role === 'Admin' && (
          <section className="m-card p-4">
            <FollowUpSettings />
          </section>
        )}
        {feature === 'health' && role === 'Admin' && (
          <section className="m-card p-4">
            <SystemHealth />
          </section>
        )}
        {feature === 'portals' && role === 'Admin' && (
          <section className="m-card p-4">
            <PortalListingsSettings />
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
  onDelete,
  openLead,
}: {
  alerts: Alert[]
  readIds: Set<string>
  onRead: (ids: string[]) => void
  onDelete: (id: string) => void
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
      {alerts.length > 0 && <p className="m-swipe-hint">Swipe a notification left to delete it.</p>}
      <section className="m-feature-list m-notification-list">
        {alerts.map((item) => (
          <SwipeRow
            key={item.id}
            label={`Notification: ${item.title}`}
            actions={[{ id: 'delete', label: 'Delete' }]}
            radius={0}
            rowColor="var(--m-card)"
            textColor="var(--m-text)"
            onCommit={() => onDelete(item.id)}
          >
            <button
              className={`notification-row ${readIds.has(item.id) ? '' : 'unread'}`}
              onClick={() => {
                onRead([item.id])
                if (item.leadId != null) openLead(item.leadId)
              }}
            >
              <span className="m-feature-icon">
                <Icon name={item.kind.includes('task') ? 'check' : 'phone'} />
              </span>
              <span>
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
                <time>{item.when}</time>
              </span>
              {!readIds.has(item.id) && <i />}
            </button>
          </SwipeRow>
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

