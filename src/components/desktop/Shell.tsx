'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import ThemeSwitch from '@/components/ThemeSwitch'
import { Role, team } from '@/data/mockData'
import { type Alert } from '@/lib/crm-insights'
import { ProfilePhotoEditor } from '@/components/realestate/ProfilePhoto'
import { Dialog } from '@/components/realestate/ui'
import { BellButton } from '@/components/BellButton'
import SwipeRow from '@/components/SwipeRow'
import { Avatar, Brand, type Page } from '@/components/desktop/shared'

export function Sidebar({
  page,
  setPage,
  role,
  userId,
  userName,
  userEmail,
  avatarUrl,
  onAvatarChanged,
  taskCount,
  onLogout,
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
}: {
  page: Page
  setPage: (p: Page) => void
  role: Role
  userId: string | number
  userName: string
  userEmail: string
  avatarUrl: string | null
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  taskCount: number
  onLogout: () => void
  collapsed: boolean
  setCollapsed: (v: boolean) => void
  mobileOpen: boolean
  setMobileOpen: (v: boolean) => void
}) {
  const [accountOpen, setAccountOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const nav: Array<[Page, string, string]> = [
    ['dashboard', 'Dashboard', 'grid'],
    ['leads', 'Leads', 'users'],
    ['pipeline', 'Pipeline', 'pipeline'],
    ['deals', 'Deals', 'deal'],
    ['properties', 'Properties', 'building'],
    ['tasks', 'Tasks', 'check'],
    ['calendar', 'Calendar', 'calendar'],
    ['reports', 'Reports', 'chart'],
    ...(role !== 'Agent' ? [['team', 'Team', 'briefcase'] as [Page, string, string]] : []),
    ['settings', 'Settings', 'settings'],
  ]
  return (
    <>
      {mobileOpen && (
        <button className="scrim" onClick={() => setMobileOpen(false)} aria-label="Close menu" />
      )}
      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
      >
        <div className="sidebar-head">
          <Brand compact={collapsed} themed />
          <button
            className="collapse-btn"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>
        <nav>
          <span className="nav-label">WORKSPACE</span>
          {nav.map(([id, label, icon]) => (
            <button
              key={id}
              className={page === id ? 'active' : ''}
              onClick={() => {
                setPage(id)
                setMobileOpen(false)
              }}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {id === 'tasks' && taskCount > 0 && <em>{taskCount}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-user">
          <Avatar name={userName} src={avatarUrl} />
          <div>
            <strong>{userName}</strong>
            <span>{role}</span>
          </div>
          <button
            className="sidebar-account-trigger"
            onClick={() => setAccountOpen(!accountOpen)}
            aria-label="Account options"
            aria-expanded={accountOpen}
          >
            <Icon name="more" />
          </button>
          {accountOpen && (
            <div className="sidebar-account-menu">
              <div>
                <Avatar name={userName} src={avatarUrl} />
                <span>
                  <strong>{userName}</strong>
                  <small>{userEmail}</small>
                </span>
              </div>
              <button
                className="account-photo"
                onClick={() => {
                  setAccountOpen(false)
                  setPhotoOpen(true)
                }}
              >
                <Icon name="camera" /> Profile picture
              </button>
              <button onClick={onLogout}>
                <Icon name="logout" /> Log out
              </button>
            </div>
          )}
        </div>
      </aside>
      {photoOpen && (
        <Dialog title="Your profile picture" onClose={() => setPhotoOpen(false)}>
          <ProfilePhotoEditor
            memberId={userId}
            name={userName}
            avatarUrl={avatarUrl}
            onChange={(url) => onAvatarChanged(userId, url)}
          />
        </Dialog>
      )}
    </>
  )
}

export function Topbar({
  role,
  userName,
  avatarUrl,
  setMobileOpen,
  alerts,
  readIds,
  onRead,
  onDelete,
  onOpenAlert,
}: {
  role: Role
  userName: string
  avatarUrl: string | null
  setMobileOpen: (v: boolean) => void
  alerts: Alert[]
  readIds: Set<string>
  onRead: (ids: string[]) => void
  onDelete: (id: string) => void
  onOpenAlert: (alert: Alert) => void
}) {
  const [open, setOpen] = useState(false)
  const unread = alerts.filter((item) => !readIds.has(item.id))
  // Escape closes the notifications panel and returns to the bell (unless a swipe row used it).
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setOpen(false)
      document.querySelector<HTMLElement>('.topbar .bell-ring-btn')?.focus()
    }
    // A click or tap anywhere outside the panel (and its bell) closes it too.
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.isConnected) return
      if (target.closest('.desktop-notifications, .topbar .bell-ring-btn')) return
      setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])
  return (
    <header className="topbar">
      <button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu">
        <Icon name="menu" />
      </button>
      <div className="topbar-actions">
        <ThemeSwitch />
        <BellButton
          className="notification"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ''}`}
        >
          {unread.length > 0 && <i />}
        </BellButton>
        {open && (
          <section className="desktop-notifications">
            <header>
              <div>
                <h2>Notifications</h2>
                <span>{unread.length} unread</span>
              </div>
              {unread.length > 0 && (
                <button onClick={() => onRead(unread.map((item) => item.id))}>Mark all read</button>
              )}
            </header>
            {alerts.length === 0 && (
              <p className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                You’re all caught up. Reminders for follow-ups and tasks appear here.
              </p>
            )}
            {alerts.length > 0 && (
              <p className="px-4 pt-2 text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Swipe a notification left to delete it.</p>
            )}
            <div className="notification-list max-h-[60vh] overflow-y-auto">
              {alerts.slice(0, 30).map((item) => (
                <SwipeRow
                  key={item.id}
                  label={`Notification: ${item.title}`}
                  actions={[{ id: 'delete', label: 'Delete' }]}
                  radius={0}
                  onCommit={() => onDelete(item.id)}
                >
                  <button
                    className={`notification-row ${readIds.has(item.id) ? '' : 'unread'}`}
                    onClick={() => {
                      onRead([item.id])
                      if (item.leadId != null) {
                        setOpen(false)
                        onOpenAlert(item)
                      }
                    }}
                  >
                    <span>
                      <Icon name={item.kind.includes('task') ? 'check' : 'phone'} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                      <small>{item.when}</small>
                    </div>
                  </button>
                </SwipeRow>
              ))}
            </div>
          </section>
        )}
        <div className="top-avatar">
          <Avatar name={userName} src={avatarUrl} />
          <span>{role}</span>
        </div>
      </div>
    </header>
  )
}
