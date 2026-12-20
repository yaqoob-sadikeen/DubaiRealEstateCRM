'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { Lead, Role, sources, stageColors, type TaskItem, type TeamMember } from '@/data/mockData'
import { agentLoads, dashboardStats, sourceCounts, stageCounts } from '@/lib/crm-insights'
import { dubaiHour, weekRangeLabel } from '@/lib/dubai-time'
import { formatMoney } from '@/lib/money'
import { type ViewingItem } from '@/lib/crm-types'
import { Avatar, avatarOf, EmptyState, OPEN_BOARD_STAGES, type Page, PageHeader } from '@/components/desktop/shared'
import { DesktopMyDay, HotLeads } from '@/components/desktop/MyDay'

export function useGreeting() {
  const [greeting, setGreeting] = useState('Hello')
  useEffect(() => {
    const update = () => {
      const hour = dubaiHour()
      setGreeting(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
    }
    update()
    const timer = window.setInterval(update, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return greeting
}

export function Dashboard({
  role,
  userName,
  leads,
  tasks,
  viewings,
  agents,
  userId,
  coldReminders,
  onOpenLead,
  onToggleTask,
  onFollowUpTomorrow,
  overdueAction,
  onNavigate,
  onAddLead,
  targetsPanel,
}: {
  role: Role
  userName: string
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  agents: TeamMember[]
  userId: string | number
  /** "Still interested?" reminders are on (Settings → Pipeline & sources). */
  coldReminders: boolean
  onToggleTask: (task: TaskItem) => void
  onFollowUpTomorrow: (lead: Lead) => void
  /** "Move all overdue to tomorrow". */
  overdueAction?: React.ReactNode
  onOpenLead: (lead: Lead) => void
  onNavigate: (page: Page, leadsTab?: string) => void
  onAddLead: () => void
  /** Targets and leaderboard for this month. */
  targetsPanel?: React.ReactNode
}) {
  const greeting = useGreeting()
  const stats = dashboardStats(leads, new Date(), viewings)
  const bySource = sourceCounts(leads, sources)
  const maxSource = Math.max(1, ...bySource.bySource.map((item) => item.count))
  const loads = agentLoads(leads, agents)
  const maxLoad = Math.max(1, ...loads.map((agent) => agent.count))
  const stages = stageCounts(leads, OPEN_BOARD_STAGES)
  const statCards: Array<[string, string, string, string, string]> = [
    [
      'New leads this week',
      String(stats.newThisWeek),
      stats.newWeekChange === null
        ? 'Since Monday'
        : `${stats.newWeekChange >= 0 ? '+' : ''}${stats.newWeekChange}% vs last week`,
      'users',
      'navy',
    ],
    [
      'Follow-ups due today',
      String(stats.dueToday),
      stats.overdue ? `${stats.overdue} overdue` : 'None overdue',
      'phone',
      stats.overdue ? 'red' : 'navy',
    ],
    [
      'Viewings this week',
      String(stats.viewingsThisWeek),
      stats.viewingsToday ? `${stats.viewingsToday} today` : `${stats.viewingStage} leads in viewing stage`,
      'calendar',
      'gold',
    ],
    [
      'In negotiation',
      String(stats.negotiating),
      stats.negotiatingValueAED ? `≈ ${formatMoney(stats.negotiatingValueAED)}` : 'No open offers',
      'briefcase',
      'green',
    ],
  ]
  return (
    <>
      <PageHeader
        title={`${greeting}, ${userName.split(' ')[0]}`}
        description="Here’s what needs your attention today."
      >
        <span className="date-btn" aria-label="This week">
          <Icon name="calendar" /> {weekRangeLabel()}
        </span>
      </PageHeader>
      {leads.length === 0 && (
        <section className="panel mb-4">
          <EmptyState
            title="Welcome to your CRM"
            text="Add your first lead, or import a spreadsheet from the Leads page."
            action={
              <button className="primary-btn mt-2" onClick={onAddLead}>
                <Icon name="plus" /> Add lead
              </button>
            }
          />
        </section>
      )}
      <div className="stat-grid">
        {statCards.map(([label, value, note, icon, color]) => (
          <div className="stat-card" key={label}>
            <div className={`stat-icon ${color}`}>
              <Icon name={icon} />
            </div>
            <span>{label}</span>
            <strong>{value}</strong>
            <small className={color === 'red' ? 'danger' : ''}>{note}</small>
          </div>
        ))}
      </div>
      <div className="dashboard-grid">
        <DesktopMyDay
          leads={leads}
          tasks={tasks}
          viewings={viewings}
          role={role}
          userId={userId}
          coldReminders={coldReminders}
          onOpenLead={onOpenLead}
          onToggleTask={onToggleTask}
          onFollowUpTomorrow={onFollowUpTomorrow}
          overdueAction={overdueAction}
        />
        <div className="dash-side">
          <HotLeads leads={leads} viewings={viewings} role={role} onOpenLead={onOpenLead} />
        <section className="panel source-panel">
          <div className="panel-head">
            <div>
              <h2>Leads by source</h2>
              <p>Added in the last 30 days</p>
            </div>
          </div>
          <div className="source-chart">
            {bySource.bySource.map((item, i) => (
              <div className="source-bar" key={item.source}>
                <div>
                  <span>{item.source}</span>
                  <strong>{item.count}</strong>
                </div>
                <div className="bar-track">
                  <i
                    style={{
                      width: `${(item.count / maxSource) * 100}%`,
                      background: 'var(--ui-chart)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="chart-total">
            <strong>{bySource.total}</strong>
            <span>New leads in 30 days</span>
          </div>
        </section>
        </div>
        {targetsPanel && <div className="dash-targets">{targetsPanel}</div>}
        <section className="panel pipeline-snapshot">
          <div className="panel-head">
            <div>
              <h2>Pipeline snapshot</h2>
              <p>Every open lead by stage.</p>
            </div>
            <button className="text-btn" onClick={() => onNavigate('pipeline')}>
              Open pipeline <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="pipeline-bar">
            {stages.map((s) => (
              <i key={s.stage} style={{ flex: s.count || 0.15, background: stageColors[s.stage] }} />
            ))}
          </div>
          <div className="pipeline-legend">
            {stages.map((s) => (
              <div key={s.stage}>
                <i style={{ background: stageColors[s.stage] }} />
                <span>{s.stage}</span>
                <strong>{s.count}</strong>
              </div>
            ))}
          </div>
        </section>
        {role !== 'Agent' && (
          <section className="panel agent-table">
            <div className="panel-head">
              <div>
                <h2>Leads by agent</h2>
                <p>Open leads per person</p>
              </div>
              <button className="text-btn" onClick={() => onNavigate('team')}>
                View team
              </button>
            </div>
            {loads.length === 0 && <EmptyState title="No active agents yet" text="Add agents on the Team page." />}
            {loads.map((agent) => (
              <div className="agent-row" key={agent.id}>
                <Avatar name={agent.name} src={avatarOf(agents, agent.id)} />
                <div>
                  <strong>{agent.name}</strong>
                  <span>{agent.languages.slice(0, 2).join(' · ') || agent.email}</span>
                </div>
                <div className="agent-meter">
                  <i style={{ width: `${(agent.count / maxLoad) * 100}%` }} />
                </div>
                <b>{agent.count}</b>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  )
}
