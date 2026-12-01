import { useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import { Lead, Role, Stage, stageColors, team } from '../data/mockData'
import { askSvish, type AskSvishMessage } from '../lib/ask-svish-client'

export type FeatureKey =
  | 'chat'
  | 'calendar'
  | 'meetings'
  | 'attendance'
  | 'notifications'
  | 'announcements'
  | 'league'
  | 'reports'
  | 'targets'
  | 'commissions'
  | 'payments'
  | 'score'
  | 'saved'
  | 'documents'
  | 'work'
  | 'portfolio'
  | 'content'
  | 'support'
  | 'assistant'

const featureTitles: Record<FeatureKey, string> = {
  chat: 'Team chat',
  calendar: 'Calendar',
  meetings: 'Meetings',
  attendance: 'Attendance',
  notifications: 'Notifications',
  announcements: 'Company announcements',
  league: 'Sales league',
  reports: 'Reports',
  targets: 'Targets',
  commissions: 'Commissions',
  payments: 'Booking payments',
  score: 'My score',
  saved: 'Search & saved views',
  documents: 'Documents',
  work: "Today's work",
  portfolio: 'Developer Portfolio',
  content: 'Content dashboard',
  support: 'Support',
  assistant: 'Ask Svish',
}

export function MobileMore({
  role,
  userName,
  checkedIn,
  openFeature,
  openProfile,
  openTeam,
  openSettings,
  onCheckIn,
  onLogout,
}: {
  role: Role
  userName: string
  checkedIn: boolean
  openFeature: (feature: FeatureKey) => void
  openProfile: () => void
  openTeam: () => void
  openSettings: () => void
  onCheckIn: () => void
  onLogout: () => void
}) {
  const groups: Array<{
    title: string
    items: Array<[FeatureKey, string, string]>
  }> = [
    {
      title: 'WORKSPACE',
      items: [
        ['chat', 'Team chat', 'message'],
        ['work', "Today's work", 'check'],
        ['calendar', 'Calendar', 'calendar'],
        ['meetings', 'Meetings', 'users'],
        ['attendance', 'Attendance', 'calendar'],
        ['notifications', 'Notifications', 'bell'],
        ['announcements', 'Company announcements', 'message'],
      ],
    },
    {
      title: 'PERFORMANCE',
      items: [
        ['league', 'Sales league', 'users'],
        ['reports', 'Reports', 'pipeline'],
        ['targets', 'Targets', 'briefcase'],
        ['commissions', 'Commissions', 'document'],
        ['payments', 'Booking payments', 'check'],
        ['score', 'My score', 'arrow'],
      ],
    },
    {
      title: 'LEADS',
      items: [
        ['saved', 'Search & saved views', 'search'],
        ['documents', 'Documents', 'document'],
      ],
    },
    {
      title: 'FULL CRM',
      items: [
        ['portfolio', 'Developer Portfolio', 'briefcase'],
        ['content', 'Content dashboard', 'camera'],
      ],
    },
    {
      title: 'HELP',
      items: [
        ['assistant', 'Ask Svish', 'message'],
        ['support', 'Support', 'edit'],
      ],
    },
  ]

  return (
    <div className="m-page m-more-page">
      <button className="m-more-profile" onClick={openProfile}>
        <span className="m-profile-mark">
          {userName
            .split(' ')
            .map((part) => part[0])
            .slice(0, 2)
            .join('')}
        </span>
        <span>
          <strong>{userName}</strong>
          <small>{role}</small>
        </span>
        <Icon name="chevron" />
      </button>
      <button className="m-settings-shortcut" onClick={openSettings} aria-label="Settings">
        <Icon name="settings" />
      </button>
      {role !== 'Agent' && (
        <button className="m-more-team-link" onClick={openTeam}>
          <Icon name="briefcase" /> Manage team <Icon name="chevron" />
        </button>
      )}
      {groups.map((group) => (
        <section className="m-more-group" key={group.title}>
          <h2>{group.title}</h2>
          <div className="m-card">
            {group.items.map(([key, label, icon]) => (
              <button onClick={() => openFeature(key)} key={key}>
                <span>
                  <Icon name={icon} />
                </span>
                <strong>{label}</strong>
                {key === 'chat' && <em>3</em>}
                <Icon name="chevron" />
              </button>
            ))}
          </div>
        </section>
      ))}
      <button className={`m-checkin ${checkedIn ? 'checked' : ''}`} onClick={onCheckIn}>
        <Icon name={checkedIn ? 'check' : 'calendar'} />
        {checkedIn ? 'Checked in · Tap to check out' : 'Check in for the day'}
      </button>
      <button className="m-more-logout" onClick={onLogout}>
        <Icon name="logout" /> Sign out
      </button>
    </div>
  )
}

export function FeaturePage({
  feature,
  role,
  leads,
  onBack,
  notify,
}: {
  feature: FeatureKey
  role: Role
  leads: Lead[]
  onBack: () => void
  notify: (message: string) => void
}) {
  return (
    <div className="m-feature">
      <header className="m-feature-header">
        <button onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>{featureTitles[feature]}</h1>
        <span />
      </header>
      <main>
        {feature === 'notifications' && <Notifications notify={notify} />}
        {feature === 'announcements' && <Announcements role={role} notify={notify} />}
        {feature === 'chat' && <Chat notify={notify} />}
        {feature === 'calendar' && <Calendar leads={leads} />}
        {feature === 'meetings' && <Meetings notify={notify} />}
        {feature === 'attendance' && <Attendance notify={notify} />}
        {feature === 'league' && <League />}
        {feature === 'reports' && <Reports leads={leads} />}
        {feature === 'targets' && <Targets leads={leads} notify={notify} />}
        {feature === 'commissions' && <Commissions />}
        {feature === 'payments' && <Payments leads={leads} notify={notify} />}
        {feature === 'score' && <Score />}
        {feature === 'saved' && <SavedViews notify={notify} />}
        {feature === 'documents' && <Documents notify={notify} />}
        {feature === 'work' && <TodaysWork notify={notify} />}
        {feature === 'portfolio' && <Portfolio notify={notify} />}
        {feature === 'content' && <ContentDashboard notify={notify} />}
        {feature === 'support' && <Support notify={notify} />}
        {feature === 'assistant' && <Assistant />}
      </main>
    </div>
  )
}

function Notifications({ notify }: { notify: (message: string) => void }) {
  const [items, setItems] = useState([
    {
      id: 1,
      title: 'Follow-up due',
      copy: 'Call Aarav Malhotra before 2:30 PM',
      time: '12 min ago',
      read: false,
    },
    {
      id: 2,
      title: 'Viewing confirmed',
      copy: 'Marina Gate viewing confirmed for 4:00 PM',
      time: '1 hr ago',
      read: false,
    },
    {
      id: 3,
      title: 'Lead assigned',
      copy: 'Ishaan Patel was assigned to you',
      time: 'Yesterday',
      read: true,
    },
  ])
  const markAll = () => {
    setItems(items.map((item) => ({ ...item, read: true })))
    notify('All notifications marked as read')
  }
  return (
    <>
      <button className="m-feature-action" onClick={markAll}>
        Mark all as read
      </button>
      <section className="m-feature-list">
        {items.map((item) => (
          <button
            className={item.read ? '' : 'unread'}
            onClick={() =>
              setItems(
                items.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry)),
              )
            }
            key={item.id}
          >
            <span className="m-feature-icon">
              <Icon name="bell" />
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>{item.copy}</small>
              <time>{item.time}</time>
            </span>
            {!item.read && <i />}
          </button>
        ))}
      </section>
    </>
  )
}

function Announcements({ role, notify }: { role: Role; notify: (message: string) => void }) {
  const [items, setItems] = useState([
    {
      title: 'Quarterly town hall',
      scope: 'Company',
      copy: 'Friday at 4:00 PM in the main office.',
    },
    { title: 'Team viewing cover', scope: 'Team', copy: 'Please update availability before noon.' },
  ])
  const [title, setTitle] = useState('')
  const [copy, setCopy] = useState('')
  const [scope, setScope] = useState('Company')
  return (
    <>
      {role !== 'Agent' && (
        <form
          className="m-support-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (!title.trim() || !copy.trim()) return
            setItems([{ title, scope, copy }, ...items])
            setTitle('')
            setCopy('')
            notify(`${scope} announcement sent`)
          }}
        >
          <label>
            Audience
            <select value={scope} onChange={(event) => setScope(event.target.value)}>
              <option>Company</option>
              <option>My team</option>
            </select>
          </label>
          <label>
            Title
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Announcement
            <textarea value={copy} onChange={(event) => setCopy(event.target.value)} />
          </label>
          <button className="m-primary">Send announcement</button>
        </form>
      )}
      <section className="m-feature-list">
        {items.map((item, index) => (
          <article className="m-announcement" key={`${item.title}-${index}`}>
            <span className="m-feature-icon">
              <Icon name="bell" />
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>{item.copy}</small>
              <time>{item.scope}</time>
            </span>
          </article>
        ))}
      </section>
    </>
  )
}

function Chat({ notify }: { notify: (message: string) => void }) {
  const [messages, setMessages] = useState([
    { by: 'Arjun', text: 'Can someone cover the Downtown viewing at 4?', mine: false },
    { by: 'You', text: 'I can take it after my Marina appointment.', mine: true },
  ])
  const [text, setText] = useState('')
  return (
    <section className="m-chat">
      <div>
        {messages.map((message, index) => (
          <article className={message.mine ? 'mine' : ''} key={index}>
            <small>{message.by}</small>
            <p>{message.text}</p>
          </article>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!text.trim()) return
          setMessages([...messages, { by: 'You', text, mine: true }])
          setText('')
          notify('Message sent')
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Message the team…"
        />
        <button>
          <Icon name="arrow" />
        </button>
      </form>
    </section>
  )
}

function Calendar({ leads }: { leads: Lead[] }) {
  const [selected, setSelected] = useState(20)
  const [view, setView] = useState<'Month' | 'Agenda'>('Month')
  const [month, setMonth] = useState(4)
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July']
  const days = Array.from({ length: 35 }, (_, index) => index - 2)
  return (
    <>
      <div className="m-calendar-switch">
        <button className={view === 'Month' ? 'active' : ''} onClick={() => setView('Month')}>
          Month
        </button>
        <button className={view === 'Agenda' ? 'active' : ''} onClick={() => setView('Agenda')}>
          Agenda
        </button>
      </div>
      {view === 'Month' && (
        <section className="m-calendar-card m-card">
          <header>
            <button onClick={() => setMonth(Math.max(0, month - 1))}>‹</button>
            <strong>{monthNames[month]} 2026</strong>
            <button onClick={() => setMonth(Math.min(monthNames.length - 1, month + 1))}>›</button>
          </header>
          <div className="m-calendar-grid">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (
              <b key={`${day}-${index}`}>{day}</b>
            ))}
            {days.map((day, index) => (
              <button
                className={selected === day ? 'active' : day < 1 || day > 31 ? 'muted' : ''}
                onClick={() => day > 0 && day < 32 && setSelected(day)}
                key={index}
              >
                {day < 1 ? 30 + day : day > 31 ? day - 31 : day}
                {[4, 8, 20, 24].includes(day) && <i />}
              </button>
            ))}
          </div>
        </section>
      )}
      <h3 className="m-feature-label">
        {view === 'Month' ? `${monthNames[month].toUpperCase()} ${selected}` : 'UPCOMING'} ·{' '}
        {leads.filter((lead) => lead.nextFollowUp.includes(String(selected))).length || 2}{' '}
        ACTIVITIES
      </h3>
      <section className="m-feature-list">
        {leads.slice(0, 2).map((lead) => (
          <button onClick={() => (window.location.href = `tel:${lead.phone}`)} key={lead.id}>
            <span className="m-feature-icon">
              <Icon name="phone" />
            </span>
            <span>
              <strong>Follow up with {lead.name}</strong>
              <small>{lead.nextFollowUp}</small>
            </span>
            <Icon name="chevron" />
          </button>
        ))}
      </section>
    </>
  )
}

function Meetings({ notify }: { notify: (message: string) => void }) {
  const [meetings, setMeetings] = useState([
    {
      title: 'Marina Gate viewing',
      client: 'Anushka Fernando',
      time: 'Today, 4:00 PM',
      done: false,
    },
    {
      title: 'Investor consultation',
      client: 'Vikram Iyer',
      time: 'Tomorrow, 10:30 AM',
      done: false,
    },
  ])
  return (
    <>
      <button
        className="m-primary m-feature-primary"
        onClick={() => {
          setMeetings([
            ...meetings,
            {
              title: 'New client meeting',
              client: 'Unassigned client',
              time: 'Tomorrow, 2:00 PM',
              done: false,
            },
          ])
          notify('Meeting scheduled')
        }}
      >
        <Icon name="plus" /> Schedule meeting
      </button>
      <section className="m-feature-list">
        {meetings.map((meeting, index) => (
          <button
            className={meeting.done ? 'is-done' : ''}
            onClick={() => {
              setMeetings(
                meetings.map((item, itemIndex) =>
                  itemIndex === index ? { ...item, done: !item.done } : item,
                ),
              )
              notify(meeting.done ? 'Meeting reopened' : 'Meeting completed')
            }}
            key={`${meeting.title}-${index}`}
          >
            <span className="m-feature-icon">
              <Icon name="users" />
            </span>
            <span>
              <strong>{meeting.title}</strong>
              <small>{meeting.client}</small>
              <time>{meeting.time}</time>
            </span>
            <Icon name={meeting.done ? 'check' : 'chevron'} />
          </button>
        ))}
      </section>
    </>
  )
}

function Attendance({ notify }: { notify: (message: string) => void }) {
  const [checkedIn, setCheckedIn] = useState(false)
  const [stamp, setStamp] = useState('')
  const toggle = () => {
    setCheckedIn(!checkedIn)
    setStamp(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    notify(checkedIn ? 'Checked out successfully' : 'Checked in successfully')
  }
  return (
    <section className="m-attendance m-card">
      <div className={checkedIn ? 'active' : ''}>
        <Icon name={checkedIn ? 'check' : 'calendar'} size={30} />
      </div>
      <h2>{checkedIn ? 'You’re checked in' : 'Ready to start your day?'}</h2>
      <p>
        {checkedIn
          ? `Checked in at ${stamp} · Dubai`
          : 'Your attendance is recorded for the team manager.'}
      </p>
      <button className="m-primary" onClick={toggle}>
        {checkedIn ? 'Check out' : 'Check in now'}
      </button>
      <small>Location permission is only used at check-in.</small>
    </section>
  )
}

function League() {
  const ranking = [
    ['Rohan Shah', 'AED 12.8M', 1],
    ['Kavindi Perera', 'AED 9.4M', 2],
    ['Leila Haddad', 'AED 8.7M', 3],
    ['Suhail Sadikeen', 'AED 6.2M', 4],
  ]
  return (
    <section className="m-ranking">
      <div className="m-rank-hero">
        <span>YOUR RANK</span>
        <strong>#2</strong>
        <small>Top 20% this month</small>
      </div>
      <div className="m-card">
        {ranking.map(([name, value, rank]) => (
          <article key={name}>
            <b>{rank}</b>
            <span className="m-profile-mark">
              {String(name)
                .split(' ')
                .map((word) => word[0])
                .join('')}
            </span>
            <span>
              <strong>{name}</strong>
              <small>{rank === 2 ? 'You' : 'Sales agent'}</small>
            </span>
            <em>{value}</em>
          </article>
        ))}
      </div>
    </section>
  )
}

function Reports({ leads }: { leads: Lead[] }) {
  const [period, setPeriod] = useState('This month')
  const won = leads.filter((lead) => lead.stage === 'Won').length
  return (
    <>
      <div className="m-report-period">
        {['This week', 'This month', 'Quarter'].map((item) => (
          <button
            className={period === item ? 'active' : ''}
            onClick={() => setPeriod(item)}
            key={item}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="m-report-stats">
        <article className="m-card">
          <span>New leads</span>
          <strong>{leads.filter((lead) => lead.stage === 'New').length}</strong>
          <small>+12% vs prior period</small>
        </article>
        <article className="m-card">
          <span>Won deals</span>
          <strong>{won}</strong>
          <small>AED 5.1M value</small>
        </article>
        <article className="m-card">
          <span>Conversion</span>
          <strong>{Math.round((won / leads.length) * 100)}%</strong>
          <small>Lead to won</small>
        </article>
        <article className="m-card">
          <span>Activities</span>
          <strong>84</strong>
          <small>Calls, notes & meetings</small>
        </article>
      </div>
      <section className="m-card m-report-chart">
        <h2>Lead activity</h2>
        <div>
          {[42, 72, 55, 90, 64, 82, 50].map((height, index) => (
            <i style={{ height: `${height}%` }} key={index} />
          ))}
        </div>
        <footer>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (
            <span key={`${day}-${index}`}>{day}</span>
          ))}
        </footer>
      </section>
    </>
  )
}

function Targets({ leads, notify }: { leads: Lead[]; notify: (message: string) => void }) {
  const [target, setTarget] = useState(6)
  const achieved = leads.filter((lead) => lead.stage === 'Won').length
  return (
    <section className="m-targets">
      <article className="m-card">
        <span>MONTHLY LEADS-CLOSED TARGET</span>
        <strong>{target} closed leads</strong>
        <div>
          <i style={{ width: `${Math.min((achieved / target) * 100, 100)}%` }} />
        </div>
        <p>
          {achieved} won leads achieved <b>{Math.round((achieved / target) * 100)}%</b>
        </p>
      </article>
      <label>
        Update personal target
        <input
          type="number"
          inputMode="numeric"
          value={target}
          onChange={(event) => setTarget(Number(event.target.value))}
        />
      </label>
      <button className="m-primary" onClick={() => notify('Target updated')}>
        Save target
      </button>
    </section>
  )
}

function Commissions() {
  const [selected, setSelected] = useState('')
  return (
    <>
      <div className="m-commission-total">
        <span>ESTIMATED COMMISSION</span>
        <strong>AED 186,000</strong>
        <small>AED 74,000 paid · AED 112,000 pending</small>
      </div>
      <section className="m-feature-list">
        {[
          ['Marina Vista · 2BR', 'AED 74,000', 'Paid'],
          ['Creek Harbour · 1BR', 'AED 48,000', 'Pending'],
          ['Business Bay · Studio', 'AED 64,000', 'Pending'],
        ].map(([deal, value, status]) => (
          <button onClick={() => setSelected(deal)} key={deal}>
            <span className="m-feature-icon">
              <Icon name="document" />
            </span>
            <span>
              <strong>{deal}</strong>
              <small>{value}</small>
            </span>
            <em className={status === 'Paid' ? 'success' : ''}>{status}</em>
          </button>
        ))}
      </section>
      {selected && (
        <div className="m-commission-detail m-card">
          <span>Selected deal</span>
          <strong>{selected}</strong>
          <small>Commission statement is ready for review.</small>
          <button className="m-secondary" onClick={() => setSelected('')}>
            Close
          </button>
        </div>
      )}
    </>
  )
}

function Payments({ leads, notify }: { leads: Lead[]; notify: (message: string) => void }) {
  const [paid, setPaid] = useState<number[]>([1])
  const [selectedLead, setSelectedLead] = useState(leads[0]?.name ?? '')
  const rows = [
    ['Aarav Malhotra', 'Marina Gate · Reservation deposit', 'AED 50,000'],
    ['Dilani Jayawardena', 'Creek Beach · Booking payment', 'AED 25,000'],
    ['Oliver Bennett', 'Peninsula Four · First instalment', 'AED 310,000'],
  ]
  return (
    <>
      <label className="m-payment-link">
        Link a new booking payment to a lead or deal
        <select value={selectedLead} onChange={(event) => setSelectedLead(event.target.value)}>
          {leads.map((lead) => (
            <option key={lead.id}>{lead.name}</option>
          ))}
        </select>
        <button className="m-primary" onClick={() => notify(`Payment linked to ${selectedLead}`)}>
          Add linked payment
        </button>
      </label>
      <section className="m-feature-list">
        {rows.map(([name, type, value], index) => (
          <button
            onClick={() => {
              setPaid(
                paid.includes(index) ? paid.filter((item) => item !== index) : [...paid, index],
              )
              notify(paid.includes(index) ? 'Payment marked pending' : 'Payment marked received')
            }}
            key={name}
          >
            <span className="m-feature-icon">
              <Icon name="check" />
            </span>
            <span>
              <strong>{name}</strong>
              <small>
                {type} · {value}
              </small>
            </span>
            <em className={paid.includes(index) ? 'success' : ''}>
              {paid.includes(index) ? 'Received' : 'Pending'}
            </em>
          </button>
        ))}
      </section>
    </>
  )
}

function Score() {
  return (
    <section className="m-score">
      <div className="m-score-ring">
        <strong>82</strong>
        <span>Excellent</span>
      </div>
      <div className="m-card">
        {[
          ['Follow-up speed', 92],
          ['Data quality', 86],
          ['Activity consistency', 78],
          ['Conversion', 71],
        ].map(([label, value]) => (
          <article key={label}>
            <span>{label}</span>
            <div>
              <i style={{ width: `${value}%` }} />
            </div>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
    </section>
  )
}

function SavedViews({ notify }: { notify: (message: string) => void }) {
  const [views, setViews] = useState([
    'High-value investors',
    'Overdue UAE residents',
    'Marina buyers',
  ])
  const [name, setName] = useState('')
  return (
    <>
      <form
        className="m-save-view"
        onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          setViews([...views, name])
          setName('')
          notify('Saved view created')
        }}
      >
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name a new saved view"
        />
        <button>
          <Icon name="plus" />
        </button>
      </form>
      <section className="m-feature-list">
        {views.map((view) => (
          <button onClick={() => notify(`Opened ${view}`)} key={view}>
            <span className="m-feature-icon">
              <Icon name="search" />
            </span>
            <span>
              <strong>{view}</strong>
              <small>Saved lead search</small>
            </span>
            <span
              className="m-row-delete"
              onClick={(event) => {
                event.stopPropagation()
                setViews(views.filter((item) => item !== view))
              }}
            >
              <Icon name="x" />
            </span>
          </button>
        ))}
      </section>
    </>
  )
}

function Documents({ notify }: { notify: (message: string) => void }) {
  const [documents, setDocuments] = useState([
    ['Passport · Aarav Malhotra', 'PDF · 2.1 MB'],
    ['Proof of funds · Oliver Bennett', 'PDF · 1.4 MB'],
  ])
  return (
    <>
      <label className="m-primary m-feature-primary">
        <Icon name="upload" /> Upload document
        <input
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            setDocuments([
              [file.name, `${file.type || 'File'} · ${(file.size / 1024).toFixed(0)} KB`],
              ...documents,
            ])
            notify('Document added privately')
          }}
        />
      </label>
      <p className="m-sensitive-feature">
        <Icon name="lock" /> Sensitive documents are stored privately.
      </p>
      <section className="m-feature-list">
        {documents.map(([name, info]) => (
          <button onClick={() => notify(`Previewing ${name}`)} key={name}>
            <span className="m-feature-icon">
              <Icon name="document" />
            </span>
            <span>
              <strong>{name}</strong>
              <small>{info}</small>
            </span>
            <Icon name="eye" />
          </button>
        ))}
      </section>
    </>
  )
}

function TodaysWork({ notify }: { notify: (message: string) => void }) {
  const [done, setDone] = useState<number[]>([])
  const work = [
    ['Call Dilani Jayawardena', 'Follow-up · 11:00 AM'],
    ['Marina Gate viewing', 'Meeting · 4:00 PM'],
    ['Send payment plan comparison', 'Task · Before 6:00 PM'],
  ]
  return (
    <>
      <div className="m-work-summary">
        <article>
          <strong>{work.length - done.length}</strong>
          <span>Remaining</span>
        </article>
        <article>
          <strong>{done.length}</strong>
          <span>Completed</span>
        </article>
        <article>
          <strong>1</strong>
          <span>Overdue</span>
        </article>
      </div>
      <section className="m-feature-list">
        {work.map(([title, detail], index) => (
          <button
            className={done.includes(index) ? 'is-done' : ''}
            onClick={() => {
              setDone(
                done.includes(index) ? done.filter((item) => item !== index) : [...done, index],
              )
              notify(done.includes(index) ? 'Item reopened' : 'Work item completed')
            }}
            key={title}
          >
            <span className="m-feature-icon">
              <Icon name={done.includes(index) ? 'check' : 'calendar'} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </button>
        ))}
      </section>
    </>
  )
}

function Portfolio({ notify }: { notify: (message: string) => void }) {
  const [open, setOpen] = useState('Emaar')
  const developers = [
    ['Emaar', 'Marina Vista · Tower 2', 'Project details · payment plan · brochures'],
    ['Sobha', 'Sobha One', 'Project details · floor plans · availability'],
    ['DAMAC', 'Canal Heights', 'Project details · payment plan · brochures'],
  ]
  return (
    <section className="m-portfolio">
      {developers.map(([developer, project, detail]) => (
        <article className="m-card" key={developer}>
          <div className="m-property-thumb">SR</div>
          <div>
            <strong>{developer}</strong>
            <small>{open === developer ? project : 'Developer folder'}</small>
            <span>{open === developer ? detail : 'Tap to view projects'}</span>
          </div>
          <button
            onClick={() => {
              setOpen(developer)
              notify(`${developer} project folder opened`)
            }}
          >
            {open === developer ? 'Open' : 'View'}
          </button>
          {open === developer && (
            <label className="m-developer-upload">
              <Icon name="upload" /> Upload project details
              <input
                type="file"
                hidden
                onChange={() => notify(`Project file added to ${developer}`)}
              />
            </label>
          )}
        </article>
      ))}
    </section>
  )
}

function ContentDashboard({ notify }: { notify: (message: string) => void }) {
  const [posts, setPosts] = useState([
    { title: 'Dubai Marina market update', status: 'Published' },
    { title: 'Golden Visa investor guide', status: 'Draft' },
  ])
  return (
    <>
      <button
        className="m-primary m-feature-primary"
        onClick={() => {
          setPosts([...posts, { title: 'New property spotlight', status: 'Draft' }])
          notify('Content draft created')
        }}
      >
        <Icon name="plus" /> Create content
      </button>
      <section className="m-feature-list">
        {posts.map((post, index) => (
          <button
            onClick={() => {
              setPosts(
                posts.map((item, itemIndex) =>
                  itemIndex === index
                    ? { ...item, status: item.status === 'Draft' ? 'Published' : 'Draft' }
                    : item,
                ),
              )
              notify(post.status === 'Draft' ? 'Content published' : 'Moved back to draft')
            }}
            key={`${post.title}-${index}`}
          >
            <span className="m-feature-icon">
              <Icon name="camera" />
            </span>
            <span>
              <strong>{post.title}</strong>
              <small>Instagram · LinkedIn</small>
            </span>
            <em className={post.status === 'Published' ? 'success' : ''}>{post.status}</em>
          </button>
        ))}
      </section>
    </>
  )
}

function Support({ notify }: { notify: (message: string) => void }) {
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  if (sent)
    return (
      <div className="m-success-state">
        <Icon name="check" size={34} />
        <h2>Request received</h2>
        <p>Support will respond in Team chat shortly.</p>
        <button className="m-secondary" onClick={() => setSent(false)}>
          Send another request
        </button>
      </div>
    )
  return (
    <form
      className="m-support-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!message.trim()) return
        setSent(true)
        notify('Support request submitted')
      }}
    >
      <label>
        Topic
        <select>
          <option>Technical issue</option>
          <option>CRM question</option>
          <option>Data correction</option>
          <option>Feature request</option>
        </select>
      </label>
      <label>
        How can we help?
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Describe what you need…"
        />
      </label>
      <button className="m-primary">Submit request</button>
    </form>
  )
}

function Assistant() {
  const [messages, setMessages] = useState<AskSvishMessage[]>([
    {
      role: 'assistant',
      content:
        'Ask me about any lead, activity, follow-up, task, assignment, private note, or pipeline priority you are permitted to view.',
    },
  ])
  const [text, setText] = useState('')
  const [pending, setPending] = useState(false)
  const [conversationId, setConversationId] = useState('')
  return (
    <section className="m-assistant">
      <div>
        {messages.map((message, index) => (
          <p className={message.role === 'user' ? 'mine' : ''} key={index}>
            {message.content}
          </p>
        ))}
        {pending && <p>Reviewing your CRM records…</p>}
      </div>
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          const question = text.trim()
          if (!question || pending) return
          const nextMessages: AskSvishMessage[] = [
            ...messages,
            { role: 'user', content: question },
          ]
          setMessages(nextMessages)
          setText('')
          setPending(true)
          try {
            const result = await askSvish(question, messages, conversationId)
            setConversationId(result.conversationId)
            setMessages([...nextMessages, { role: 'assistant', content: result.answer }])
          } catch (error) {
            setMessages([
              ...nextMessages,
              {
                role: 'assistant',
                content:
                  error instanceof Error ? error.message : 'Ask Svish is unavailable right now.',
              },
            ])
          } finally {
            setPending(false)
          }
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Ask about your day…"
        />
        <button disabled={pending} aria-label="Ask Svish">
          <Icon name="arrow" />
        </button>
      </form>
    </section>
  )
}

export function LeadCalendar({
  leads,
  openLead,
}: {
  leads: Lead[]
  openLead: (lead: Lead) => void
}) {
  const [selected, setSelected] = useState(20)
  const selectedLeads = useMemo(
    () => leads.filter((lead, index) => index % 7 === selected % 7).slice(0, 4),
    [leads, selected],
  )
  return (
    <div className="m-inline-calendar">
      <Calendar leads={leads} />
      <section className="m-feature-list">
        {selectedLeads.map((lead) => (
          <button onClick={() => openLead(lead)} key={lead.id}>
            <span className="m-feature-flag">{lead.flag}</span>
            <span>
              <strong>{lead.name}</strong>
              <small>{lead.nextFollowUp}</small>
            </span>
            <Icon name="chevron" />
          </button>
        ))}
      </section>
    </div>
  )
}

export function LeadBoard({
  leads,
  openLead,
  moveLead,
}: {
  leads: Lead[]
  openLead: (lead: Lead) => void
  moveLead: (lead: Lead, stage: Stage) => void
}) {
  const stages = (Object.keys(stageColors) as Stage[]).filter(
    (stage) => !['Won', 'Lost'].includes(stage),
  )
  return (
    <div className="m-compact-board">
      {stages.map((stage) => {
        const stageLeads = leads.filter((lead) => lead.stage === stage)
        return (
          <section key={stage}>
            <header>
              <i style={{ background: stageColors[stage] }} />
              <h2>{stage}</h2>
              <span>{stageLeads.length}</span>
            </header>
            <div className="m-card">
              {stageLeads.slice(0, 4).map((lead) => (
                <article key={lead.id}>
                  <button onClick={() => openLead(lead)}>
                    <span className="m-feature-flag">{lead.flag}</span>
                    <span>
                      <strong>{lead.name}</strong>
                      <small>{lead.source}</small>
                    </span>
                    <Icon name="chevron" />
                  </button>
                  <select
                    value={lead.stage}
                    onChange={(event) => moveLead(lead, event.target.value as Stage)}
                  >
                    {stages.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </article>
              ))}
              {stageLeads.length === 0 && <p>No leads</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}
