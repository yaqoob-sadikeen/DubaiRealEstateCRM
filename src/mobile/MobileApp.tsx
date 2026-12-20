'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { saveActivityAction, saveTaskAction, setTaskStatusAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { DueDateTimePicker, dueToISO, type DueValue, formatDueLabel, groupForDue } from '@/components/DueDateTimePicker'
import { Lead, Role, sources, Stage, TaskItem, TeamMember } from '@/data/mockData'
import { type FeatureKey, MobileMore } from '@/mobile/MobileFeatures'
import { type Alert, assignableMembers, openTasksByAssignee, ownerLabel, regroupTasks } from '@/lib/crm-insights'
import { ACTIVITY_LABELS, type ActivityKind, type DailyCount, type LeadActivity, type PropertyItem, type TeamItem, type TemplateItem, type ViewingItem } from '@/lib/crm-types'
import { BellButton } from '@/components/BellButton'
import { ProfilePhotoEditor } from '@/components/realestate/ProfilePhoto'
import { defaultTaskDue, formatDateTime, formatRelative } from '@/lib/dubai-time'
import { DealForm, type DealsShared } from '@/components/realestate/DealsView'
import { type OpenTarget } from '@/lib/notifications'
import { usePinnedLeads } from '@/lib/use-lead-detail'
import { type PendingCall, readPendingCall, setCallUser, shouldAskAboutCall, writePendingCall } from '@/lib/call-log'
import { type StageChange } from '@/lib/stage-time'
import { type TargetItem } from '@/lib/targets'
import { TargetsPanel } from '@/components/realestate/TargetsPanel'
import { MoveOverdue } from '@/components/realestate/MoveOverdue'
import { NoteInput } from '@/components/NoteInput'
import { useMentionable } from '@/lib/use-mentionable'
import { type FollowUpSequence } from '@/lib/follow-up-sequence'
import { PullToRefresh } from '@/mobile/PullToRefresh'
import { type LeadAutomation, type StageRuleSettings, withAutomation, withStageNotice } from '@/lib/stage-rules'
import { ALL_STAGES, BottomSheet, type LeadFilters, LOST_REASONS, type MobilePage, OfflineBanner, sameId, type Sheet, tomorrowMorning, whatsappLink } from '@/mobile/parts'
import { MobileHome } from '@/mobile/MobileHome'
import { MobileLeads } from '@/mobile/MobileLeads'
import { MobileLeadDetail } from '@/mobile/MobileLeadDetail'
import { MobileTasks } from '@/mobile/MobileTasks'
import { MobilePipeline } from '@/mobile/MobilePipeline'
import { CallOutcomeSheet, LeadFormSheet, LeadSelect, LogActivitySheet, QuickActions } from '@/mobile/MobileSheets'
import dynamic from 'next/dynamic'
import { ListSkeleton } from '@/components/Skeleton'

// Less-used screens load when first opened (CRMApp preloads them in the background).
const ScreenLoading = () => (
  <div className="px-4 py-3">
    <ListSkeleton rows={5} />
  </div>
)
const FeaturePage = dynamic(() => import('@/mobile/MobileFeaturePage').then((m) => m.FeaturePage), { ssr: false, loading: ScreenLoading })
const MobileTeam = dynamic(() => import('@/mobile/MobileTeam').then((m) => m.MobileTeam), { ssr: false, loading: ScreenLoading })
const MobileSettings = dynamic(() => import('@/mobile/MobileSettings').then((m) => m.MobileSettings), { ssr: false, loading: ScreenLoading })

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
