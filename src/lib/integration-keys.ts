import 'server-only'

import { createHash, timingSafeEqual } from 'crypto'

/** SHA-256 fingerprint of an integration key; only this is stored. */
export const hashKey = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex')

/** Constant-time comparison of two hex fingerprints. */
export function sameHash(a: string, b: string) {
  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')
  return left.length === right.length && timingSafeEqual(left, right)
}
