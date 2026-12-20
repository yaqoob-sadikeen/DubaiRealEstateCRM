// Text size (Settings → Appearance, desktop and phone): any size from 90% to
// 150%, kept on this device. Every font size in the CSS is multiplied by
// --text-scale, so text grows while the layout keeps its shape. The root layout
// applies the saved size before the page paints (TEXT_SIZE_SCRIPT).

export const TEXT_SIZE_KEY = 'svish-text-size'
export const TEXT_SIZE_MIN = 90
export const TEXT_SIZE_MAX = 150
export const TEXT_SIZE_STEP = 5
export const TEXT_SIZE_DEFAULT = 100

/** A whole percentage within the limits (anything else gives 100). */
export function cleanTextSize(value: unknown) {
  const number = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN
  if (!Number.isFinite(number)) return TEXT_SIZE_DEFAULT
  return Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(number)))
}

export function readTextSize() {
  if (typeof window === 'undefined') return TEXT_SIZE_DEFAULT
  try {
    return cleanTextSize(localStorage.getItem(TEXT_SIZE_KEY) ?? TEXT_SIZE_DEFAULT)
  } catch {
    return TEXT_SIZE_DEFAULT
  }
}

/** Shows the size now; `save` also keeps it for next time. */
export function applyTextSize(percent: number, save = true) {
  const size = cleanTextSize(percent)
  document.documentElement.style.setProperty('--text-scale', String(size / 100))
  if (!save) return size
  try {
    if (size === TEXT_SIZE_DEFAULT) localStorage.removeItem(TEXT_SIZE_KEY)
    else localStorage.setItem(TEXT_SIZE_KEY, String(size))
  } catch {
    // Private browsing: the size still applies until the page is closed.
  }
  return size
}

/** "Small", "Default", "Large", "Larger", "Largest" for the label next to the number. */
export function textSizeName(percent: number) {
  if (percent < 100) return 'Smaller'
  if (percent === 100) return 'Default'
  if (percent <= 115) return 'Large'
  if (percent <= 130) return 'Larger'
  return 'Largest'
}

/**
 * Runs in <head> before the page paints, so a saved text size and theme don't
 * flash (the apps set the same values again when they start).
 */
export const TEXT_SIZE_SCRIPT = `try{var r=document.documentElement,s=Number(localStorage.getItem('${TEXT_SIZE_KEY}'));if(s>=${TEXT_SIZE_MIN}&&s<=${TEXT_SIZE_MAX})r.style.setProperty('--text-scale',String(Math.round(s)/100));r.dataset.desktopTheme=(localStorage.getItem('svish-desktop-theme')||'system').toLowerCase();r.dataset.mobileTheme=(localStorage.getItem('svish-theme')||'system').toLowerCase()}catch(e){}`
