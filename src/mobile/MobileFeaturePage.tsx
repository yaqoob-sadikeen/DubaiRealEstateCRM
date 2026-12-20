'use client'

import { AuditLog } from '@/components/AuditLog'
import { ArchivedLeads } from '@/components/realestate/ArchivedLeads'
import { EmailSettings } from '@/components/realestate/EmailSettings'
import { FollowUpSettings } from '@/components/realestate/FollowUpSettings'
import { SystemHealth } from '@/components/realestate/SystemHealth'
import { LeadCaptureSettings, PortalListingsSettings, TemplatesEditor, WhatsAppConnection } from '@/components/realestate/AdminSettings'
import { type DealsShared, DealsView } from '@/components/realestate/DealsView'
import { PropertiesView } from '@/components/realestate/PropertiesView'
import { ReportsView } from '@/components/realestate/ReportsView'
import { Icon } from '@/components/Icon'
import SwipeRow from '@/components/SwipeRow'
import { Lead, Role, TaskItem } from '@/data/mockData'
import { type Alert, followUpsDue } from '@/lib/crm-insights'
import { type DailyCount, type PropertyItem, type TeamItem, type TemplateItem, type ViewingItem } from '@/lib/crm-types'
import { dubaiDayKey, formatDateTime } from '@/lib/dubai-time'
import { type StageRuleSettings } from '@/lib/stage-rules'
import { type StageChange } from '@/lib/stage-time'
import { StageRulesSettings } from '@/components/realestate/StageRulesSettings'
import { CalendarView, Empty, type FeatureKey } from '@/mobile/MobileFeatures'

export const featureTitles: Record<FeatureKey, string> = {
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

export function Notifications({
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

export function TodaysWork({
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
