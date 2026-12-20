'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { archiveLeadAction, deleteLeadPropertyAction, saveActivityAction, saveLeadPropertyAction, saveTaskAction, setTaskStatusAction, uploadProtectedDocumentAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { DueDateTimePicker, dueFromISO, dueToISO, type DueValue, formatDueLabel, groupForDue } from '@/components/DueDateTimePicker'
import { TaskTick } from '@/components/TaskTick'
import { areas, Lead, Role, Stage, TaskItem, type TeamMember } from '@/data/mockData'
import { regroupTasks } from '@/lib/crm-insights'
import { formatDateTime, formatRelative } from '@/lib/dubai-time'
import { formatBudget } from '@/lib/money'
import { ACTIVITY_LABELS, type ActivityKind, DOCUMENT_TYPE_LABELS, type LeadProperty, type PropertyItem, type TemplateItem, type ViewingItem } from '@/lib/crm-types'
import { CALL_OUTCOMES, callNotes, type CallOutcome } from '@/lib/call-log'
import { withAutomation, withStageNotice, withTimelineEntries } from '@/lib/stage-rules'
import { useLeadDetail } from '@/lib/use-lead-detail'
import { LeadScoreBadge } from '@/components/realestate/LeadScoreBadge'
import { DuplicateLeads } from '@/components/realestate/DuplicateLeads'
import { ContactButton } from '@/components/ContactButton'
import { leadScore } from '@/lib/lead-score'
import { MatchingProperties, ViewingsPanel } from '@/components/realestate/LeadPanels'
import { ConvertToDeal, type DealsShared, LeadDeals } from '@/components/realestate/DealsView'
import { KycPanel } from '@/components/realestate/KycPanel'
import { kycComplete } from '@/lib/compliance'
import { WhatsAppComposer } from '@/components/realestate/WhatsAppComposer'
import { EmailComposer } from '@/components/realestate/EmailComposer'
import { FollowUpStatus } from '@/components/realestate/FollowUpStatus'
import { NoteInput, NoteText } from '@/components/NoteInput'
import { ListSkeleton, TimelineSkeleton } from '@/components/Skeleton'
import { useMentionable } from '@/lib/use-mentionable'
import { type FollowUpSequence } from '@/lib/follow-up-sequence'
import { ACTIVITY_ICONS, AgentPicker, ALL_STAGES, Avatar, avatarOf, EmptyState, fileSize, Info, InfoCard, LOST_REASONS, nowLocalInput, sameId, withAgent } from '@/components/desktop/shared'
import { confirmAction } from '@/components/confirm'

export function LeadDetail({
  lead,
  role,
  agents,
  tasks,
  setTasks,
  currentUserId,
  onBack,
  onEdit,
  onSaveLead,
  onLocalUpdate,
  onArchived,
  notify,
  properties,
  viewings,
  setViewings,
  templates,
  userName,
  dealProps,
  allLeads,
  onLeadsMerged,
  followUpSequence,
}: {
  lead: Lead
  role: Role
  agents: TeamMember[]
  tasks: TaskItem[]
  dealProps: DealsShared
  /** The automatic follow-up steps (for the line on the timeline). */
  followUpSequence: FollowUpSequence | null
  /** Every lead this person sees, to spot duplicates of this one. */
  allLeads: Lead[]
  onLeadsMerged: (lead: Lead, duplicateId: Lead['id']) => void
  properties: PropertyItem[]
  viewings: ViewingItem[]
  setViewings: React.Dispatch<React.SetStateAction<ViewingItem[]>>
  templates: TemplateItem[]
  userName: string
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  currentUserId: string | number
  onBack: () => void
  onEdit: () => void
  /** Saves the lead; resolves true when saved. */
  onSaveLead: (next: Lead, message: string) => Promise<boolean>
  /** Updates the lead on screen after the server already changed it. */
  onLocalUpdate: (next: Lead) => void
  onArchived: (lead: Lead) => void
  notify: (message: string) => void
}) {
  const { detail, setDetail, error: detailError, loading, reload } = useLeadDetail(lead.id)
  /** Colleagues who can be @mentioned on this lead, and every name to highlight in notes. */
  const mentionPeople = useMentionable(lead, agents, currentUserId)
  const memberNames = useMemo(
    () => [...agents.map((member) => member.name), ...mentionPeople.map((person) => person.name)],
    [agents, mentionPeople],
  )
  const [tab, setTab] = useState('Timeline')
  const [composerOpen, setComposerOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  // Timeline form
  const [activityType, setActivityType] = useState<ActivityKind>('call')
  const [callOutcomeKey, setCallOutcomeKey] = useState<CallOutcome>('answered')
  const [activityWhen, setActivityWhen] = useState(nowLocalInput)
  const [activity, setActivity] = useState('')
  const [activityFollowUp, setActivityFollowUp] = useState<DueValue>({ date: '', time: '' })
  const [activityError, setActivityError] = useState('')
  const [savingActivity, setSavingActivity] = useState(false)
  // Notes, documents
  const [documentType, setDocumentType] = useState('passport')
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [documentStatus, setDocumentStatus] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  // Properties
  const [propertyOpen, setPropertyOpen] = useState(false)
  const [editingProperty, setEditingProperty] = useState<LeadProperty | null>(null)
  const [propertyName, setPropertyName] = useState('')
  const [propertyDetail, setPropertyDetail] = useState('')
  const [propertyPrice, setPropertyPrice] = useState('')
  const [propertyError, setPropertyError] = useState('')
  // Tasks
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
  // Outcome
  const [lostOpen, setLostOpen] = useState(false)
  const [lostReason, setLostReason] = useState('')
  const [followUp, setFollowUp] = useState<DueValue>(dueFromISO(lead.nextFollowUpISO))
  useEffect(() => setFollowUp(dueFromISO(lead.nextFollowUpISO)), [lead.nextFollowUpISO])

  const leadTasks = tasks.filter((task) => sameId(task.leadId, lead.id))
  const canManage = role !== 'Agent'
  const openPropertyEditor = (property: LeadProperty | null) => {
    setEditingProperty(property)
    setPropertyName(property?.name ?? '')
    setPropertyDetail(property?.detail ?? '')
    setPropertyPrice(property?.price ?? '')
    setPropertyError('')
    setPropertyOpen(true)
  }

  const saveFollowUp = async (value: DueValue) => {
    setFollowUp(value)
    if (!value.date) return
    const iso = dueToISO(value)
    await onSaveLead(
      { ...lead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
      `Next follow-up set for ${formatDueLabel(value)}`,
    )
  }

  const addActivity = async () => {
    if (!activity.trim() && activityType !== 'call') return setActivityError('Add notes about what happened.')
    const [day, time] = activityWhen.split('T')
    const occurredAt = day && time ? dueToISO({ date: day, time }) : new Date().toISOString()
    const nextISO = activityFollowUp.date ? dueToISO(activityFollowUp) : null
    setSavingActivity(true)
    const notes = activityType === 'call' ? callNotes(callOutcomeKey, activity) : activity
    const result = await saveActivityAction(lead.id, activityType, notes, nextISO, occurredAt)
    setSavingActivity(false)
    if (!result.ok) return setActivityError(result.error)
    const { automation, ...saved } = result.data
    setActivityError('')
    setActivity('')
    setActivityFollowUp({ date: '', time: '' })
    setActivityWhen(nowLocalInput())
    setDetail((current) =>
      current ? { ...current, activities: withTimelineEntries(current.activities, saved, automation) } : current,
    )
    const last =
      !lead.lastContactedISO || saved.occurredAt > lead.lastContactedISO ? saved.occurredAt : lead.lastContactedISO
    onLocalUpdate(
      withAutomation(
        {
          ...lead,
          lastContactedISO: last,
          lastContacted: formatRelative(last),
          firstContactISO: lead.firstContactISO ?? (activityType !== 'note' ? saved.occurredAt : null),
          ...(nextISO ? { nextFollowUpISO: nextISO, nextFollowUp: formatDateTime(nextISO), overdue: false } : {}),
        },
        automation,
      ),
    )
    setCallOutcomeKey('answered')
    notify(withStageNotice(`${ACTIVITY_LABELS[activityType]} logged`, automation))
  }

  return (
    <>
      <button className="back-btn" onClick={onBack}>
        ‹ Back to leads
      </button>
      <div className="detail-header">
        <div className="detail-person">
          <Avatar name={lead.name} size="lg" />
          <div>
            <div className="detail-name">
              <h1>
                {lead.flag} {lead.name}
              </h1>
              <span>Ref · {String(lead.id).replace(/-/g, '').slice(0, 8).toUpperCase()}</span>
            </div>
            <div className="detail-meta">
              <select
                aria-label="Stage"
                value={lead.stage}
                onChange={(e) => {
                  const stage = e.target.value as Stage
                  if (stage === 'Lost') return setLostOpen(true)
                  void onSaveLead({ ...lead, stage, lostReason: null }, `Moved ${lead.name} to ${stage}`)
                }}
              >
                {/* Won comes from "Convert to deal", never from this list. */}
                {ALL_STAGES.filter((s) => s !== 'Won' || lead.stage === 'Won').map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {role === 'Agent' ? (
                <span>
                  <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} /> {lead.agent}
                </span>
              ) : (
                <label className="detail-assignment">
                  <span>Assigned to</span>
                  <AgentPicker
                    value={lead.agentId}
                    agents={agents}
                    onChange={(member) => void onSaveLead(withAgent(lead, member), `${lead.name} assigned to ${member.name}`)}
                  />
                </label>
              )}
              <span>{lead.source}</span>
              <LeadScoreBadge score={leadScore(lead, viewings)} />
              {lead.stage === 'Lost' && lead.lostReason && <span>Lost · {lead.lostReason}</span>}
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <ContactButton kind="call" label="Call" href={`tel:${lead.phone.replace(/\s/g, '')}`} />
          <ContactButton kind="whatsapp" label="WhatsApp" onClick={() => setComposerOpen(true)} />
          {lead.email.trim() && <ContactButton kind="email" label="Email" onClick={() => setEmailOpen(true)} />}
          <div className="flex flex-col gap-1">
            <span className="text-[length:calc(10px*var(--text-scale))] font-semibold tracking-wide text-[var(--muted)]">
              NEXT FOLLOW-UP {lead.overdue && <b className="text-[var(--red-text)]">· OVERDUE</b>}
            </span>
            <DueDateTimePicker value={followUp} onChange={(value) => void saveFollowUp(value)} compact />
          </div>
        </div>
      </div>
      <div className="mb-3 empty:hidden">
        <DuplicateLeads
          lead={lead}
          leads={allLeads}
          canMerge={role !== 'Agent'}
          onMerged={(kept, duplicateId) => {
            onLeadsMerged(kept, duplicateId)
            void reload()
          }}
        />
      </div>
      <div className="detail-grid">
        <div className="detail-left">
          <InfoCard title="Contact information" onEdit={onEdit}>
            <Info label="Phone" value={lead.phone} />
            <Info label="Email" value={lead.email || 'Not added'} />
            <Info label="WhatsApp" value={lead.whatsapp || lead.phone} />
          </InfoCard>
          <InfoCard title="Profile" onEdit={onEdit}>
            <Info label="Nationality" value={`${lead.flag} ${lead.nationality}`} />
            <Info label="Country of residence" value={lead.residence} />
            <Info label="Preferred language" value={lead.language} />
            <Info label="Last contacted" value={formatRelative(lead.lastContactedISO)} />
          </InfoCard>
          <InfoCard title="Requirements" onEdit={onEdit}>
            <Info label="Purpose" value={lead.purpose} />
            <Info
              label="Budget"
              value={lead.budget ? formatBudget(lead.budget, lead.currency, lead.budgetMin) : 'Not added'}
            />
            <Info label="Financing" value={lead.financing} />
            <Info label="Bedrooms" value={lead.bedrooms} />
            <Info label="Preferred areas" value={lead.area} />
            <Info label="Golden Visa" value={lead.goldenVisa ? 'Interested' : 'Not specified'} />
          </InfoCard>
          <InfoCard title="Interested properties">
            {loading && !detail && (
              <div className="col-span-full">
                <ListSkeleton rows={2} label="Loading properties" />
              </div>
            )}
            {detail?.properties.length === 0 && (
              <p className="col-span-full text-xs text-[var(--muted)]">No properties added yet.</p>
            )}
            {detail?.properties.map((property) => (
              <div className="property-card" key={property.id}>
                <div className="property-image">SR</div>
                <div className="property-info">
                  <strong>{property.name}</strong>
                  <span>{property.detail || 'No details added'}</span>
                  <b>{property.price || 'Price on request'}</b>
                </div>
                <button
                  className="icon-btn property-edit"
                  onClick={() => openPropertyEditor(property)}
                  aria-label={`Edit ${property.name}`}
                  title="Edit property"
                >
                  <Icon name="edit" size={15} />
                </button>
              </div>
            ))}
            <button className="text-btn" onClick={() => openPropertyEditor(null)} disabled={!detail}>
              <Icon name="plus" size={14} /> Add property or project
            </button>
          </InfoCard>
          <InfoCard title="Matching properties">
            <div className="col-span-full">
              <MatchingProperties
                lead={lead}
                properties={properties}
                templates={templates}
                userName={userName}
                notify={notify}
                onAdded={(property) =>
                  setDetail((current) =>
                    current ? { ...current, properties: [...current.properties, property] } : current,
                  )
                }
              />
            </div>
          </InfoCard>
          <InfoCard title="Deals">
            <div className="col-span-full">
              <LeadDeals {...dealProps} lead={lead} />
            </div>
          </InfoCard>
          <InfoCard title="Compliance (KYC)">
            <div className="col-span-full">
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
          </InfoCard>
          <ConvertToDeal
            {...dealProps}
            lead={lead}
            className=""
            wrapperClassName="convert-deal"
            hint={<span>Client committed? Record the deal: the lead becomes Won.</span>}
          />
          <div className="danger-zone">
            {canManage && (
              <button
                onClick={async () => {
                  if (!(await confirmAction({ title: `Archive ${lead.name}?`, message: 'The lead will be hidden from all lists.', confirmLabel: 'Archive', danger: true }))) return
                  const result = await archiveLeadAction(lead.id)
                  if (!result.ok) return notify(result.error)
                  onArchived(lead)
                }}
              >
                Archive lead
              </button>
            )}
            {lead.stage === 'Lost' ? (
              <button
                onClick={() =>
                  void onSaveLead({ ...lead, stage: 'Contacted', lostReason: null }, `${lead.name} reopened`)
                }
              >
                Reopen lead
              </button>
            ) : (
              <button onClick={() => setLostOpen(true)}>Mark as lost</button>
            )}
          </div>
        </div>
        <section className="panel activity-panel">
          <div className="activity-tabs" role="tablist">
            {['Timeline', 'Viewings', 'Tasks', 'Documents'].map((t) => (
              <button
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? 'active' : ''}
                onClick={() => setTab(t)}
                key={t}
              >
                {t}
                {t === 'Tasks' && <span>{leadTasks.filter((task) => !task.done).length}</span>}
              </button>
            ))}
          </div>
          {detailError && (
            <p role="alert" className="m-3 text-xs text-[var(--red-text)]">
              {detailError}{' '}
              <button className="link-btn" onClick={() => void reload()}>
                Try again
              </button>
            </p>
          )}
          {tab === 'Timeline' && (
            <>
              <div className="add-activity">
                <div>
                  <span className="flex gap-3">
                    <select
                      aria-label="Activity type"
                      value={activityType}
                      onChange={(event) => setActivityType(event.target.value as ActivityKind)}
                    >
                      {(Object.keys(ACTIVITY_LABELS) as ActivityKind[]).map((kind) => (
                        <option value={kind} key={kind}>
                          {ACTIVITY_LABELS[kind]}
                        </option>
                      ))}
                    </select>
                    {activityType === 'call' && (
                      <select
                        aria-label="Call result"
                        value={callOutcomeKey}
                        onChange={(event) => setCallOutcomeKey(event.target.value as CallOutcome)}
                      >
                        {CALL_OUTCOMES.map((item) => (
                          <option value={item.key} key={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                  <input
                    type="datetime-local"
                    aria-label="When it happened"
                    value={activityWhen}
                    max={nowLocalInput()}
                    onChange={(event) => setActivityWhen(event.target.value)}
                  />
                </div>
                <NoteInput
                  aria-label="Notes"
                  placeholder="What happened? e.g. Discussed 2BR options in Dubai Marina…"
                  value={activity}
                  onChange={setActivity}
                  people={mentionPeople}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Next follow-up (optional)</span>
                  <DueDateTimePicker value={activityFollowUp} onChange={setActivityFollowUp} compact />
                </div>
                {activityError && (
                  <p role="alert" className="text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                    {activityError}
                  </p>
                )}
                <button className="primary-btn" onClick={() => void addActivity()} disabled={savingActivity}>
                  {savingActivity ? 'Saving…' : 'Add activity'}
                </button>
              </div>
              <FollowUpStatus
                lead={lead}
                sequence={followUpSequence}
                done={detail?.followUps}
                onChanged={(followUps) => setDetail((current) => (current ? { ...current, followUps } : current))}
              />
              <div className="timeline">
                {loading && !detail && <TimelineSkeleton />}
                {detail?.activities.length === 0 && (
                  <EmptyState title="No activity yet" text="Log calls, WhatsApp messages and viewings here." />
                )}
                {detail?.activities.map((a) => (
                  <div className="timeline-item" key={a.id}>
                    <div className="timeline-icon">
                      <Icon name={ACTIVITY_ICONS[a.type]} size={16} />
                    </div>
                    <div>
                      <div className="timeline-title">
                        <strong>{ACTIVITY_LABELS[a.type]}</strong>
                        <span>{formatDateTime(a.occurredAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap">
                        <NoteText text={a.notes} names={memberNames} />
                      </p>
                      <small>{a.author}</small>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === 'Viewings' && (
            <div className="tab-content">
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
            </div>
          )}
          {tab === 'Tasks' && (
            <div className="tab-content">
              <div className="inline-add !grid-cols-[minmax(0,1fr)_auto_auto] items-start">
                <input
                  placeholder="Add a task..."
                  aria-label="Task title"
                  value={taskTitle}
                  onChange={(event) => setTaskTitle(event.target.value)}
                />
                <DueDateTimePicker value={taskDue} onChange={setTaskDue} compact />
                <button
                  className="primary-btn"
                  onClick={async () => {
                    if (!taskTitle.trim()) return setTaskError('Enter a task title.')
                    if (!taskDue.date) return setTaskError('Pick a due date.')
                    const due = dueToISO(taskDue)
                    const result = await saveTaskAction(lead.id, taskTitle, due)
                    if (!result.ok) return setTaskError(result.error)
                    setTaskError('')
                    setTasks((items) => [
                      ...items,
                      {
                        id: result.data,
                        title: taskTitle.trim(),
                        lead: lead.name,
                        leadId: lead.id,
                        assigneeId: currentUserId,
                        group: groupForDue(taskDue),
                        due: formatDueLabel(taskDue),
                        dueAt: due,
                        done: false,
                      },
                    ])
                    setTaskTitle('')
                    setTaskDue({ date: '', time: '' })
                  }}
                >
                  <Icon name="plus" /> Add
                </button>
              </div>
              {taskError && (
                <p role="alert" className="-mt-2.5 mb-3 text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {taskError}
                </p>
              )}
              {leadTasks.length === 0 && <EmptyState title="No tasks for this lead yet" />}
              {leadTasks.map((t) => (
                <label className="detail-task" key={t.id}>
                  <TaskTick
                    checked={t.done}
                    onChange={async () => {
                      const flip = (item: TaskItem) =>
                        sameId(item.id, t.id) ? { ...item, done: !t.done } : item
                      setTasks((items) => regroupTasks(items.map(flip)))
                      const result = await setTaskStatusAction(t.id, !t.done)
                      if (!result.ok) {
                        notify(result.error)
                        setTasks((items) => items.map((item) => (sameId(item.id, t.id) ? t : item)))
                      }
                    }}
                  />
                  <span>
                    <strong>{t.title}</strong>
                    <small>{formatDateTime(t.dueAt, 'No due date')}</small>
                  </span>
                </label>
              ))}
            </div>
          )}
          {tab === 'Documents' && (
            <div className="tab-content">
              <div className="document-upload">
                <Icon name="upload" size={30} />
                <h3>Upload client document</h3>
                <p>
                  {role === 'Agent'
                    ? 'After upload, only managers and the admin can open this document.'
                    : 'Upload and securely review client files.'}
                </p>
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
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  aria-label="Choose secure client document"
                  onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!documentFile}
                  onClick={async () => {
                    if (!documentFile) return
                    const formData = new FormData()
                    formData.set('file', documentFile)
                    formData.set('leadId', String(lead.id))
                    formData.set('documentType', documentType)
                    setDocumentStatus('Uploading…')
                    const result = await uploadProtectedDocumentAction(formData)
                    if (!result.ok) return setDocumentStatus(result.error)
                    setDocumentStatus('Uploaded securely')
                    setDocumentFile(null)
                    if (fileInput.current) fileInput.current.value = ''
                    setDetail((current) =>
                      current ? { ...current, documents: [result.data, ...current.documents] } : current,
                    )
                  }}
                >
                  Upload securely
                </button>
                {documentStatus && <small>{documentStatus}</small>}
              </div>
              <div className="mt-3 flex flex-col gap-2">
                {detail?.documents.length === 0 && (
                  <p className="text-xs text-[var(--muted)]">No documents uploaded yet.</p>
                )}
                {detail?.documents.map((doc) => (
                  <div key={doc.id} className="flex items-center gap-3 rounded-lg border border-[var(--line)] p-3">
                    <Icon name="document" size={18} />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-xs">{doc.title}</strong>
                      <small className="text-[length:calc(10px*var(--text-scale))] text-[var(--muted)]">
                        {DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType} · {fileSize(doc.fileSize)} ·{' '}
                        {doc.uploadedBy} · {formatDateTime(doc.createdAt)}
                      </small>
                    </div>
                    {doc.url ? (
                      <a className="text-btn" href={doc.url} target="_blank" rel="noopener noreferrer">
                        Open
                      </a>
                    ) : (
                      <span className="text-[length:calc(10px*var(--text-scale))] text-[var(--muted)]">Manager access</span>
                    )}
                  </div>
                ))}
              </div>
              <p className="privacy-note">
                <Icon name="lock" size={15} /> Only managers and the admin can open documents. Agents can
                upload but not reopen files.
              </p>
            </div>
          )}
        </section>
      </div>
      {propertyOpen && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setPropertyOpen(false)}
            aria-label="Close property editor"
          />
          <section className="desktop-modal property-editor" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>INTERESTED PROPERTY</span>
                <h2>{editingProperty ? 'Edit property or project' : 'Add property or project'}</h2>
              </div>
              <button onClick={() => setPropertyOpen(false)} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Property or project name
                <input
                  autoFocus
                  value={propertyName}
                  onChange={(event) => setPropertyName(event.target.value)}
                  placeholder="e.g. Creek Beach · Savanna"
                />
              </label>
              <label>
                Property details
                <input
                  value={propertyDetail}
                  onChange={(event) => setPropertyDetail(event.target.value)}
                  placeholder="e.g. 2 BR · 1,148 sq ft · Emaar"
                />
              </label>
              <label>
                Asking price
                <input
                  value={propertyPrice}
                  onChange={(event) => setPropertyPrice(event.target.value)}
                  placeholder="e.g. AED 2,480,000"
                />
              </label>
              {propertyError && <p className="login-error">{propertyError}</p>}
            </div>
            <div className="desktop-modal-footer">
              {editingProperty && (
                <button
                  className="outline-btn mr-auto"
                  onClick={async () => {
                    const result = await deleteLeadPropertyAction(lead.id, editingProperty.id)
                    if (!result.ok) return setPropertyError(result.error)
                    setDetail((current) =>
                      current
                        ? { ...current, properties: current.properties.filter((p) => p.id !== editingProperty.id) }
                        : current,
                    )
                    setPropertyOpen(false)
                  }}
                >
                  Remove
                </button>
              )}
              <button className="outline-btn" onClick={() => setPropertyOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={async () => {
                  if (!propertyName.trim()) return setPropertyError('Enter the property or project name.')
                  const result = await saveLeadPropertyAction(lead.id, {
                    id: editingProperty?.id,
                    name: propertyName,
                    detail: propertyDetail,
                    price: propertyPrice,
                  })
                  if (!result.ok) return setPropertyError(result.error)
                  setDetail((current) =>
                    current
                      ? {
                          ...current,
                          properties: editingProperty
                            ? current.properties.map((p) => (p.id === editingProperty.id ? result.data : p))
                            : [...current.properties, result.data],
                        }
                      : current,
                  )
                  setPropertyOpen(false)
                }}
              >
                {editingProperty ? 'Save changes' : 'Add property'}
              </button>
            </div>
          </section>
        </>
      )}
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
      {lostOpen && (
        <>
          <button className="modal-scrim" onClick={() => setLostOpen(false)} aria-label="Close" />
          <section className="desktop-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>LEAD OUTCOME</span>
                <h2>Mark {lead.name} as lost</h2>
              </div>
              <button onClick={() => setLostOpen(false)} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label className="full">
                Lost reason
                <select value={lostReason} onChange={(event) => setLostReason(event.target.value)}>
                  <option value="">Select a reason</option>
                  {LOST_REASONS.map((reason) => (
                    <option key={reason}>{reason}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setLostOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                disabled={!lostReason}
                onClick={async () => {
                  const saved = await onSaveLead(
                    { ...lead, stage: 'Lost', lostReason },
                    `Lead marked lost · ${lostReason}`,
                  )
                  if (!saved) return
                  setLostReason('')
                  setLostOpen(false)
                }}
              >
                Mark as lost
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}
