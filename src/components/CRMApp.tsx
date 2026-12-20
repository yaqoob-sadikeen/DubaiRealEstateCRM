'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addStaffAction, archiveLeadsAction, demoFollowUpSequence, loadLeadAction, refreshCRMDataAction, resetDemoStageRules, saveLeadAction, seedDemoDeals, setAgentManagerAction, setDemoMode, syncDemoData, syncOfflineQueue, updateStaffAction } from '@/lib/crm-actions'
import { type AppSession, type CRMInitialData } from '@/lib/crm-data'
import { sendPasswordReset, signInWithEmail, signInWithGoogle, signUpWithEmail } from '@/lib/firebase-client'
import { demoDeals, demoLeads, demoProperties, demoStageHistory, demoTargets, demoTasks, demoViewings, Lead, Role, Stage, TaskItem, team, type TeamMember } from '@/data/mockData'
import { buildAlerts, deletedAlertIds, openTasksByAssignee, readAlertIds, regroupTasks, saveDeletedAlertIds, saveReadAlertIds } from '@/lib/crm-insights'
import { addDaysToKey, dubaiDayKey, formatDateTime, isoFromDubai } from '@/lib/dubai-time'
import { setTaskStatusAction } from '@/lib/crm-actions'
import { MoveOverdue } from '@/components/realestate/MoveOverdue'
import { type DealItem, type MentionItem, type PropertyItem, type TeamItem, type TemplateItem, type ViewingItem } from '@/lib/crm-types'
import { type StageChange } from '@/lib/stage-time'
import { monthKey, type TargetItem } from '@/lib/targets'
import { DEFAULT_STAGE_RULES, type StageRuleSettings } from '@/lib/stage-rules'
import { DEFAULT_TEMPLATES } from '@/lib/templates'
import { TargetsPanel } from '@/components/realestate/TargetsPanel'
import { hierarchyOf } from '@/lib/hierarchy'
import { clearQueue, QUEUE_EVENT, readQueue, setQueueOwner } from '@/lib/offline-queue'
import { clearOfflineCopies, registerServiceWorker } from '@/lib/service-worker'
import { type OpenTarget, parseOpenTarget } from '@/lib/notifications'
import { disablePush, refreshPushSubscription } from '@/lib/push-client'
import { type FollowUpSequence } from '@/lib/follow-up-sequence'
import { avatarOf, type Page, PageHeader, sameId, withAgent } from '@/components/desktop/shared'
import { Sidebar, Topbar } from '@/components/desktop/Shell'
import { Dashboard } from '@/components/desktop/Dashboard'
import type { DealsShared } from '@/components/realestate/DealsView'
import type { LoginFeedback, MfaPending, SignInResult } from '@/components/desktop/Login'
import dynamic from 'next/dynamic'
import AppLoading from '@/app/(frontend)/loading'
import { ListSkeleton } from './Skeleton'
import { confirmAction } from '@/components/confirm'

// Each screen's code loads when it is first opened, so the first visit downloads only
// what it shows: a phone never loads the desktop screens and a computer never loads the
// phone app. Once signed in, the rest load quietly in the background (preloadScreens),
// so switching pages stays instant and offline mode (the service worker keeps app code
// as it is fetched) still has every screen.
const PageLoading = () => (
  <div className="p-1">
    <ListSkeleton rows={6} label="Loading page" />
  </div>
)
const Login = dynamic(() => import('@/components/desktop/Login').then((m) => m.Login))
const TwoStepSignIn = dynamic(() => import('@/components/desktop/Login').then((m) => m.TwoStepSignIn))
const MobileApp = dynamic(() => import('@/mobile/MobileApp'), { ssr: false, loading: () => <AppLoading /> })
const LeadsPage = dynamic(() => import('@/components/desktop/LeadsPage').then((m) => m.LeadsPage), { loading: PageLoading })
const LeadDetail = dynamic(() => import('@/components/desktop/LeadDetail').then((m) => m.LeadDetail), { loading: PageLoading })
const LeadDrawer = dynamic(() => import('@/components/desktop/LeadDrawer').then((m) => m.LeadDrawer))
const PipelinePage = dynamic(() => import('@/components/desktop/PipelinePage').then((m) => m.PipelinePage), { loading: PageLoading })
const TasksPage = dynamic(() => import('@/components/desktop/TasksPage').then((m) => m.TasksPage), { loading: PageLoading })
const TeamPage = dynamic(() => import('@/components/desktop/TeamPage').then((m) => m.TeamPage), { loading: PageLoading })
const CalendarPage = dynamic(() => import('@/components/desktop/CalendarPage').then((m) => m.CalendarPage), { loading: PageLoading })
const SettingsPage = dynamic(() => import('@/components/desktop/SettingsPage').then((m) => m.SettingsPage), { loading: PageLoading })
const PropertiesView = dynamic(() => import('@/components/realestate/PropertiesView').then((m) => m.PropertiesView), { loading: PageLoading })
const DealsView = dynamic(() => import('@/components/realestate/DealsView').then((m) => m.DealsView), { loading: PageLoading })
const ReportsView = dynamic(() => import('@/components/realestate/ReportsView').then((m) => m.ReportsView), { loading: PageLoading })

/** Fetch the code of every screen this device uses, when the browser is idle. */
function preloadScreens(mobile: boolean) {
  const load = mobile
    ? [
        () => import('@/mobile/MobileApp'),
        () => import('@/mobile/MobileFeaturePage'),
        () => import('@/mobile/MobileTeam'),
        () => import('@/mobile/MobileSettings'),
      ]
    : [
        () => import('@/components/desktop/LeadsPage'),
        () => import('@/components/desktop/LeadDetail'),
        () => import('@/components/desktop/LeadDrawer'),
        () => import('@/components/desktop/PipelinePage'),
        () => import('@/components/desktop/TasksPage'),
        () => import('@/components/desktop/TeamPage'),
        () => import('@/components/desktop/SettingsPage'),
        () => import('@/components/desktop/CalendarPage'),
        () => import('@/components/realestate/PropertiesView'),
        () => import('@/components/realestate/DealsView'),
        () => import('@/components/realestate/ReportsView'),
      ]
  const run = () => load.forEach((item) => void item().catch(() => undefined))
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 4000 })
  else window.setTimeout(run, 1500)
}

export default function App({
  initialSession,
  initialData,
  initialMfa = null,
  demoLoginEnabled = false,
  firebaseEnabled = false,
}: {
  initialSession: AppSession | null
  initialData: CRMInitialData | null
  /** An admin who signed in but hasn't given their two-step code yet. */
  initialMfa?: MfaPending | null
  demoLoginEnabled?: boolean
  firebaseEnabled?: boolean
}) {
  const [session, setSession] = useState<AppSession | null>(initialSession)
  const [mfaPending, setMfaPending] = useState<MfaPending | null>(initialMfa)
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(initialData?.teamMembers ?? [])
  const [leads, setLeads] = useState<Lead[]>(initialData?.leads ?? [])
  const [tasks, setTasks] = useState<TaskItem[]>(() => regroupTasks(initialData?.tasks ?? []))
  const [activityDaily, setActivityDaily] = useState(initialData?.activityDaily ?? [])
  const [properties, setProperties] = useState<PropertyItem[]>(initialData?.properties ?? [])
  const [viewings, setViewings] = useState<ViewingItem[]>(initialData?.viewings ?? [])
  const [templates, setTemplates] = useState<TemplateItem[]>(initialData?.templates ?? [])
  const [teams, setTeams] = useState<TeamItem[]>(initialData?.teams ?? [])
  const [deals, setDeals] = useState<DealItem[]>(initialData?.deals ?? [])
  const [stageRules, setStageRules] = useState<StageRuleSettings>(initialData?.stageRules ?? DEFAULT_STAGE_RULES)
  const [stageHistory, setStageHistory] = useState<StageChange[]>(initialData?.stageHistory ?? [])
  const [targets, setTargets] = useState<TargetItem[]>(initialData?.targets ?? [])
  /** Won/lost leads older than the window, left on the server (Leads → Older closed). */
  const [olderClosed, setOlderClosed] = useState(initialData?.olderClosedLeads ?? 0)
  /** Notes in which colleagues mentioned this person (for the bell). */
  const [mentions, setMentions] = useState<MentionItem[]>(initialData?.mentions ?? [])
  const [followUpSequence, setFollowUpSequence] = useState<FollowUpSequence | null>(initialData?.followUpSequence ?? null)
  /** When the data on screen was last loaded from the server ("Updated 2 min ago"). */
  const [lastSynced, setLastSynced] = useState(() => Date.now())
  /** Settings opened on a tab from a link (e.g. Security from a new sign-in alert). */
  const [settingsOpen, setSettingsOpen] = useState<{ tab: string; sessionId?: string | null; at: number } | null>(null)
  const [page, setPage] = useState<Page>('dashboard')
  const [leadsTab, setLeadsTab] = useState('All')
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | number | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null)
  const [desktopNotice, setDesktopNotice] = useState('')
  const [isMobile, setIsMobile] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())
  const [clock, setClock] = useState(0)
  const [pendingChanges, setPendingChanges] = useState(0)
  const [online, setOnline] = useState(true)
  /** A lead or screen to open, from a tapped notification. */
  const [openTarget, setOpenTarget] = useState<(OpenTarget & { at: number }) | null>(null)
  const noticeTimer = useRef<number | undefined>(undefined)

  const role: Role = session?.role ?? 'Agent'
  const userKey = session ? String(session.id) : ''

  // Demo logins apply the automatic stage rules in the browser, to the leads shown here.
  useEffect(() => {
    if (session?.demo) syncDemoData(leads, viewings)
  }, [session, leads, viewings])

  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)')
    document.documentElement.dataset.desktopTheme =
      localStorage.getItem('svish-desktop-theme')?.toLowerCase() || 'system'
    const update = () => setIsMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  // Once signed in, fetch the other screens' code in the background (see preloadScreens).
  const signedInId = session?.id
  useEffect(() => {
    if (signedInId == null) return
    preloadScreens(window.matchMedia('(max-width: 767px)').matches)
  }, [signedInId])

  // Read/unread state for notifications is remembered per person on this device.
  useEffect(() => {
    setReadIds(userKey ? readAlertIds(userKey) : new Set())
    setDeletedIds(userKey ? deletedAlertIds(userKey) : new Set())
  }, [userKey])

  const showNotice = useCallback((message: string) => {
    setDesktopNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setDesktopNotice(''), 3000)
  }, [])

  /** Reloads everything from the server (not for demo sessions). */
  const refresh = useCallback(async () => {
    if (!session || session.demo) return false
    // Offline (or the server restarting): keep showing what we have.
    const result = await refreshCRMDataAction().catch(() => null)
    if (!result?.ok) return false
    setLeads(result.data.leads)
    setTasks(regroupTasks(result.data.tasks))
    setTeamMembers(result.data.teamMembers)
    setActivityDaily(result.data.activityDaily)
    setProperties(result.data.properties)
    setViewings(result.data.viewings)
    setTemplates(result.data.templates)
    setTeams(result.data.teams)
    setDeals(result.data.deals)
    setStageRules(result.data.stageRules)
    setStageHistory(result.data.stageHistory)
    setTargets(result.data.targets)
    setOlderClosed(result.data.olderClosedLeads)
    setMentions(result.data.mentions)
    setFollowUpSequence(result.data.followUpSequence)
    setLastSynced(Date.now())
    return true
  }, [session])

  // Changes made offline wait on this device and are sent when the connection is back.
  useEffect(() => {
    setQueueOwner(session && !session.demo ? String(session.id) : '')
    setPendingChanges(readQueue().length)
    if (!session || session.demo) return
    let syncing = false
    const sync = async () => {
      setOnline(navigator.onLine)
      if (syncing || !navigator.onLine || readQueue().length === 0) return
      syncing = true
      const result = await syncOfflineQueue()
      syncing = false
      if (result.synced) {
        showNotice(`${result.synced} change${result.synced === 1 ? '' : 's'} made offline ${result.synced === 1 ? 'was' : 'were'} saved`)
        void refresh()
      }
      if (result.failed.length) showNotice(`Not saved: ${result.failed.join('; ')}`)
    }
    const update = () => setPendingChanges(readQueue().length)
    const offline = () => setOnline(false)
    window.addEventListener(QUEUE_EVENT, update)
    window.addEventListener('online', sync)
    window.addEventListener('offline', offline)
    void sync()
    return () => {
      window.removeEventListener(QUEUE_EVENT, update)
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', offline)
    }
  }, [session, refresh, showNotice])

  // The installed app opens without a connection (production builds only).
  useEffect(() => {
    if (session && !session.demo) registerServiceWorker()
  }, [session])

  // Push notifications: keep this device linked to whoever is signed in, and open
  // the lead or screen a tapped notification points to.
  const sessionKey = session && !session.demo ? String(session.id) : ''
  useEffect(() => {
    if (!sessionKey) return
    void refreshPushSubscription()
    const fromUrl = parseOpenTarget(window.location.href)
    if (fromUrl) {
      setOpenTarget({ ...fromUrl, at: Date.now() })
      window.history.replaceState(null, '', '/')
    }
    const onMessage = async (event: MessageEvent) => {
      if (event.data?.type !== 'svish-open' || typeof event.data.url !== 'string') return
      const target = parseOpenTarget(event.data.url)
      if (!target) return
      // A brand-new lead may not be on screen yet.
      await refresh()
      setOpenTarget({ ...target, at: Date.now() })
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [sessionKey, refresh])

  useEffect(() => {
    if (!openTarget || isMobile) return
    if (openTarget.leadId) setSelectedId(openTarget.leadId)
    else if (openTarget.security) {
      setPage('settings')
      setSelectedId(null)
      setSettingsOpen({ tab: 'Security', sessionId: openTarget.security.sessionId, at: Date.now() })
    } else if (openTarget.page) {
      setPage(openTarget.page)
      setSelectedId(null)
    }
    setOpenTarget(null)
  }, [openTarget, isMobile])

  // Shortcuts from the installed app's icon (manifest "shortcuts"): /?open=…
  // The phone layout handles its own; this is the desktop app.
  useEffect(() => {
    if (!session || window.matchMedia('(max-width: 767px)').matches) return
    const params = new URLSearchParams(window.location.search)
    const open = params.get('open')
    // Security links (new sign-in alerts) are opened by the notification handler above.
    if (!open || open === 'security') return
    params.delete('open')
    const rest = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
    setSelectedId(null)
    if (open === 'add-lead') {
      setDrawerLead(null)
      setDrawer(true)
    } else setPage(open === 'tasks' ? 'tasks' : open === 'log-call' ? 'leads' : 'dashboard')
  }, [session])

  // Keep data fresh: when the app comes back into view, and every minute while open.
  useEffect(() => {
    if (!session || session.demo) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.clearInterval(timer)
    }
  }, [session, refresh])

  // Re-sort tasks and reminders as time passes (e.g. a task becoming overdue).
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTasks((items) => regroupTasks(items))
      setClock((value) => value + 1)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // Demo agents only see their own sample leads and tasks (real data is filtered by the server).
  const visibleLeads = useMemo(
    () =>
      session?.demo && role === 'Agent' ? leads.filter((lead) => sameId(lead.agentId, session.id)) : leads,
    [leads, role, session],
  )
  const visibleTasks = useMemo(
    () =>
      session?.demo && role === 'Agent' ? tasks.filter((task) => sameId(task.assigneeId, session.id)) : tasks,
    [tasks, role, session],
  )
  // Demo agents only see viewings of their own leads (real data is filtered by the server).
  const visibleViewings = useMemo(
    () =>
      session?.demo && role === 'Agent'
        ? viewings.filter((v) => visibleLeads.some((lead) => sameId(lead.id, v.leadId)))
        : viewings,
    [viewings, visibleLeads, role, session],
  )
  // Demo agents only see deals on their own leads (real data is filtered by the server).
  const visibleDeals = useMemo(
    () =>
      session?.demo && role === 'Agent'
        ? deals.filter((deal) => visibleLeads.some((lead) => sameId(lead.id, deal.leadId)))
        : deals,
    [deals, visibleLeads, role, session],
  )
  const selected = selectedId != null ? (visibleLeads.find((lead) => sameId(lead.id, selectedId)) ?? null) : null

  /**
   * Makes sure a lead is in the screen's list: older closed leads are not loaded
   * up front, so one opened from a deal, task or the Older closed tab is fetched.
   */
  const ensureLead = useCallback(
    async (target: Lead | string | number) => {
      const id = typeof target === 'object' ? target.id : target
      if (leads.some((lead) => sameId(lead.id, id))) return true
      if (typeof target === 'object') {
        setLeads((items) => (items.some((item) => sameId(item.id, id)) ? items : [...items, target]))
        return true
      }
      const result = await loadLeadAction(String(id))
      if (!result.ok) return false
      setLeads((items) => (items.some((item) => sameId(item.id, result.data.id)) ? items : [...items, result.data]))
      return true
    },
    [leads],
  )
  // A lead opened by id that isn't loaded yet (an older closed one): fetch it.
  useEffect(() => {
    if (selectedId == null || !session || leads.some((lead) => sameId(lead.id, selectedId))) return
    let live = true
    void ensureLead(selectedId).then((found) => {
      if (live && !found) {
        showNotice('This lead is no longer available to you')
        setSelectedId(null)
      }
    })
    return () => {
      live = false
    }
  }, [selectedId, session, leads, ensureLead])
  const openTaskCount = visibleTasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length
  const myAvatar = session ? avatarOf(teamMembers, session.id) : null
  const alerts = useMemo(
    () =>
      buildAlerts(visibleLeads, visibleTasks, new Date(), visibleViewings, visibleDeals, mentions).filter(
        (alert) => !deletedIds.has(alert.id),
      ),
    // `clock` re-evaluates reminders every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleLeads, visibleTasks, visibleViewings, visibleDeals, mentions, role, clock, deletedIds],
  )
  /** Deletes a notification (swiped away) for this person on this device. */
  const deleteAlert = (id: string) => {
    setDeletedIds((current) => {
      const next = new Set(current)
      next.add(id)
      if (userKey) saveDeletedAlertIds(userKey, next)
      return next
    })
  }
  const markRead = (ids: string[]) => {
    setReadIds((current) => {
      const next = new Set(current)
      for (const id of ids) next.add(id)
      if (userKey) saveReadAlertIds(userKey, next)
      return next
    })
  }

  /**
   * Saves a lead and shows the saved version; resolves true when it worked. A
   * change to a lead already on screen shows at once and is put back if saving fails.
   */
  const persistLead = async (next: Lead, successMessage: string) => {
    const before = leads.find((item) => sameId(item.id, next.id))
    if (before) setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? next : item)))
    const result = await saveLeadAction({ ...next, teamId: next.teamId ?? session?.teamId ?? null })
    if (!result.ok) {
      if (before) setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? before : item)))
      showNotice(result.error)
      return false
    }
    const saved = result.data
    setLeads((items) =>
      items.some((item) => sameId(item.id, next.id))
        ? items.map((item) => (sameId(item.id, next.id) ? saved : item))
        : [saved, ...items],
    )
    if (sameId(selectedId, next.id)) setSelectedId(saved.id)
    showNotice(successMessage)
    return true
  }
  /** Ticks a task off (or back on) from the dashboard; put back if saving fails. */
  const toggleTask = async (task: TaskItem) => {
    setTasks((items) => regroupTasks(items.map((item) => (sameId(item.id, task.id) ? { ...item, done: !task.done } : item))))
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      setTasks((items) => regroupTasks(items.map((item) => (sameId(item.id, task.id) ? task : item))))
      showNotice(result.error)
    } else showNotice(task.done ? `“${task.title}” is open again` : `“${task.title}” done`)
  }
  /** "Still interested?": a follow-up tomorrow at 10:00 (Dubai). */
  const followUpTomorrow = (lead: Lead) => {
    const iso = isoFromDubai(addDaysToKey(dubaiDayKey(), 1), '10:00')
    void persistLead(
      { ...lead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
      `Follow-up with ${lead.name} set for tomorrow, 10:00 AM`,
    )
  }
  /** After "Move all overdue to tomorrow": the moved tasks and follow-ups, as saved. */
  const applyMoved = (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => {
    setTasks((items) =>
      regroupTasks(
        items.map((task) => {
          const change = moved.tasks.find((item) => sameId(item.id, task.id))
          return change ? { ...task, dueAt: change.dueAt, due: formatDateTime(change.dueAt) } : task
        }),
      ),
    )
    setLeads((items) => items.map((lead) => moved.leads.find((item) => sameId(item.id, lead.id)) ?? lead))
  }
  /** Updates a lead on screen after the server already changed it (e.g. an activity moved its follow-up). */
  const updateLeadLocally = (next: Lead) =>
    setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? next : item)))

  /** Shared props for the deal screens (desktop pages and lead cards). */
  /** Demo only: a lead with a live deal is Won; one whose deals are all gone goes back to Negotiation. */
  const syncDemoLeadStage = (leadId: string, leadDeals: DealItem[]) => {
    const live = leadDeals.some((item) => item.stage !== 'cancelled')
    setLeads((items) =>
      items.map((item) =>
        !sameId(item.id, leadId)
          ? item
          : live
            ? { ...item, stage: 'Won', lostReason: null }
            : item.stage === 'Won'
              ? { ...item, stage: 'Negotiation' }
              : item,
      ),
    )
  }
  const dealProps: DealsShared = {
    deals: visibleDeals,
    setDeals,
    leads: visibleLeads,
    properties,
    members: teamMembers,
    role,
    onDealSaved: ({ deal, lead, property }) => {
      if (lead) updateLeadLocally(lead)
      else if (session?.demo) {
        // Demo data has no server: mirror its rule (a live deal wins the lead).
        const others = deals.filter((item) => item.id !== deal.id && item.leadId === deal.leadId)
        syncDemoLeadStage(deal.leadId, [...others, deal])
      }
      if (property) setProperties((items) => items.map((item) => (item.id === property.id ? { ...item, status: property.status } : item)))
    },
    onDealDeleted: (deal, lead) => {
      if (lead) updateLeadLocally(lead)
      else if (session?.demo) syncDemoLeadStage(deal.leadId, deals.filter((item) => item.id !== deal.id && item.leadId === deal.leadId))
    },
    onOpenLead: (id) => setSelectedId(id),
    notify: showNotice,
  }

  const persistBulk = async (
    ids: Array<string | number>,
    change: { agent?: TeamMember; stage?: Stage },
  ) => {
    const targets = leads.filter((lead) => ids.some((id) => sameId(id, lead.id)))
    const results = await Promise.all(
      targets.map((lead) => {
        let next = lead
        if (change.agent) next = withAgent(next, change.agent)
        if (change.stage) next = { ...next, stage: change.stage }
        return saveLeadAction(next)
      }),
    )
    const savedById = new Map<string, Lead>()
    results.forEach((result, index) => {
      if (result.ok) savedById.set(String(targets[index].id), result.data)
    })
    setLeads((items) => items.map((item) => savedById.get(String(item.id)) ?? item))
    const failed = targets.length - savedById.size
    const what =
      change.stage ? `moved to ${change.stage}` : `assigned to ${change.agent?.name}`
    showNotice(
      failed === 0
        ? `${savedById.size} lead${savedById.size === 1 ? '' : 's'} ${what}`
        : `${savedById.size} saved, ${failed} could not be updated`,
    )
  }

  /** Archives the leads ticked on the Leads page. */
  const archiveMany = async (ids: Array<string | number>) => {
    const result = await archiveLeadsAction(ids.map(String))
    if (!result.ok) return showNotice(result.error)
    const done = new Set(result.data)
    setLeads((items) => items.filter((item) => !done.has(String(item.id))))
    setTasks((items) =>
      items.map((task) => (task.leadId != null && done.has(String(task.leadId)) ? { ...task, lead: 'General', leadId: null } : task)),
    )
    const skipped = ids.length - done.size
    showNotice(`${done.size} lead${done.size === 1 ? '' : 's'} archived${skipped ? ` · ${skipped} could not be archived` : ''}`)
  }

  const removeArchived = (lead: Lead) => {
    setLeads((items) => items.filter((item) => !sameId(item.id, lead.id)))
    setTasks((items) => items.map((task) => (sameId(task.leadId, lead.id) ? { ...task, lead: 'General', leadId: null } : task)))
    setSelectedId(null)
    showNotice(`${lead.name} archived`)
  }

  /** An archived lead brought back: show it again, then (real accounts) reload its tasks and viewings. */
  const restoreLead = (lead: Lead) => {
    setLeads((items) => [lead, ...items.filter((item) => !sameId(item.id, lead.id))])
    showNotice(`${lead.name} restored`)
    if (!session?.demo) void refresh()
  }

  /** After merging a duplicate into `lead`: show the result, then (real accounts) reload from the server. */
  const onLeadsMerged = (lead: Lead, duplicateId: Lead['id']) => {
    const moved = <T extends { leadId?: string | number | null }>(item: T) => sameId(item.leadId, duplicateId)
    setLeads((items) => items.filter((item) => !sameId(item.id, duplicateId)).map((item) => (sameId(item.id, lead.id) ? lead : item)))
    setTasks((items) => regroupTasks(items.map((task) => (moved(task) ? { ...task, leadId: lead.id, lead: lead.name } : task))))
    setViewings((items) => items.map((v) => (moved(v) ? { ...v, leadId: String(lead.id), leadName: lead.name } : v)))
    setDeals((items) => items.map((deal) => (moved(deal) ? { ...deal, leadId: String(lead.id), leadName: lead.name } : deal)))
    setStageHistory((items) => items.filter((change) => !sameId(change.leadId, duplicateId)))
    showNotice(`Duplicate merged into ${lead.name}`)
    if (!session?.demo) void refresh()
  }

  /** Adds a staff member; resolves to an error message, or null on success. */
  const addTeamUser = async (name: string, email: string, userRole: Role, managerId: string | number | null) => {
    const result = await addStaffAction(name, email, userRole, managerId)
    if (!result.ok) {
      showNotice(result.error)
      return result.error
    }
    setTeamMembers((items) => [...items, result.data])
    showNotice(`${name} added · they can now sign in with ${email}`)
    return null
  }
  /** Shows a new (or removed) profile picture everywhere at once. */
  const changeAvatar = (memberId: string | number, avatarUrl: string | null) =>
    setTeamMembers((items) => items.map((item) => (sameId(item.id, memberId) ? { ...item, avatarUrl } : item)))

  /** Puts an agent under a manager (or none); their clients are handed over on the server. */
  const setAgentManager = async (agent: TeamMember, manager: TeamMember | null) => {
    const result = await setAgentManagerAction(agent.id, manager?.id ?? null)
    if (!result.ok) return showNotice(result.error)
    setTeamMembers((items) => items.map((item) => (sameId(item.id, agent.id) ? { ...item, ...result.data } : item)))
    if (session?.demo) {
      // Demo: clients stay with the old manager, as on the server.
      const oldManager = hierarchyOf(teamMembers).teams.find((team) => team.agents.some((a) => sameId(a.id, agent.id)))?.manager
      if (oldManager) {
        setLeads((items) =>
          items.map((lead) => (sameId(lead.agentId, agent.id) ? { ...lead, agentId: oldManager.id, agent: oldManager.name } : lead)),
        )
      }
    } else await refresh()
    showNotice(manager ? `${agent.name} now works under ${manager.name}` : `${agent.name} no longer works under a manager`)
  }

  const updateTeamMember = async (member: TeamMember) => {
    const result = await updateStaffAction(member.id, member.role, member.active)
    if (!result.ok) {
      showNotice(result.error)
      return
    }
    setTeamMembers((items) =>
      items.map((item) => (sameId(item.id, member.id) ? { ...item, ...result.data } : item)),
    )
    showNotice(`${member.name}’s access updated`)
  }

  /** Shows the CRM for a signed-in staff account. */
  const startSession = (data: CRMInitialData & { session: AppSession }) => {
    setDemoMode(false)
    setSession(data.session)
    setTeamMembers(data.teamMembers)
    setLeads(data.leads)
    setTasks(regroupTasks(data.tasks))
    setActivityDaily(data.activityDaily)
    setProperties(data.properties)
    setViewings(data.viewings)
    setTemplates(data.templates)
    setTeams(data.teams)
    setDeals(data.deals)
    setStageRules(data.stageRules)
    setStageHistory(data.stageHistory)
    setTargets(data.targets)
    setOlderClosed(data.olderClosedLeads)
    setMentions(data.mentions)
    setFollowUpSequence(data.followUpSequence)
    setLastSynced(Date.now())
    setPage('dashboard')
    setSelectedId(null)
  }
  /** Signs in to the sample-data demo (browser only). */
  const demoLogin = (demoRole: Role) => {
    const member = team.find((item) => item.role === demoRole && item.active)
    if (!member) return
    const sampleLeads = demoLeads()
    setDemoMode(true, member.name)
    setSession({ id: member.id, name: member.name, email: member.email, role: member.role, teamId: null, demo: true })
    // As on the server: a manager sees their own team and the agents nobody manages.
    const tree = hierarchyOf(team)
    setTeamMembers(
      demoRole === 'Manager'
        ? team.filter((item) => sameId(item.teamId, member.teamId) || tree.unmanaged.includes(item))
        : team,
    )
    setLeads(sampleLeads)
    setTasks(demoTasks(sampleLeads))
    setActivityDaily([])
    const sampleProperties = demoProperties()
    setProperties(sampleProperties)
    setViewings(demoViewings(sampleLeads, sampleProperties))
    const sampleDeals = demoDeals(sampleLeads, sampleProperties)
    seedDemoDeals(sampleDeals)
    setDeals(sampleDeals)
    setTemplates(DEFAULT_TEMPLATES)
    setStageRules(resetDemoStageRules())
    setStageHistory(demoStageHistory(sampleLeads))
    setTargets(demoTargets(team, monthKey()))
    setOlderClosed(0)
    setMentions([])
    setFollowUpSequence(demoFollowUpSequence())
    setLastSynced(Date.now())
    setTeams(
      tree.teams.map(({ manager }) => ({ id: String(manager.teamId), name: `${manager.name}’s team`, assignmentMode: 'off' })),
    )
    setPage('dashboard')
    setSelectedId(null)
  }
  const logout = async () => {
    const waiting = readQueue().length
    if (
      waiting &&
      !(await confirmAction({
        title: `Sign out and lose ${waiting} unsaved change${waiting === 1 ? '' : 's'}?`,
        message: `${waiting === 1 ? 'A change' : `${waiting} changes`} made offline ${waiting === 1 ? 'has' : 'have'} not reached the CRM yet. Signing out now discards ${waiting === 1 ? 'it' : 'them'}.`,
        confirmLabel: 'Sign out',
        danger: true,
      }))
    ) {
      return
    }
    clearQueue()
    setQueueOwner('')
    // Don't leave this person's client list on the device.
    void clearOfflineCopies()
    if (session?.demo) setDemoMode(false)
    else {
      // Stop this person's notifications on this device.
      await disablePush().catch(() => undefined)
      await fetch('/api/app-auth/logout', { method: 'POST' }).catch(() => undefined)
    }
    setSession(null)
    setLeads([])
    setTasks([])
    setTeamMembers([])
    setProperties([])
    setViewings([])
    setDeals([])
    setSelectedId(null)
    setPage('dashboard')
  }
  const openAddLead = () => {
    setDrawerLead(null)
    setDrawer(true)
  }
  const navigate = (next: Page, tab?: string) => {
    setPage(next)
    setSelectedId(null)
    if (tab) setLeadsTab(tab)
  }

  if (!session && mfaPending) {
    return (
      <TwoStepSignIn
        pending={mfaPending}
        onSignedIn={(data) => {
          setMfaPending(null)
          startSession(data)
        }}
        onCancel={() => {
          setMfaPending(null)
          void fetch('/api/app-auth/logout', { method: 'POST' }).catch(() => undefined)
        }}
      />
    )
  }
  if (!session) {
    /** Turns a verified Firebase ID token into an app session. */
    const exchangeToken = async (idToken: string): Promise<LoginFeedback> => {
      const response = await fetch('/api/app-auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      })
      const result = (await response.json()) as SignInResult
      if (!result.ok) return result.pending ? { info: result.error } : { error: result.error }
      if ('mfa' in result) setMfaPending({ step: result.mfa, name: result.name })
      else startSession(result.data)
      return null
    }
    const asFeedback = (error: unknown, fallback: string): LoginFeedback => ({
      error: error instanceof Error ? error.message : fallback,
    })
    return (
      <Login
        onDemoLogin={demoLoginEnabled ? demoLogin : undefined}
        onLogin={
          firebaseEnabled
            ? async (email, password) => {
                try {
                  const result = await signInWithEmail(email, password)
                  if ('unverified' in result) {
                    return {
                      info: 'Please verify your email first. We’ve sent a new verification link to your inbox.',
                    }
                  }
                  return await exchangeToken(result.idToken)
                } catch (error) {
                  return asFeedback(error, 'Sign-in failed.')
                }
              }
            : undefined
        }
        onSignUp={
          firebaseEnabled
            ? async (name, email, password) => {
                try {
                  await signUpWithEmail(name, email, password)
                  return {
                    info: 'Account created. Check your inbox to verify your email, then sign in. An administrator will approve your access.',
                  }
                } catch (error) {
                  return asFeedback(error, 'The account could not be created.')
                }
              }
            : undefined
        }
        onResetPassword={
          firebaseEnabled
            ? async (email) => {
                try {
                  await sendPasswordReset(email)
                  return { info: 'If an account exists for this email, a reset link is on its way.' }
                } catch (error) {
                  return asFeedback(error, 'The reset email could not be sent.')
                }
              }
            : undefined
        }
        onGoogleLogin={
          firebaseEnabled
            ? async () => {
                try {
                  const idToken = await signInWithGoogle()
                  if (!idToken) return null // window closed
                  return await exchangeToken(idToken)
                } catch (error) {
                  return asFeedback(error, 'Google sign-in failed.')
                }
              }
            : undefined
        }
      />
    )
  }
  if (isMobile) {
    return (
      <MobileApp
        leads={visibleLeads}
        tasks={visibleTasks}
        setTasks={setTasks}
        role={role}
        userId={session.id}
        userName={session.name}
        userEmail={session.email}
        avatarUrl={myAvatar}
        onAvatarChanged={changeAvatar}
        teamMembers={teamMembers}
        activityDaily={activityDaily}
        alerts={alerts}
        readIds={readIds}
        onReadAlerts={markRead}
        onDeleteAlert={deleteAlert}
        onAddUser={addTeamUser}
        onUpdateTeamMember={updateTeamMember}
        onSetManager={setAgentManager}
        onPersistLead={persistLead}
        onLocalLeadUpdate={updateLeadLocally}
        onArchived={removeArchived}
        onRefresh={refresh}
        onLogout={logout}
        properties={properties}
        setProperties={setProperties}
        viewings={visibleViewings}
        setViewings={setViewings}
        templates={templates}
        setTemplates={setTemplates}
        teams={teams}
        setTeams={setTeams}
        stageRules={stageRules}
        onStageRulesSaved={setStageRules}
        stageHistory={stageHistory}
        targets={targets}
        onTargetsSaved={setTargets}
        onLeadsMerged={onLeadsMerged}
        followUpSequence={followUpSequence}
        lastSynced={lastSynced}
        onMoved={applyMoved}
        onLeadRestored={restoreLead}
        olderClosed={olderClosed}
        onEnsureLead={ensureLead}
        dealProps={dealProps}
        pendingChanges={pendingChanges}
        demo={Boolean(session.demo)}
        openTarget={openTarget}
        onOpenTargetHandled={() => setOpenTarget(null)}
      />
    )
  }
  return (
    <div className="app-shell">
      <Sidebar
        page={page}
        setPage={(p) => navigate(p)}
        role={role}
        userId={session.id}
        userName={session.name}
        userEmail={session.email}
        avatarUrl={myAvatar}
        onAvatarChanged={changeAvatar}
        taskCount={openTaskCount}
        onLogout={logout}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />
      <div className={`app-main ${collapsed ? 'wide' : ''}`}>
        <Topbar
          role={role}
          userName={session.name}
          avatarUrl={myAvatar}
          setMobileOpen={setMobileOpen}
          alerts={alerts}
          readIds={readIds}
          onRead={markRead}
          onDelete={deleteAlert}
          onOpenAlert={(alert) => {
            if (alert.leadId != null) setSelectedId(alert.leadId)
          }}
        />
        {(!online || pendingChanges > 0) && !session.demo && (
          <p role="status" className="mx-6 mt-3 rounded-md bg-[var(--tone-amber-bg)] px-3 py-2 text-xs text-[var(--tone-amber-fg)]">
            {!online ? 'You’re offline. Calls, notes and task ticks are kept on this device. ' : ''}
            {pendingChanges > 0
              ? `${pendingChanges} change${pendingChanges === 1 ? '' : 's'} waiting to sync.`
              : 'Other changes need a connection.'}
          </p>
        )}
        {session.demo && (
          <p className="mx-6 mt-3 rounded-md bg-[var(--tone-amber-bg)] px-3 py-2 text-xs text-[var(--tone-amber-fg)]">
            Demo mode · sample data only, nothing is saved. Sign in with your account for real data.
          </p>
        )}
        <main className="content">
          {selected ? (
            <LeadDetail
              key={String(selected.id)}
              lead={selected}
              role={role}
              agents={teamMembers}
              tasks={visibleTasks}
              setTasks={setTasks}
              currentUserId={session.id}
              onBack={() => setSelectedId(null)}
              onEdit={() => {
                setDrawerLead(selected)
                setDrawer(true)
              }}
              onSaveLead={persistLead}
              onLocalUpdate={updateLeadLocally}
              onArchived={removeArchived}
              notify={showNotice}
              properties={properties}
              viewings={visibleViewings}
              setViewings={setViewings}
              templates={templates}
              userName={session.name}
              dealProps={dealProps}
              allLeads={visibleLeads}
              onLeadsMerged={onLeadsMerged}
              followUpSequence={followUpSequence}
            />
          ) : (
            <>
              {page === 'dashboard' && (
                <Dashboard
                  role={role}
                  userName={session.name}
                  leads={visibleLeads}
                  tasks={visibleTasks}
                  viewings={visibleViewings}
                  agents={teamMembers}
                  userId={session.id}
                  coldReminders={stageRules.cold}
                  onToggleTask={(task) => void toggleTask(task)}
                  onFollowUpTomorrow={followUpTomorrow}
                  overdueAction={
                    <MoveOverdue
                      tasks={visibleTasks}
                      leads={visibleLeads}
                      userId={session.id}
                      onMoved={applyMoved}
                      notify={showNotice}
                      className="outline-btn dash-day__move"
                    />
                  }
                  onOpenLead={(lead) => setSelectedId(lead.id)}
                  onNavigate={navigate}
                  onAddLead={openAddLead}
                  targetsPanel={
                    <TargetsPanel
                      members={teamMembers}
                      targets={targets}
                      deals={visibleDeals}
                      viewings={visibleViewings}
                      role={role}
                      currentUserId={session.id}
                      teamId={teamMembers.find((member) => sameId(member.id, session.id))?.teamId ?? session.teamId}
                      onSaved={(saved) => {
                        setTargets(saved)
                        showNotice('Targets saved')
                      }}
                    />
                  }
                />
              )}
              {page === 'leads' && (
                <LeadsPage
                  leads={visibleLeads}
                  viewings={visibleViewings}
                  role={role}
                  currentUserId={session.id}
                  agents={teamMembers}
                  initialTab={leadsTab}
                  onOpen={(lead) => {
                    // Older closed leads come from the server page: keep the one opened.
                    void ensureLead(lead)
                    setSelectedId(lead.id)
                  }}
                  onAdd={openAddLead}
                  onBulk={persistBulk}
                  onImported={(message) => {
                    showNotice(message)
                    void refresh()
                  }}
                  onRestored={restoreLead}
                  onBulkArchive={archiveMany}
                  olderClosed={olderClosed}
                />
              )}
              {page === 'pipeline' && (
                <PipelinePage
                  leads={visibleLeads}
                  agents={teamMembers}
                  role={role}
                  onOpen={(lead) => setSelectedId(lead.id)}
                  onAdd={openAddLead}
                  onMove={(lead, stage) => {
                    if (stage === 'Lost' || stage === 'Won') return
                    void persistLead({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
                  }}
                  dealProps={dealProps}
                />
              )}
              {page === 'properties' && (
                <>
                  <PageHeader title="Properties" description="Your inventory, matched to the right leads." />
                  <PropertiesView
                    properties={properties}
                    setProperties={setProperties}
                    leads={visibleLeads}
                    role={role}
                    userId={session.id}
                    userName={session.name}
                    userEmail={session.email}
                    templates={templates}
                    onOpenLead={(id) => setSelectedId(id)}
                    notify={showNotice}
                  />
                </>
              )}
              {page === 'deals' && (
                <>
                  <PageHeader title="Deals" description="Reservations to completion, with commission and client payments." />
                  <DealsView {...dealProps} />
                </>
              )}
              {page === 'reports' && (
                <>
                  <PageHeader title="Reports" description="Where business comes from, and how fast the team responds." />
                  <ReportsView
                    leads={visibleLeads}
                    viewings={visibleViewings}
                    deals={visibleDeals}
                    activityDaily={activityDaily}
                    role={role}
                    stageHistory={stageHistory}
                    olderClosed={olderClosed}
                  />
                </>
              )}
              {page === 'tasks' && (
                <TasksPage
                  tasks={visibleTasks}
                  setTasks={setTasks}
                  leads={visibleLeads}
                  currentUserId={session.id}
                  onMoved={applyMoved}
                  notify={showNotice}
                  onOpenLead={(leadId) => {
                    if (visibleLeads.some((lead) => sameId(lead.id, leadId))) setSelectedId(leadId)
                    else showNotice('This task is not linked to a lead you can open')
                  }}
                />
              )}
              {page === 'calendar' && (
                <CalendarPage
                  leads={visibleLeads}
                  tasks={visibleTasks}
                  viewings={visibleViewings}
                  agents={teamMembers}
                  role={role}
                  userId={session.id}
                  onOpenLead={(leadId) => setSelectedId(leadId)}
                  onOpenTasks={() => navigate('tasks')}
                />
              )}
              {page === 'team' && role !== 'Agent' && (
                <TeamPage
                  role={role}
                  currentUserId={session.id}
                  onAvatarChanged={changeAvatar}
                  members={teamMembers}
                  openTasks={openTasksByAssignee(tasks)}
                  onAddUser={addTeamUser}
                  onUpdateMember={updateTeamMember}
                  onSetManager={setAgentManager}
                />
              )}
              {page === 'settings' && (
                <SettingsPage
                  userEmail={session.email}
                  demo={Boolean(session.demo)}
                  role={role}
                  templates={templates}
                  onTemplatesSaved={setTemplates}
                  teams={teams}
                  onTeamsChanged={setTeams}
                  stageRules={stageRules}
                  onStageRulesSaved={setStageRules}
                  open={settingsOpen}
                />
              )}
            </>
          )}
        </main>
      </div>
      {drawer && (
        <LeadDrawer
          key={drawerLead ? String(drawerLead.id) : 'new'}
          role={role}
          currentUser={{ id: session.id, name: session.name }}
          agents={teamMembers}
          lead={drawerLead ?? undefined}
          onClose={() => setDrawer(false)}
          onOpenLead={(id) => setSelectedId(id)}
          onSave={async (lead) => {
            const result = await saveLeadAction({ ...lead, teamId: lead.teamId ?? session.teamId })
            if (!result.ok) return result.error
            const saved = result.data
            setLeads((items) =>
              items.some((item) => sameId(item.id, lead.id))
                ? items.map((item) => (sameId(item.id, lead.id) ? saved : item))
                : [saved, ...items],
            )
            setDrawer(false)
            setDrawerLead(null)
            showNotice(drawerLead ? 'Lead information updated' : `${saved.name} added`)
            return null
          }}
        />
      )}
      {desktopNotice && (
        <div className="desktop-toast" role="status">
          {desktopNotice}
        </div>
      )}
    </div>
  )
}
