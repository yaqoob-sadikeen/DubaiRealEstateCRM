import { formatDateTime, formatRelative, isPast, isToday } from '@/lib/dubai-time'

export type Role = 'Admin' | 'Manager' | 'Agent'
export type Stage = 'New' | 'Contacted' | 'Qualified' | 'Viewing' | 'Negotiation' | 'Won' | 'Lost'

export type TeamMember = {
  id: string | number
  name: string
  email: string
  role: Role
  initials: string
  languages: string[]
  active: boolean
  openLeads: number
}

export type StaffCredential = {
  memberId: number
  name: string
  email: string
  password: string
  role: Role
}

export type Lead = {
  id: string | number
  name: string
  nationality: string
  flag: string
  phone: string
  email: string
  source: string
  stage: Stage
  budget: number
  /** Optional lower end of the budget; `budget` is the maximum. */
  budgetMin?: number | null
  currency: 'AED' | 'USD' | 'GBP' | 'EUR' | 'INR' | 'LKR'
  purpose: 'End-use' | 'Investment' | 'Both'
  /** Display name of the assigned agent, or "Unassigned". */
  agent: string
  agentId?: string | number | null
  teamId?: string | number | null
  nextFollowUp: string
  nextFollowUpISO?: string | null
  lastContacted: string
  lastContactedISO?: string | null
  createdAtISO?: string | null
  /** WhatsApp number when different from the phone. */
  whatsapp?: string
  lostReason?: string | null
  residence: string
  language: string
  area: string
  bedrooms: string
  financing: string
  goldenVisa: boolean
  overdue: boolean
  sourceDetail: string
}

export const stageColors: Record<Stage, string> = {
  New: '#2563EB',
  Contacted: '#7C3AED',
  Qualified: '#0891B2',
  Viewing: '#D97706',
  Negotiation: '#B45309',
  Won: '#059669',
  Lost: '#64748B',
}

export const team: TeamMember[] = [
  {
    id: 1,
    name: 'Vishwa',
    email: 'vishwa@svishrealty.com',
    role: 'Admin',
    initials: 'V',
    languages: ['English', 'Arabic', 'Hindi'],
    active: true,
    openLeads: 3,
  },
  {
    id: 2,
    name: 'Suhail Sadikeen',
    email: 'suhail@svishrealty.com',
    role: 'Manager',
    initials: 'SS',
    languages: ['English', 'Hindi', 'Gujarati'],
    active: true,
    openLeads: 4,
  },
  {
    id: 3,
    name: 'Kavindi Perera',
    email: 'kavindi@svishrealty.com',
    role: 'Agent',
    initials: 'KP',
    languages: ['English', 'Sinhala', 'Tamil'],
    active: true,
    openLeads: 7,
  },
  {
    id: 4,
    name: 'Rohan Shah',
    email: 'rohan@svishrealty.com',
    role: 'Agent',
    initials: 'RS',
    languages: ['English', 'Hindi', 'Gujarati'],
    active: true,
    openLeads: 6,
  },
  {
    id: 5,
    name: 'Leila Haddad',
    email: 'leila@svishrealty.com',
    role: 'Agent',
    initials: 'LH',
    languages: ['English', 'Arabic', 'Russian'],
    active: true,
    openLeads: 5,
  },
]

export const staffCredentials: StaffCredential[] = [
  {
    memberId: 1,
    name: 'Vishwa',
    email: 'vishwa@svishrealty.com',
    password: 'Vishwa@2026',
    role: 'Admin',
  },
  {
    memberId: 2,
    name: 'Suhail Sadikeen',
    email: 'suhail@svishrealty.com',
    password: 'Suhail@2026',
    role: 'Manager',
  },
  {
    memberId: 3,
    name: 'Kavindi Perera',
    email: 'kavindi@svishrealty.com',
    password: 'Kavindi@2026',
    role: 'Agent',
  },
  {
    memberId: 4,
    name: 'Rohan Shah',
    email: 'rohan@svishrealty.com',
    password: 'Rohan@2026',
    role: 'Agent',
  },
  {
    memberId: 5,
    name: 'Leila Haddad',
    email: 'leila@svishrealty.com',
    password: 'Leila@2026',
    role: 'Agent',
  },
]

const baseLeads: Array<
  [
    string,
    string,
    string,
    string,
    string,
    Stage,
    number,
    'AED' | 'INR' | 'LKR',
    Lead['purpose'],
    string,
    string,
    string,
  ]
> = [
  [
    'Aarav Malhotra',
    'Indian',
    '🇮🇳',
    '+91 98201 45821',
    'Bayut',
    'New',
    1800000,
    'AED',
    'Investment',
    'Rohan Shah',
    'Dubai Marina',
    'English',
  ],
  [
    'Dilani Jayawardena',
    'Sri Lankan',
    '🇱🇰',
    '+94 77 241 8891',
    'Referral',
    'Contacted',
    165000000,
    'LKR',
    'End-use',
    'Kavindi Perera',
    'JVC',
    'Sinhala',
  ],
  [
    'Vikram Iyer',
    'Indian',
    '🇮🇳',
    '+971 50 843 1172',
    'Property Finder',
    'Qualified',
    2400000,
    'AED',
    'Investment',
    'Rohan Shah',
    'Business Bay',
    'English',
  ],
  [
    'Anushka Fernando',
    'Sri Lankan',
    '🇱🇰',
    '+971 55 739 6401',
    'Meta Ads',
    'Viewing',
    1400000,
    'AED',
    'End-use',
    'Kavindi Perera',
    'Dubai Hills',
    'Sinhala',
  ],
  [
    'Oliver Bennett',
    'British',
    '🇬🇧',
    '+971 52 541 2990',
    'Bayut',
    'Negotiation',
    3200000,
    'AED',
    'Investment',
    'Leila Haddad',
    'Dubai Marina',
    'English',
  ],
  [
    'Elena Petrova',
    'Russian',
    '🇷🇺',
    '+971 58 291 4408',
    'Property Finder',
    'Qualified',
    4500000,
    'AED',
    'Both',
    'Leila Haddad',
    'Palm Jumeirah',
    'Russian',
  ],
  [
    'Nimal Senanayake',
    'Sri Lankan',
    '🇱🇰',
    '+94 71 883 2055',
    'Roadshow',
    'New',
    220000000,
    'LKR',
    'Investment',
    'Kavindi Perera',
    'Downtown',
    'Tamil',
  ],
  [
    'Priya Desai',
    'Indian',
    '🇮🇳',
    '+91 99670 11842',
    'Meta Ads',
    'Contacted',
    38000000,
    'INR',
    'Investment',
    'Rohan Shah',
    'JVC',
    'Hindi',
  ],
  [
    'Sameer Kapoor',
    'Indian',
    '🇮🇳',
    '+971 56 405 7218',
    'Referral',
    'Viewing',
    2750000,
    'AED',
    'End-use',
    'Unassigned',
    'Dubai Hills',
    'Hindi',
  ],
  [
    'Svetlana Morozova',
    'Russian',
    '🇷🇺',
    '+971 50 682 5509',
    'Bayut',
    'New',
    2100000,
    'AED',
    'Investment',
    'Leila Haddad',
    'Business Bay',
    'Russian',
  ],
  [
    'Rohan Gupta',
    'Indian',
    '🇮🇳',
    '+91 98190 67213',
    'Roadshow',
    'Negotiation',
    54000000,
    'INR',
    'Both',
    'Rohan Shah',
    'Downtown',
    'Gujarati',
  ],
  [
    'Tharushi Silva',
    'Sri Lankan',
    '🇱🇰',
    '+94 76 334 1902',
    'Meta Ads',
    'Qualified',
    1100000,
    'AED',
    'Investment',
    'Kavindi Perera',
    'Arjan',
    'Sinhala',
  ],
  [
    'James Wilson',
    'British',
    '🇬🇧',
    '+971 54 902 3781',
    'Property Finder',
    'Won',
    5100000,
    'AED',
    'End-use',
    'Leila Haddad',
    'Arabian Ranches',
    'English',
  ],
  [
    'Meera Narayanan',
    'Indian',
    '🇮🇳',
    '+91 98409 32347',
    'Referral',
    'Contacted',
    42000000,
    'INR',
    'Investment',
    'Rohan Shah',
    'Dubai Creek',
    'Tamil',
  ],
  [
    'Roshan De Alwis',
    'Sri Lankan',
    '🇱🇰',
    '+971 50 339 8217',
    'Bayut',
    'Viewing',
    1950000,
    'AED',
    'Both',
    'Kavindi Perera',
    'Dubai Marina',
    'English',
  ],
  [
    'Ishaan Patel',
    'Indian',
    '🇮🇳',
    '+971 55 771 3490',
    'Meta Ads',
    'New',
    1250000,
    'AED',
    'Investment',
    'Unassigned',
    'JVC',
    'Gujarati',
  ],
  [
    'Alina Sokolova',
    'Russian',
    '🇷🇺',
    '+971 52 610 4432',
    'Roadshow',
    'Qualified',
    3700000,
    'AED',
    'Investment',
    'Leila Haddad',
    'Downtown',
    'Russian',
  ],
  [
    'Chamika Ratnayake',
    'Sri Lankan',
    '🇱🇰',
    '+94 77 925 4104',
    'Property Finder',
    'Lost',
    98000000,
    'LKR',
    'End-use',
    'Kavindi Perera',
    'Al Furjan',
    'Sinhala',
  ],
  [
    'Neha Bansal',
    'Indian',
    '🇮🇳',
    '+91 98711 20984',
    'Bayut',
    'Contacted',
    29000000,
    'INR',
    'Investment',
    'Unassigned',
    'Business Bay',
    'Hindi',
  ],
  [
    'George Edwards',
    'British',
    '🇬🇧',
    '+44 7700 192841',
    'Referral',
    'Negotiation',
    6300000,
    'AED',
    'Both',
    'Leila Haddad',
    'Palm Jumeirah',
    'English',
  ],
  [
    'Karan Ahuja',
    'Indian',
    '🇮🇳',
    '+971 58 449 2710',
    'Property Finder',
    'Qualified',
    1600000,
    'AED',
    'End-use',
    'Rohan Shah',
    'JVC',
    'Hindi',
  ],
  [
    'Malini Wijesinghe',
    'Sri Lankan',
    '🇱🇰',
    '+94 72 608 7734',
    'Roadshow',
    'New',
    145000000,
    'LKR',
    'Investment',
    'Unassigned',
    'Dubai South',
    'Sinhala',
  ],
  [
    'Dev Shah',
    'Indian',
    '🇮🇳',
    '+91 99250 44187',
    'Meta Ads',
    'Viewing',
    46000000,
    'INR',
    'Investment',
    'Rohan Shah',
    'Dubai Creek',
    'Gujarati',
  ],
  [
    'Fatima Al Mansoori',
    'Emirati',
    '🇦🇪',
    '+971 50 112 9087',
    'Referral',
    'Qualified',
    5200000,
    'AED',
    'End-use',
    'Unassigned',
    'Meydan',
    'Arabic',
  ],
  [
    'Sergey Ivanov',
    'Russian',
    '🇷🇺',
    '+971 55 810 6629',
    'Bayut',
    'Contacted',
    2800000,
    'AED',
    'Investment',
    'Leila Haddad',
    'Dubai Marina',
    'Russian',
  ],
]

/** Sample leads for the one-click demo logins, dated relative to now. */
export function demoLeads(now: Date = new Date()): Lead[] {
  const hour = 60 * 60 * 1000
  const day = 24 * hour
  return baseLeads.map((l, index) => {
    const member = team.find((item) => item.name === l[9])
    const followUp = new Date(
      now.getTime() + (index % 5 === 0 ? -day : index % 4 === 0 ? 2 * hour : (1 + (index % 6)) * day),
    )
    const contacted = new Date(now.getTime() - ((index % 3) + 1) * 20 * hour)
    return {
      id: index + 1,
      name: l[0],
      nationality: l[1],
      flag: l[2],
      phone: l[3],
      email: `${l[0].toLowerCase().replaceAll(' ', '.')}@example.com`,
      source: l[4],
      stage: l[5],
      budget: l[6],
      currency: l[7],
      purpose: l[8],
      agent: l[9],
      agentId: member?.id ?? null,
      area: l[10],
      language: l[11],
      nextFollowUp: formatDateTime(followUp),
      nextFollowUpISO: followUp.toISOString(),
      lastContacted: formatRelative(contacted),
      lastContactedISO: contacted.toISOString(),
      createdAtISO: new Date(now.getTime() - (index % 20) * day).toISOString(),
      residence:
        index % 3 === 0
          ? 'UAE'
          : l[1] === 'Indian'
            ? 'India'
            : l[1] === 'Sri Lankan'
              ? 'Sri Lanka'
              : 'UAE',
      bedrooms: `${1 + (index % 4)} BR`,
      financing: index % 3 === 0 ? 'Mortgage' : index % 3 === 1 ? 'Cash' : 'Unknown',
      goldenVisa: l[6] >= 2000000 && l[7] === 'AED',
      overdue: followUp.getTime() < now.getTime(),
      sourceDetail:
        l[4] === 'Meta Ads'
          ? 'Q2 Investor Campaign'
          : l[4] === 'Roadshow'
            ? 'Mumbai Investor Roadshow'
            : 'Marina listing enquiry',
    }
  })
}

export type TaskItem = {
  id: string | number
  title: string
  /** Lead name for display, or "General". */
  lead: string
  leadId?: string | number | null
  assigneeId?: string | number | null
  group: 'Overdue' | 'Today' | 'Upcoming' | 'Completed'
  due: string
  dueAt?: string
  done: boolean
}

/** Sample tasks for the demo logins, linked to demo leads by id. */
export function demoTasks(leads: Lead[], now: Date = new Date()): TaskItem[] {
  const hour = 60 * 60 * 1000
  const plan: Array<[string, number, number, boolean]> = [
    ['Send payment plan comparison', 0, -20, false],
    ['Confirm viewing at Marina Gate', 1, -4, false],
    ['Call about mortgage pre-approval', 2, 3, false],
    ['Share floor plans', 3, 5, false],
    ['Prepare offer summary', 4, 26, false],
    ['Send Downtown shortlist', 5, 72, false],
    ['Log roadshow notes', 6, -48, true],
  ]
  return plan.map(([title, leadIndex, offsetHours, done], index) => {
    const lead = leads[leadIndex]
    const dueAt = new Date(now.getTime() + offsetHours * hour).toISOString()
    return {
      id: index + 1,
      title,
      lead: lead?.name ?? 'General',
      leadId: lead?.id ?? null,
      assigneeId: lead?.agentId ?? null,
      group: taskGroup({ dueAt, done }, now),
      due: formatDateTime(dueAt),
      dueAt,
      done,
    }
  })
}

/** Which task section a task belongs in right now (Dubai time). */
export function taskGroup(
  task: { dueAt?: string | null; done: boolean },
  now: Date = new Date(),
): TaskItem['group'] {
  if (task.done) return 'Completed'
  if (!task.dueAt) return 'Upcoming'
  if (isPast(task.dueAt, now)) return 'Overdue'
  return isToday(task.dueAt, now) ? 'Today' : 'Upcoming'
}

export const sources = [
  'Bayut',
  'Property Finder',
  'Meta Ads',
  'Social Media',
  'Events',
  'Referral',
  'Roadshow',
]

/** Common Dubai communities for the "preferred areas" picker. */
export const areas = [
  'Dubai Marina',
  'Downtown',
  'Business Bay',
  'JVC',
  'JLT',
  'JBR',
  'Dubai Hills',
  'Palm Jumeirah',
  'Dubai Creek Harbour',
  'Emaar Beachfront',
  'MBR City',
  'Sobha Hartland',
  'Arabian Ranches',
  'DAMAC Hills',
  'Al Furjan',
  'Town Square',
  'Dubai South',
  'Meydan',
  'City Walk',
  'Bluewaters',
  'Al Barsha',
  'Jumeirah',
]

/** Languages for the "preferred language" picker. */
export const languages = [
  'English',
  'Arabic',
  'Hindi',
  'Urdu',
  'Malayalam',
  'Tamil',
  'Sinhala',
  'Russian',
  'Chinese',
  'French',
  'German',
  'Persian',
]
