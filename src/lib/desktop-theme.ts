// Shared desktop theme state. The header switch and the Settings page both use
// this, so a change in one place is reflected in the other.

export type DesktopTheme = 'Light' | 'Dark' | 'System'

const STORAGE_KEY = 'svish-desktop-theme'
export const THEME_CHANGE_EVENT = 'svish-desktop-theme-change'

export function readDesktopTheme(): DesktopTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'Light' || stored === 'Dark' || stored === 'System') return stored
  } catch {
    // Storage can be unavailable (private mode, blocked site data).
  }
  return 'System'
}

export function applyDesktopTheme(theme: DesktopTheme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Still apply the theme for this page view.
  }
  document.documentElement.dataset.desktopTheme = theme.toLowerCase()
  window.dispatchEvent(new CustomEvent<DesktopTheme>(THEME_CHANGE_EVENT, { detail: theme }))
}

/** Whether the desktop app is showing dark colours right now, including via "System". */
export function isDesktopDark(theme: DesktopTheme) {
  if (theme === 'Dark') return true
  if (theme === 'Light') return false
  // Matches the stylesheet: the system dark theme applies from 768px up.
  return window.matchMedia('(prefers-color-scheme: dark) and (min-width: 768px)').matches
}
