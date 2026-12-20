'use client'

import { useEffect, useMemo, useState } from 'react'
import { archiveLeadAction, deleteLeadPropertyAction, saveLeadPropertyAction, setTaskStatusAction, uploadProtectedDocumentAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { areas, Lead, Role, Stage, TaskItem, TeamMember } from '@/data/mockData'
import { regroupTasks } from '@/lib/crm-insights'
import { ACTIVITY_LABELS, type ActivityKind, DOCUMENT_TYPE_LABELS, type LeadActivity, type LeadProperty, type PropertyItem, type TemplateItem, type ViewingItem } from '@/lib/crm-types'
import { MatchingProperties, ViewingsPanel } from '@/components/realestate/LeadPanels'
import { TaskTick } from '@/components/TaskTick'
import { WhatsAppComposer } from '@/components/realestate/WhatsAppComposer'
import { EmailComposer } from '@/components/realestate/EmailComposer'
import { formatDateTime, formatRelative } from '@/lib/dubai-time'
import { formatBudget } from '@/lib/money'
import { kycComplete } from '@/lib/compliance'
import { ConvertToDeal, type DealsShared, LeadDeals } from '@/components/realestate/DealsView'
import { KycPanel } from '@/components/realestate/KycPanel'
import { useLeadDetail } from '@/lib/use-lead-detail'
import { rememberCall } from '@/lib/call-log'
import { DuplicateLeads } from '@/components/realestate/DuplicateLeads'
import { ContactButton } from '@/components/ContactButton'
import { FollowUpStatus } from '@/components/realestate/FollowUpStatus'
import { NoteText } from '@/components/NoteInput'
import { ListSkeleton, TimelineSkeleton } from '@/components/Skeleton'
import { useMentionable } from '@/lib/use-mentionable'
import { type FollowUpSequence } from '@/lib/follow-up-sequence'
import { leadScore } from '@/lib/lead-score'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import { type LeadAutomation, withAutomation, withStageNotice, withTimelineEntries } from '@/lib/stage-rules'
import { ACTIVITY_ICONS, ALL_STAGES, BottomSheet, fileSize, LOST_REASONS, MobileAgentSelect, sameId, telLink, withAgent } from '@/mobile/parts'
import { FollowUpSheet, LeadFormSheet, LogActivitySheet, PropertySheet } from '@/mobile/MobileSheets'
import { confirmAction } from '@/components/confirm'

export function MobileLeadDetail({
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
                    if (!(await confirmAction({ title: `Archive ${lead.name}?`, message: 'It will be hidden from all lists.', confirmLabel: 'Archive', danger: true }))) return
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

export function MobileInfo({ title, rows, onEdit }: { title: string; rows: string[][]; onEdit: () => void }) {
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
