// Profile picture helpers shared by the desktop and phone screens (client-safe).

/** Pictures are stored as square JPEGs of this many pixels. */
export const AVATAR_PX = 512

/** Up to two initials, e.g. "Vishwa Rao" → "VR". */
export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** The largest centred square of a width × height picture. */
export function squareCrop(width: number, height: number) {
  const size = Math.min(width, height)
  return { sx: Math.round((width - size) / 2), sy: Math.round((height - size) / 2), size }
}
