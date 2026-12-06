'use client'

// Client-side wrapper around the CRM Server Actions.
//
// Normal sessions delegate straight to the MySQL-backed Server Actions.
// Demo sessions (one-click role logins on the sign-in screen) have no server
// account or session cookie, so their changes stay in the browser and are
// lost on refresh or sign-out.

import * as server from '@/app/(frontend)/actions'
import type { TeamMember } from '@/data/mockData'

let demoMode = false

export const setDemoMode = (enabled: boolean) => {
  demoMode = enabled
}

const localId = () => `demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export const saveLeadAction: typeof server.saveLeadAction = async (lead) =>
  demoMode ? { ok: true, data: lead.id } : server.saveLeadAction(lead)

export const savePrivateNoteAction: typeof server.savePrivateNoteAction = async (leadId, body) =>
  demoMode
    ? body.trim()
      ? { ok: true, data: localId() }
      : { ok: false, error: 'Enter a private note before saving.' }
    : server.savePrivateNoteAction(leadId, body)

export const saveActivityAction: typeof server.saveActivityAction = async (...args) =>
  demoMode ? { ok: true, data: localId() } : server.saveActivityAction(...args)

export const saveTaskAction: typeof server.saveTaskAction = async (...args) =>
  demoMode ? { ok: true, data: localId() } : server.saveTaskAction(...args)

export const setTaskStatusAction: typeof server.setTaskStatusAction = async (...args) =>
  demoMode ? { ok: true, data: undefined } : server.setTaskStatusAction(...args)

export const uploadProtectedDocumentAction: typeof server.uploadProtectedDocumentAction = async (
  formData,
) => (demoMode ? { ok: true, data: localId() } : server.uploadProtectedDocumentAction(formData))

export const addStaffAction: typeof server.addStaffAction = async (name, email, role) =>
  demoMode
    ? {
        ok: true,
        data: {
          id: localId(),
          name,
          email,
          role,
          initials: name
            .split(' ')
            .map((part) => part[0])
            .slice(0, 2)
            .join(''),
          languages: ['English'],
          active: true,
          openLeads: 0,
        },
      }
    : server.addStaffAction(name, email, role)

export const updateStaffAction: typeof server.updateStaffAction = async (id, role, active) =>
  demoMode
    ? // Only the changed fields; the screen merges them into the existing card.
      { ok: true, data: { id, role, active } as TeamMember }
    : server.updateStaffAction(id, role, active)

export const updateTaskAction: typeof server.updateTaskAction = async (...args) =>
  demoMode ? { ok: true, data: undefined } : server.updateTaskAction(...args)

export const deleteTaskAction: typeof server.deleteTaskAction = async (taskId) =>
  demoMode ? { ok: true, data: undefined } : server.deleteTaskAction(taskId)
