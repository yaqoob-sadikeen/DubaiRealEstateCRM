'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Lead, Role } from '@/data/mockData'
import type { DailyCount, DealItem, ViewingItem } from '@/lib/crm-types'
import { commissionSummary } from '@/lib/deals'
import { dubaiDayKey } from '@/lib/dubai-time'
import { formatMoney } from '@/lib/money'
import {
  agentPerformance,
  formatMinutes,
  funnel,
  leadsInPeriod,
  lostReasons,
  PERIOD_LABELS,
  periodStart,
  responseStats,
  sourcePerformance,
  type ReportPeriod,
} from '@/lib/reports'
import { OPEN_PIPELINE, STALL_DAYS, stageTimeReport, type StageChange } from '@/lib/stage-time'
import { reportLeadsAction } from '@/lib/crm-actions'
import { periodNeedsOlderLeads } from '@/lib/lead-window'

/** Real reports from the leads, viewings and deals this person may see. */
export function ReportsView({
  leads,
  viewings,
  deals,
  activityDaily,
  role,
  stageHistory = [],
  olderClosed = 0,
}: {
  leads: Lead[]
  viewings: ViewingItem[]
  deals: DealItem[]
  activityDaily: DailyCount[]
  role: Role
  /** Stage changes (from the audit log), for "Time in each stage". */
  stageHistory?: StageChange[]
  /** Won/lost leads not loaded up front; long periods fetch the ones they need. */
  olderClosed?: number
}) {
  const [period, setPeriod] = useState<ReportPeriod>('month')
  // Older closed leads for "This year" / "All time", fetched once per period.
  const [older, setOlder] = useState<Partial<Record<ReportPeriod, Lead[]>>>({})
  const [olderError, setOlderError] = useState('')
  const needsOlder = olderClosed > 0 && periodNeedsOlderLeads(periodStart(period))
  const loadingOlder = needsOlder && !older[period]
  useEffect(() => {
    if (!needsOlder || older[period]) return
    let live = true
    const from = periodStart(period)
    void reportLeadsAction(from ? from.toISOString() : null).then((result) => {
      if (!live) return
      if (result.ok) setOlder((current) => ({ ...current, [period]: result.data }))
      else setOlderError(result.error)
    })
    return () => {
      live = false
    }
  }, [needsOlder, older, period])
  const report = useMemo(() => {
    const from = periodStart(period)
    const extra = (needsOlder && older[period]) || []
    const known = new Set(leads.map((lead) => String(lead.id)))
    const allLeads = extra.length ? [...leads, ...extra.filter((lead) => !known.has(String(lead.id)))] : leads
    const periodLeads = leadsInPeriod(allLeads, from)
    const fromKey = from ? dubaiDayKey(from) : ''
    return {
      periodLeads,
      steps: funnel(periodLeads),
      sources: sourcePerformance(periodLeads, viewings, deals),
      response: responseStats(periodLeads),
      agents: agentPerformance(periodLeads, viewings, deals, from),
      lost: lostReasons(periodLeads),
      money: commissionSummary(deals, from),
      activities: activityDaily.filter((day) => day.date >= fromKey).reduce((sum, day) => sum + day.count, 0),
      stageTime: stageTimeReport(periodLeads, stageHistory),
    }
  }, [period, leads, viewings, deals, activityDaily, stageHistory, needsOlder, older])
  const won = report.periodLeads.filter((lead) => lead.stage === 'Won').length
  const total = report.periodLeads.length
  const maxLost = Math.max(1, ...report.lost.map((row) => row.count))

  return (
    <div className="ui-scope flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Report period">
        {(Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((item) => (
          <button
            key={item}
            role="radio"
            aria-checked={period === item}
            onClick={() => setPeriod(item)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
              period === item ? 'border-[var(--ui-accent)] bg-[var(--ui-accent)] !text-white' : 'border-[var(--ui-line)]'
            }`}
          >
            {PERIOD_LABELS[item]}
          </button>
        ))}
      </div>
      {(loadingOlder || olderError) && (
        <p className="-mt-2 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]" role="status">
          {olderError || 'Loading older won and lost leads for this period…'}
        </p>
      )}
      {period !== 'all' && (
        <p className="-mt-2 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
          {period === 'month' || period === '30d' ? 'Activity counts cover up to the last 90 days. ' : ''}
          Leads are counted in the period they arrived.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Tile label="New leads" value={String(total)} />
        <Tile label="Won" value={String(won)} note={total ? `${Math.round((won / total) * 100)}% of new leads` : undefined} />
        <Tile label="Median first response" value={formatMinutes(report.response.medianMinutes)} note={`${report.response.notContacted} not contacted yet`} />
        <Tile label="Activities logged" value={report.activities.toLocaleString('en-US')} />
        <Tile label="Commission earned" value={formatMoney(report.money.earnedCommission)} note={`${report.money.completedDeals} completed deal${report.money.completedDeals === 1 ? '' : 's'}`} />
        <Tile label="Commission in pipeline" value={formatMoney(report.money.pipelineCommission)} note={`${report.money.openDeals} open deal${report.money.openDeals === 1 ? '' : 's'}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Funnel" subtitle="New leads that reached each stage">
          {total === 0 ? (
            <Empty>No new leads in this period.</Empty>
          ) : (
            <BarList
              rows={report.steps.map((step) => ({
                label: step.stage,
                value: step.count,
                text: String(step.count),
                title: `${step.stage}: ${step.count} (${step.pct}%)`,
              }))}
              max={total}
            />
          )}
        </Section>

        <Section title="Speed to lead" subtitle="Time from a lead arriving to the first call, WhatsApp, email or meeting">
          {report.response.contacted === 0 ? (
            <Empty>No contacted leads in this period.</Empty>
          ) : (
            <div className="flex flex-col gap-2.5">
              <Meter label="Within 15 minutes" pct={report.response.within15Pct} />
              <Meter label="Within 1 hour" pct={report.response.within60Pct} />
              <Meter label="Within 24 hours" pct={report.response.within24hPct} />
              <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
                Of {report.response.contacted} contacted lead{report.response.contacted === 1 ? '' : 's'}. Portal leads
                answered within minutes convert far better.
              </p>
            </div>
          )}
        </Section>
      </div>

      <Section title="Lead sources" subtitle="Which sources bring business">
        {report.sources.length === 0 ? (
          <Empty>No new leads in this period.</Empty>
        ) : (
          <Table
            head={['Source', 'Leads', 'Qualified', 'Viewing', 'Won', 'Conversion', 'Commission']}
            rows={report.sources.map((row) => [
              row.source,
              row.leads,
              row.qualified,
              row.withViewing,
              row.won,
              `${row.conversionPct}%`,
              row.commissionAED ? formatMoney(row.commissionAED) : '—',
            ])}
          />
        )}
      </Section>

      <Section
        title={role === 'Agent' ? 'Your results' : 'Agents'}
        subtitle="Leads that arrived in the period; viewings done and commission earned in the period"
      >
        {report.agents.length === 0 ? (
          <Empty>No assigned leads in this period.</Empty>
        ) : (
          <Table
            head={['Agent', 'Leads', 'Contacted', 'Median response', 'Viewings', 'Won', 'Commission']}
            rows={report.agents.map((row) => [
              row.agentName || 'Former staff',
              row.leads,
              `${row.contactedPct}%`,
              formatMinutes(row.medianResponseMinutes),
              row.viewingsDone,
              row.won,
              row.commissionAED ? formatMoney(row.commissionAED) : '—',
            ])}
          />
        )}
      </Section>

      <StageTimeSection report={report.stageTime} total={total} agentsTitle={role === 'Agent' ? 'Your leads' : 'By agent'} />

      <Section title="Why leads were lost" subtitle="Reasons recorded when a lead was marked lost">
        {report.lost.length === 0 ? (
          <Empty>No lost leads in this period.</Empty>
        ) : (
          <BarList
            rows={report.lost.map((row) => ({ label: row.reason, value: row.count, text: String(row.count), title: `${row.reason}: ${row.count}` }))}
            max={maxLost}
            wideLabels
          />
        )}
      </Section>
    </div>
  )
}

const days = (value: number | null) => (value === null ? '—' : value < 1 ? '< 1 day' : `${value} day${value === 1 ? '' : 's'}`)

/** How long leads sit in each stage, where they stall, and how many move on. */
function StageTimeSection({
  report,
  total,
  agentsTitle,
}: {
  report: ReturnType<typeof stageTimeReport>
  total: number
  agentsTitle: string
}) {
  const maxDays = Math.max(1, ...report.rows.map((row) => row.avgDays ?? 0))
  const { viewingToWon } = report
  return (
    <Section title="Time in each stage" subtitle="Average days before leads moved on to the next stage, and leads waiting now">
      {total === 0 ? (
        <Empty>No new leads in this period.</Empty>
      ) : (
        <div className="flex flex-col gap-4" aria-label="Time in each stage">
          {report.stalls.length > 0 ? (
            <ul className="flex flex-col gap-1.5 rounded-lg bg-[var(--tone-amber-bg)] p-3 text-xs text-[var(--tone-amber-fg)]" aria-label="Where leads stall">
              {report.stalls.map((line) => (
                <li key={line}>⚠ {line}</li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg bg-[var(--tone-green-bg)] p-3 text-xs text-[var(--tone-green-fg)]">No stage is holding leads up right now.</p>
          )}
          <BarList
            rows={report.rows.map((row) => ({
              label: row.stage,
              value: row.avgDays ?? 0,
              text: days(row.avgDays),
              title: `${row.stage}: ${days(row.avgDays)} on average (${row.movedOn} moved on)`,
            }))}
            max={maxDays}
          />
          <Table
            head={['Stage', 'Average', 'Median', 'Moved on', 'Waiting now', 'Stuck']}
            rows={report.rows.map((row) => [
              row.stage,
              days(row.avgDays),
              days(row.medianDays),
              row.movedOn,
              row.waiting ? `${row.waiting} · ${days(row.waitingDays)}` : '0',
              row.stuck ? `${row.stuck} (over ${STALL_DAYS[row.stage]} d)` : '0',
            ])}
          />
          <div>
            <h4 className="mb-2 text-xs font-semibold">Moving on</h4>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Tile
                label="Viewing → deal"
                value={viewingToWon.pct === null ? '—' : `${viewingToWon.pct}%`}
                note={`${viewingToWon.converted} of ${viewingToWon.reached}`}
              />
              {report.conversions.map((step) => (
                <Tile
                  key={`${step.from}-${step.to}`}
                  label={`${step.from} → ${step.to}`}
                  value={step.pct === null ? '—' : `${step.pct}%`}
                  note={`${step.converted} of ${step.reached}`}
                />
              ))}
            </div>
          </div>
          {report.agents.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-semibold">{agentsTitle}: average days per stage</h4>
              <Table
                head={['Agent', ...OPEN_PIPELINE, 'Stuck now']}
                rows={report.agents.map((row) => [row.agentName, ...OPEN_PIPELINE.map((stage) => days(row.days[stage])), row.stuck])}
              />
            </div>
          )}
        </div>
      )}
    </Section>
  )
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <article className="flex flex-col gap-1 rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-3.5">
      <span className="text-[length:calc(11px*var(--text-scale))] font-semibold !text-[var(--ui-muted)]">{label}</span>
      <strong className="text-xl font-semibold">{value}</strong>
      {note && <small className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{note}</small>}
    </article>
  )
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-4">
      <h2 className="text-sm font-semibold !text-[var(--ui-accent-text)]">{title}</h2>
      {subtitle && <p className="mb-3 mt-0.5 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{subtitle}</p>}
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="py-4 text-center text-xs !text-[var(--ui-muted)]">{children}</p>
)

/** Horizontal bars on one baseline, one hue, value at the tip. */
function BarList({
  rows,
  max,
  wideLabels = false,
}: {
  rows: Array<{ label: string; value: number; text: string; title: string }>
  max: number
  wideLabels?: boolean
}) {
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((row) => (
        <li
          key={row.label}
          title={row.title}
          tabIndex={0}
          aria-label={row.title}
          className={`grid items-center gap-2 rounded-md px-1 py-0.5 text-xs hover:bg-[var(--ui-soft)] focus:bg-[var(--ui-soft)] focus:outline-none ${
            wideLabels ? 'grid-cols-[minmax(0,10rem)_1fr]' : 'grid-cols-[6.5rem_1fr]'
          }`}
        >
          <span className="truncate">{row.label}</span>
          <span className="flex items-center gap-2">
            <i
              className="block h-3.5 rounded-r-[4px] bg-[var(--ui-chart)]"
              style={{ width: `${max ? Math.max(row.value ? 1.5 : 0, (row.value / max) * 85) : 0}%` }}
            />
            <b className="text-xs font-semibold tabular-nums">{row.text}</b>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** A share against 100%, on a lighter track of the same hue. */
function Meter({ label, pct }: { label: string; pct: number }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-2 text-xs" title={`${label}: ${pct}%`}>
      <span>{label}</span>
      <span className="block h-2 overflow-hidden rounded-full bg-[var(--ui-chart-track)]" role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i className="block h-full rounded-full bg-[var(--ui-chart)]" style={{ width: `${pct}%` }} />
      </span>
      <b className="text-right font-semibold tabular-nums">{pct}%</b>
    </div>
  )
}

function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-xs">
        <thead>
          <tr>
            {head.map((cell, index) => (
              <th
                key={cell}
                className={`border-b border-[var(--ui-line)] px-2 py-2 font-semibold !text-[var(--ui-muted)] ${index ? 'text-right' : 'text-left'}`}
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="hover:bg-[var(--ui-soft)]">
              {row.map((cell, index) => (
                <td
                  key={index}
                  className={`border-b border-[var(--ui-line)] px-2 py-2 ${index ? 'text-right tabular-nums' : 'font-semibold'}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
