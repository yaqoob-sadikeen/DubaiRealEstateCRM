'use client'

// Turning push notifications on and off in this browser.

import {
  deletePushSubscriptionAction,
  savePushSubscriptionAction,
} from '@/app/(frontend)/push-actions'
import { serviceWorkerForPush } from '@/lib/service-worker'

/**
 * unsupported   – this browser can't receive push notifications
 * needs-install – iPhone/iPad: only works from the Home Screen app
 * blocked       – the person said no; only the browser's site settings can undo it
 * off / on      – this device is not / is receiving notifications
 */
export type PushDeviceState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on'

const isAppleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const supported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window

async function existingSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  return (await registration?.pushManager.getSubscription()) ?? null
}

export async function pushDeviceState(): Promise<PushDeviceState> {
  if (!supported()) return isAppleMobile() && !isInstalled() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'off'
  return (await existingSubscription()) ? 'on' : 'off'
}

function keyBytes(base64url: string) {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function toInput(subscription: PushSubscription) {
  const json = subscription.toJSON()
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
    userAgent: navigator.userAgent,
  }
}

/** Asks permission (if needed), subscribes this browser and saves it. Returns an error message or null. */
export async function enablePush(): Promise<string | null> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!publicKey) return 'Notifications are not set up on the server yet.'
  if (!supported()) return 'This browser can’t receive notifications.'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return permission === 'denied'
      ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'
      : 'Notifications were not allowed.'
  }
  try {
    const registration = await serviceWorkerForPush()
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }))
    const result = await savePushSubscriptionAction(toInput(subscription))
    return result.ok ? null : result.error
  } catch {
    return 'This browser could not turn notifications on. Check your connection and try again.'
  }
}

/** Stops notifications on this device (also used when signing out). */
export async function disablePush(): Promise<void> {
  const subscription = await existingSubscription().catch(() => null)
  if (!subscription) return
  await deletePushSubscriptionAction(subscription.endpoint).catch(() => undefined)
  await subscription.unsubscribe().catch(() => false)
}

/**
 * On opening the app: if this device already receives notifications, make sure
 * the server has it under the person now signed in (and with current keys).
 */
export async function refreshPushSubscription(): Promise<void> {
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !supported() || Notification.permission !== 'granted') return
  const subscription = await existingSubscription().catch(() => null)
  if (subscription) await savePushSubscriptionAction(toInput(subscription)).catch(() => undefined)
}
