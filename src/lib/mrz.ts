// Reads the machine-readable zone (the lines of <<<) of a passport photo page
// (ICAO 9303 TD3: 2 × 44) or an ID card such as the Emirates ID back (TD1: 3 × 30)
// from OCR text, and checks its check digits. Pure (client-safe, unit-tested).
//
// The photo never leaves the phone: OCR runs in the browser (src/lib/id-scan.ts).

export type MrzResult = {
  format: 'TD1' | 'TD3'
  documentType: 'passport' | 'emirates-id' | 'id-card'
  /** The number printed in the MRZ document-number field. */
  documentNumber: string
  /** Emirates ID number "784-1990-1234567-1", or the passport number. */
  idNumber: string
  /** ISO 3166 alpha-3, e.g. "IND" ("D" for Germany is normalised to "DEU"). */
  nationality: string
  issuer: string
  /** YYYY-MM-DD */
  dateOfBirth: string
  /** YYYY-MM-DD */
  expiry: string
  surname: string
  givenNames: string
  sex: 'M' | 'F' | ''
  /** Each field's check digit (and the overall composite) matched. */
  checks: { documentNumber: boolean; dateOfBirth: boolean; expiry: boolean; composite: boolean }
  /** Every check digit matched: the numbers were read correctly. */
  valid: boolean
}

const value = (char: string) => {
  if (char >= '0' && char <= '9') return char.charCodeAt(0) - 48
  if (char >= 'A' && char <= 'Z') return char.charCodeAt(0) - 55
  return 0 // '<'
}

/** ICAO 9303 check digit (weights 7, 3, 1). */
export const checkDigit = (text: string) =>
  String([...text].reduce((sum, char, i) => sum + value(char) * [7, 3, 1][i % 3], 0) % 10)

// OCR confuses letters and digits; each field is either numeric or alphabetic.
const TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', G: '6', B: '8' }
const TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '6': 'G', '8': 'B' }
const digits = (text: string) => [...text].map((c) => TO_DIGIT[c] ?? c).join('')
const letters = (text: string) => [...text].map((c) => TO_LETTER[c] ?? c).join('')

/**
 * Upper-case, OCR look-alikes of "<" fixed, everything else removed. OCR often
 * reads the "<" filler as K or L: a run that starts with "<", "K<K" between
 * names, and K/L runs at the end of a line are filler.
 */
function cleanLine(line: string) {
  return line
    .toUpperCase()
    .replace(/[«‹(\[{]/g, '<')
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9<]/g, '')
    .replace(/<[<KL]{2,}/g, (run) => '<'.repeat(run.length))
    .replace(/[KL]<[KL]/g, '<<<')
    .replace(/[KL]{3,}$/, (run) => '<'.repeat(run.length))
}

/** Pad or trim a line at its end (OCR often drops trailing <). */
const fitEnd = (line: string, length: number) => (line + '<'.repeat(length)).slice(0, length)

/**
 * Pad or trim a line inside its longest run of "<" (OCR often reads one filler
 * too many or too few), so the check digits after it stay in place.
 */
function fitRun(line: string, length: number) {
  const runs = [...line.matchAll(/<+/g)].sort((a, b) => b[0].length - a[0].length)
  const run = runs[0]
  if (!run || line.length === length) return fitEnd(line, length)
  const at = run.index! + run[0].length
  const diff = length - line.length
  if (diff > 0) return line.slice(0, at) + '<'.repeat(diff) + line.slice(at)
  if (run[0].length + diff < 1) return fitEnd(line, length)
  return line.slice(0, at + diff) + line.slice(at)
}

/** YYMMDD → YYYY-MM-DD; birth dates are never in the future, expiries are 20xx. */
function mrzDate(yymmdd: string, kind: 'birth' | 'expiry', now: Date) {
  if (!/^\d{6}$/.test(yymmdd)) return ''
  const yy = Number(yymmdd.slice(0, 2))
  const mm = Number(yymmdd.slice(2, 4))
  const dd = Number(yymmdd.slice(4, 6))
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return ''
  const thisYear = now.getUTCFullYear() % 100
  const century = kind === 'birth' ? (yy > thisYear ? 1900 : 2000) : yy >= 70 ? 1900 : 2000
  return `${century + yy}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`
}

const LOOK_ALIKES: Record<string, string[]> = {
  '0': ['O', 'D', 'Q'],
  O: ['0'],
  D: ['0'],
  Q: ['0'],
  '1': ['I', 'L'],
  I: ['1'],
  L: ['1'],
  '2': ['Z'],
  Z: ['2'],
  '5': ['S'],
  S: ['5'],
  '6': ['G'],
  G: ['6'],
  '8': ['B'],
  B: ['8'],
}

/**
 * A document number (letters and digits) with its check digit. When OCR mixed up
 * look-alike characters, try the all-digit reading and then single swaps, and
 * accept one only if both its own and the composite check digit match.
 */
function documentNumber(raw: string, check: string, composite: (number: string) => boolean) {
  const c = digits(check)
  const candidates = [raw, digits(raw)]
  for (let i = 0; i < raw.length; i++) {
    for (const alt of LOOK_ALIKES[raw[i]] ?? []) candidates.push(raw.slice(0, i) + alt + raw.slice(i + 1))
  }
  const own = candidates.filter((number) => checkDigit(number) === c)
  const both = own.find(composite)
  if (both) return { number: both, ok: true }
  if (own.length) return { number: own[0], ok: true }
  return { number: raw, ok: false }
}

const names = (field: string) => {
  const [surname, ...rest] = letters(field).split('<<')
  return {
    surname: surname.replace(/</g, ' ').trim(),
    givenNames: rest.join(' ').replace(/</g, ' ').replace(/\s+/g, ' ').trim(),
  }
}

const country = (code: string) => {
  const clean = letters(code).replace(/</g, '')
  return clean === 'D' ? 'DEU' : clean
}

/** Emirates ID numbers are 15 digits starting 784: shown as 784-YYYY-NNNNNNN-C. */
export const formatEmiratesId = (digitsOnly: string) =>
  /^784\d{12}$/.test(digitsOnly)
    ? `${digitsOnly.slice(0, 3)}-${digitsOnly.slice(3, 7)}-${digitsOnly.slice(7, 14)}-${digitsOnly.slice(14)}`
    : digitsOnly

function parseTD3([l1, l2]: string[], now: Date): MrzResult {
  const dob = digits(l2.slice(13, 19))
  const exp = digits(l2.slice(21, 27))
  // Composite: number + check, birth date + check, expiry + check, personal number + check.
  const compositeFor = (number: string) =>
    number + digits(l2[9]) + dob + digits(l2[19]) + exp + digits(l2[27]) + l2.slice(28, 43)
  const doc = documentNumber(l2.slice(0, 9), l2[9], (n) => checkDigit(compositeFor(n)) === digits(l2[43]))
  const composite = compositeFor(doc.number)
  const checks = {
    documentNumber: doc.ok,
    dateOfBirth: checkDigit(dob) === digits(l2[19]),
    expiry: checkDigit(exp) === digits(l2[27]),
    composite: checkDigit(composite) === digits(l2[43]),
  }
  const number = doc.number.replace(/</g, '')
  return {
    format: 'TD3',
    documentType: 'passport',
    documentNumber: number,
    idNumber: number,
    nationality: country(l2.slice(10, 13)),
    issuer: country(l1.slice(2, 5)),
    dateOfBirth: mrzDate(dob, 'birth', now),
    expiry: mrzDate(exp, 'expiry', now),
    ...names(l1.slice(5)),
    sex: l2[20] === 'M' || l2[20] === 'F' ? l2[20] : '',
    checks,
    valid: Object.values(checks).every(Boolean),
  }
}

function parseTD1([l1, l2, l3]: string[], now: Date): MrzResult {
  const optional1 = l1.slice(15, 30)
  const dob = digits(l2.slice(0, 6))
  const exp = digits(l2.slice(8, 14))
  const compositeFor = (number: string) =>
    number + digits(l1[14]) + optional1 + dob + digits(l2[6]) + exp + digits(l2[14]) + l2.slice(18, 29)
  const doc = documentNumber(l1.slice(5, 14), l1[14], (n) => checkDigit(compositeFor(n)) === digits(l2[29]))
  const composite = compositeFor(doc.number)
  const checks = {
    documentNumber: doc.ok,
    dateOfBirth: checkDigit(dob) === digits(l2[6]),
    expiry: checkDigit(exp) === digits(l2[14]),
    composite: checkDigit(composite) === digits(l2[29]),
  }
  const issuer = country(l1.slice(2, 5))
  // The Emirates ID keeps its 15-digit ID number (784…) in the first optional field.
  const eid = digits(optional1.replace(/</g, ''))
  const emirates = issuer === 'ARE' && /^784\d{12}$/.test(eid)
  const number = doc.number.replace(/</g, '')
  return {
    format: 'TD1',
    documentType: emirates ? 'emirates-id' : 'id-card',
    documentNumber: number,
    idNumber: emirates ? formatEmiratesId(eid) : number,
    nationality: country(l2.slice(15, 18)),
    issuer,
    dateOfBirth: mrzDate(dob, 'birth', now),
    expiry: mrzDate(exp, 'expiry', now),
    ...names(l3),
    sex: l2[7] === 'M' || l2[7] === 'F' ? l2[7] : '',
    checks,
    valid: Object.values(checks).every(Boolean),
  }
}

/**
 * Finds and reads an MRZ in OCR text, or returns null when none is there.
 * Prefers a reading whose check digits all match.
 */
export function parseMrz(text: string, now = new Date()): MrzResult | null {
  const lines = text
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line.length >= 25 && (line.includes('<') || /\d{6}/.test(line)))
  const found: MrzResult[] = []
  for (let i = 0; i < lines.length; i++) {
    const [a, b, c] = [lines[i], lines[i + 1], lines[i + 2]]
    for (const fit of [fitRun, fitEnd]) {
      if (a && b && b.length >= 40 && /^P/.test(a)) {
        found.push(parseTD3([fitEnd(a, 44), fit(b, 44)], now))
      }
      if (a && b && c && a.length <= 34 && b.length <= 34 && c.length <= 34 && /^[IAC]/.test(a)) {
        found.push(parseTD1([fit(a, 30), fit(b, 30), fitEnd(c, 30)], now))
      }
    }
  }
  const score = (r: MrzResult) => Object.values(r.checks).filter(Boolean).length
  return found.sort((x, y) => score(y) - score(x))[0] ?? null
}

/** Days until an ID expires (negative once it has expired); null without a date. */
export function daysToExpiry(expiry: string | null | undefined, now = new Date()) {
  if (!expiry || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return null
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const [y, m, d] = expiry.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000)
}
