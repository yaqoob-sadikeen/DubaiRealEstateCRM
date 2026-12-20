'use client'

// "Move all overdue to tomorrow" (desktop Tasks page and the phone's My day): the
// signed-in person's own overdue tasks and follow-ups move to the same time
// tomorrow, in one tap.

import { useState } from 'react'
import type { Lead, TaskItem } from '@/data/mockData'
import { moveOverdueToTomorrow } from '@/lib/crm-actions'
import { movedMessage, ownOverdue } from '@/lib/reschedule'

export function MoveOverdue({
  tasks,
  leads,
  userId,
  onMoved,
  notify,
  className = '',
}: {
  tasks: TaskItem[]
  leads: Lead[]
  userId: string | number
  onMoved: (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => void
  notify: (message: string) => void
  className?: string
}) {
  const [busy, setBusy] = useState(false)
  const mine = ownOverdue(tasks, leads, userId)
  const count = mine.taskIds.length + mine.leadIds.length
  if (!count) return null
  const move = async () => {
    setBusy(true)
    const result = await moveOverdueToTomorrow({
      tasks: tasks.filter((task) => mine.taskIds.includes(String(task.id))),
      leads: leads.filter((lead) => mine.leadIds.includes(String(lead.id))),
    })
    setBusy(false)
    if (!result.ok) return notify(result.error)
    onMoved(result.data)
    notify(result.data.message)
  }
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      title="Your own overdue tasks and follow-ups, to the same time tomorrow"
      onClick={() => void move()}
    >
      {busy ? 'Moving…' : `Move ${movedMessage(mine.taskIds.length, mine.leadIds.length).replace(' moved to tomorrow', '')} to tomorrow`}
    </button>
  )
}
