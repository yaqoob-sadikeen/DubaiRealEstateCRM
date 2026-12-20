'use client'

import { useState } from 'react'
import { deleteTaskAction, saveTaskAction, setTaskStatusAction, updateTaskAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { DueDateTimePicker, dueFromISO, dueToISO, type DueValue, formatDueLabel, groupForDue } from '@/components/DueDateTimePicker'
import { TaskTick } from '@/components/TaskTick'
import { Lead, TaskItem } from '@/data/mockData'
import { regroupTasks } from '@/lib/crm-insights'
import { defaultTaskDue, formatDateTime, longDayLabel } from '@/lib/dubai-time'
import { MoveOverdue } from '@/components/realestate/MoveOverdue'
import { PageHeader, sameId } from '@/components/desktop/shared'

export function TasksPage({
  tasks,
  setTasks,
  leads,
  currentUserId,
  onOpenLead,
  onMoved,
  notify,
}: {
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  leads: Lead[]
  currentUserId: string | number
  onOpenLead: (leadId: string | number) => void
  onMoved: (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => void
  notify: (message: string) => void
}) {
  const [menuId, setMenuId] = useState<string | number | null>(null)
  const [editing, setEditing] = useState<TaskItem | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [dueValue, setDueValue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
  const [listError, setListError] = useState('')
  const [savingTask, setSavingTask] = useState(false)
  const openEditor = (task: TaskItem, creating = false) => {
    setEditing(task)
    setIsNew(creating)
    setDueValue(dueFromISO(task.dueAt))
    setTaskError('')
  }
  const startNew = () => {
    const due = defaultTaskDue()
    openEditor(
      {
        id: `new-${Date.now()}`,
        title: '',
        lead: 'General',
        leadId: null,
        assigneeId: currentUserId,
        group: groupForDue(due),
        due: formatDueLabel(due),
        dueAt: dueToISO(due),
        done: false,
      },
      true,
    )
  }
  const saveTask = async () => {
    if (!editing) return
    if (!editing.title.trim()) return setTaskError('Enter a task title.')
    if (!dueValue.date) return setTaskError('Pick a due date.')
    const dueAt = dueToISO(dueValue)
    const leadId = editing.leadId ?? null
    const leadName = leads.find((lead) => sameId(lead.id, leadId))?.name ?? 'General'
    setSavingTask(true)
    const result = isNew
      ? await saveTaskAction(leadId, editing.title, dueAt)
      : await updateTaskAction(editing.id, leadId, editing.title, dueAt, editing.done)
    setSavingTask(false)
    if (!result.ok) return setTaskError(result.error)
    const saved: TaskItem = {
      ...editing,
      id: isNew && typeof result.data === 'string' ? result.data : editing.id,
      title: editing.title.trim(),
      lead: leadName,
      leadId,
      dueAt,
      due: formatDateTime(dueAt),
    }
    setTasks((items) =>
      regroupTasks(isNew ? [saved, ...items] : items.map((item) => (sameId(item.id, saved.id) ? saved : item))),
    )
    setEditing(null)
  }
  /** Completes or reopens a task, showing the change at once and undoing it if saving fails. */
  const toggleDone = async (task: TaskItem) => {
    setTasks((items) =>
      regroupTasks(items.map((item) => (sameId(item.id, task.id) ? { ...item, done: !task.done } : item))),
    )
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      setListError(result.error)
      setTasks((items) => items.map((item) => (sameId(item.id, task.id) ? task : item)))
    } else setListError('')
  }
  const remaining = tasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length
  const comingUp = tasks
    .filter((task) => !task.done && task.group !== 'Overdue' && task.dueAt)
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    .slice(0, 4)
  return (
    <>
      <PageHeader title="Tasks" description="Your day, clearly organised.">
        <button className="primary-btn" onClick={startNew}>
          <Icon name="plus" /> Add task
        </button>
      </PageHeader>
      {listError && (
        <p role="alert" className="mb-3 rounded-md bg-[var(--tone-red-bg)] px-3 py-2 text-xs text-[var(--tone-red-fg)]">
          {listError}
        </p>
      )}
      <div className="tasks-layout">
        <div className="tasks-main">
          {(['Overdue', 'Today', 'Upcoming', 'Completed'] as const).map((group) => (
            <section className="panel task-group" key={group}>
              <div className="task-group-head">
                <div>
                  <i className={group.toLowerCase()} />
                  <h2>{group}</h2>
                  <span>{tasks.filter((t) => t.group === group).length}</span>
                </div>
                {group === 'Today' && <small>{longDayLabel()}</small>}
                {group === 'Overdue' && (
                  <MoveOverdue
                    tasks={tasks}
                    leads={leads}
                    userId={currentUserId}
                    onMoved={onMoved}
                    notify={notify}
                    className="outline-btn move-overdue-btn"
                  />
                )}
              </div>
              {tasks
                .filter((t) => t.group === group)
                .map((task) => (
                  <div className={`task-row ${task.done ? 'done' : ''}`} key={task.id}>
                    <TaskTick
                      checked={task.done}
                      onChange={() => void toggleDone(task)}
                      label={task.done ? `Reopen “${task.title}”` : `Mark “${task.title}” done`}
                    />
                    <div>
                      <strong>{task.title}</strong>
                      {task.leadId != null ? (
                        <button onClick={() => onOpenLead(task.leadId!)}>
                          {task.lead} <Icon name="chevron" size={12} />
                        </button>
                      ) : (
                        <small className="text-[var(--muted)]">General</small>
                      )}
                    </div>
                    <span className={group === 'Overdue' ? 'danger' : ''}>
                      <Icon name="calendar" size={14} />
                      {formatDateTime(task.dueAt, 'No due date')}
                    </span>
                    <button
                      className="icon-btn"
                      onClick={() => setMenuId(menuId === task.id ? null : task.id)}
                      aria-label={`Options for ${task.title}`}
                    >
                      <Icon name="more" />
                    </button>
                    {menuId === task.id && (
                      <div className="task-options">
                        <button
                          onClick={() => {
                            openEditor(task)
                            setMenuId(null)
                          }}
                        >
                          <Icon name="edit" /> Edit details
                        </button>
                        <button
                          onClick={() => {
                            void toggleDone(task)
                            setMenuId(null)
                          }}
                        >
                          <Icon name="check" /> {task.done ? 'Reopen task' : 'Mark complete'}
                        </button>
                        <button
                          onClick={async () => {
                            setMenuId(null)
                            const result = await deleteTaskAction(task.id)
                            if (!result.ok) return setListError(result.error)
                            setListError('')
                            setTasks((items) => items.filter((item) => !sameId(item.id, task.id)))
                          }}
                          className="danger"
                        >
                          <Icon name="x" /> Delete task
                        </button>
                      </div>
                    )}
                  </div>
                ))}
            </section>
          ))}
        </div>
        <aside className="panel task-summary">
          <h2>Today at a glance</h2>
          <div className="summary-ring">
            <strong>{remaining}</strong>
            <span>tasks left</span>
          </div>
          <div className="summary-legend">
            <span>
              <i className="red" />
              {tasks.filter((task) => task.group === 'Overdue').length} overdue
            </span>
            <span>
              <i className="gold" />
              {tasks.filter((task) => task.group === 'Today').length} due today
            </span>
            <span>
              <i className="green" />
              {tasks.filter((task) => task.group === 'Completed').length} completed
            </span>
          </div>
          <hr />
          <h3>Coming up</h3>
          {comingUp.length === 0 && <p className="text-xs text-[var(--muted)]">Nothing scheduled.</p>}
          {comingUp.map((task) => (
            <div className="mini-event" key={task.id}>
              <span>{formatDateTime(task.dueAt).split(', ').pop()}</span>
              <div>
                <strong>{task.title}</strong>
                <small>
                  {formatDateTime(task.dueAt).split(', ').slice(0, -1).join(', ')} · {task.lead}
                </small>
              </div>
            </div>
          ))}
        </aside>
      </div>
      {editing && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setEditing(null)}
            aria-label="Close task editor"
          />
          <section className="desktop-modal task-editor" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TASK DETAILS</span>
                <h2>{isNew ? 'Add task' : 'Edit task'}</h2>
              </div>
              <button onClick={() => setEditing(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Task title
                <input
                  autoFocus
                  value={editing.title}
                  onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                  placeholder="What needs to be done?"
                />
              </label>
              <label>
                Related lead
                <select
                  value={editing.leadId != null ? String(editing.leadId) : ''}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      leadId: leads.find((lead) => String(lead.id) === event.target.value)?.id ?? null,
                    })
                  }
                >
                  <option value="">General (no lead)</option>
                  {[...leads]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((lead) => (
                      <option value={String(lead.id)} key={lead.id}>
                        {lead.name} · {lead.phone}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Due
                <DueDateTimePicker value={dueValue} onChange={setDueValue} />
              </label>
              {!isNew && (
                <label className="flex-row items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editing.done}
                    onChange={(event) => setEditing({ ...editing, done: event.target.checked })}
                  />
                  Completed
                </label>
              )}
            </div>
            <div className="desktop-modal-footer">
              {taskError && (
                <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {taskError}
                </p>
              )}
              <button className="outline-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="primary-btn" onClick={saveTask} disabled={savingTask}>
                {savingTask ? 'Saving…' : 'Save task'}
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}
