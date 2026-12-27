import { apiRequest } from './apiClient'
import { dayKey, offsetDay, type Book } from './libraryStore'
import { readReadingSessions, mergeReadingSessions, type ReadingSession } from './readingSessions'
import { readPreviewWords, normalizeWord } from './wordMeanings'

export type ProfilePreferences = { name: string; weeklyDays: number }
export type JournalEntry = { id: string; title: string; text: string; page?: number; bookId?: string }
export type ReadingPick = { id: string; title: string; author?: string; reason: string; bookId?: string }
export type ProfileDashboard = {
  minutes: number
  pages: number
  wordsLearned: number | null
  bestStreak: number
  readingSince: Date | null
  activity: Map<string, number>
  journal: JournalEntry[]
  picks: ReadingPick[]
}

const defaultWeeklyDays = 4

export function readProfilePreferences(owner: string): ProfilePreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(`pageling:profile:${owner}`) ?? '{}')
    const days = saved?.weeklyDays
    return {
      name: typeof saved?.name === 'string' ? saved.name : '',
      weeklyDays: Number.isInteger(days) && days >= 1 && days <= 7 ? days : defaultWeeklyDays,
    }
  } catch {
    return { name: '', weeklyDays: defaultWeeklyDays }
  }
}

export async function saveProfilePreferences(owner: string, preferences: ProfilePreferences, accessToken?: string) {
  if (accessToken) {
    await apiRequest('/profiles/me', accessToken, {
      method: 'PATCH',
      body: JSON.stringify({ name: preferences.name }),
    })
  }
  // The account endpoint currently supports a minutes goal. The design uses days.
  localStorage.setItem(`pageling:profile:${owner}`, JSON.stringify({
    name: accessToken ? undefined : preferences.name,
    weeklyDays: preferences.weeklyDays,
  }))
}

function longestStreak(activity: Map<string, number>) {
  const days = new Set(activity.keys())
  let best = 0
  for (const key of days) {
    const [year, month, date] = key.split('-').map(Number)
    const day = new Date(year, month - 1, date)
    if (days.has(dayKey(offsetDay(day, -1)))) continue
    let streak = 1
    while (days.has(dayKey(offsetDay(day, streak)))) streak++
    best = Math.max(best, streak)
  }
  return best
}

function sampleDashboard(today: Date): ProfileDashboard {
  const activity = new Map<string, number>()
  const monday = offsetDay(today, -((today.getDay() + 6) % 7))
  for (let day = 0; day < Math.min(3, (today.getDay() + 6) % 7 + 1); day++) {
    activity.set(dayKey(offsetDay(monday, day)), 8 + day * 7)
  }
  for (let day = 9; day < 138 && activity.size < 38; day += 3) {
    activity.set(dayKey(offsetDay(today, -day)), 5 + (day * 7) % 31)
  }
  return {
    minutes: 420, pages: 186, wordsLearned: 42, bestStreak: 12,
    readingSince: offsetDay(today, -137), activity,
    journal: [
      { id: 'lantern', title: "The Lantern Keeper's Almanac", text: 'Mira’s patience with the star map mirrors how memory builds slowly.', page: 17 },
      { id: 'rain', title: 'Small Rain', text: 'Quiet chapters stay with you longer when you hear them read aloud.' },
    ],
    picks: [
      { id: 'clockmaker', title: "The Clockmaker's Daughter", author: 'Kate Morton', reason: "Because you liked The Lantern Keeper's Almanac" },
      { id: 'psalm', title: 'A Psalm for the Wild-Built', author: 'Becky Chambers', reason: 'Because you liked Small Rain' },
    ],
  }
}

// Replace the local dashboard source with the account analytics API when it is available.
export function getProfileDashboard(owner: string, books: Book[], today: Date, sample: boolean, cloudSessions: ReadingSession[] = []): ProfileDashboard {
  if (sample) return sampleDashboard(today)

  const activity = new Map<string, number>()
  const sessions = mergeReadingSessions(cloudSessions, readReadingSessions(owner)).filter(({ activeSeconds, endedAt }) => activeSeconds > 0 && Number.isFinite(Date.parse(endedAt)))
  const started = [...books.filter((book) => !book.isDemo).map(({ addedAt }) => addedAt), ...sessions.map(({ startedAt }) => Date.parse(startedAt))]
    .filter(Number.isFinite)
  const libraryBooks = books.filter((book) => !book.isDemo)
  for (const book of libraryBooks) {
    for (const day of book.readingDays) activity.set(day, 1)
  }
  for (const session of sessions) {
    const key = dayKey(new Date(session.endedAt))
    activity.set(key, (activity.get(key) ?? 0) + session.activeSeconds / 60)
  }

  return {
    minutes: Math.floor(sessions.reduce((total, session) => total + session.activeSeconds, 0) / 60),
    pages: sessions.reduce((total, session) => total + session.sourcePagesRead, 0),
    wordsLearned: owner.startsWith('account:') ? null : new Set(books.flatMap((book) =>
      readPreviewWords(book.id).map(({ word }) => normalizeWord(word)))).size,
    bestStreak: longestStreak(activity),
    readingSince: started.length ? new Date(Math.min(...started)) : null,
    activity,
    journal: books.flatMap((book) => Object.entries(book.notes).map(([page, text]) => ({
      id: `${book.id}:${page}`, title: book.title, text, page: Number(page), bookId: book.id,
    }))),
    picks: libraryBooks.filter(({ lastReadAt, finished }) => lastReadAt === null && !finished).slice(0, 2)
      .map((book) => ({ id: book.id, title: book.title, reason: 'From your library', bookId: book.id })),
  }
}
