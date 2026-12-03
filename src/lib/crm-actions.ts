'use client'

// Client-side wrapper around the CRM Server Actions.
//
// Normal sessions delegate straight to the Payload-backed Server Actions.
// Demo sessions (one-click role logins on the sign-in screen) have no Payload
// account or session cookie, so their changes stay in the browser and are
// lost on refresh or sign-out.

import * as server from '@/app/(frontend)/actions'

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
