'use client'

import { useEffect, useMemo, useState } from 'react'
import { importLeadsAction, olderLeadsAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { Lead, Role, sources, Stage, team, type TeamMember } from '@/data/mockData'
import { assignableMembers, followUpsDue, ownerLabel } from '@/lib/crm-insights'
import { formatDateTime, formatRelative } from '@/lib/dubai-time'
import { type ViewingItem } from '@/lib/crm-types'
import { CSV_TEMPLATE, parseLeadsCsv } from '@/lib/csv-import'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import { ArchivedLeads } from '@/components/realestate/ArchivedLeads'
import { OLDER_TAB, RECENT_CLOSED_DAYS } from '@/lib/lead-window'
import { byScore, scoreMap } from '@/lib/lead-score'
import { hierarchyOf } from '@/lib/hierarchy'
import { Dialog } from '@/components/realestate/ui'
import { ListSkeleton } from '@/components/Skeleton'
import { ALL_STAGES, Avatar, avatarOf, Badge, BudgetValue, EmptyState, PageHeader, sameId } from '@/components/desktop/shared'
import { confirmAction } from '@/components/confirm'

export const PAGE_SIZE = 25
export const LEAD_TABS = ['All', 'My leads', 'Follow-up due', 'Overdue follow-up'] as const

export function LeadsPage({
  leads,
  viewings,
  role,
  currentUserId,
  agents,
  initialTab = 'All',
  onOpen,
  onAdd,
  onBulk,
  onImported,
  onRestored,
  onBulkArchive,
  olderClosed,
}: {
  leads: Lead[]
  viewings: ViewingItem[]
  role: Role
  currentUserId: string | number
  agents: TeamMember[]
  initialTab?: string
  onOpen: (l: Lead) => void
  onAdd: () => void
  onBulk: (ids: Array<string | number>, change: { agent?: TeamMember; stage?: Stage }) => Promise<void>
  onImported: (message: string) => void
  onRestored: (lead: Lead) => void
  onBulkArchive: (ids: Array<string | number>) => Promise<void>
  /** Won/lost leads older than the window, fetched from the server a page at a time. */
  olderClosed: number
}) {
  const [tab, setTab] = useState<string>(initialTab)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [stage, setStage] = useState('All stages')
  const [source, setSource] = useState('All sources')
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkAgent, setBulkAgent] = useState('')
  const [bulkStage, setBulkStage] = useState<Stage>('Contacted')
  const [busy, setBusy] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [sort, setSort] = useState<'hot' | 'newest'>('hot')
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  useEffect(() => setTab(initialTab), [initialTab])
  // Back to the first page whenever the filters change.
  useEffect(() => setPage(1), [tab, query, stage, source])

  const tabs = olderClosed > 0 ? [...LEAD_TABS, OLDER_TAB] : LEAD_TABS
  const older = tab === OLDER_TAB
  const [olderResult, setOlderResult] = useState<{ leads: Lead[]; total: number; error?: string } | null>(null)
  // Older closed leads come from the server, one page at a time (search waits for typing to pause).
  useEffect(() => {
    if (!older) return
    let live = true
    const timer = setTimeout(
      () =>
        void olderLeadsAction({ query, stage, source, page, pageSize: PAGE_SIZE }).then((result) => {
          if (live) setOlderResult(result.ok ? result.data : { leads: [], total: 0, error: result.error })
        }),
      query ? 300 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [older, query, stage, source, page])
  const assignable = assignableMembers(agents)
  const matchesTab = (lead: Lead, name: string) =>
    name === 'All' ||
    (name === 'My leads' && sameId(lead.agentId, currentUserId)) ||
    (name === 'Follow-up due' && followUpsDue([lead]).length > 0) ||
    (name === 'Overdue follow-up' && lead.overdue)
  const text = query.trim().toLowerCase()
  const digits = query.replace(/\D/g, '')
  const matching = leads.filter(
    (lead) =>
      matchesTab(lead, tab) &&
      (!text ||
        lead.name.toLowerCase().includes(text) ||
        lead.email.toLowerCase().includes(text) ||
        (digits.length >= 3 && lead.phone.replace(/\D/g, '').includes(digits))) &&
      (stage === 'All stages' || lead.stage === stage) &&
      (source === 'All sources' || lead.source === source),
  )
  // Hottest first puts the best prospects on top; Won and Lost (no score) go last.
  const shown = sort === 'hot' ? byScore(matching, scores) : matching
  const totalShown = older ? (olderResult?.total ?? 0) : shown.length
  const pages = Math.max(1, Math.ceil(totalShown / PAGE_SIZE))
  const current = Math.min(page, pages)
  const pageLeads = older ? (olderResult?.leads ?? []) : shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const pageIds = pageLeads.map((lead) => String(lead.id))
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id))
  const toggle = (id: string) =>
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const runBulk = async (change: { agent?: TeamMember; stage?: Stage }) => {
    setBusy(true)
    await onBulk([...selectedIds], change)
    setBusy(false)
    setSelectedIds(new Set())
  }
  const canBulk = role !== 'Agent' && !older

  return (
    <>
      <PageHeader
        title="Leads"
        description={`${leads.length} leads · ${leads.filter((l) => l.overdue).length} need attention`}
      >
        {role !== 'Agent' && (
          <button className="outline-btn" onClick={() => setArchivedOpen(true)}>
            <Icon name="archive" /> Archived
          </button>
        )}
        <button className="outline-btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" /> Import CSV
        </button>
        <button className="primary-btn" onClick={onAdd}>
          <Icon name="plus" /> Add lead
        </button>
      </PageHeader>
      <section className="panel leads-panel">
        <div className="saved-tabs">
          {tabs.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
              <span>{t === OLDER_TAB ? olderClosed : leads.filter((lead) => matchesTab(lead, t)).length}</span>
            </button>
          ))}
        </div>
        <div className="filterbar">
          <div className="search-box">
            <Icon name="search" />
            <input
              placeholder="Search by name, email or phone..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search leads"
            />
          </div>
          <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Filter by stage">
            <option>All stages</option>
            {ALL_STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {!older && (
            <select value={sort} onChange={(e) => setSort(e.target.value as 'hot' | 'newest')} aria-label="Sort leads">
              <option value="hot">Hottest first</option>
              <option value="newest">Newest first</option>
            </select>
          )}
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source">
            <option>All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {canBulk && selectedIds.size > 0 && (
          <div className="bulkbar">
            <span>
              {selectedIds.size} selected ·{' '}
              <button className="link-btn" onClick={() => setSelectedIds(new Set())}>
                Clear
              </button>
            </span>
            <select
              value={bulkAgent}
              onChange={(event) => setBulkAgent(event.target.value)}
              aria-label="Assign selected leads to"
            >
              <option value="" disabled>
                Assign to…
              </option>
              {assignable.map((member) => (
                <option value={String(member.id)} key={member.id}>
                  {ownerLabel(member, assignable)}
                </option>
              ))}
            </select>
            <button
              disabled={busy || !assignable.some((member) => String(member.id) === bulkAgent)}
              onClick={() => {
                const agent = assignable.find((member) => String(member.id) === bulkAgent)
                if (agent) void runBulk({ agent })
              }}
            >
              Assign
            </button>
            <select
              value={bulkStage}
              onChange={(event) => setBulkStage(event.target.value as Stage)}
              aria-label="Stage for selected leads"
            >
              {ALL_STAGES.filter((item) => item !== 'Lost' && item !== 'Won').map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <button disabled={busy} onClick={() => void runBulk({ stage: bulkStage })}>
              Change stage
            </button>
            <button
              className="bulk-archive"
              disabled={busy}
              onClick={async () => {
                const n = selectedIds.size
                if (!(await confirmAction({ title: `Archive ${n} lead${n === 1 ? '' : 's'}?`, message: 'They will be hidden from all lists. You can restore them from Archived.', confirmLabel: 'Archive', danger: true }))) return
                setBusy(true)
                await onBulkArchive([...selectedIds])
                setBusy(false)
                setSelectedIds(new Set())
              }}
            >
              <Icon name="archive" size={14} /> Archive
            </button>
          </div>
        )}
        {older && (
          <p className="older-leads-note">
            Won and lost leads last changed more than {RECENT_CLOSED_DAYS} days ago. They stay on the server and load a page at
            a time, most recently closed first.
            {olderResult?.error ? <strong> {olderResult.error}</strong> : null}
          </p>
        )}
        {older && !olderResult ? (
          <ListSkeleton rows={3} label="Loading older leads" />
        ) : totalShown === 0 ? (
          <EmptyState
            title={leads.length === 0 && !older ? 'No leads yet' : 'No leads match these filters'}
            text={
              leads.length === 0
                ? 'Add a lead or import a spreadsheet to get started.'
                : 'Try another tab, stage or search.'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="leads-table">
                <thead>
                  <tr>
                    {canBulk && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all leads on this page"
                          checked={allOnPageSelected}
                          onChange={() =>
                            setSelectedIds((current) => {
                              const next = new Set(current)
                              for (const id of pageIds) {
                                if (allOnPageSelected) next.delete(id)
                                else next.add(id)
                              }
                              return next
                            })
                          }
                        />
                      </th>
                    )}
                    <th>NAME</th>
                    <th>SCORE</th>
                    <th>PHONE</th>
                    <th>SOURCE</th>
                    <th>STAGE</th>
                    <th>BUDGET</th>
                    <th>PURPOSE</th>
                    <th>ASSIGNED AGENT</th>
                    <th>NEXT FOLLOW-UP</th>
                    <th>LAST CONTACTED</th>
                  </tr>
                </thead>
                <tbody>
                  {pageLeads.map((lead) => (
                    <tr key={lead.id} onClick={() => onOpen(lead)}>
                      {canBulk && (
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${lead.name}`}
                            checked={selectedIds.has(String(lead.id))}
                            onChange={() => toggle(String(lead.id))}
                          />
                        </td>
                      )}
                      <td>
                        <div className="name-cell">
                          <span className="flag">{lead.flag}</span>
                          <div>
                            <strong>{lead.name}</strong>
                            <small>{lead.nationality}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <LeadScoreBadge score={scores.get(String(lead.id))} />
                      </td>
                      <td>{lead.phone}</td>
                      <td>
                        <span className="source-tag">{lead.source}</span>
                      </td>
                      <td>
                        <Badge stage={lead.stage} />
                      </td>
                      <td>
                        <BudgetValue lead={lead} compact />
                      </td>
                      <td>
                        <span className="purpose-tag">{lead.purpose}</span>
                      </td>
                      <td>
                        <div className="agent-cell">
                          {lead.agentId && <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} />}
                          <span>{lead.agent}</span>
                        </div>
                      </td>
                      <td>
                        <span className={lead.overdue ? 'due overdue' : 'due'}>
                          {lead.overdue && <i />}
                          {formatDateTime(lead.nextFollowUpISO)}
                        </span>
                      </td>
                      <td className="muted">{formatRelative(lead.lastContactedISO)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-lead-list">
              {pageLeads.map((lead) => (
                <button className="mobile-lead-card" key={lead.id} onClick={() => onOpen(lead)}>
                  <div className="mobile-card-head">
                    <div className="name-cell">
                      <span className="flag">{lead.flag}</span>
                      <div>
                        <strong>{lead.name}</strong>
                        <small>{lead.phone}</small>
                      </div>
                    </div>
                    <Badge stage={lead.stage} />
                  </div>
                  <div className="mobile-card-data">
                    <span>
                      Budget
                      <BudgetValue lead={lead} compact />
                    </span>
                    <span>
                      Agent<strong>{lead.agent}</strong>
                    </span>
                  </div>
                  <div className={lead.overdue ? 'mobile-due overdue' : 'mobile-due'}>
                    <Icon name="calendar" size={14} /> {formatDateTime(lead.nextFollowUpISO)}
                  </div>
                </button>
              ))}
            </div>
            <div className="pagination">
              <span>
                Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, totalShown)} of{' '}
                {totalShown} leads
              </span>
              <div>
                <button disabled={current === 1} onClick={() => setPage(current - 1)}>
                  Previous
                </button>
                <button className="active" aria-current="page">
                  {current} / {pages}
                </button>
                <button disabled={current === pages} onClick={() => setPage(current + 1)}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {archivedOpen && (
        <Dialog title="Archived leads" wide onClose={() => setArchivedOpen(false)}>
          <ArchivedLeads onRestored={onRestored} />
        </Dialog>
      )}
      {importOpen && (
        <ImportLeadsDialog
          managers={role === 'Admin' ? hierarchyOf(agents).teams.map((team) => team.manager).filter((m) => m.active) : null}
          onClose={() => setImportOpen(false)}
          onImported={(message, close) => {
            if (close) setImportOpen(false)
            onImported(message)
          }}
        />
      )}
    </>
  )
}

/** Upload a CSV, preview what will happen, then import. */
export function ImportLeadsDialog({
  managers,
  onClose,
  onImported,
}: {
  /** Admins choose which manager's team gets the leads; null for everyone else. */
  managers: TeamMember[] | null
  onClose: () => void
  /** Reports the result; `close` is false when there are skipped rows to review. */
  onImported: (message: string, close: boolean) => void
}) {
  const [rows, setRows] = useState<ReturnType<typeof parseLeadsCsv>['rows']>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [report, setReport] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [managerId, setManagerId] = useState(managers?.length === 1 ? String(managers[0].id) : '')
  const readFile = async (file?: File) => {
    setError('')
    setReport([])
    setRows([])
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB. Split it into smaller files.')
    const parsed = parseLeadsCsv(await file.text())
    setFileName(file.name)
    if (parsed.missingColumns.length) {
      return setError(
        `The file needs these columns: ${parsed.missingColumns.join(', ')}. Download the template to see the format.`,
      )
    }
    if (parsed.rows.length === 0) return setError('The file has no lead rows.')
    setRows(parsed.rows)
  }
  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`
  return (
    <>
      <button className="modal-scrim" onClick={onClose} aria-label="Close import" />
      <section className="desktop-modal" role="dialog" aria-modal="true" aria-label="Import leads">
        <div className="desktop-modal-head">
          <div>
            <span>IMPORT</span>
            <h2>Import leads from a spreadsheet</h2>
          </div>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="desktop-modal-body">
          <p className="text-xs text-[var(--muted)]">
            Save your sheet as CSV. Required columns: <b>Name</b> and <b>Phone</b>. Optional: Email,
            Source, Budget, Currency, Nationality, Area. Leads whose phone already exists are skipped.{' '}
            <a className="link-btn" href={templateHref} download="svish-leads-template.csv">
              Download template
            </a>
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose CSV file"
            onChange={(event) => void readFile(event.target.files?.[0])}
          />
          {managers && (
            <label className="flex flex-col gap-1 text-xs">
              Team that gets these leads
              <select value={managerId} onChange={(event) => setManagerId(event.target.value)} aria-label="Manager’s team">
                <option value="">Choose a manager…</option>
                {managers.map((manager) => (
                  <option key={manager.id} value={String(manager.id)}>
                    {manager.name}’s team
                  </option>
                ))}
              </select>
            </label>
          )}
          {rows.length > 0 && (
            <p className="text-xs">
              <b>{rows.length}</b> rows found in {fileName}.
            </p>
          )}
          {error && <p className="login-error">{error}</p>}
          {report.length > 0 && (
            <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-[var(--muted)]">
              {report.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="desktop-modal-footer">
          <button className="outline-btn" onClick={onClose}>
            {report.length ? 'Close' : 'Cancel'}
          </button>
          <button
            className="primary-btn"
            disabled={rows.length === 0 || busy}
            onClick={async () => {
              if (managers && !managerId) return setError('Choose the manager whose team gets these leads.')
              setBusy(true)
              const result = await importLeadsAction(rows, managers ? managerId : null)
              setBusy(false)
              if (!result.ok) return setError(result.error)
              const { created, duplicates, errors } = result.data
              const summary = `${created} lead${created === 1 ? '' : 's'} imported${
                duplicates.length ? ` · ${duplicates.length} duplicates skipped` : ''
              }${errors.length ? ` · ${errors.length} rows with errors` : ''}`
              if (duplicates.length || errors.length) {
                setRows([])
                setReport([
                  summary,
                  ...duplicates.map((item) => `Already exists: ${item}`),
                  ...errors.map((item) => `Row ${item.row}: ${item.message}`),
                ])
                if (created > 0) onImported(summary, false)
                return
              }
              onImported(summary, true)
            }}
          >
            {busy ? 'Importing…' : `Import ${rows.length || ''} leads`}
          </button>
        </div>
      </section>
    </>
  )
}
