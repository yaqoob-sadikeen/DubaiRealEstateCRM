'use client'

import { useRef, useState } from 'react'
import { Lead, Role, sources, Stage, stageColors, TeamMember } from '@/data/mockData'
import { assignableMembers, ownerLabel } from '@/lib/crm-insights'
import { ALL_STAGES, MobileBudget, sameId } from '@/mobile/parts'

export function MobilePipeline({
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
