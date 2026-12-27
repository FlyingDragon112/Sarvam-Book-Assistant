import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { dayKey, offsetDay, type Book } from './libraryStore'
import { getProfileDashboard, type ProfilePreferences } from './profileData'
import type { ReadingSession } from './readingSessions'
import ProfilePets from './ProfilePets'
import './ProfilePage.css'

const weeksShown = 20
const weekLength = 7
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const monthFormat = new Intl.DateTimeFormat('en', { month: 'short' })
const joinedFormat = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })
const activityDate = new Intl.DateTimeFormat('en', { dateStyle: 'full' })
const numberFormat = new Intl.NumberFormat('en')
const statIcons = {
  minutes: 'M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  pages: 'M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1 2-2 5-2 9-1V5c-4-1-7-1-9 1v14',
  words: 'm4 18 5-12 5 12M6 14h6m8-3v7m-4-7h4m-4 7h4',
  streak: 'M12 22c-4 0-7-3-7-7 0-3 2-5 4-7 0 2 1 3 2 4 2-3 3-6 2-10 4 3 6 7 6 11 0 5-3 9-7 9Z',
} as const

type StatIcon = keyof typeof statIcons
type Props = {
  owner: string
  name: string
  email?: string
  books: Book[]
  sessions?: ReadingSession[]
  sample: boolean
  weeklyDays: number
  onOpenBook: (id: string) => void
  onSave: (preferences: ProfilePreferences) => Promise<void>
  onSignOut?: () => Promise<void>
}

function activityLevel(minutes: number) {
  if (minutes <= 0) return 0
  if (minutes < 8) return 1
  if (minutes < 16) return 2
  return minutes < 28 ? 3 : 4
}

function ReadingActivity({ activity, today, monday }: { activity: Map<string, number>; today: Date; monday: Date }) {
  const firstWeek = offsetDay(monday, (1 - weeksShown) * weekLength)
  const weeks = Array.from({ length: weeksShown }, (_, index) => {
    const week = offsetDay(firstWeek, index * weekLength)
    return Array.from({ length: weekLength }, (_, day) => offsetDay(week, day))
  })
  const days = weeks.flat()
  const activeDays = days.filter((date) => date <= today && activity.has(dayKey(date))).length
  return (
    <section className="library-card profile-panel" aria-labelledby="profile-activity">
      <header className="profile-section-heading">
        <div>
          <h2 id="profile-activity">Reading activity</h2>
          <p>{activeDays} {activeDays === 1 ? 'active day' : 'active days'} across the last {weeksShown} weeks</p>
        </div>
        <div className="profile-activity-legend" aria-label="Less to more reading">
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((level) => <i key={level} data-level={level} aria-hidden="true" />)}
          <span>More</span>
        </div>
      </header>
      <div className="profile-activity-chart" aria-label="Reading activity calendar" role="group">
        <div className="profile-activity-months" aria-hidden="true">
          {weeks.map(([date], index) => (
            <span key={dayKey(date)} style={{ gridColumn: index + 1 }}>
              {index === 0 || date.getMonth() !== weeks[index - 1][0].getMonth() ? monthFormat.format(date) : ''}
            </span>
          ))}
        </div>
        <div className="profile-activity-grid">
          {days.map((date) => {
            const key = dayKey(date)
            const minutes = activity.get(key) ?? 0
            const future = date > today
            const label = `${activityDate.format(date)}: ${future ? 'upcoming' : minutes > 0 ? 'reading recorded' : 'no reading recorded'}`
            return <span key={key} data-level={future ? 'future' : activityLevel(minutes)} title={label}
              aria-hidden={minutes <= 0} aria-label={minutes > 0 ? label : undefined} role={minutes > 0 ? 'img' : undefined} />
          })}
        </div>
      </div>
    </section>
  )
}

function WeeklyGoal({ activity, monday, weeklyDays }: { activity: Map<string, number>; monday: Date; weeklyDays: number }) {
  const week = weekdays.map((label, index) => ({ label, read: activity.has(dayKey(offsetDay(monday, index))) }))
  const readDays = week.filter(({ read }) => read).length
  const remaining = Math.max(0, weeklyDays - readDays)
  return (
    <section className="library-card profile-panel" aria-labelledby="profile-goal">
      <header className="profile-section-heading">
        <h2 id="profile-goal">Weekly goal</h2>
        <span className="profile-kicker">This week</span>
      </header>
      <div className="profile-goal-content">
        <div className="profile-goal-ring" style={{ '--profile-goal-fill': `${Math.min(100, readDays / weeklyDays * 100)}%` } as CSSProperties}>
          <span><strong>{readDays} of {weeklyDays}</strong> days</span>
        </div>
        <div className="profile-goal-status">
          <p>{remaining ? `${remaining} more ${remaining === 1 ? 'day' : 'days'} to hit your weekly goal.` : 'You reached your weekly goal!'}</p>
          <ul aria-label="Days read this week">
            {week.map(({ label, read }) => <li key={label} data-read={read}
              aria-label={`${label}: ${read ? 'read' : 'no reading recorded'}`}>{label[0]}</li>)}
          </ul>
        </div>
      </div>
    </section>
  )
}

function EditProfileDialog({ name, weeklyDays, onClose, onSave }: Pick<Props, 'name' | 'weeklyDays' | 'onSave'> & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(name)
  const [days, setDays] = useState(weeklyDays)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.trim() || saving) return
    setError('')
    setSaving(true)
    try {
      await onSave({ name: draft.trim(), weeklyDays: days })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Couldn’t save your profile. Try again.')
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="profile-edit-dialog" aria-labelledby="profile-edit-title" onCancel={(event) => {
      event.preventDefault()
      if (!saving) onClose()
    }}>
      <form onSubmit={submit}>
        <h2 id="profile-edit-title">Edit profile</h2>
        <label>Name
          <input autoComplete="name" value={draft} maxLength={100} required disabled={saving}
            onChange={(event) => setDraft(event.target.value)} />
        </label>
        <label>Weekly reading goal
          <select value={days} disabled={saving} onChange={(event) => setDays(Number(event.target.value))}>
            {weekdays.map((_, index) => <option key={index} value={index + 1}>{index + 1} {index === 0 ? 'day' : 'days'} per week</option>)}
          </select>
        </label>
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}
        <div className="profile-edit-actions">
          <button type="button" className="library-outline" disabled={saving} onClick={onClose}>Cancel</button>
          <button className="auth-button primary-button" disabled={saving || !draft.trim()}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </dialog>
  )
}

export default function ProfilePage({ owner, name, email, books, sessions, sample, weeklyDays, onOpenBook, onSave, onSignOut }: Props) {
  const [editing, setEditing] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const [today] = useState(() => new Date())
  const stats = getProfileDashboard(owner, books, today, sample, sessions)
  const monday = offsetDay(today, -((today.getDay() + 6) % 7))
  const displayName = name || 'Your profile'
  const cards: { label: string; value: string; icon: StatIcon }[] = [
    { label: 'Minutes read', value: numberFormat.format(stats.minutes), icon: 'minutes' },
    { label: 'Pages read', value: numberFormat.format(stats.pages), icon: 'pages' },
    { label: 'Words learned', value: stats.wordsLearned === null ? '—' : numberFormat.format(stats.wordsLearned), icon: 'words' },
    { label: 'Best streak', value: `${stats.bestStreak}d`, icon: 'streak' },
  ]

  async function signOut() {
    if (!onSignOut || signingOut) return
    setSigningOut(true)
    setError('')
    try {
      await onSignOut()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Couldn’t sign out. Try again.')
      setSigningOut(false)
    }
  }

  return (
    <div className="profile-dashboard">
      <div className="profile-top-row">
      <dl className="profile-stats" aria-label="Reading totals">
        {cards.map(({ label, value, icon }) => (
          <div className="library-card profile-stat" key={label}>
            <dt>{label}
              <span className={`profile-stat-icon profile-stat-${icon}`}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d={statIcons[icon]} /></svg>
              </span>
            </dt>
            <dd>{value === '—' ? <span aria-label="Unavailable">{value}</span> : value}</dd>
          </div>
        ))}
      </dl>

      <section className="library-card profile-identity" aria-labelledby="profile-name">
        <div className="profile-identity-user">
          <div className="profile-identity-avatar" aria-hidden="true">{Array.from(name.trim())[0]?.toLocaleUpperCase() ?? 'P'}</div>
          <div>
            <h1 id="profile-name">{displayName}</h1>
            {email && <p>{email}</p>}
            {stats.readingSince && <p className="profile-kicker">Reading since {joinedFormat.format(stats.readingSince)}</p>}
          </div>
        </div>
        <div className="profile-identity-actions">
          <button type="button" className="library-outline" onClick={() => setEditing(true)}>Edit profile</button>
          {onSignOut && <button type="button" className="profile-signout" disabled={signingOut}
            onClick={() => void signOut()}>{signingOut ? 'Signing out…' : 'Sign out'}</button>}
        </div>
      </section>
      </div>
      {error && <p className="feedback feedback-error" role="alert">{error}</p>}

      <ProfilePets finishedBooks={books.filter(({ finished, isDemo }) => finished && !isDemo).length}
        bestStreak={sample ? getProfileDashboard(owner, books, today, false, sessions).bestStreak : stats.bestStreak} />

      <div className="profile-middle-grid">
      <ReadingActivity activity={stats.activity} today={today} monday={monday} />
      <WeeklyGoal activity={stats.activity} monday={monday} weeklyDays={weeklyDays} />
      </div>

      <div className="profile-bottom-grid">
        <section className="library-card profile-panel" aria-labelledby="profile-journal">
          <header className="profile-section-heading">
            <h2 id="profile-journal">My journal</h2>
            <span className="profile-kicker">{stats.journal.length} {stats.journal.length === 1 ? 'entry' : 'entries'}</span>
          </header>
          <div className="profile-list">
            {stats.journal.length === 0 && <p>Saved journal entries will appear here.</p>}
            {stats.journal.map((entry) => (
              <article className="profile-list-item" key={entry.id}>
                <header>
                  <h3>{entry.title}</h3>
                  {entry.page && <span className="profile-kicker">Page {entry.page}</span>}
                </header>
                <p>{entry.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="library-card profile-panel" aria-labelledby="profile-picks">
          <header className="profile-section-heading">
            <h2 id="profile-picks">Read next</h2>
            <span className="profile-kicker">For you</span>
          </header>
          <div className="profile-list">
            {stats.picks.length === 0 && <p>Suggestions will appear here as you build your library.</p>}
            {stats.picks.map((book, index) => (
              <article className="profile-list-item profile-pick" key={book.id}>
                <span className={`profile-pick-cover profile-pick-cover-${index % 2}`} aria-hidden="true" />
                <div>
                  <h3>{book.title}</h3>
                  {book.author && <p>{book.author}</p>}
                  <p>{book.reason}</p>
                </div>
                {book.bookId && <button type="button" className="library-outline"
                  onClick={() => { if (book.bookId) onOpenBook(book.bookId) }} aria-label={`Open ${book.title}`}>Open</button>}
              </article>
            ))}
          </div>
        </section>
      </div>
      {editing && <EditProfileDialog name={name} weeklyDays={weeklyDays} onClose={() => setEditing(false)} onSave={onSave} />}
    </div>
  )
}
