'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { OLDER_TAB, RECENT_CLOSED_DAYS } from '@/lib/lead-window'
import { olderLeadsAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { Lead, Role, sources, Stage, TaskItem } from '@/data/mockData'
import { CalendarView, LeadBoard } from '@/mobile/MobileFeatures'
import { type ViewingItem } from '@/lib/crm-types'
import { GlassRadio } from '@/components/GlassRadio'
import { formatDateTime } from '@/lib/dubai-time'
import { rememberCall } from '@/lib/call-log'
import { byScore, type LeadScore, scoreMap } from '@/lib/lead-score'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import { type LeadFilters, MobileAvatar, MobileBadge, MobileBudget, sameId, telLink } from '@/mobile/parts'

export function SwipeLeadCard({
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

export function MobileLeads({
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
