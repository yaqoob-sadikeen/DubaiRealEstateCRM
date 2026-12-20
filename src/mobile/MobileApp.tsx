'use client'

import Image from 'next/image'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { OLDER_TAB, RECENT_CLOSED_DAYS } from '@/lib/lead-window'
import {
  olderLeadsAction,
  archiveLeadAction,
  deleteLeadPropertyAction,
  saveActivityAction,
  saveLeadPropertyAction,
  saveTaskAction,
  setTaskStatusAction,
  uploadProtectedDocumentAction,
} from '@/lib/crm-actions'
import { Icon } from '../components/Icon'
import { sendPasswordReset } from '@/lib/firebase-client'
import {
  countryByIso,
  countryByName,
  countryForNationality,
  nationalityFlag,
} from '../data/countries'
import { CountryPicker } from '../components/CountryPicker'
import { useCountryPair } from '@/lib/use-country-pair'
import {
  DueDateTimePicker,
  dueFromISO,
  dueToISO,
  type DueValue,
  formatDueLabel,
  groupForDue,
} from '../components/DueDateTimePicker'
import {
  areas,
  languages,
  Lead,
  Role,
  sources,
  Stage,
  stageColors,
  TaskItem,
  TeamMember,
} from '../data/mockData'
import { CalendarView, FeatureKey, FeaturePage, LeadBoard, MobileMore } from './MobileFeatures'
import { hierarchyOf, managerOf } from '@/lib/hierarchy'
import {
  assignableMembers,
  dashboardStats,
  openTasksByAssignee,
  ownerLabel,
  regroupTasks,
  sourceCounts,
  stageCounts,
  type Alert,
} from '@/lib/crm-insights'
import type {
  ActivityKind,
  DailyCount,
  LeadActivity,
  LeadProperty,
  PropertyItem,
  TeamItem,
  TemplateItem,
  ViewingItem,
} from '@/lib/crm-types'
import { DuplicateNotice, useDuplicateCheck } from '../components/realestate/DuplicateNotice'
import { MatchingProperties, ViewingsPanel } from '../components/realestate/LeadPanels'
import { BellButton } from '../components/BellButton'
import { TaskTick } from '../components/TaskTick'
import { GlassRadio } from '../components/GlassRadio'
import { WhatsAppComposer } from '../components/realestate/WhatsAppComposer'
import { EmailComposer } from '../components/realestate/EmailComposer'
import { PersonAvatar, ProfilePhotoEditor } from '../components/realestate/ProfilePhoto'
import { ACTIVITY_LABELS, DOCUMENT_TYPE_LABELS } from '@/lib/crm-types'
import {
  addDaysToKey,
  dayLabel,
  defaultTaskDue,
  dubaiDayKey,
  dubaiHour,
  dubaiParts,
  formatClock,
  formatDateTime,
  formatRelative,
  isoFromDubai,
  longDayLabel,
} from '@/lib/dubai-time'
import { formatBudget, formatMoney, toAED } from '@/lib/money'
import { kycComplete } from '@/lib/compliance'
import { ConvertToDeal, DealForm, LeadDeals, type DealsShared } from '../components/realestate/DealsView'
import { KycPanel } from '../components/realestate/KycPanel'
import { NotificationSettings } from '../components/realestate/NotificationSettings'
import type { OpenTarget } from '@/lib/notifications'
import { useLeadDetail, usePinnedLeads } from '@/lib/use-lead-detail'
import {
  CALL_OUTCOMES,
  callNotes,
  callOutcome,
  readPendingCall,
  rememberCall,
  setCallUser,
  shouldAskAboutCall,
  writePendingCall,
  type CallOutcome,
  type PendingCall,
} from '@/lib/call-log'
import { buildMyDay, daySummary, type DayEntry } from '@/lib/my-day'
import type { StageChange } from '@/lib/stage-time'
import type { TargetItem } from '@/lib/targets'
import { TargetsPanel } from '../components/realestate/TargetsPanel'
import { DuplicateLeads } from '../components/realestate/DuplicateLeads'
import { ContactButton } from '../components/ContactButton'
import { CalendarLink } from '../components/realestate/CalendarLink'
import { SignedInDevices, SignOutEverywhere } from '../components/realestate/SignedInDevices'
import { TwoStepSettings } from '../components/realestate/TwoStepSettings'
import { TextSizeSetting } from '../components/realestate/TextSizeSetting'
import { FollowUpStatus } from '../components/realestate/FollowUpStatus'
import { MoveOverdue } from '../components/realestate/MoveOverdue'
import { NoteInput, NoteText } from '../components/NoteInput'
import { ListSkeleton, TimelineSkeleton } from '../components/Skeleton'
import { useMentionable } from '@/lib/use-mentionable'
import type { FollowUpSequence } from '@/lib/follow-up-sequence'
import { PullToRefresh } from './PullToRefresh'
import { byScore, leadScore, scoreMap, type LeadScore } from '@/lib/lead-score'
import { LeadScoreBadge } from '../components/realestate/LeadScoreBadge'
import {
  withAutomation,
  withStageNotice,
  withTimelineEntries,
  type LeadAutomation,
  type StageRuleSettings,
} from '@/lib/stage-rules'

type MobilePage = 'home' | 'leads' | 'tasks' | 'pipeline' | 'team' | 'settings' | 'profile' | 'more'
type Sheet = 'quick' | 'filters' | 'log' | 'lead' | 'task' | 'note' | 'edit' | 'actions' | 'lost' | 'convert' | null
type LeadFilters = { stage: string; source: string; agentId: string; overdue: boolean }

type MobileAppProps = {
  leads: Lead[]
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  role: Role
  userId: string | number
  userName: string
  userEmail: string
  /** The signed-in person's profile picture. */
  avatarUrl: string | null
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  teamMembers: TeamMember[]
  activityDaily: DailyCount[]
  alerts: Alert[]
  readIds: Set<string>
  onReadAlerts: (ids: string[]) => void
  /** Deletes a notification (swiped away) on this device. */
  onDeleteAlert: (id: string) => void
  onAddUser: (name: string, email: string, role: Role, managerId: string | number | null) => Promise<string | null>
  onUpdateTeamMember: (member: TeamMember) => void
  onSetManager: (agent: TeamMember, manager: TeamMember | null) => Promise<void>
  onPersistLead: (lead: Lead, successMessage: string) => Promise<boolean>
  onLocalLeadUpdate: (lead: Lead) => void
  onArchived: (lead: Lead) => void
  onRefresh: () => Promise<boolean>
  onLogout: () => void
  properties: PropertyItem[]
  setProperties: React.Dispatch<React.SetStateAction<PropertyItem[]>>
  viewings: ViewingItem[]
  setViewings: React.Dispatch<React.SetStateAction<ViewingItem[]>>
  templates: TemplateItem[]
  setTemplates: (templates: TemplateItem[]) => void
  teams: TeamItem[]
  setTeams: (teams: TeamItem[]) => void
  /** Which automatic stage changes are on (going-cold reminders in My day, Settings). */
  stageRules: StageRuleSettings
  onStageRulesSaved: (rules: StageRuleSettings) => void
  stageHistory: StageChange[]
  targets: TargetItem[]
  onTargetsSaved: (targets: TargetItem[]) => void
  onLeadsMerged: (lead: Lead, duplicateId: Lead['id']) => void
  /** An archived lead brought back (More → Archived leads). */
  onLeadRestored: (lead: Lead) => void
  /** Won/lost leads older than the window, left on the server. */
  olderClosed: number
  /** Puts a lead in the list (fetching it by id if needed); false when it isn't available. */
  onEnsureLead: (target: Lead | string | number) => Promise<boolean>
  /** Deals and their shared screen props (from the desktop shell). */
  dealProps: DealsShared
  /** Changes made offline that haven't been sent yet. */
  pendingChanges: number
  /** Sample-data demo login (no notifications). */
  demo: boolean
  /** A lead or screen to open, from a tapped notification. */
  openTarget: OpenTarget | null
  onOpenTargetHandled: () => void
  /** The automatic follow-up steps (the line on a lead's timeline). */
  followUpSequence: FollowUpSequence | null
  /** When the data on screen was last loaded ("Updated 2 min ago"). */
  lastSynced: number
  /** After "Move all overdue to tomorrow". */
  onMoved: (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => void
}

const titles: Record<MobilePage, string> = {
  home: 'Home',
  leads: 'Leads',
  tasks: 'My tasks',
  pipeline: 'Pipeline',
  team: 'Team',
  settings: 'Settings',
  profile: 'Profile',
  more: 'More',
}

const ALL_STAGES = Object.keys(stageColors) as Stage[]
const LOST_REASONS = [
  'Budget mismatch',
  'Purchased elsewhere',
  'Unable to contact',
  'Timeline changed',
  'Not interested',
  'Duplicate enquiry',
]
const LOG_TYPES: ActivityKind[] = ['call', 'whatsapp', 'email', 'meeting', 'viewing', 'note']
const ACTIVITY_ICONS: Record<ActivityKind, string> = {
  note: 'edit',
  call: 'phone',
  whatsapp: 'message',
  email: 'message',
  meeting: 'calendar',
  viewing: 'calendar',
}

const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)
/** Copies a team member's identity onto a lead as its owner. */
const withAgent = (lead: Lead, member: TeamMember): Lead => ({
  ...lead,
  agent: member.name,
  agentId: member.id,
})
const whatsappLink = (lead: Lead) => `https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`
const telLink = (lead: Lead) => `tel:${lead.phone.replace(/\s/g, '')}`
const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
/** Tomorrow at 10:00 Dubai time (used by "Snooze"). */
const tomorrowMorning = () => isoFromDubai(addDaysToKey(dubaiDayKey(), 1), '10:00')

function MobileBudget({ lead }: { lead: Lead }) {
  if (!lead.budget) return <span className="m-budget-value">—</span>
  return (
    <span className="m-budget-value">
      <strong>{formatMoney(lead.budget, lead.currency)}</strong>
      {lead.currency !== 'AED' && <small>≈ {formatMoney(toAED(lead.budget, lead.currency))}</small>}
    </span>
  )
}

function MobileBadge({ stage }: { stage: Stage }) {
  return (
    <span className="m-stage" style={{ color: stageColors[stage], background: `${stageColors[stage]}18` }}>
      <i style={{ background: stageColors[stage] }} />
      {stage}
    </span>
  )
}

function MobileAvatar({ name, src }: { name: string; src?: string | null }) {
  return <PersonAvatar name={name} src={src} className="m-avatar" />
}

/** Who a lead is assigned to (an agent, a manager or yourself), keyed by id. Every lead has someone. */
function MobileAgentSelect({
  value,
  agents,
  onChange,
  label,
}: {
  value: string | number | null | undefined
  agents: TeamMember[]
  onChange: (agent: TeamMember) => void
  label: string
}) {
  const options = assignableMembers(agents)
  const current = value != null ? String(value) : ''
  return (
    <div className="m-agent-picker">
      <Icon name="users" size={16} />
      <select
        aria-label={label}
        value={current}
        onChange={(event) => {
          const member = options.find((m) => String(m.id) === event.target.value)
          if (member) onChange(member)
        }}
        className="min-w-0 flex-1 bg-transparent outline-none"
      >
        {!current && (
          <option value="" disabled>
            Choose who owns this lead
          </option>
        )}
        {current && !options.some((m) => String(m.id) === current) && (
          <option value={current}>Current owner (inactive)</option>
        )}
        {options.map((member) => (
          <option value={String(member.id)} key={member.id}>
            {ownerLabel(member, options)}
          </option>
        ))}
      </select>
    </div>
  )
}

function BottomSheet({
  title,
  onClose,
  children,
  full = false,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  full?: boolean
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <>
      <button className="m-sheet-scrim" onClick={onClose} aria-label="Close sheet" />
      <section className={`m-sheet ${full ? 'm-sheet-full' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="m-sheet-grab" />
        <header>
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="m-sheet-body">{children}</div>
      </section>
    </>
  )
}

function OfflineBanner({ online, pending, onRetry }: { online: boolean; pending: number; onRetry: () => void }) {
  return (
    <div className="m-offline" role="status">
      <Icon name="lock" size={16} />
      <span>
        {!online && <strong>You’re offline. </strong>}
        {!online ? 'Calls, notes and task ticks are kept on this phone' : ''}
        {pending > 0 ? `${online ? '' : '; '}${pending} waiting to sync.` : !online ? '; other changes need a connection.' : ''}
      </span>
      <button onClick={onRetry}>Retry</button>
    </div>
  )
}

function InstallBanner() {
  const [prompt, setPrompt] = useState<Event | null>(null)
  const [visible, setVisible] = useState(false)
  const [ios, setIos] = useState(false)

  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const standalone = window.matchMedia('(display-mode: standalone)').matches
    const dismissed = localStorage.getItem('svish-install-dismissed') === '1'
    setIos(isIos)
    setVisible(isIos && !standalone && !dismissed)
    const handler = (event: Event) => {
      event.preventDefault()
      setPrompt(event)
      if (!dismissed) setVisible(true)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (!visible) return null
  const install = async () => {
    if (!prompt) return
    await (prompt as Event & { prompt: () => Promise<void> }).prompt()
    setVisible(false)
  }
  return (
    <aside className="m-install">
      <Image src="/icon-192.png" alt="" width={48} height={48} unoptimized />
      <div>
        <strong>Install Svish CRM</strong>
        <span>{ios ? 'Tap Share, then Add to Home Screen.' : 'Keep your workspace one tap away.'}</span>
      </div>
      {!ios && <button onClick={install}>Install</button>}
      <button
        className="m-install-close"
        onClick={() => {
          localStorage.setItem('svish-install-dismissed', '1')
          setVisible(false)
        }}
        aria-label="Dismiss"
      >
        <Icon name="x" size={16} />
      </button>
    </aside>
  )
}

const greeting = (now = new Date()) => {
  const hour = dubaiHour(now)
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

/** "2:30 PM" for today; "Yesterday" or "Tue, 8 Dec" for earlier days; "3 h ago" for new leads. */
function dayEntryWhen(entry: DayEntry) {
  if (!entry.at) return ''
  if (entry.kind === 'new-lead' || entry.kind === 'cold-lead') return formatRelative(entry.at)
  const { date, time } = dubaiParts(new Date(entry.at))
  return date === dubaiDayKey() ? formatClock(time) : dayLabel(date)
}

const DAY_ICONS: Record<DayEntry['kind'], string> = {
  viewing: 'calendar',
  followup: 'phone',
  task: 'check',
  'new-lead': 'users',
  'cold-lead': 'bell',
}

function DayRow({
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

type ColdActions = { followUp: (lead: Lead) => void; markLost: (lead: Lead) => void }

/** Overdue items, today's agenda in time order, uncontacted new leads and leads going cold. */
function MyDayPanel({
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

function MobileHome({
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

function SwipeLeadCard({
  lead,
  openLead,
  openActions,
  score,
}: {
  lead: Lead
  openLead: (lead: Lead) => void
  openActions: (lead: Lead) => void
  score?: LeadScore
}) {
  const touchX = useRef(0)
  const [offset, setOffset] = useState(0)
  const endSwipe = () => {
    if (offset > 75) {
      rememberCall(lead)
      window.location.href = telLink(lead)
    }
    if (offset < -75) openActions(lead)
    setOffset(0)
  }
  return (
    <div className="m-swipe-wrap">
      <div className="m-swipe-call">
        <Icon name="phone" /> Call
      </div>
      <div className="m-swipe-more">
        Actions <Icon name="more" />
      </div>
      <button
        className="m-lead-card"
        style={{ transform: `translateX(${offset}px)` }}
        onTouchStart={(event) => {
          touchX.current = event.touches[0].clientX
        }}
        onTouchMove={(event) =>
          setOffset(Math.max(-110, Math.min(110, event.touches[0].clientX - touchX.current)))
        }
        onTouchEnd={endSwipe}
        onClick={() => Math.abs(offset) < 5 && openLead(lead)}
      >
        <div className="m-lead-top">
          <div>
            <span className="m-flag">{lead.flag}</span>
            <strong>{lead.name}</strong>
            <LeadScoreBadge score={score} className="ml-1.5" />
          </div>
          <MobileBadge stage={lead.stage} />
        </div>
        <div className="m-lead-meta">
          <span>
            Budget <MobileBudget lead={lead} />
          </span>
          <span>
            Purpose <b>{lead.purpose}</b>
          </span>
        </div>
        <div className="m-lead-bottom">
          <span>
            {lead.agentId && <MobileAvatar name={lead.agent} />}
            {lead.agent}
          </span>
          <span className={lead.overdue ? 'is-overdue' : ''}>
            <Icon name="calendar" size={16} />
            {formatDateTime(lead.nextFollowUpISO)}
          </span>
        </div>
      </button>
    </div>
  )
}

function MobileLeads({
  leads,
  tasks,
  viewings,
  role,
  currentUserId,
  filters,
  openLead,
  openFilters,
  openActions,
  moveLead,
  onRefresh,
  olderClosed,
}: {
  leads: Lead[]
  tasks: TaskItem[]
  viewings: ViewingItem[]
  role: Role
  currentUserId: string | number
  filters: LeadFilters
  /** Won/lost leads older than the window, fetched from the server (the "Older closed" chip). */
  olderClosed: number
  openLead: (lead: Lead) => void
  openFilters: () => void
  openActions: (lead: Lead) => void
  moveLead: (lead: Lead, stage: Stage) => void
  onRefresh: () => Promise<boolean>
}) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState('All')
  const [visible, setVisible] = useState(15)
  const [refreshing, setRefreshing] = useState(false)
  const [mode, setMode] = useState<'List' | 'Board' | 'Calendar'>('List')
  const [sort, setSort] = useState<'hot' | 'newest'>('hot')
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  const older = view === OLDER_TAB
  const [olderList, setOlderList] = useState<{ leads: Lead[]; total: number; page: number; error?: string } | null>(null)
  const [olderBusy, setOlderBusy] = useState(false)
  const loadOlder = useCallback(
    async (page: number) => {
      setOlderBusy(true)
      const result = await olderLeadsAction({ query, stage: filters.stage, source: filters.source, page, pageSize: 20 })
      setOlderBusy(false)
      setOlderList((current) =>
        !result.ok
          ? { leads: current?.leads ?? [], total: current?.total ?? 0, page, error: result.error }
          : { leads: page === 1 ? result.data.leads : [...(current?.leads ?? []), ...result.data.leads], total: result.data.total, page },
      )
    },
    [query, filters.stage, filters.source],
  )
  // Older closed leads: the first page whenever the search or filters change (after typing pauses).
  useEffect(() => {
    if (!older) return
    const timer = setTimeout(() => void loadOlder(1), query ? 300 : 0)
    return () => clearTimeout(timer)
  }, [older, loadOlder, query])
  const touchY = useRef(0)
  const sentinel = useRef<HTMLDivElement>(null)
  const text = query.trim().toLowerCase()
  const digits = query.replace(/\D/g, '')
  const matching = leads.filter((lead) => {
    const matchesSearch =
      !text ||
      lead.name.toLowerCase().includes(text) ||
      lead.email.toLowerCase().includes(text) ||
      (digits.length >= 3 && lead.phone.replace(/\D/g, '').includes(digits))
    const matchesView =
      view === 'All' ||
      (view === 'My leads' && sameId(lead.agentId, currentUserId)) ||
      (view === 'Overdue' && lead.overdue)
    const matchesFilters =
      (filters.stage === 'All stages' || lead.stage === filters.stage) &&
      (filters.source === 'All sources' || lead.source === filters.source) &&
      (!filters.agentId || sameId(lead.agentId, filters.agentId)) &&
      (!filters.overdue || lead.overdue)
    return matchesSearch && matchesView && matchesFilters
  })
  // Hottest first puts the best prospects on top; Won and Lost go last.
  const filtered = sort === 'hot' ? byScore(matching, scores) : matching
  useEffect(() => setVisible(15), [query, view, filters, sort])
  // Load more as the end of the list scrolls into view (one observer, cleaned up).
  useEffect(() => {
    const node = sentinel.current
    if (!node || visible >= filtered.length) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisible((count) => count + 15)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [visible, filtered.length, mode])
  const refresh = async () => {
    setRefreshing(true)
    await onRefresh()
    setRefreshing(false)
  }
  return (
    <div
      className="m-page m-leads-page"
      onTouchStart={(event) => {
        touchY.current = window.scrollY === 0 ? event.touches[0].clientY : -1
      }}
      onTouchEnd={(event) => {
        if (touchY.current >= 0 && window.scrollY === 0 && event.changedTouches[0].clientY - touchY.current > 90) {
          void refresh()
        }
      }}
    >
      {refreshing && (
        <div className="m-refresh" role="status">
          <span />
          Refreshing leads…
        </div>
      )}
      <div className="m-view-switch-glass">
        <GlassRadio label="Leads view" options={['List', 'Board', 'Calendar'] as const} value={mode} onChange={setMode} />
      </div>
      {mode === 'Board' && <LeadBoard leads={filtered} openLead={openLead} moveLead={moveLead} />}
      {mode === 'Calendar' && (
        <div className="m-inline-calendar">
          <CalendarView
            leads={filtered}
            tasks={tasks}
            viewings={viewings}
            openLead={(id) => {
              const lead = leads.find((item) => sameId(item.id, id))
              if (lead) openLead(lead)
            }}
          />
        </div>
      )}
      {mode === 'List' && (
        <>
          <div className="m-search">
            <Icon name="search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, email or phone"
              aria-label="Search leads"
            />
            <button onClick={openFilters} aria-label="Open filters">
              <Icon name="filter" />
            </button>
          </div>
          <div className="m-view-chips">
            {['All', 'My leads', 'Overdue', ...(olderClosed > 0 ? [OLDER_TAB] : [])].map((item) => (
              <button className={view === item ? 'active' : ''} onClick={() => setView(item)} key={item}>
                {item}
                {item === OLDER_TAB ? ` (${olderClosed})` : ''}
              </button>
            ))}
          </div>
          {older && (
            <div className="m-older-leads">
              <p className="m-swipe-hint">
                Won and lost leads last changed more than {RECENT_CLOSED_DAYS} days ago, most recently closed first.
              </p>
              {olderList?.error && <p className="m-empty text-sm">{olderList.error}</p>}
              {!olderList && <p className="m-empty py-6 text-center text-sm text-[var(--m-muted)]">Loading older leads…</p>}
              {olderList && olderList.leads.length === 0 && !olderList.error && (
                <p className="m-empty py-8 text-center text-sm text-[var(--m-muted)]">No older leads match.</p>
              )}
              <div className="m-lead-list">
                {(olderList?.leads ?? []).map((lead) => (
                  <SwipeLeadCard lead={lead} openLead={openLead} openActions={openActions} score={undefined} key={lead.id} />
                ))}
              </div>
              {olderList && olderList.leads.length < olderList.total && (
                <button className="m-load-more" disabled={olderBusy} onClick={() => void loadOlder(olderList.page + 1)}>
                  {olderBusy ? 'Loading…' : `Load more older leads (${olderList.total - olderList.leads.length} more)`}
                </button>
              )}
            </div>
          )}
          <div className="m-sort-row" hidden={older}>
            <p className="m-swipe-hint">Swipe right to call · Swipe left for actions · Pull down to refresh</p>
            <label className="m-sort">
              <span>Sort</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as 'hot' | 'newest')} aria-label="Sort leads">
                <option value="hot">Hottest first</option>
                <option value="newest">Newest first</option>
              </select>
            </label>
          </div>
          {filtered.length === 0 && !older && (
            <p className="m-empty py-8 text-center text-sm text-[var(--m-muted)]">
              {leads.length === 0 ? 'No leads yet. Tap + to add one.' : 'No leads match.'}
            </p>
          )}
          <div className="m-lead-list" hidden={older}>
            {filtered.slice(0, visible).map((lead) => (
              <SwipeLeadCard
                lead={lead}
                openLead={openLead}
                openActions={openActions}
                score={scores.get(String(lead.id))}
                key={lead.id}
              />
            ))}
          </div>
          {visible < filtered.length && !older && (
            <button className="m-load-more" onClick={() => setVisible((count) => count + 15)}>
              Load more leads ({filtered.length - visible} more)
            </button>
          )}
          <div className="m-scroll-sentinel" ref={sentinel} />
        </>
      )}
    </div>
  )
}

function MobileLeadDetail({
  lead,
  leads,
  role,
  agents,
  tasks,
  setTasks,
  currentUserId,
  pinned,
  onTogglePin,
  onBack,
  onSaveLead,
  onLocalUpdate,
  onArchived,
  onLeadsMerged,
  online,
  notify,
  properties,
  viewings,
  setViewings,
  templates,
  userName,
  dealProps,
  loggedCall,
  followUpSequence,
}: {
  lead: Lead
  leads: Lead[]
  dealProps: DealsShared
  followUpSequence: FollowUpSequence | null
  /** A call just logged from the "How did the call go?" sheet. */
  loggedCall: { leadId: string | number; activity: LeadActivity; automation?: LeadAutomation } | null
  properties: PropertyItem[]
  viewings: ViewingItem[]
  setViewings: React.Dispatch<React.SetStateAction<ViewingItem[]>>
  templates: TemplateItem[]
  userName: string
  role: Role
  agents: TeamMember[]
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  currentUserId: string | number
  pinned: boolean
  onTogglePin: () => void
  onBack: () => void
  onSaveLead: (lead: Lead, message: string) => Promise<boolean>
  onLocalUpdate: (lead: Lead) => void
  onArchived: (lead: Lead) => void
  onLeadsMerged: (lead: Lead, duplicateId: Lead['id']) => void
  online: boolean
  notify: (message: string) => void
}) {
  const { detail, setDetail, error: detailError, loading, reload } = useLeadDetail(lead.id)
  /** Every colleague's name (and those who can open this lead), to highlight @mentions in notes. */
  const mentionPeople = useMentionable(lead, agents, currentUserId)
  const memberNames = useMemo(
    () => [...agents.map((member) => member.name), ...mentionPeople.map((person) => person.name)],
    [agents, mentionPeople],
  )
  const [tab, setTab] = useState('Overview')
  const [composerOpen, setComposerOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const [sheet, setSheet] = useState<'log' | 'edit' | 'followup' | 'lost' | 'property' | null>(null)
  const [logType, setLogType] = useState<ActivityKind>('call')
  const [property, setProperty] = useState<LeadProperty | null>(null)
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [documentType, setDocumentType] = useState('passport')
  const [uploading, setUploading] = useState(false)
  const leadTasks = tasks.filter((task) => sameId(task.leadId, lead.id))
  const canManage = role !== 'Agent'

  const openLog = (type: ActivityKind) => {
    setLogType(type)
    setSheet('log')
  }
  // A call logged from the call sheet while this lead is open: show it in the timeline.
  useEffect(() => {
    if (!loggedCall || !sameId(loggedCall.leadId, lead.id)) return
    setDetail((current) =>
      current && !current.activities.some((item) => item.id === loggedCall.activity.id)
        ? { ...current, activities: withTimelineEntries(current.activities, loggedCall.activity, loggedCall.automation) }
        : current,
    )
  }, [loggedCall, lead.id, setDetail])
  const onActivitySaved = (activity: LeadActivity, nextISO: string | null, automation?: LeadAutomation) => {
    setDetail((current) =>
      current ? { ...current, activities: withTimelineEntries(current.activities, activity, automation) } : current,
    )
    const last =
      !lead.lastContactedISO || activity.occurredAt > lead.lastContactedISO ? activity.occurredAt : lead.lastContactedISO
    onLocalUpdate(
      withAutomation(
        {
          ...lead,
          lastContactedISO: last,
          lastContacted: formatRelative(last),
          ...(nextISO ? { nextFollowUpISO: nextISO, nextFollowUp: formatDateTime(nextISO), overdue: false } : {}),
        },
        automation,
      ),
    )
    setSheet(null)
    notify(withStageNotice(`${ACTIVITY_LABELS[activity.type]} logged`, automation))
  }
  const toggleTask = async (task: TaskItem) => {
    setTasks((items) =>
      regroupTasks(items.map((item) => (sameId(item.id, task.id) ? { ...item, done: !task.done } : item))),
    )
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      notify(result.error)
      setTasks((items) => items.map((item) => (sameId(item.id, task.id) ? task : item)))
    }
  }

  return (
    <div className="m-detail">
      <header className="m-detail-header">
        <div className="m-detail-name">
          <button onClick={onBack} aria-label="Back">
            ‹
          </button>
          <div>
            <strong>
              {lead.flag} {lead.name}
            </strong>
            <select
              aria-label="Stage"
              value={lead.stage}
              onChange={(event) => {
                const stage = event.target.value as Stage
                if (stage === 'Lost') return setSheet('lost')
                void onSaveLead({ ...lead, stage, lostReason: null }, `Moved to ${stage}`)
              }}
            >
              {/* Won comes from "Convert to deal", never from this list. */}
              {ALL_STAGES.filter((stage) => stage !== 'Won' || lead.stage === 'Won').map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </div>
          <button onClick={onTogglePin} aria-label={pinned ? 'Unpin lead' : 'Pin lead'} aria-pressed={pinned}>
            {pinned ? '★' : '☆'}
          </button>
        </div>
        <div className="m-detail-contact">
          <ContactButton kind="call" label="Call" href={telLink(lead)} onClick={() => rememberCall(lead)} />
          <ContactButton kind="whatsapp" label="WhatsApp" onClick={() => setComposerOpen(true)} />
          {lead.email.trim() && <ContactButton kind="email" label="Email" onClick={() => setEmailOpen(true)} />}
        </div>
      </header>
      <div className="m-segmented" role="tablist">
        {['Overview', 'Timeline', 'Viewings', 'Tasks', 'Documents'].map((item) => (
          <button
            role="tab"
            aria-selected={tab === item}
            className={tab === item ? 'active' : ''}
            onClick={() => setTab(item)}
            key={item}
          >
            {item}
          </button>
        ))}
      </div>
      <main className="m-detail-body">
        {detailError && (
          <p role="alert" className="m-card mb-3 p-3 text-sm text-[var(--tone-red-fg)]">
            {detailError}{' '}
            <button className="underline" onClick={() => void reload()}>
              Try again
            </button>
          </p>
        )}
        {tab === 'Overview' && (
          <>
            <div className="mb-3 empty:hidden">
              <DuplicateLeads
                lead={lead}
                leads={leads}
                canMerge={role !== 'Agent'}
                onMerged={(kept, duplicateId) => {
                  onLeadsMerged(kept, duplicateId)
                  void reload()
                }}
              />
            </div>
            {(() => {
              const score = leadScore(lead, viewings)
              return (
                score && (
                  <section className="m-card mb-3 p-4" aria-label="Lead score">
                    <div className="flex items-center justify-between gap-2">
                      <small className="text-[length:calc(11px*var(--text-scale))] font-semibold text-[var(--m-muted)]">LEAD SCORE</small>
                      <LeadScoreBadge score={score} />
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--m-muted)]">{score.reasons.join(' · ')}</p>
                  </section>
                )
              )
            })()}
            <section className="m-card mb-3 flex items-center justify-between gap-3 p-4">
              <div>
                <small className="block text-[length:calc(11px*var(--text-scale))] font-semibold text-[var(--m-muted)]">NEXT FOLLOW-UP</small>
                <strong className={lead.overdue ? 'text-[var(--tone-red-fg)]' : ''}>
                  {lead.overdue ? 'Overdue · ' : ''}
                  {formatDateTime(lead.nextFollowUpISO)}
                </strong>
              </div>
              <button className="m-secondary" onClick={() => setSheet('followup')}>
                Change
              </button>
            </section>
            {canManage && (
              <label className="m-mobile-assignment">
                <span>Assigned to</span>
                <MobileAgentSelect
                  label="Assigned to"
                  value={lead.agentId}
                  agents={agents}
                  onChange={(member) => void onSaveLead(withAgent(lead, member), `Assigned to ${member.name}`)}
                />
              </label>
            )}
            <MobileInfo
              title="Contact"
              onEdit={() => setSheet('edit')}
              rows={[
                ['Phone', lead.phone],
                ['WhatsApp', lead.whatsapp || lead.phone],
                ['Email', lead.email || 'Not added'],
              ]}
            />
            <MobileInfo
              title="Profile"
              onEdit={() => setSheet('edit')}
              rows={[
                ['Nationality', `${lead.flag} ${lead.nationality}`],
                ['Residence', lead.residence],
                ['Language', lead.language],
                ['Last contacted', formatRelative(lead.lastContactedISO)],
              ]}
            />
            <MobileInfo
              title="Requirements"
              onEdit={() => setSheet('edit')}
              rows={[
                ['Purpose', lead.purpose],
                ['Budget', lead.budget ? formatBudget(lead.budget, lead.currency, lead.budgetMin) : 'Not added'],
                ['Preferred areas', lead.area],
                ['Bedrooms', lead.bedrooms],
                ['Financing', lead.financing],
                ['Source', lead.sourceDetail ? `${lead.source} · ${lead.sourceDetail}` : lead.source],
                ...(lead.stage === 'Lost' && lead.lostReason ? [['Lost reason', lead.lostReason]] : []),
              ]}
            />
            <section className="m-card m-info">
              <header>
                <h2>Interested properties</h2>
                <button
                  onClick={() => {
                    setProperty(null)
                    setSheet('property')
                  }}
                  disabled={!detail}
                >
                  <Icon name="plus" /> Add
                </button>
              </header>
              <div>
                {loading && !detail && <ListSkeleton rows={2} label="Loading properties" />}
                {detail?.properties.length === 0 && <p className="m-info-empty">No properties added yet.</p>}
                {detail?.properties.map((item) => (
                  <p key={item.id}>
                    <span>
                      {item.name}
                      {item.detail ? ` · ${item.detail}` : ''}
                    </span>
                    <button
                      className="font-semibold"
                      onClick={() => {
                        setProperty(item)
                        setSheet('property')
                      }}
                    >
                      {item.price || 'Edit'}
                    </button>
                  </p>
                ))}
              </div>
            </section>
            <section className="m-card m-info">
              <header>
                <h2>Matching properties</h2>
              </header>
              <div>
                <MatchingProperties
                  lead={lead}
                  properties={properties}
                  templates={templates}
                  userName={userName}
                  notify={notify}
                  onAdded={(item) =>
                    setDetail((current) => (current ? { ...current, properties: [...current.properties, item] } : current))
                  }
                />
              </div>
            </section>
            <section className="m-card m-info">
              <header>
                <h2>Deals</h2>
              </header>
              <div>
                <LeadDeals {...dealProps} lead={lead} />
              </div>
            </section>
            <section className="m-card m-info">
              <header>
                <h2>Compliance (KYC)</h2>
              </header>
              <div className="pb-3">
                {detail ? (
                  <KycPanel
                    lead={lead}
                    record={detail.kyc}
                    notify={notify}
                    onDocumentSaved={(document) =>
                      setDetail((current) => (current ? { ...current, documents: [document, ...current.documents] } : current))
                    }
                    onSaved={(record) => {
                      setDetail((current) => (current ? { ...current, kyc: record } : current))
                      dealProps.setDeals((items) =>
                        items.map((deal) => (sameId(deal.leadId, lead.id) ? { ...deal, kycComplete: kycComplete(record) } : deal)),
                      )
                    }}
                  />
                ) : (
                  <ListSkeleton rows={2} label="Loading checks" />
                )}
              </div>
            </section>
            <ConvertToDeal
              {...dealProps}
              lead={lead}
              className="m-galaxy-wide"
              wrapperClassName="m-convert-deal"
              hint={<small>Client committed? Record the deal: the lead becomes Won.</small>}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {lead.stage === 'Lost' ? (
                <button
                  className="m-secondary"
                  onClick={() => void onSaveLead({ ...lead, stage: 'Contacted', lostReason: null }, 'Lead reopened')}
                >
                  Reopen lead
                </button>
              ) : (
                <button className="m-secondary" onClick={() => setSheet('lost')}>
                  Mark as lost
                </button>
              )}
              {canManage && (
                <button
                  className="m-secondary"
                  onClick={async () => {
                    if (!window.confirm(`Archive ${lead.name}? It will be hidden from all lists.`)) return
                    const result = await archiveLeadAction(lead.id)
                    if (!result.ok) return notify(result.error)
                    onArchived(lead)
                  }}
                >
                  Archive lead
                </button>
              )}
            </div>
          </>
        )}
        {tab === 'Timeline' && (
          <section className="m-card m-mobile-timeline">
            <div className="m-activity-actions">
              <button className="m-primary" onClick={() => openLog('call')} disabled={!online}>
                <Icon name="phone" /> Log call
              </button>
              <button className="m-secondary" onClick={() => openLog('whatsapp')} disabled={!online}>
                <Icon name="message" /> WhatsApp
              </button>
              <button className="m-secondary" onClick={() => openLog('viewing')} disabled={!online}>
                <Icon name="calendar" /> Viewing
              </button>
            </div>
            <FollowUpStatus
              lead={lead}
              sequence={followUpSequence}
              done={detail?.followUps}
              onChanged={(followUps) => setDetail((current) => (current ? { ...current, followUps } : current))}
            />
            {loading && !detail && <TimelineSkeleton />}
            {detail?.activities.length === 0 && <p className="m-empty">No activity logged yet.</p>}
            {detail?.activities.map((entry) => (
              <article key={entry.id}>
                <span>
                  <Icon name={ACTIVITY_ICONS[entry.type]} />
                </span>
                <div>
                  <strong>{ACTIVITY_LABELS[entry.type]}</strong>
                  <p className="whitespace-pre-wrap">
                    <NoteText text={entry.notes} names={memberNames} />
                  </p>
                  <small>
                    {formatDateTime(entry.occurredAt)} · {entry.author}
                  </small>
                </div>
              </article>
            ))}
          </section>
        )}
        {tab === 'Viewings' && (
          <section className="m-card p-4">
            <ViewingsPanel
              lead={lead}
              viewings={viewings}
              setViewings={setViewings}
              properties={properties}
              templates={templates}
              userName={userName}
              onLeadChanged={onLocalUpdate}
              notify={notify}
            />
          </section>
        )}
        {tab === 'Tasks' && (
          <section className="m-card m-detail-tasks">
            {leadTasks.length === 0 && <p>No tasks for this lead yet. Add one with the + button.</p>}
            {leadTasks.map((task) => (
              <label key={task.id}>
                <TaskTick checked={task.done} onChange={() => void toggleTask(task)} />
                <span>
                  <strong>{task.title}</strong>
                  <small className={task.group === 'Overdue' ? 'text-[var(--tone-red-fg)]' : ''}>
                    {formatDateTime(task.dueAt, 'No due date')}
                  </small>
                </span>
              </label>
            ))}
          </section>
        )}
        {tab === 'Documents' && (
          <section className="m-card m-documents">
            <Icon name="upload" size={34} />
            <h2>Add a document</h2>
            <select
              aria-label="Document type"
              value={documentType}
              onChange={(event) => setDocumentType(event.target.value)}
            >
              {Object.entries(DOCUMENT_TYPE_LABELS)
                .filter(([value]) => value !== 'project-file')
                .map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
            </select>
            <div>
              <label className="m-secondary">
                <Icon name="camera" /> Take photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <label className="m-secondary">
                <Icon name="upload" /> Choose file
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            {documentFile && <p className="text-sm">{documentFile.name}</p>}
            <button
              className="m-primary"
              disabled={!documentFile || !online || uploading}
              onClick={async () => {
                if (!documentFile) return
                const formData = new FormData()
                formData.set('file', documentFile)
                formData.set('leadId', String(lead.id))
                formData.set('documentType', documentType)
                setUploading(true)
                const result = await uploadProtectedDocumentAction(formData)
                setUploading(false)
                if (!result.ok) return notify(result.error)
                setDocumentFile(null)
                setDetail((current) =>
                  current ? { ...current, documents: [result.data, ...current.documents] } : current,
                )
                notify('Document uploaded privately')
              }}
            >
              {uploading ? 'Uploading…' : 'Upload document'}
            </button>
            <div className="mt-3 flex w-full flex-col gap-2 text-left">
              {detail?.documents.map((doc) => (
                <div key={doc.id} className="flex items-center gap-3 rounded-xl border border-[var(--m-line)] p-3">
                  <Icon name="document" />
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{doc.title}</strong>
                    <small className="text-[length:calc(11px*var(--text-scale))] text-[var(--m-muted)]">
                      {DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType} · {fileSize(doc.fileSize)} ·{' '}
                      {formatDateTime(doc.createdAt)}
                    </small>
                  </div>
                  {doc.url && (
                    <a className="text-sm font-semibold" href={doc.url} target="_blank" rel="noopener noreferrer">
                      Open
                    </a>
                  )}
                </div>
              ))}
            </div>
            <p className="m-sensitive">
              <Icon name="lock" size={16} /> Only managers and the admin can open documents. Agents can upload but
              not reopen files.
            </p>
          </section>
        )}
      </main>
      {composerOpen && (
        <WhatsAppComposer
          lead={lead}
          templates={templates}
          agentName={userName}
          onClose={() => setComposerOpen(false)}
          onLogged={(activity, automation) => {
            setDetail((current) =>
              current ? { ...current, activities: withTimelineEntries(current.activities, activity, automation) } : current,
            )
            onLocalUpdate(
              withAutomation(
                { ...lead, lastContactedISO: activity.occurredAt, lastContacted: formatRelative(activity.occurredAt) },
                automation,
              ),
            )
            if (automation?.stage) notify(`Moved to ${automation.stage}`)
          }}
        />
      )}
      {emailOpen && (
        <EmailComposer
          lead={lead}
          agentName={userName}
          onClose={() => setEmailOpen(false)}
          onLogged={(activity, automation) => {
            setDetail((current) =>
              current ? { ...current, activities: withTimelineEntries(current.activities, activity, automation) } : current,
            )
            onLocalUpdate(
              withAutomation(
                { ...lead, lastContactedISO: activity.occurredAt, lastContacted: formatRelative(activity.occurredAt) },
                automation,
              ),
            )
            if (automation?.stage) notify(`Moved to ${automation.stage}`)
          }}
        />
      )}
      {sheet === 'log' && (
        <LogActivitySheet
          initialType={logType}
          leads={leads}
          fixedLead={lead}
          online={online}
          members={agents}
          userId={currentUserId}
          onClose={() => setSheet(null)}
          onSaved={(activity, _lead, nextISO, automation) => onActivitySaved(activity, nextISO, automation)}
        />
      )}
      {sheet === 'edit' && (
        <LeadFormSheet
          lead={lead}
          role={role}
          agents={agents}
          currentUserId={currentUserId}
          online={online}
          onClose={() => setSheet(null)}
          onSave={async (next) => {
            const saved = await onSaveLead(next, 'Lead details updated')
            if (saved) setSheet(null)
            return saved ? null : 'The lead could not be saved.'
          }}
        />
      )}
      {sheet === 'followup' && (
        <FollowUpSheet
          lead={lead}
          onClose={() => setSheet(null)}
          onSave={async (iso) => {
            const saved = await onSaveLead(
              { ...lead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
              iso ? `Follow-up set for ${formatDateTime(iso)}` : 'Follow-up cleared',
            )
            if (saved) setSheet(null)
          }}
        />
      )}
      {sheet === 'lost' && (
        <BottomSheet title={`Mark ${lead.name} as lost`} onClose={() => setSheet(null)}>
          <div className="m-action-menu">
            {LOST_REASONS.map((reason) => (
              <button
                key={reason}
                onClick={async () => {
                  const saved = await onSaveLead({ ...lead, stage: 'Lost', lostReason: reason }, `Marked lost · ${reason}`)
                  if (saved) setSheet(null)
                }}
              >
                {reason}
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
      {sheet === 'property' && (
        <PropertySheet
          property={property}
          onClose={() => setSheet(null)}
          onSave={async (input) => {
            const result = await saveLeadPropertyAction(lead.id, { ...input, id: property?.id })
            if (!result.ok) return result.error
            setDetail((current) =>
              current
                ? {
                    ...current,
                    properties: property
                      ? current.properties.map((p) => (p.id === property.id ? result.data : p))
                      : [...current.properties, result.data],
                  }
                : current,
            )
            setSheet(null)
            return null
          }}
          onDelete={
            property
              ? async () => {
                  const result = await deleteLeadPropertyAction(lead.id, property.id)
                  if (!result.ok) return notify(result.error)
                  setDetail((current) =>
                    current ? { ...current, properties: current.properties.filter((p) => p.id !== property.id) } : current,
                  )
                  setSheet(null)
                }
              : undefined
          }
        />
      )}
    </div>
  )
}

function MobileInfo({ title, rows, onEdit }: { title: string; rows: string[][]; onEdit: () => void }) {
  return (
    <section className="m-card m-info">
      <header>
        <h2>{title}</h2>
        <button onClick={onEdit}>
          <Icon name="edit" /> Edit
        </button>
      </header>
      <div>
        {rows.map(([label, value]) => (
          <p key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </p>
        ))}
      </div>
    </section>
  )
}

function MobileTasks({
  tasks,
  onToggle,
  openLead,
}: {
  tasks: TaskItem[]
  onToggle: (task: TaskItem) => void
  openLead: (leadId: string | number) => void
}) {
  return (
    <div className="m-page">
      {tasks.length === 0 && (
        <p className="m-empty py-8 text-center text-sm text-[var(--m-muted)]">No tasks yet. Tap + to add one.</p>
      )}
      {(['Overdue', 'Today', 'Upcoming', 'Completed'] as const).map((group) => {
        const list = tasks.filter((task) => task.group === group)
        if (list.length === 0 && group !== 'Today') return null
        return (
          <section className="m-task-group" key={group}>
            <header>
              <h2>{group}</h2>
              <span>{list.length}</span>
            </header>
            {list.map((task) => (
              <label key={task.id}>
                <TaskTick checked={task.done} onChange={() => onToggle(task)} />
                <span>
                  <strong>{task.title}</strong>
                  {task.leadId != null ? (
                    <small
                      role="link"
                      onClick={(event) => {
                        event.preventDefault()
                        openLead(task.leadId!)
                      }}
                    >
                      {task.lead} ›
                    </small>
                  ) : (
                    <small>General</small>
                  )}
                </span>
                <time className={group === 'Overdue' ? 'is-overdue' : ''}>{formatDateTime(task.dueAt, 'No date')}</time>
              </label>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function MobilePipeline({
  leads,
  agents,
  role,
  onMove,
  openLead,
}: {
  leads: Lead[]
  agents: TeamMember[]
  role: Role
  onMove: (lead: Lead, stage: Stage) => void
  openLead: (lead: Lead) => void
}) {
  const stages: Stage[] = ALL_STAGES.filter((stage) => stage !== 'Lost')
  const [stage, setStage] = useState<Stage>('New')
  const [agentId, setAgentId] = useState('')
  const [source, setSource] = useState('All sources')
  const touchX = useRef(0)
  const index = stages.indexOf(stage)
  const filtered = leads.filter(
    (lead) => (!agentId || sameId(lead.agentId, agentId)) && (source === 'All sources' || lead.source === source),
  )
  return (
    <div
      className="m-page"
      onTouchStart={(event) => {
        touchX.current = event.touches[0].clientX
      }}
      onTouchEnd={(event) => {
        const distance = event.changedTouches[0].clientX - touchX.current
        if (distance < -60 && index < stages.length - 1) setStage(stages[index + 1])
        if (distance > 60 && index > 0) setStage(stages[index - 1])
      }}
    >
      <div className="m-pipeline-filters">
        {role !== 'Agent' && (
          <select value={agentId} onChange={(event) => setAgentId(event.target.value)} aria-label="Filter by agent">
            <option value="">All agents</option>
            {assignableMembers(agents).map((member, _, all) => (
              <option value={String(member.id)} key={member.id}>
                {ownerLabel(member, all)}
              </option>
            ))}
          </select>
        )}
        <select value={source} onChange={(event) => setSource(event.target.value)} aria-label="Filter by source">
          <option>All sources</option>
          {sources.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <div className="m-stage-strip">
        {stages.map((item) => (
          <button className={stage === item ? 'active' : ''} onClick={() => setStage(item)} key={item}>
            {item}
            <span>{filtered.filter((lead) => lead.stage === item).length}</span>
          </button>
        ))}
      </div>
      <div className="m-pipeline-heading">
        <div>
          <i style={{ background: stageColors[stage] }} />
          <h2>{stage}</h2>
        </div>
        <span>Swipe to change stage</span>
      </div>
      <div className="m-pipeline-list">
        {filtered.filter((lead) => lead.stage === stage).length === 0 && (
          <p className="m-empty py-6 text-center text-sm text-[var(--m-muted)]">No leads in {stage}.</p>
        )}
        {filtered
          .filter((lead) => lead.stage === stage)
          .map((lead) => (
            <article className="m-pipeline-card" key={lead.id}>
              <button className="m-pipeline-main" onClick={() => openLead(lead)}>
                <span className="m-flag">{lead.flag}</span>
                <div>
                  <strong>{lead.name}</strong>
                  <small>{lead.area}</small>
                </div>
                <b>
                  <MobileBudget lead={lead} />
                </b>
              </button>
              <div>
                <span>{lead.purpose}</span>
                <select
                  aria-label={`Move ${lead.name}`}
                  value={lead.stage}
                  onChange={(event) => onMove(lead, event.target.value as Stage)}
                >
                  <option value={lead.stage}>Move to…</option>
                  {stages
                    .filter((item) => item !== lead.stage && item !== 'Won')
                    .map((item) => (
                      <option value={item} key={item}>
                        {item}
                      </option>
                    ))}
                </select>
              </div>
            </article>
          ))}
      </div>
    </div>
  )
}

function MobileTeam({
  role,
  currentUserId,
  onAvatarChanged,
  members,
  openTasks,
  onAddUser,
  onUpdateMember,
  onSetManager,
  notify,
}: {
  role: Role
  currentUserId: string | number
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  members: TeamMember[]
  openTasks: Map<string, number>
  onAddUser: (name: string, email: string, role: Role, managerId: string | number | null) => Promise<string | null>
  onUpdateMember: (member: TeamMember) => void
  onSetManager: (agent: TeamMember, manager: TeamMember | null) => Promise<void>
  notify: (message: string) => void
}) {
  const [selected, setSelected] = useState<TeamMember | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>('Agent')
  const [newManager, setNewManager] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tree = hierarchyOf(members)
  const me = members.find((member) => sameId(member.id, currentUserId))
  const myTeam = tree.teams.find((team) => sameId(team.manager.id, currentUserId))
  const selectedManager = selected ? managerOf(selected, members) : null
  const move = async (agent: TeamMember, manager: TeamMember | null) => {
    setBusy(true)
    await onSetManager(agent, manager)
    setBusy(false)
    setSelected(null)
  }
  const row = (member: TeamMember) => (
    <button className="m-card m-team-profile-card" onClick={() => setSelected(member)} key={member.id}>
      <MobileAvatar name={member.name} src={member.avatarUrl} />
      <div>
        <strong>{member.name}</strong>
        <span>
          {member.role}
          {member.active ? '' : ' · Waiting for approval'} · {openTasks.get(String(member.id)) ?? 0} open tasks
        </span>
      </div>
      <b>{member.openLeads}</b>
      <Icon name="chevron" />
    </button>
  )
  const group = (title: string, people: TeamMember[], empty?: string) => (
    <section className="m-team-group" aria-label={title} key={title}>
      <h2>{title}</h2>
      {people.length === 0 && empty && <p className="m-team-empty">{empty}</p>}
      {people.map(row)}
    </section>
  )
  return (
    <div className="m-page m-team-list">
      {role === 'Admin' && (
        <>
          {group('Admin', tree.admins)}
          {tree.teams.map((team) => group(`${team.manager.name}’s team`, [team.manager, ...team.agents]))}
          {group('Not under a manager', tree.unmanaged, 'Every agent works under a manager.')}
        </>
      )}
      {role === 'Manager' && (
        <>
          {group('Your team', [...(me ? [me] : []), ...(myTeam?.agents ?? [])])}
          {group('Agents without a manager', tree.unmanaged, 'No agents are waiting for a manager.')}
        </>
      )}
      {role === 'Agent' && members.map(row)}
      {role === 'Admin' && (
        <button className="m-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" /> Add user
        </button>
      )}
      {selected && (
        <BottomSheet title="Team profile" onClose={() => setSelected(null)}>
          <div className="m-team-profile-sheet">
            {role === 'Admin' || String(selected.id) === String(currentUserId) ? (
              <ProfilePhotoEditor
                memberId={selected.id}
                name={selected.name}
                avatarUrl={selected.avatarUrl}
                avatarClassName="m-avatar m-profile-photo"
                onChange={(avatarUrl) => {
                  setSelected({ ...selected, avatarUrl })
                  onAvatarChanged(selected.id, avatarUrl)
                }}
              />
            ) : (
              <MobileAvatar name={selected.name} src={selected.avatarUrl} />
            )}
            <h2>{selected.name}</h2>
            <p>{selected.email}</p>
            <p>{selected.openLeads} open leads</p>
            {selected.role === 'Agent' && role === 'Admin' && (
              <label>
                Works under
                <select
                  aria-label={`Manager for ${selected.name}`}
                  disabled={busy}
                  value={String(selectedManager?.id ?? '')}
                  onChange={(event) =>
                    void move(selected, tree.teams.find((team) => String(team.manager.id) === event.target.value)?.manager ?? null)
                  }
                >
                  <option value="">No manager</option>
                  {tree.teams.map((team) => (
                    <option key={team.manager.id} value={String(team.manager.id)}>
                      {team.manager.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selected.role === 'Agent' && role === 'Manager' && me && (
              sameId(selectedManager?.id, currentUserId) ? (
                <button className="m-secondary" disabled={busy} onClick={() => void move(selected, null)}>
                  Remove from my team
                </button>
              ) : !selectedManager ? (
                <button className="m-primary" disabled={busy} onClick={() => void move(selected, me)}>
                  Add to my team
                </button>
              ) : null
            )}
            <label>
              Role
              <select
                value={selected.role}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, role: event.target.value as Role })}
              >
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            <label className="m-check-row">
              <input
                type="checkbox"
                checked={selected.active}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, active: event.target.checked })}
              />
              Active account (can sign in)
            </label>
            {role === 'Admin' && (
              <button
                className="m-primary"
                onClick={() => {
                  onUpdateMember(selected)
                  setSelected(null)
                }}
              >
                Save profile
              </button>
            )}
            {role === 'Admin' && !sameId(selected.id, currentUserId) && (
              <SignOutEverywhere memberId={selected.id} name={selected.name} className="m-secondary" />
            )}
          </div>
        </BottomSheet>
      )}
      {adding && (
        <BottomSheet title="Add user" onClose={() => setAdding(false)} full>
          <form
            className="m-simple-form"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!name.trim()) return setError('Enter a name.')
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email.')
              const result = await onAddUser(name.trim(), email.trim(), newRole, newRole === 'Agent' && newManager ? newManager : null)
              if (result) return setError(result)
              notify(`${name.trim()} added · they can sign in with ${email.trim()}`)
              setName('')
              setEmail('')
              setError('')
              setAdding(false)
            }}
          >
            <label>
              Full name
              <input value={name} onChange={(event) => setName(event.target.value)} required />
            </label>
            <label>
              Work email
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Role
              <select value={newRole} onChange={(event) => setNewRole(event.target.value as Role)}>
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            {newRole === 'Agent' && (
              <label>
                Works under
                <select value={newManager} onChange={(event) => setNewManager(event.target.value)}>
                  <option value="">No manager yet</option>
                  {tree.teams.map((team) => (
                    <option key={team.manager.id} value={String(team.manager.id)}>
                      {team.manager.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
            <button className="m-primary">Create user</button>
          </form>
        </BottomSheet>
      )}
    </div>
  )
}

function MobileSettings({
  userEmail,
  notify,
  demo,
  role,
  highlightSession,
}: {
  userEmail: string
  notify: (message: string) => void
  demo: boolean
  role: Role
  /** A sign-in picked out from a "New sign-in" alert. */
  highlightSession?: string | null
}) {
  const [theme, setTheme] = useState<'Light' | 'Dark' | 'System'>(
    () => (localStorage.getItem('svish-theme') as 'Light' | 'Dark' | 'System') || 'System',
  )
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  useEffect(() => {
    localStorage.setItem('svish-theme', theme)
    document.documentElement.dataset.mobileTheme = theme.toLowerCase()
  }, [theme])
  return (
    <div className="m-page m-preference-settings">
      <section className="m-settings-block">
        <h2>APPEARANCE</h2>
        <div className="m-settings-segment">
          {(['Light', 'Dark', 'System'] as const).map((option) => (
            <button className={theme === option ? 'active' : ''} onClick={() => setTheme(option)} key={option}>
              {option}
            </button>
          ))}
        </div>
        <div className="m-settings-card mt-2">
          <TextSizeSetting />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>NOTIFICATIONS</h2>
        <div className="m-settings-card">
          <NotificationSettings demo={demo} />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>CALENDAR</h2>
        <div className="m-settings-card">
          <CalendarLink demo={demo} />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>SECURITY</h2>
        <div className="m-settings-list">
          <button onClick={() => setPasswordOpen(!passwordOpen)}>
            <Icon name="lock" />
            <span>
              <strong>Change password</strong>
            </span>
            <Icon name="chevron" />
          </button>
          {passwordOpen && (
            <form
              className="m-password-form"
              onSubmit={async (event) => {
                event.preventDefault()
                setPasswordOpen(false)
                try {
                  await sendPasswordReset(userEmail)
                  notify(`Password reset link sent to ${userEmail}`)
                } catch (error) {
                  notify(error instanceof Error ? error.message : 'The reset email could not be sent.')
                }
              }}
            >
              <p>
                We’ll email a secure link to {userEmail} so you can choose a new password. If you sign in with
                Google, manage your password in your Google account instead.
              </p>
              <button className="m-primary">Email me a reset link</button>
            </form>
          )}
        </div>
        <div className="m-settings-card mt-2">
          <SignedInDevices demo={demo} highlight={highlightSession ?? null} />
        </div>
        {role === 'Admin' && (
          <div className="m-settings-card mt-2">
            <TwoStepSettings demo={demo} />
          </div>
        )}
      </section>
      <section className="m-settings-block">
        <h2>ABOUT</h2>
        <div className="m-settings-list">
          <div>
            <Icon name="settings" />
            <span>
              <strong>Time zone</strong>
            </span>
            <em>Dubai (UTC+4)</em>
          </div>
          <button onClick={() => setAboutOpen(!aboutOpen)}>
            <Icon name="document" />
            <span>
              <strong>Privacy</strong>
            </span>
            <Icon name="chevron" />
          </button>
          {aboutOpen && (
            <div className="m-terms-copy">
              Client information is visible only to signed-in staff with the right role: agents see their own
              leads, managers their team’s, and admins everything. Client documents can only be opened by managers
              and the admin, and every opening is recorded in the audit log.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function QuickActions({ choose }: { choose: (sheet: Sheet, type?: ActivityKind) => void }) {
  const actions: Array<[Sheet, string, string, string, ActivityKind?]> = [
    ['lead', 'Add lead', 'Capture a new enquiry', 'users'],
    ['log', 'Log a call', 'Save call notes and a follow-up', 'phone', 'call'],
    ['log', 'Log WhatsApp', 'Record a WhatsApp conversation', 'message', 'whatsapp'],
    ['log', 'Log a viewing', 'Record a property viewing', 'calendar', 'viewing'],
    ['task', 'Add task', 'Set a reminder', 'check'],
    ['note', 'Add note', 'Save a quick note on a lead', 'edit'],
  ]
  return (
    <div className="m-quick-list">
      {actions.map(([sheet, label, note, icon, type]) => (
        <button onClick={() => choose(sheet, type)} key={label}>
          <span>
            <Icon name={icon} />
          </span>
          <div>
            <strong>{label}</strong>
            <small>{note}</small>
          </div>
          <Icon name="chevron" />
        </button>
      ))}
    </div>
  )
}

/** Searchable lead dropdown for the quick-action sheets. */
function LeadSelect({
  leads,
  value,
  onChange,
  allowNone = false,
}: {
  leads: Lead[]
  value: string
  onChange: (id: string) => void
  allowNone?: boolean
}) {
  const sorted = [...leads].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Lead">
      {allowNone ? <option value="">General (no lead)</option> : <option value="">Choose a lead…</option>}
      {sorted.map((item) => (
        <option value={String(item.id)} key={item.id}>
          {item.name} · {item.phone}
        </option>
      ))}
    </select>
  )
}

const FOLLOW_UP_CHOICES = ['Tomorrow', 'In 3 days', 'Next week', 'Pick a date', 'No follow-up'] as const
type FollowUpChoice = (typeof FOLLOW_UP_CHOICES)[number]

/** Next follow-up for a quick choice, at 10:00 Dubai time. */
const followUpFromChoice = (choice: FollowUpChoice, picked: DueValue) => {
  if (choice === 'No follow-up') return null
  if (choice === 'Pick a date') return picked.date ? dueToISO({ date: picked.date, time: picked.time || '10:00' }) : ''
  const days = choice === 'Tomorrow' ? 1 : choice === 'In 3 days' ? 3 : 7
  return isoFromDubai(addDaysToKey(dubaiDayKey(), days), '10:00')
}

function LogActivitySheet({
  initialType,
  leads,
  fixedLead,
  online,
  onClose,
  onSaved,
  members = [],
  userId = '',
}: {
  initialType: ActivityKind
  leads: Lead[]
  fixedLead: Lead | null
  online: boolean
  /** Colleagues, for @mentions in the note. */
  members?: TeamMember[]
  userId?: string | number
  onClose: () => void
  onSaved: (activity: LeadActivity, lead: Lead, nextISO: string | null, automation?: LeadAutomation) => void
}) {
  const [type, setType] = useState<ActivityKind>(initialType)
  const [leadId, setLeadId] = useState(fixedLead ? String(fixedLead.id) : '')
  const [note, setNote] = useState('')
  const [followup, setFollowup] = useState<FollowUpChoice>('Tomorrow')
  const [picked, setPicked] = useState<DueValue>({ date: '', time: '10:00' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const lead = fixedLead ?? leads.find((item) => String(item.id) === leadId)
  const people = useMentionable(lead, members, userId)
  return (
    <BottomSheet title={`Log ${ACTIVITY_LABELS[type].toLowerCase()}`} onClose={onClose} full>
      <form
        className="m-call-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!lead) return setError('Choose a lead.')
          if (!note.trim()) return setError('Add a short note about what happened.')
          const nextISO = followUpFromChoice(followup, picked)
          if (nextISO === '') return setError('Pick the follow-up date.')
          setSaving(true)
          const result = await saveActivityAction(lead.id, type, note, nextISO)
          setSaving(false)
          if (!result.ok) return setError(result.error)
          const { automation, ...activity } = result.data
          onSaved(activity, lead, nextISO, automation)
        }}
      >
        <div className="m-followup-chips" role="radiogroup" aria-label="Activity type">
          {LOG_TYPES.map((item) => (
            <button
              type="button"
              role="radio"
              aria-checked={type === item}
              className={type === item ? 'active' : ''}
              onClick={() => setType(item)}
              key={item}
            >
              {ACTIVITY_LABELS[item]}
            </button>
          ))}
        </div>
        {!fixedLead && (
          <label>
            Lead
            <LeadSelect leads={leads} value={leadId} onChange={setLeadId} />
          </label>
        )}
        <label>
          Notes <span>Shown in the lead timeline</span>
          <NoteInput aria-label="Notes" value={note} onChange={setNote} placeholder="What happened?" rows={3} autoFocus people={people} />
        </label>
        <fieldset>
          <legend>Next follow-up</legend>
          <div className="m-followup-chips">
            {FOLLOW_UP_CHOICES.map((item) => (
              <button
                type="button"
                className={followup === item ? 'active' : ''}
                onClick={() => setFollowup(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {followup === 'Pick a date' && <DueDateTimePicker value={picked} onChange={setPicked} large />}
        </fieldset>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary m-save-call" disabled={!online || saving}>
          {!online ? 'Reconnect to save' : saving ? 'Saving…' : `Save ${ACTIVITY_LABELS[type].toLowerCase()}`}
        </button>
      </form>
    </BottomSheet>
  )
}

/** "How did the call go?" — asked when the agent comes back to the app after a call. */
function CallOutcomeSheet({
  call,
  lead,
  onClose,
  onSaved,
  members = [],
  userId = '',
}: {
  call: PendingCall
  lead: Lead
  members?: TeamMember[]
  userId?: string | number
  onClose: () => void
  onSaved: (activity: LeadActivity, nextISO: string | null, automation?: LeadAutomation) => void
}) {
  const people = useMentionable(lead, members, userId)
  const [outcome, setOutcome] = useState<CallOutcome | null>(null)
  const [note, setNote] = useState('')
  const [followup, setFollowup] = useState<FollowUpChoice>('Tomorrow')
  const [picked, setPicked] = useState<DueValue>({ date: '', time: '10:00' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const choose = (key: CallOutcome) => {
    setOutcome(key)
    setFollowup(callOutcome(key).followUp)
    setError('')
  }
  return (
    <BottomSheet title="How did the call go?" onClose={onClose} full>
      <form
        className="m-call-form m-call-outcome"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!outcome) return setError('Choose how the call went.')
          const nextISO = followUpFromChoice(followup, picked)
          if (nextISO === '') return setError('Pick the follow-up date.')
          setSaving(true)
          const result = await saveActivityAction(
            lead.id,
            'call',
            callNotes(outcome, note),
            nextISO,
            new Date(call.startedAt).toISOString(),
          )
          setSaving(false)
          if (!result.ok) return setError(result.error)
          const { automation, ...activity } = result.data
          onSaved(activity, nextISO, automation)
        }}
      >
        <p className="m-call-who">
          <strong>{lead.name}</strong>
          <span>
            {lead.phone} · called {formatDateTime(new Date(call.startedAt).toISOString())}
          </span>
        </p>
        <div className="m-outcome-grid" role="radiogroup" aria-label="Call outcome">
          {CALL_OUTCOMES.map((item) => (
            <button
              type="button"
              role="radio"
              aria-checked={outcome === item.key}
              className={outcome === item.key ? 'active' : ''}
              onClick={() => choose(item.key)}
              key={item.key}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label>
          Call notes <span>Optional · shown in the timeline</span>
          <NoteInput
            aria-label="Call notes"
            value={note}
            onChange={setNote}
            placeholder="What did you talk about? Budget, areas, next steps…"
            rows={4}
            people={people}
          />
        </label>
        <fieldset>
          <legend>Next follow-up</legend>
          <div className="m-followup-chips">
            {FOLLOW_UP_CHOICES.map((item) => (
              <button
                type="button"
                className={followup === item ? 'active' : ''}
                onClick={() => setFollowup(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {followup === 'Pick a date' && <DueDateTimePicker value={picked} onChange={setPicked} large />}
        </fieldset>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <div className="m-call-buttons">
          <button type="button" className="m-secondary" onClick={onClose}>
            Skip
          </button>
          <button className="m-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save call'}
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}

function FollowUpSheet({
  lead,
  onClose,
  onSave,
}: {
  lead: Lead
  onClose: () => void
  onSave: (iso: string | null) => Promise<void>
}) {
  const [value, setValue] = useState<DueValue>(
    lead.nextFollowUpISO ? dueFromISO(lead.nextFollowUpISO) : { date: addDaysToKey(dubaiDayKey(), 1), time: '10:00' },
  )
  return (
    <BottomSheet title="Next follow-up" onClose={onClose}>
      <div className="m-simple-form">
        <DueDateTimePicker value={value} onChange={setValue} large />
        <button className="m-primary" disabled={!value.date} onClick={() => void onSave(dueToISO(value))}>
          Save {value.date ? `· ${formatDueLabel(value)}` : ''}
        </button>
        {lead.nextFollowUpISO && (
          <button className="m-secondary" onClick={() => void onSave(null)}>
            Clear follow-up
          </button>
        )}
      </div>
    </BottomSheet>
  )
}

function PropertySheet({
  property,
  onClose,
  onSave,
  onDelete,
}: {
  property: LeadProperty | null
  onClose: () => void
  onSave: (input: { name: string; detail: string; price: string }) => Promise<string | null>
  onDelete?: () => void
}) {
  const [name, setName] = useState(property?.name ?? '')
  const [detail, setDetail] = useState(property?.detail ?? '')
  const [price, setPrice] = useState(property?.price ?? '')
  const [error, setError] = useState('')
  return (
    <BottomSheet title={property ? 'Edit property' : 'Add property'} onClose={onClose} full>
      <form
        className="m-simple-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!name.trim()) return setError('Enter the property or project name.')
          const result = await onSave({ name, detail, price })
          if (result) setError(result)
        }}
      >
        <label>
          Property or project
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Creek Beach · Savanna" />
        </label>
        <label>
          Details
          <input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="e.g. 2 BR · 1,148 sq ft" />
        </label>
        <label>
          Asking price
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. AED 2,480,000" />
        </label>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary">{property ? 'Save changes' : 'Add property'}</button>
        {onDelete && (
          <button type="button" className="m-secondary" onClick={onDelete}>
            Remove property
          </button>
        )}
      </form>
    </BottomSheet>
  )
}

const BEDROOM_OPTIONS = ['Studio', '1 BR', '2 BR', '3 BR', '4 BR', '5+ BR', 'Villa / townhouse', 'Office / retail']

/** Add (quick capture with optional details) or edit a lead. */
function LeadFormSheet({
  lead,
  role,
  agents,
  currentUserId,
  online,
  onClose,
  onSave,
  onOpenLead,
}: {
  lead: Lead | null
  role: Role
  agents: TeamMember[]
  currentUserId: string | number
  online: boolean
  onClose: () => void
  /** Resolves to an error message, or null when saved. */
  onSave: (lead: Lead) => Promise<string | null>
  /** Opens an existing lead (from the duplicate warning). */
  onOpenLead?: (leadId: string) => void
}) {
  const [more, setMore] = useState(Boolean(lead))
  const [name, setName] = useState(lead?.name ?? '')
  const { phoneIso, legacyCode, countryCode, localNumber, residence, choosePhoneCountry, chooseResidence } =
    useCountryPair({ phone: lead?.phone, residence: lead?.residence })
  const [phone, setPhone] = useState(localNumber)
  const [whatsapp, setWhatsapp] = useState(lead?.whatsapp ?? '')
  const [email, setEmail] = useState(lead?.email ?? '')
  const [nationalityIso, setNationalityIso] = useState(countryForNationality(lead?.nationality)?.iso ?? '')
  const [source, setSource] = useState(lead?.source ?? 'Bayut')
  const [sourceDetail, setSourceDetail] = useState(lead?.sourceDetail ?? '')
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead?.purpose ?? 'Investment')
  const [budget, setBudget] = useState(lead?.budget ? String(lead.budget) : '')
  const [currency, setCurrency] = useState<Lead['currency']>(lead?.currency ?? 'AED')
  const [language, setLanguage] = useState(lead?.language ?? 'English')
  const [financing, setFinancing] = useState(lead?.financing ?? 'Unknown')
  const [area, setArea] = useState(lead && lead.area !== 'Not specified' ? lead.area : '')
  const [bedrooms, setBedrooms] = useState(lead && lead.bedrooms !== 'Not specified' ? lead.bedrooms : '')
  const [goldenVisa, setGoldenVisa] = useState(lead?.goldenVisa ?? false)
  const [agentId, setAgentId] = useState<string | number | null>(
    // Admins own no leads, so they always choose; managers and agents keep it by default.
    role === 'Agent' ? currentUserId : (lead?.agentId ?? (role === 'Admin' ? null : currentUserId)),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const duplicates = useDuplicateCheck(`${countryCode} ${phone}`, email, lead?.id)
  // Adding a likely duplicate needs a second, deliberate tap.
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false)
  const languageOptions = languages.includes(language) ? languages : [language, ...languages]
  return (
    <BottomSheet title={lead ? 'Edit lead' : 'Quick lead capture'} onClose={onClose} full>
      <form
        className="m-quick-lead"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!name.trim()) return setError('Enter the client’s name.')
          if (phone.replace(/\D/g, '').length < 5) return setError('Enter a valid phone number.')
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.')
          if (!lead && duplicates.length > 0 && !duplicateConfirmed) {
            setDuplicateConfirmed(true)
            return setError('This looks like an existing lead. Tap “Add lead” again to add it anyway.')
          }
          const nationality = countryByIso(nationalityIso)?.name ?? lead?.nationality ?? ''
          if (role === 'Admin' && !agentId) return setError('Choose a manager or agent to own this lead.')
          // Nobody chosen: the lead stays with whoever adds it.
          const ownerId = agentId ?? currentUserId
          const agent = agents.find((member) => sameId(member.id, ownerId))
          const base: Lead =
            lead ??
            ({
              id: `new-${crypto.randomUUID()}`,
              stage: 'New',
              nextFollowUp: 'Not scheduled',
              nextFollowUpISO: null,
              lastContacted: 'No activity yet',
              overdue: false,
              budgetMin: null,
            } as Lead)
          setSaving(true)
          const result = await onSave({
            ...base,
            name: name.trim(),
            phone: `${countryCode} ${phone.trim()}`.trim(),
            whatsapp: whatsapp.trim(),
            email: email.trim(),
            nationality,
            flag: nationalityFlag(nationality),
            residence,
            language,
            source,
            sourceDetail,
            purpose,
            budget: budget ? Number(budget) : 0,
            currency,
            financing,
            area,
            bedrooms,
            goldenVisa,
            agent: agent?.name ?? lead?.agent ?? '',
            agentId: ownerId,
          })
          setSaving(false)
          if (result) setError(result)
        }}
      >
        <label>
          Full name
          <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Client name" />
        </label>
        <label>
          Phone
          <div className="m-phone-field">
            <CountryPicker
              label="Country code"
              display="dial"
              variant="sheet"
              value={phoneIso}
              fallbackLabel={legacyCode}
              onChange={choosePhoneCountry}
            />
            <input
              required
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone number"
            />
          </div>
        </label>
        <div className="m-form-two">
          <label>
            Nationality
            <CountryPicker
              label="Nationality"
              display="name"
              variant="sheet"
              value={nationalityIso}
              fallbackLabel={lead?.nationality && !nationalityIso ? lead.nationality : 'Select'}
              onChange={setNationalityIso}
            />
          </label>
          <label>
            Source
            <select value={source} onChange={(event) => setSource(event.target.value)}>
              {sources.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="m-form-two">
          <label>
            Budget ({currency})
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              placeholder="1500000"
            />
          </label>
          <label>
            Purpose
            <select value={purpose} onChange={(event) => setPurpose(event.target.value as Lead['purpose'])}>
              <option>Investment</option>
              <option>End-use</option>
              <option>Both</option>
            </select>
          </label>
        </div>
        {role !== 'Agent' && (
          <label>
            Assigned to
            <MobileAgentSelect
              label="Assigned to"
              value={agentId}
              agents={agents}
              onChange={(member) => setAgentId(member.id)}
            />
          </label>
        )}
        <button type="button" className="m-more-details" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? 'Hide extra details' : 'Add more details'} <Icon name="chevron" />
        </button>
        {more && (
          <div className="m-expanded-fields">
            <label>
              Email
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </label>
            <label>
              WhatsApp (if different)
              <input
                type="tel"
                inputMode="tel"
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
                placeholder={`Same as phone (${countryCode})`}
              />
            </label>
            <div className="m-form-two">
              <label>
                Country of residence
                <CountryPicker
                  label="Country of residence"
                  display="name"
                  variant="sheet"
                  value={countryByName(residence)?.iso ?? ''}
                  fallbackLabel={residence}
                  onChange={(iso) => chooseResidence(countryByIso(iso)!.name)}
                />
              </label>
              <label>
                Preferred language
                <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                  {languageOptions.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="m-form-two">
              <label>
                Financing
                <select value={financing} onChange={(event) => setFinancing(event.target.value)}>
                  <option>Cash</option>
                  <option>Mortgage</option>
                  <option>Unknown</option>
                </select>
              </label>
              <label>
                Currency
                <select value={currency} onChange={(event) => setCurrency(event.target.value as Lead['currency'])}>
                  {['AED', 'USD', 'GBP', 'EUR', 'INR', 'LKR'].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="m-form-two">
              <label>
                Preferred area
                <select value={area} onChange={(event) => setArea(event.target.value)}>
                  <option value="">Any</option>
                  {[...new Set([...(area && !areas.includes(area) ? [area] : []), ...areas])].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                Bedrooms
                <select value={bedrooms} onChange={(event) => setBedrooms(event.target.value)}>
                  <option value="">Any</option>
                  {[...new Set([...(bedrooms && !BEDROOM_OPTIONS.includes(bedrooms) ? [bedrooms] : []), ...BEDROOM_OPTIONS])].map(
                    (item) => (
                      <option key={item}>{item}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <label>
              Campaign or listing reference
              <input
                value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <label className="m-check-row">
              <input type="checkbox" checked={goldenVisa} onChange={(event) => setGoldenVisa(event.target.checked)} />{' '}
              Interested in Golden Visa
            </label>
          </div>
        )}
        {duplicates.length > 0 && (
          <DuplicateNotice
            matches={duplicates}
            onOpen={
              onOpenLead
                ? (id) => {
                    onClose()
                    onOpenLead(id)
                  }
                : undefined
            }
          />
        )}
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary m-save-call" disabled={!online || saving}>
          {!online ? 'Reconnect to save' : saving ? 'Saving…' : lead ? 'Save changes' : 'Add lead'}
        </button>
      </form>
    </BottomSheet>
  )
}

export default function MobileApp({
  leads,
  tasks,
  setTasks,
  role,
  userId,
  userName,
  userEmail,
  avatarUrl,
  onAvatarChanged,
  teamMembers,
  activityDaily,
  alerts,
  readIds,
  onReadAlerts,
  onDeleteAlert,
  onAddUser,
  onUpdateTeamMember,
  onSetManager,
  onPersistLead,
  onLocalLeadUpdate,
  onArchived,
  onRefresh,
  onLogout,
  properties,
  setProperties,
  viewings,
  setViewings,
  templates,
  setTemplates,
  teams,
  setTeams,
  stageRules,
  onStageRulesSaved,
  stageHistory,
  targets,
  onTargetsSaved,
  onLeadsMerged,
  onLeadRestored,
  olderClosed,
  onEnsureLead,
  dealProps: sharedDealProps,
  pendingChanges,
  demo,
  openTarget,
  onOpenTargetHandled,
  followUpSequence,
  lastSynced,
  onMoved,
}: MobileAppProps) {
  const [page, setPage] = useState<MobilePage>('home')
  const [sheet, setSheet] = useState<Sheet>(null)
  const [logType, setLogType] = useState<ActivityKind>('call')
  const [selectedId, setSelectedId] = useState<string | number | null>(null)
  const [actionLead, setActionLead] = useState<Lead | null>(null)
  const [toast, setToast] = useState('')
  const [online, setOnline] = useState(true)
  const [feature, setFeature] = useState<FeatureKey | null>(null)
  /** A sign-in to pick out in Settings → Security (from a "New sign-in" alert). */
  const [securityHighlight, setSecurityHighlight] = useState<string | null>(null)
  const [sheetDue, setSheetDue] = useState<DueValue>({ date: '', time: '' })
  const [sheetLeadId, setSheetLeadId] = useState('')
  /** Colleagues the quick note can mention (for the lead picked in the sheet). */
  const notePeople = useMentionable(
    sheet === 'note' ? leads.find((item) => String(item.id) === sheetLeadId) : undefined,
    teamMembers,
    userId,
  )
  const [sheetText, setSheetText] = useState('')
  const [sheetSaving, setSheetSaving] = useState(false)
  const [filters, setFilters] = useState<LeadFilters>({
    stage: 'All stages',
    source: 'All sources',
    agentId: '',
    overdue: false,
  })
  const toastTimer = useRef<number | undefined>(undefined)
  /** A call to ask about ("How did the call go?"), and the last call logged from it. */
  const [callPrompt, setCallPrompt] = useState<PendingCall | null>(null)
  const [loggedCall, setLoggedCall] = useState<{
    leadId: string | number
    activity: LeadActivity
    automation?: LeadAutomation
  } | null>(null)
  const { pins, toggle: togglePin } = usePinnedLeads(userId)
  const selected = selectedId != null ? (leads.find((lead) => sameId(lead.id, selectedId)) ?? null) : null
  const unreadAlerts = alerts.filter((alert) => !readIds.has(alert.id)).length

  useEffect(() => {
    if (sheet === 'task') setSheetDue(defaultTaskDue())
    if (sheet === 'task' || sheet === 'note') {
      setSheetText('')
      setSheetLeadId(actionLead ? String(actionLead.id) : '')
    }
  }, [sheet, actionLead])

  // After a call from the phone: ask how it went when the agent comes back to the app.
  useEffect(() => {
    const uid = String(userId)
    setCallUser(uid)
    const atStart = readPendingCall(uid)
    if (shouldAskAboutCall(atStart, 'started')) setCallPrompt(atStart)
    else writePendingCall(null)
    const onVisibility = () => {
      const call = readPendingCall(uid)
      if (!call) return
      if (document.visibilityState === 'hidden') {
        if (!call.left) writePendingCall({ ...call, left: true })
      } else if (shouldAskAboutCall(call, 'returned')) setCallPrompt(call)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      setCallUser(null)
    }
  }, [userId])

  // Home-screen shortcuts (long-press the app icon): /?open=add-lead and so on.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const open = params.get('open')
    if (!open) return
    params.delete('open')
    const rest = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
    if (open === 'security') return // opened by the notification handler (new sign-in alerts)
    if (open === 'add-lead') setSheet('lead')
    else if (open === 'log-call') {
      setActionLead(null)
      setLogType('call')
      setSheet('log')
    } else if (open === 'tasks') setPage('tasks')
    else if (open === 'my-day') {
      setPage('home')
      window.setTimeout(() => document.getElementById('my-day')?.scrollIntoView({ block: 'start' }), 50)
    }
  }, [])

  // Each screen starts at the top (opening or leaving a lead or tool).
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [feature, selectedId])

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    document.documentElement.dataset.mobileTheme = localStorage.getItem('svish-theme')?.toLowerCase() || 'system'
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  const notify = (message: string) => {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2600)
  }
  const persist = async (next: Lead, message: string) => {
    const saved = await onPersistLead(next, message)
    if (saved) notify(message)
    return saved
  }
  const openLeadById = (id: string | number) => {
    if (leads.some((lead) => sameId(lead.id, id))) {
      setFeature(null)
      setSelectedId(id)
      return
    }
    // An older closed lead (not loaded up front): fetch it first.
    void onEnsureLead(id).then((found) => {
      if (!found) return notify('This lead is no longer available to you')
      setFeature(null)
      setSelectedId(id)
    })
  }
  const toggleTask = async (task: TaskItem) => {
    setTasks((items) =>
      regroupTasks(items.map((item) => (sameId(item.id, task.id) ? { ...item, done: !task.done } : item))),
    )
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      notify(result.error)
      setTasks((items) => items.map((item) => (sameId(item.id, task.id) ? task : item)))
    } else notify(task.done ? 'Task reopened' : 'Task completed')
  }
  const navigate = (next: MobilePage) => {
    setPage(next)
    setSelectedId(null)
    setSheet(null)
    window.scrollTo({ top: 0 })
  }
  // A tapped notification: open its lead or screen.
  useEffect(() => {
    if (!openTarget) return
    onOpenTargetHandled()
    setFeature(null)
    setSheet(null)
    if (openTarget.leadId) {
      if (leads.some((lead) => sameId(lead.id, openTarget.leadId!))) setSelectedId(openTarget.leadId)
      else notify('This lead is no longer available to you')
    } else if (openTarget.security) {
      setSecurityHighlight(openTarget.security.sessionId)
      setPage('settings')
      setSelectedId(null)
    } else if (openTarget.page) {
      setPage(openTarget.page)
      setSelectedId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTarget])
  const offline = (!online || pendingChanges > 0) && (
    <OfflineBanner online={online} pending={pendingChanges} onRetry={() => void onRefresh()} />
  )
  const closeCallPrompt = () => {
    writePendingCall(null)
    setCallPrompt(null)
  }
  const callLead = callPrompt ? leads.find((lead) => sameId(lead.id, callPrompt.leadId)) : undefined
  const callSheet = callPrompt && callLead && (
    <CallOutcomeSheet
      call={callPrompt}
      lead={callLead}
      members={teamMembers}
      userId={userId}
      onClose={closeCallPrompt}
      onSaved={(activity, nextISO, automation) => {
        const last =
          !callLead.lastContactedISO || activity.occurredAt > callLead.lastContactedISO
            ? activity.occurredAt
            : callLead.lastContactedISO
        onLocalLeadUpdate(
          withAutomation(
            {
              ...callLead,
              lastContactedISO: last,
              lastContacted: formatRelative(last),
              firstContactISO: callLead.firstContactISO ?? activity.occurredAt,
              ...(nextISO ? { nextFollowUpISO: nextISO, nextFollowUp: formatDateTime(nextISO), overdue: false } : {}),
            },
            automation,
          ),
        )
        setLoggedCall({ leadId: callLead.id, activity, automation })
        closeCallPrompt()
        notify(withStageNotice(`Call logged for ${callLead.name}`, automation))
      }}
    />
  )
  // Deal screens on the phone use the phone's toast and lead navigation.
  const dealProps: DealsShared = { ...sharedDealProps, notify, onOpenLead: (id) => openLeadById(id) }

  if (feature) {
    return (
      <div className="mobile-app">
        {offline}
        <FeaturePage
          feature={feature}
          role={role}
          leads={leads}
          tasks={tasks}
          activityDaily={activityDaily}
          alerts={alerts}
          readIds={readIds}
          onRead={onReadAlerts}
          onDelete={onDeleteAlert}
          openLead={openLeadById}
          onToggleTask={(task) => void toggleTask(task)}
          onBack={() => setFeature(null)}
          context={{
            properties,
            setProperties,
            viewings,
            templates,
            setTemplates,
            teams,
            setTeams,
            userId,
            userName,
            userEmail,
            notify,
            deals: dealProps,
            stageRules,
            onStageRulesSaved,
            stageHistory,
            onLeadRestored,
            olderClosed,
          }}
        />
        {callSheet}
        {toast && (
          <div className="m-toast" role="status">
            {toast}
          </div>
        )}
      </div>
    )
  }

  if (selected) {
    return (
      <div className="mobile-app">
        {offline}
        <MobileLeadDetail
          key={String(selected.id)}
          lead={selected}
          leads={leads}
          role={role}
          agents={teamMembers}
          tasks={tasks}
          setTasks={setTasks}
          currentUserId={userId}
          pinned={pins.includes(String(selected.id))}
          onTogglePin={() => togglePin(selected.id)}
          onBack={() => setSelectedId(null)}
          onSaveLead={persist}
          onLocalUpdate={onLocalLeadUpdate}
          onArchived={(lead) => {
            onArchived(lead)
            setSelectedId(null)
            notify(`${lead.name} archived`)
          }}
          onLeadsMerged={onLeadsMerged}
          online={online}
          notify={notify}
          properties={properties}
          viewings={viewings}
          setViewings={setViewings}
          templates={templates}
          userName={userName}
          dealProps={{ ...dealProps, onOpenLead: () => undefined }}
          loggedCall={loggedCall}
          followUpSequence={followUpSequence}
        />
        {callSheet}
        {toast && (
          <div className="m-toast" role="status">
            {toast}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mobile-app">
      {offline}
      <header className={`m-topbar ${page === 'home' ? 'm-topbar-home' : ''}`}>
        <div className="m-topbar-title">
          {page === 'home' ? (
            // The official logo: primary on the white bar (light), reversed on the black one (dark).
            <>
              <Image
                className="m-top-logo m-logo-for-light"
                src="/brand/svish-realty-primary.svg"
                alt="Svish Realty"
                width={612}
                height={546}
                priority
                unoptimized
              />
              <Image
                className="m-top-logo m-logo-for-dark"
                src="/brand/svish-realty-reversed.svg"
                alt="Svish Realty"
                width={612}
                height={546}
                priority
                unoptimized
              />
            </>
          ) : (
            <span>SVISH REALTY</span>
          )}
          {page !== 'home' && <h1>{titles[page]}</h1>}
        </div>
        {page === 'more' && (
          <button aria-label="Settings" onClick={() => navigate('settings')}>
            <Icon name="settings" />
          </button>
        )}
        {page === 'home' && (
          <BellButton
            className="notification"
            aria-label={`Notifications${unreadAlerts ? `, ${unreadAlerts} unread` : ''}`}
            onClick={() => setFeature('notifications')}
          >
            {unreadAlerts > 0 && <i />}
          </BellButton>
        )}
      </header>
      <main className={`m-main ${page === 'home' ? 'm-main-home' : ''}`}>
        {(page === 'home' || page === 'leads' || page === 'tasks' || page === 'pipeline') && (
          <PullToRefresh onRefresh={onRefresh} lastSynced={lastSynced} demo={demo} enabled={!sheet && !callPrompt} />
        )}
        {page === 'home' && (
          <MobileHome
            leads={leads}
            tasks={tasks}
            viewings={viewings}
            role={role}
            userId={userId}
            userName={userName}
            agents={teamMembers}
            pins={pins}
            openLead={(lead) => setSelectedId(lead.id)}
            onToggleTask={(task) => void toggleTask(task)}
            goTo={navigate}
            coldReminders={stageRules.cold}
            overdueAction={
              <MoveOverdue
                tasks={tasks}
                leads={leads}
                userId={userId}
                onMoved={onMoved}
                notify={notify}
                className="m-day-move"
              />
            }
            targetsPanel={
              <TargetsPanel
                members={teamMembers}
                targets={targets}
                deals={dealProps.deals}
                viewings={viewings}
                role={role}
                currentUserId={userId}
                teamId={teamMembers.find((member) => sameId(member.id, userId))?.teamId ?? null}
                onSaved={(saved) => {
                  onTargetsSaved(saved)
                  notify('Targets saved')
                }}
                compact
              />
            }
            cold={{
              followUp: (lead) => {
                const iso = tomorrowMorning()
                void persist(
                  { ...lead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
                  `Follow-up with ${lead.name} set for tomorrow, 10:00 AM`,
                )
              },
              markLost: (lead) => {
                setActionLead(lead)
                setSheet('lost')
              },
            }}
          />
        )}
        {page === 'leads' && (
          <MobileLeads
            leads={leads}
            tasks={tasks}
            viewings={viewings}
            role={role}
            currentUserId={userId}
            filters={filters}
            olderClosed={olderClosed}
            openLead={(lead) => {
              void onEnsureLead(lead)
              setSelectedId(lead.id)
            }}
            openFilters={() => setSheet('filters')}
            openActions={(lead) => {
              setActionLead(lead)
              setSheet('actions')
            }}
            moveLead={(lead, stage) =>
              stage === 'Won'
                ? notify('Open the lead and use “Convert to deal” to win it')
                : void persist({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
            }
            onRefresh={async () => {
              const ok = await onRefresh()
              notify(ok ? 'Up to date' : 'Could not refresh. Check your connection.')
              return ok
            }}
          />
        )}
        {page === 'tasks' && <MobileTasks tasks={tasks} onToggle={(task) => void toggleTask(task)} openLead={openLeadById} />}
        {page === 'pipeline' && (
          <MobilePipeline
            leads={leads}
            agents={teamMembers}
            role={role}
            openLead={(lead) => setSelectedId(lead.id)}
            onMove={(lead, stage) =>
              stage === 'Won'
                ? notify('Open the lead and use “Convert to deal” to win it')
                : void persist({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
            }
          />
        )}
        {page === 'team' && role !== 'Agent' && (
          <MobileTeam
            role={role}
            currentUserId={userId}
            onAvatarChanged={onAvatarChanged}
            members={teamMembers}
            openTasks={openTasksByAssignee(tasks)}
            onAddUser={onAddUser}
            onUpdateMember={onUpdateTeamMember}
            onSetManager={onSetManager}
            notify={notify}
          />
        )}
        {page === 'settings' && (
          <MobileSettings userEmail={userEmail} notify={notify} demo={demo} role={role} highlightSession={securityHighlight} />
        )}
        {page === 'more' && (
          <MobileMore
            role={role}
            userName={userName}
            avatarUrl={avatarUrl}
            unreadAlerts={unreadAlerts}
            openFeature={setFeature}
            openProfile={() => navigate('profile')}
            openTeam={() => navigate('team')}
            openPipeline={() => navigate('pipeline')}
            onLogout={onLogout}
          />
        )}
        {page === 'profile' && (
          <div className="m-page m-profile">
            <ProfilePhotoEditor
              memberId={userId}
              name={userName}
              avatarUrl={avatarUrl}
              avatarClassName="m-avatar m-profile-photo"
              onChange={(url) => {
                onAvatarChanged(userId, url)
                notify(url ? 'Profile picture saved' : 'Profile picture removed')
              }}
            />
            <h2>{userName}</h2>
            <p>{role} · Svish Realty</p>
            <p>{userEmail}</p>
            <div className="m-profile-session">
              <Icon name="lock" />
              <span>Signed in with {role.toLowerCase()} permissions.</span>
            </div>
          </div>
        )}
      </main>
      <nav className="m-bottom-nav">
        <button className={page === 'home' ? 'active' : ''} onClick={() => navigate('home')}>
          <Icon name="grid" />
          <span>Home</span>
        </button>
        <button className={page === 'leads' ? 'active' : ''} onClick={() => navigate('leads')}>
          <Icon name="users" />
          <span>Leads</span>
        </button>
        <button
          className="m-fab"
          onClick={() => {
            setActionLead(null)
            setSheet('quick')
          }}
          aria-label="Quick actions"
        >
          <Icon name="plus" size={26} />
        </button>
        <button className={page === 'tasks' ? 'active' : ''} onClick={() => navigate('tasks')}>
          <Icon name="check" />
          <span>Tasks</span>
        </button>
        <button
          className={['more', 'team', 'settings', 'profile', 'pipeline'].includes(page) ? 'active' : ''}
          onClick={() => navigate('more')}
        >
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
      {sheet === 'quick' && (
        <BottomSheet title="Quick actions" onClose={() => setSheet(null)}>
          <QuickActions
            choose={(next, type) => {
              if (type) setLogType(type)
              setSheet(next)
            }}
          />
        </BottomSheet>
      )}
      {sheet === 'filters' && (
        <BottomSheet title="Filter leads" onClose={() => setSheet(null)}>
          <div className="m-filter-sheet">
            <label>
              Stage
              <select value={filters.stage} onChange={(event) => setFilters({ ...filters, stage: event.target.value })}>
                <option>All stages</option>
                {ALL_STAGES.map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </label>
            <label>
              Source
              <select value={filters.source} onChange={(event) => setFilters({ ...filters, source: event.target.value })}>
                <option>All sources</option>
                {sources.map((source) => (
                  <option key={source}>{source}</option>
                ))}
              </select>
            </label>
            {role !== 'Agent' && (
              <label>
                Assigned agent
                <select
                  value={filters.agentId}
                  onChange={(event) => setFilters({ ...filters, agentId: event.target.value })}
                >
                  <option value="">All agents</option>
                  {assignableMembers(teamMembers).map((member, _, all) => (
                    <option value={String(member.id)} key={member.id}>
                      {ownerLabel(member, all)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="m-check-row">
              <input
                type="checkbox"
                checked={filters.overdue}
                onChange={(event) => setFilters({ ...filters, overdue: event.target.checked })}
              />{' '}
              Follow-up overdue only
            </label>
            <button className="m-primary" onClick={() => setSheet(null)}>
              Show results
            </button>
            <button
              className="m-secondary"
              onClick={() => setFilters({ stage: 'All stages', source: 'All sources', agentId: '', overdue: false })}
            >
              Clear filters
            </button>
          </div>
        </BottomSheet>
      )}
      {sheet === 'actions' && actionLead && (
        <BottomSheet title={actionLead.name} onClose={() => setSheet(null)}>
          <div className="m-action-menu">
            <a href={whatsappLink(actionLead)} target="_blank" rel="noopener noreferrer">
              <Icon name="message" /> WhatsApp
            </a>
            <button
              onClick={() => {
                setLogType('call')
                setSheet('log')
              }}
            >
              <Icon name="phone" /> Log a call
            </button>
            <button
              onClick={() => {
                setLogType('viewing')
                setSheet('log')
              }}
            >
              <Icon name="calendar" /> Log a viewing
            </button>
            <label>
              <Icon name="pipeline" />
              <select
                value=""
                aria-label="Change stage"
                onChange={async (event) => {
                  const stage = event.target.value as Stage
                  if (stage === 'Lost') return setSheet('lost')
                  setSheet(null)
                  await persist({ ...actionLead, stage, lostReason: null }, `Moved ${actionLead.name} to ${stage}`)
                }}
              >
                <option value="" disabled>
                  Change stage
                </option>
                {ALL_STAGES.filter((stage) => stage !== actionLead.stage && stage !== 'Won').map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </label>
            <button
              onClick={async () => {
                setSheet(null)
                const iso = tomorrowMorning()
                await persist(
                  { ...actionLead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
                  'Follow-up moved to tomorrow, 10:00 AM',
                )
              }}
            >
              <Icon name="calendar" /> Snooze follow-up to tomorrow
            </button>
            {actionLead.stage !== 'Won' && actionLead.stage !== 'Lost' && (
              <button onClick={() => setSheet('convert')}>
                <Icon name="deal" /> Convert to deal
              </button>
            )}
            {actionLead.stage === 'Lost' ? (
              <button
                onClick={async () => {
                  setSheet(null)
                  await persist({ ...actionLead, stage: 'Contacted', lostReason: null }, `${actionLead.name} reopened`)
                }}
              >
                <Icon name="pipeline" /> Reopen lead
              </button>
            ) : (
              <button className="m-action-danger" onClick={() => setSheet('lost')}>
                <Icon name="x" /> Mark as lost
              </button>
            )}
          </div>
        </BottomSheet>
      )}
      {sheet === 'convert' && actionLead && (
        <DealForm {...dealProps} deal={null} lead={actionLead} converting onClose={() => setSheet(null)} />
      )}
      {sheet === 'lost' && actionLead && (
        <BottomSheet title={`Mark ${actionLead.name} as lost`} onClose={() => setSheet(null)}>
          <p className="m-sheet-hint">Why was this lead lost?</p>
          <div className="m-action-menu">
            {LOST_REASONS.map((reason) => (
              <button
                key={reason}
                onClick={async () => {
                  const saved = await persist(
                    { ...actionLead, stage: 'Lost', lostReason: reason },
                    `${actionLead.name} marked lost · ${reason}`,
                  )
                  if (saved) setSheet(null)
                }}
              >
                {reason}
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
      {sheet === 'log' && (
        <LogActivitySheet
          initialType={logType}
          leads={leads}
          fixedLead={actionLead}
          online={online}
          members={teamMembers}
          userId={userId}
          onClose={() => setSheet(null)}
          onSaved={(activity, lead, nextISO, automation) => {
            onLocalLeadUpdate(
              withAutomation(
                {
                  ...lead,
                  lastContactedISO: activity.occurredAt,
                  lastContacted: formatRelative(activity.occurredAt),
                  ...(nextISO ? { nextFollowUpISO: nextISO, nextFollowUp: formatDateTime(nextISO), overdue: false } : {}),
                },
                automation,
              ),
            )
            setSheet(null)
            notify(withStageNotice(`${ACTIVITY_LABELS[activity.type]} logged for ${lead.name}`, automation))
          }}
        />
      )}
      {sheet === 'lead' && (
        <LeadFormSheet
          onOpenLead={openLeadById}
          lead={null}
          role={role}
          agents={teamMembers}
          currentUserId={userId}
          online={online}
          onClose={() => setSheet(null)}
          onSave={async (lead) => {
            const saved = await persist(lead, `${lead.name} added`)
            if (saved) setSheet(null)
            return saved ? null : 'The lead could not be saved.'
          }}
        />
      )}
      {(sheet === 'task' || sheet === 'note') && (
        <BottomSheet title={sheet === 'task' ? 'Add task' : 'Add note'} onClose={() => setSheet(null)}>
          <form
            className="m-simple-form"
            onSubmit={async (event) => {
              event.preventDefault()
              const text = sheetText.trim()
              if (sheet === 'task') {
                if (!text) return notify('Write the task first')
                if (!sheetDue.date) return notify('Pick a due date')
                const dueAt = dueToISO(sheetDue)
                const leadId = sheetLeadId || null
                setSheetSaving(true)
                const result = await saveTaskAction(leadId, text, dueAt)
                setSheetSaving(false)
                if (!result.ok) return notify(result.error)
                const lead = leads.find((item) => sameId(item.id, leadId))
                setTasks((items) =>
                  regroupTasks([
                    ...items,
                    {
                      id: result.data,
                      title: text,
                      lead: lead?.name ?? 'General',
                      leadId: lead?.id ?? null,
                      assigneeId: userId,
                      group: groupForDue(sheetDue),
                      due: formatDueLabel(sheetDue),
                      dueAt,
                      done: false,
                    },
                  ]),
                )
                setSheet(null)
                notify('Task added')
              } else {
                const lead = leads.find((item) => String(item.id) === sheetLeadId)
                if (!lead) return notify('Choose the lead this note is about')
                if (!text) return notify('Write the note first')
                setSheetSaving(true)
                const result = await saveActivityAction(lead.id, 'note', text)
                setSheetSaving(false)
                if (!result.ok) return notify(result.error)
                setSheet(null)
                notify(`Note saved to ${lead.name}’s timeline`)
              }
            }}
          >
            <label>
              {sheet === 'task' ? 'Related lead (optional)' : 'Lead'}
              <LeadSelect leads={leads} value={sheetLeadId} onChange={setSheetLeadId} allowNone={sheet === 'task'} />
            </label>
            <label>
              {sheet === 'task' ? 'Task' : 'Note'}
              <NoteInput
                aria-label={sheet === 'task' ? 'Task' : 'Note'}
                value={sheetText}
                onChange={setSheetText}
                rows={sheet === 'note' ? 4 : 2}
                autoFocus
                voice={sheet === 'note'}
                people={sheet === 'note' ? notePeople : []}
                placeholder={sheet === 'task' ? 'What needs to be done?' : 'Write a quick note (visible to your team)…'}
              />
            </label>
            {sheet === 'task' && (
              <label>
                Due
                <DueDateTimePicker value={sheetDue} onChange={setSheetDue} large />
              </label>
            )}
            <button className="m-primary" disabled={!online || sheetSaving}>
              {sheetSaving ? 'Saving…' : 'Save'}
            </button>
          </form>
        </BottomSheet>
      )}
      {callSheet}
      {toast && (
        <div className="m-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
