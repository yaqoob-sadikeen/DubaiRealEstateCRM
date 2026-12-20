'use client'

import { useState } from 'react'
import { Icon } from '@/components/Icon'
import { Lead, Role, sources, Stage, stageColors, type TeamMember } from '@/data/mockData'
import { assignableMembers, ownerLabel } from '@/lib/crm-insights'
import { formatMoney, toAED } from '@/lib/money'
import { DealForm, type DealsShared } from '@/components/realestate/DealsView'
import { Avatar, avatarOf, OPEN_BOARD_STAGES, PageHeader, sameId } from '@/components/desktop/shared'

export function PipelinePage({
  leads,
  agents,
  role,
  onOpen,
  onAdd,
  onMove,
  dealProps,
}: {
  leads: Lead[]
  agents: TeamMember[]
  role: Role
  onOpen: (l: Lead) => void
  onAdd: () => void
  onMove: (lead: Lead, stage: Stage) => void
  dealProps: DealsShared
}) {
  /** A lead dropped on Won: it is won by converting it into a deal. */
  const [converting, setConverting] = useState<Lead | null>(null)
  const [agentId, setAgentId] = useState('')
  const [source, setSource] = useState('All sources')
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<Stage | null>(null)
  const agentOptions = assignableMembers(agents)
  const filtered = leads.filter(
    (lead) =>
      (!agentId || sameId(lead.agentId, agentId)) && (source === 'All sources' || lead.source === source),
  )
  const drop = (stage: Stage) => {
    const lead = filtered.find((item) => String(item.id) === dragging)
    setDragging(null)
    setOver(null)
    if (!lead || lead.stage === stage) return
    if (stage === 'Won') setConverting(lead)
    else onMove(lead, stage)
  }
  return (
    <>
      <PageHeader title="Pipeline" description="Drag a card to move it to another stage.">
        {role !== 'Agent' && (
          <select
            className="header-select"
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
            aria-label="Filter by agent"
          >
            <option value="">All agents</option>
            {agentOptions.map((m) => (
              <option value={String(m.id)} key={m.id}>
                {ownerLabel(m, agentOptions)}
              </option>
            ))}
          </select>
        )}
        <select
          className="header-select"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          aria-label="Filter by source"
        >
          <option>All sources</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </PageHeader>
      <div className="kanban">
        {OPEN_BOARD_STAGES.map((stage) => {
          const list = filtered.filter((l) => l.stage === stage)
          return (
            <section
              className={`kanban-col ${over === stage ? 'outline outline-2 outline-[var(--gold)]' : ''}`}
              key={stage}
              onDragOver={(event) => {
                if (!dragging) return
                event.preventDefault()
                setOver(stage)
              }}
              onDragLeave={() => setOver((current) => (current === stage ? null : current))}
              onDrop={(event) => {
                event.preventDefault()
                drop(stage)
              }}
            >
              <div className="kanban-head">
                <div>
                  <i style={{ background: stageColors[stage] }} />
                  <strong>{stage}</strong>
                  <span>{list.length}</span>
                </div>
                <small>
                  ≈ {formatMoney(list.reduce((sum, l) => sum + toAED(l.budget, l.currency), 0))}
                </small>
              </div>
              <div className="kanban-cards">
                {list.length === 0 && (
                  <p className="px-2 py-4 text-center text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Drop leads here</p>
                )}
                {list.map((lead) => (
                  <button
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', String(lead.id))
                      setDragging(String(lead.id))
                    }}
                    onDragEnd={() => {
                      setDragging(null)
                      setOver(null)
                    }}
                    className={`kanban-card ${dragging === String(lead.id) ? 'opacity-50' : ''}`}
                    onClick={() => onOpen(lead)}
                    key={lead.id}
                  >
                    <div className="kanban-card-head">
                      <span className="flag">{lead.flag}</span>
                      {lead.overdue && <span className="overdue-dot">Overdue</span>}
                    </div>
                    <strong>{lead.name}</strong>
                    <span>{lead.area}</span>
                    <b>{lead.budget ? formatMoney(lead.budget, lead.currency) : 'No budget'}</b>
                    <div>
                      <span className="purpose-tag">{lead.purpose}</span>
                      {lead.agentId && <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} />}
                    </div>
                  </button>
                ))}
              </div>
              <button className="add-card" onClick={onAdd}>
                <Icon name="plus" size={15} /> Add lead
              </button>
            </section>
          )
        })}
      </div>
      {converting && (
        <DealForm {...dealProps} deal={null} lead={converting} converting onClose={() => setConverting(null)} />
      )}
    </>
  )
}
