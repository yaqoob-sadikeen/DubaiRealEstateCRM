// Countries offered for a lead's phone code and country of residence. One list
// drives both fields so a phone code always maps to a residence and back.
// Names match the values already stored on leads (e.g. "UAE", "United Kingdom").

export type Country = {
  /** ISO 3166-1 alpha-2 code — unique, unlike dial codes (+1, +7 are shared). */
  iso: string
  name: string
  dial: string
}

export const countries: Country[] = [
  // GCC & Middle East
  { iso: 'AE', name: 'UAE', dial: '+971' },
  { iso: 'SA', name: 'Saudi Arabia', dial: '+966' },
  { iso: 'QA', name: 'Qatar', dial: '+974' },
  { iso: 'KW', name: 'Kuwait', dial: '+965' },
  { iso: 'BH', name: 'Bahrain', dial: '+973' },
  { iso: 'OM', name: 'Oman', dial: '+968' },
  { iso: 'JO', name: 'Jordan', dial: '+962' },
  { iso: 'LB', name: 'Lebanon', dial: '+961' },
  { iso: 'IQ', name: 'Iraq', dial: '+964' },
  { iso: 'IR', name: 'Iran', dial: '+98' },
  { iso: 'TR', name: 'Turkey', dial: '+90' },
  { iso: 'EG', name: 'Egypt', dial: '+20' },
  // South Asia
  { iso: 'IN', name: 'India', dial: '+91' },
  { iso: 'PK', name: 'Pakistan', dial: '+92' },
  { iso: 'LK', name: 'Sri Lanka', dial: '+94' },
  { iso: 'BD', name: 'Bangladesh', dial: '+880' },
  { iso: 'NP', name: 'Nepal', dial: '+977' },
  // East & Southeast Asia
  { iso: 'CN', name: 'China', dial: '+86' },
  { iso: 'HK', name: 'Hong Kong', dial: '+852' },
  { iso: 'SG', name: 'Singapore', dial: '+65' },
  { iso: 'MY', name: 'Malaysia', dial: '+60' },
  { iso: 'ID', name: 'Indonesia', dial: '+62' },
  { iso: 'PH', name: 'Philippines', dial: '+63' },
  { iso: 'TH', name: 'Thailand', dial: '+66' },
  { iso: 'JP', name: 'Japan', dial: '+81' },
  { iso: 'KR', name: 'South Korea', dial: '+82' },
  // Russia & Central Asia
  { iso: 'RU', name: 'Russia', dial: '+7' },
  { iso: 'KZ', name: 'Kazakhstan', dial: '+7' },
  { iso: 'UZ', name: 'Uzbekistan', dial: '+998' },
  { iso: 'UA', name: 'Ukraine', dial: '+380' },
  // Europe
  { iso: 'GB', name: 'United Kingdom', dial: '+44' },
  { iso: 'IE', name: 'Ireland', dial: '+353' },
  { iso: 'DE', name: 'Germany', dial: '+49' },
  { iso: 'FR', name: 'France', dial: '+33' },
  { iso: 'IT', name: 'Italy', dial: '+39' },
  { iso: 'ES', name: 'Spain', dial: '+34' },
  { iso: 'NL', name: 'Netherlands', dial: '+31' },
  { iso: 'BE', name: 'Belgium', dial: '+32' },
  { iso: 'CH', name: 'Switzerland', dial: '+41' },
  { iso: 'SE', name: 'Sweden', dial: '+46' },
  { iso: 'NO', name: 'Norway', dial: '+47' },
  { iso: 'DK', name: 'Denmark', dial: '+45' },
  { iso: 'PL', name: 'Poland', dial: '+48' },
  { iso: 'RO', name: 'Romania', dial: '+40' },
  // Africa
  { iso: 'NG', name: 'Nigeria', dial: '+234' },
  { iso: 'KE', name: 'Kenya', dial: '+254' },
  { iso: 'ZA', name: 'South Africa', dial: '+27' },
  { iso: 'MA', name: 'Morocco', dial: '+212' },
  // Americas & Oceania
  { iso: 'US', name: 'United States', dial: '+1' },
  { iso: 'CA', name: 'Canada', dial: '+1' },
  { iso: 'BR', name: 'Brazil', dial: '+55' },
  { iso: 'AU', name: 'Australia', dial: '+61' },
  { iso: 'NZ', name: 'New Zealand', dial: '+64' },
]

/** Countries sorted A–Z for the dropdowns, with the UAE pinned first. */
export const countryOptions: Country[] = [
  countries[0],
  ...countries.slice(1).sort((a, b) => a.name.localeCompare(b.name)),
]

export const countryByIso = (iso: string) => countries.find((c) => c.iso === iso)
export const countryByName = (name: string) => countries.find((c) => c.name === name)

/** Picks the country for a dial code, preferring the lead's residence when codes are shared (+1, +7). */
export const countryForDial = (dial: string, residence?: string) =>
  countries.find((c) => c.dial === dial && c.name === residence) ??
  countries.find((c) => c.dial === dial)

/** "AE" → 🇦🇪 */
export const flagEmoji = (iso: string) =>
  /^[A-Z]{2}$/.test(iso)
    ? String.fromCodePoint(...[...iso].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65))
    : '🏳️'

// Nationalities saved before the country list existed were demonyms.
const LEGACY_NATIONALITIES: Record<string, string> = {
  Indian: 'IN',
  'Sri Lankan': 'LK',
  British: 'GB',
  Russian: 'RU',
  Emirati: 'AE',
  Pakistani: 'PK',
  American: 'US',
  Chinese: 'CN',
}

/** The country for a stored nationality (country name, or an older demonym). */
export const countryForNationality = (nationality?: string | null) => {
  if (!nationality) return undefined
  const legacy = LEGACY_NATIONALITIES[nationality]
  return legacy ? countryByIso(legacy) : countryByName(nationality)
}

/** Flag for a stored nationality, or a neutral flag when unknown. */
export const nationalityFlag = (nationality?: string | null) => {
  const country = countryForNationality(nationality)
  return country ? flagEmoji(country.iso) : '🏳️'
}
