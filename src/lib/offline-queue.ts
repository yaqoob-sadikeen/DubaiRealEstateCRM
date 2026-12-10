'use client'

// Changes made without a connection (logging a call or note, ticking a task)
// wait here, on this device, until the connection is back. Kept per person in
// localStorage; cleared on sign-out.

export type QueuedChange =
  | {
      id: string
      kind: 'activity'
      createdAt: string
      label: string
      leadId: string | number
      type: string
      notes: string
      nextFollowUp: string | null
      occurredAt: string
    }
  | {
      id: string
      kind: 'task-status'
      createdAt: string
      label: string
      taskId: string | number
      done: boolean
    }

const KEY = 'svish-offline-queue'
export const QUEUE_EVENT = 'svish-offline-queue-change'

let owner = ''
/** Whose queue we're using (the signed-in staff id); '' turns queueing off. */
export const setQueueOwner = (userId: string) => {
  owner = userId
}
export const queueOwner = () => owner

const storageKey = () => `${KEY}:${owner}`

export function readQueue(): QueuedChange[] {
  if (!owner || typeof window === 'undefined') return []
  try {
    const items = JSON.parse(localStorage.getItem(storageKey()) || '[]')
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

function write(items: QueuedChange[]) {
  if (!owner) return
  if (items.length) localStorage.setItem(storageKey(), JSON.stringify(items))
  else localStorage.removeItem(storageKey())
  window.dispatchEvent(new Event(QUEUE_EVENT))
}

/** Distributive Omit, so each kind keeps its own fields. */
type NewChange = QueuedChange extends infer T ? (T extends QueuedChange ? Omit<T, 'id' | 'createdAt'> : never) : never

export function enqueue(change: NewChange) {
  const item = { ...change, id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString() } as QueuedChange
  write([...readQueue(), item])
  return item
}

export function removeFromQueue(id: string) {
  write(readQueue().filter((item) => item.id !== id))
}

export function clearQueue() {
  write([])
}

/** True when the browser knows it is offline. */
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

/** A failed fetch (no connection), as opposed to the server refusing the change. */
export const isNetworkError = (error: unknown) =>
  error instanceof TypeError || (error instanceof Error && /fetch|network|load failed/i.test(error.message))
