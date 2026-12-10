/**
 * Key for spotting the same phone number written differently: the last 9
 * digits ("050 123 4567", "+971 50 123 4567" and "00971501234567" all give
 * "501234567"). Null when there are too few digits to compare.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  return digits.length >= 5 ? digits.slice(-9) : null
}
