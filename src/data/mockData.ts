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
  /** Profile picture URL, or null to show initials. */
  avatarUrl?: string | null
  /** The team they work in; a team is run by its manager. Null: not in a team yet. */
  teamId?: string | number | null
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
  /** Display name of the person the lead is assigned to (an agent, manager or admin). */
  agent: string
  agentId?: string | number | null
  teamId?: string | number | null
  nextFollowUp: string
  nextFollowUpISO?: string | null
  lastContacted: string
  lastContactedISO?: string | null
  createdAtISO?: string | null
  /** First call, WhatsApp, email, meeting or viewing logged on the lead (for response-time reports). */
  firstContactISO?: string | null
  /** WhatsApp number when different from the phone. */
  whatsapp?: string
  lostReason?: string | null
  /** Unanswered calls in a row since the client last took part (going-cold reminders). */
  missedCalls?: number
  /** When the client last took part: an answered call, a meeting, a viewing or a WhatsApp reply. */
  lastReplyISO?: string | null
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
    openLeads: 0,
    teamId: null,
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
    teamId: 'demo-team-2',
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
    teamId: 'demo-team-2',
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
    teamId: 'demo-team-2',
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
    teamId: 'demo-team-2',
  },
  // A second manager's team, and an agent nobody manages yet (the hierarchy demo).
  {
    id: 6,
    name: 'Nadia Rahman',
    email: 'nadia@svishrealty.com',
    role: 'Manager',
    initials: 'NR',
    languages: ['English', 'Arabic'],
    active: true,
    openLeads: 0,
    teamId: 'demo-team-6',
  },
  {
    id: 7,
    name: 'Omar Farouk',
    email: 'omar@svishrealty.com',
    role: 'Agent',
    initials: 'OF',
    languages: ['English', 'Arabic', 'French'],
    active: true,
    openLeads: 0,
    teamId: 'demo-team-6',
  },
  {
    id: 8,
    name: 'Priya Nair',
    email: 'priya@svishrealty.com',
    role: 'Agent',
    initials: 'PN',
    languages: ['English', 'Malayalam', 'Hindi'],
    active: true,
    openLeads: 0,
    teamId: null,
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
    'Suhail Sadikeen',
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
    'Suhail Sadikeen',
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
    'Suhail Sadikeen',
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
    'Suhail Sadikeen',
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
    'Suhail Sadikeen',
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
      teamId: member?.teamId ?? null,
      area: l[10],
      language: l[11],
      nextFollowUp: formatDateTime(followUp),
      nextFollowUpISO: followUp.toISOString(),
      lastContacted: formatRelative(contacted),
      lastContactedISO: contacted.toISOString(),
      createdAtISO: new Date(now.getTime() - (index % 20) * day).toISOString(),
      firstContactISO:
        l[5] === 'New' ? null : new Date(now.getTime() - (index % 20) * day + ((index % 7) * 25 + 5) * 60 * 1000).toISOString(),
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

/** Sample inventory for the demo logins. */
export function demoProperties(): import('@/lib/crm-types').PropertyItem[] {
  const base = {
    bathrooms: null,
    handover: '',
    paymentPlan: '',
    permitNumber: '',
    description: '',
    publishPropertyFinder: false,
    publishBayut: false,
    createdById: null,
    createdBy: 'Demo admin',
    developer: '',
    project: '',
    photos: [],
  }
  return [
    { ...base, id: 'p1', title: 'Marina Vista · Tower 2', developer: 'Emaar', project: 'Marina Vista', area: 'Dubai Marina', propertyType: 'apartment', bedrooms: 2, sizeSqft: 1148, priceAED: 2480000, market: 'off-plan', status: 'available', handover: 'Q4 2027', paymentPlan: '80/20' },
    { ...base, id: 'p2', title: 'Burj Royale 1BR', developer: 'Emaar', project: 'Burj Royale', area: 'Downtown', propertyType: 'apartment', bedrooms: 1, sizeSqft: 760, priceAED: 1850000, market: 'ready', status: 'available' },
    { ...base, id: 'p3', title: 'Sobha Hartland Villa', developer: 'Sobha', project: 'Hartland Greens', area: 'Sobha Hartland', propertyType: 'villa', bedrooms: 4, sizeSqft: 4200, priceAED: 7900000, market: 'ready', status: 'available' },
    { ...base, id: 'p4', title: 'Creek Beach · Savanna', developer: 'Emaar', project: 'Creek Beach', area: 'Dubai Creek Harbour', propertyType: 'apartment', bedrooms: 3, sizeSqft: 1690, priceAED: 4100000, market: 'off-plan', status: 'available', handover: 'Q2 2028', paymentPlan: '60/40' },
    { ...base, id: 'p5', title: 'JVC Studio', developer: 'Binghatti', project: 'Binghatti Corner', area: 'JVC', propertyType: 'apartment', bedrooms: 0, sizeSqft: 420, priceAED: 690000, market: 'off-plan', status: 'available', handover: 'Q1 2027' },
    { ...base, id: 'p6', title: 'Business Bay 2BR', developer: 'DAMAC', project: 'Paramount Tower', area: 'Business Bay', propertyType: 'apartment', bedrooms: 2, sizeSqft: 1210, priceAED: 2900000, market: 'resale', status: 'available' },
    { ...base, id: 'p7', title: 'Palm Jumeirah Penthouse', developer: 'Nakheel', project: 'Palm Tower', area: 'Palm Jumeirah', propertyType: 'penthouse', bedrooms: 4, sizeSqft: 5100, priceAED: 22000000, market: 'ready', status: 'reserved' },
    { ...base, id: 'p8', title: 'Dubai Hills Townhouse', developer: 'Emaar', project: 'Maple', area: 'Dubai Hills', propertyType: 'townhouse', bedrooms: 3, sizeSqft: 2400, priceAED: 3600000, market: 'resale', status: 'available' },
  ]
}

/** Sample viewings for the demo logins. */
export function demoViewings(
  leads: Lead[],
  properties: import('@/lib/crm-types').PropertyItem[],
  now: Date = new Date(),
): import('@/lib/crm-types').ViewingItem[] {
  const hour = 60 * 60 * 1000
  const plan: Array<[number, number, number, import('@/lib/crm-types').ViewingStatus]> = [
    [0, 0, 3, 'scheduled'],
    [3, 1, 26, 'scheduled'],
    [5, 5, -30, 'completed'],
  ]
  return plan.map(([leadIndex, propertyIndex, offset, status], index) => {
    const lead = leads[leadIndex]
    const property = properties[propertyIndex]
    return {
      id: `v${index + 1}`,
      leadId: String(lead?.id ?? ''),
      leadName: lead?.name ?? '',
      propertyId: property?.id ?? null,
      propertyTitle: property?.title ?? '',
      location: property ? `${property.title}, ${property.area}` : '',
      scheduledAt: new Date(now.getTime() + offset * hour).toISOString(),
      agentId: String(lead?.agentId ?? ''),
      agentName: lead?.agent ?? '',
      status,
      outcome: status === 'completed' ? 'Liked the layout; wants a higher floor.' : '',
    }
  })
}

/** Sample deals for the demo logins: one in progress, one completed with commission received. */
export function demoDeals(
  leads: Lead[],
  properties: import('@/lib/crm-types').PropertyItem[],
  now: Date = new Date(),
): import('@/lib/crm-types').DealItem[] {
  const day = 24 * 60 * 60 * 1000
  const plan: Array<[number, number, import('@/lib/crm-types').DealType, import('@/lib/crm-types').DealStage, number, number]> = [
    // Leads already in Negotiation, and the one Won lead, so stages and deals agree.
    [4, 0, 'off-plan', 'contract', 5, -12],
    [12, 5, 'secondary', 'completed', 2, -40],
    [10, 7, 'secondary', 'reserved', 2, -3],
  ]
  return plan.flatMap(([leadIndex, propertyIndex, dealType, stage, pct, created], index) => {
    const lead = leads[leadIndex]
    const property = properties[propertyIndex]
    if (!lead || !property) return []
    const commission = Math.round(property.priceAED * pct) / 100
    const createdAt = new Date(now.getTime() + created * day)
    return [
      {
        id: `d${index + 1}`,
        leadId: String(lead.id),
        leadName: lead.name,
        propertyId: property.id,
        propertyTitle: property.title,
        title: property.title,
        dealType,
        stage,
        priceAED: property.priceAED,
        commissionPct: pct,
        commissionAED: commission,
        agentSharePct: 50,
        commissionReceivedAED: stage === 'completed' ? commission : 0,
        paymentMethod: index === 0 ? 'bank-transfer' : 'mortgage',
        cashAmountAED: null,
        amlReportRef: '',
        agentId: String(lead.agentId ?? ''),
        agentName: lead.agent,
        teamId: '',
        expectedCloseAt: stage === 'completed' ? null : new Date(now.getTime() + 30 * day).toISOString(),
        closedAt: stage === 'completed' ? new Date(now.getTime() - 5 * day).toISOString() : null,
        cancelReason: '',
        notes: '',
        createdAt: createdAt.toISOString(),
        payments:
          index === 0
            ? [
                { id: 'dp1', label: 'Booking deposit 10%', amountAED: property.priceAED / 10, dueAt: createdAt.toISOString(), status: 'received' as const, receivedAt: createdAt.toISOString(), reference: 'RCPT-1042' },
                { id: 'dp2', label: 'Instalment 10%', amountAED: property.priceAED / 10, dueAt: new Date(now.getTime() + 20 * day).toISOString(), status: 'pending' as const, receivedAt: null, reference: '' },
              ]
            : [],
        // The completed deal: half the agent's share paid so far, the rest still owed.
        payouts:
          stage === 'completed'
            ? [{ id: `dpo${index + 1}`, amountAED: Math.round(commission / 4), paidAt: new Date(now.getTime() - 3 * day).toISOString(), reference: 'TRF-2207', recordedBy: 'Vishwa' }]
            : [],
        kycComplete: stage === 'completed',
      },
    ]
  })
}

/**
 * Demo stage history: each sample lead walked from New to its current stage,
 * with waits that vary from lead to lead, so the stage-time report has data.
 */
export function demoStageHistory(leads: Lead[], now: Date = new Date()): import('@/lib/stage-time').StageChange[] {
  const order: Stage[] = ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation', 'Won']
  const day = 24 * 60 * 60 * 1000
  return leads.flatMap((lead, index) => {
    const created = lead.createdAtISO ? new Date(lead.createdAtISO).getTime() : now.getTime() - 30 * day
    const target = lead.stage === 'Lost' ? order[1 + (index % 3)] : lead.stage
    const steps = order.slice(0, order.indexOf(target) + 1)
    const span = Math.max(day, now.getTime() - created)
    const changes: import('@/lib/stage-time').StageChange[] = []
    // Spread the moves over the lead's life; later stages take longer.
    const weights = steps.slice(1).map((_, i) => 1 + ((index + i) % 3))
    const total = weights.reduce((a, b) => a + b, 0) + 1
    let at = created
    steps.slice(1).forEach((stage, i) => {
      at += (span * 0.8 * weights[i]) / total
      changes.push({ leadId: lead.id, from: steps[i], to: stage, at: new Date(at).toISOString() })
    })
    if (lead.stage === 'Lost') {
      at += (span * 0.15) / total
      changes.push({ leadId: lead.id, from: target, to: 'Lost', at: new Date(at).toISOString() })
    }
    return changes
  })
}

/** Demo targets for this month: a spread so the leaderboard has someone ahead. */
export function demoTargets(members: TeamMember[], month: string): import('@/lib/targets').TargetItem[] {
  return members
    .filter((member) => member.active && member.role !== 'Admin')
    .map((member, index) => ({
      userId: String(member.id),
      month,
      deals: member.role === 'Manager' ? 3 : 2,
      viewings: member.role === 'Manager' ? 6 : 8 + (index % 3) * 2,
      commission: member.role === 'Manager' ? 250_000 : 120_000 + (index % 3) * 40_000,
    }))
}
