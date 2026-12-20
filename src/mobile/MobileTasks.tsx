'use client'

import { TaskItem } from '@/data/mockData'
import { TaskTick } from '@/components/TaskTick'
import { formatDateTime } from '@/lib/dubai-time'

export function MobileTasks({
  tasks,
  onToggle,
  openLead,
}: {
  tasks: TaskItem[]
  onToggle: (task: TaskItem) => void
  openLead: (leadId: string | number) => void
}) {
  return (
    <div className="m-page">
      {tasks.length === 0 && (
        <p className="m-empty py-8 text-center text-sm text-[var(--m-muted)]">No tasks yet. Tap + to add one.</p>
      )}
      {(['Overdue', 'Today', 'Upcoming', 'Completed'] as const).map((group) => {
        const list = tasks.filter((task) => task.group === group)
        if (list.length === 0 && group !== 'Today') return null
        return (
          <section className="m-task-group" key={group}>
            <header>
              <h2>{group}</h2>
              <span>{list.length}</span>
            </header>
            {list.map((task) => (
              <label key={task.id}>
                <TaskTick checked={task.done} onChange={() => onToggle(task)} />
                <span>
                  <strong>{task.title}</strong>
                  {task.leadId != null ? (
                    <small
                      role="link"
                      onClick={(event) => {
                        event.preventDefault()
                        openLead(task.leadId!)
                      }}
                    >
                      {task.lead} ›
                    </small>
                  ) : (
                    <small>General</small>
                  )}
                </span>
                <time className={group === 'Overdue' ? 'is-overdue' : ''}>{formatDateTime(task.dueAt, 'No date')}</time>
              </label>
            ))}
          </section>
        )
      })}
    </div>
  )
}
