import { apiRequest } from './apiClient'
import { dayKey, offsetDay, type Book } from './libraryStore'

export type ReadingSession = {
  bookId: string
  startedAt: string
  endedAt: string
  plannedSeconds: number
  activeSeconds: number
  sourcePagesRead: number
  completed: boolean
}

function sessionStorageKey(owner: string) {
  return `pageling:reading-sessions:${owner}`
}

export function readReadingSessions(owner: string): ReadingSession[] {
  try {
    const stored = JSON.parse(localStorage.getItem(sessionStorageKey(owner)) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export async function loadCloudReadingSessions(token: string): Promise<ReadingSession[]> {
  type Row = { book_id: string; started_at: string; ended_at: string | null; active_seconds: number; source_pages_read: number }
  const rows: Row[] = []
  while (true) {
    const batch = await apiRequest<Row[]>(`/reading-sessions?limit=100&offset=${rows.length}`, token)
    rows.push(...batch)
    if (batch.length < 100) break
  }
  return rows.filter((row) => row.active_seconds > 0 && row.ended_at).map((row) => ({
    bookId: row.book_id, startedAt: row.started_at, endedAt: row.ended_at!, activeSeconds: row.active_seconds,
    sourcePagesRead: row.source_pages_read, plannedSeconds: row.active_seconds, completed: true,
  }))
}

export function mergeReadingSessions(...groups: ReadingSession[][]) {
  const sessions = new Map<string, ReadingSession>()
  for (const session of groups.flat()) {
    const key = `${session.bookId}:${Date.parse(session.startedAt)}`
    const previous = sessions.get(key)
    if (!previous || session.activeSeconds > previous.activeSeconds) sessions.set(key, session)
  }
  return [...sessions.values()]
}

export function mergeBookActivity(books: Book[], sessions: ReadingSession[]) {
  return books.map((book) => ({ ...book, readingDays: [...new Set([
    ...book.readingDays,
    ...sessions.filter((session) => session.bookId === book.id && session.activeSeconds > 0
      && Number.isFinite(Date.parse(session.endedAt))).map((session) => dayKey(new Date(session.endedAt))),
  ])] }))
}

export function currentReadingStreak(readingDays: Iterable<string>, today = new Date()) {
  const days = new Set(readingDays)
  let streak = 0
  for (let day = days.has(dayKey(today)) ? today : offsetDay(today, -1); days.has(dayKey(day)); day = offsetDay(day, -1)) streak++
  return streak
}

export function trackLocalSession(owner: string, session: ReadingSession) {
  const key = sessionStorageKey(owner)
  const history = readReadingSessions(owner)
  const sessions = [...history, session].slice(-1000)
  const days = new Set(sessions
    .filter((item) => item.activeSeconds > 0 && item.sourcePagesRead > 0)
    .map((item) => dayKey(new Date(item.endedAt))))
  const today = new Date(session.endedAt)
  const streak = currentReadingStreak(days, today)

  try {
    localStorage.setItem(key, JSON.stringify(sessions))
    return { streak, storedLocally: true }
  } catch {
    return { streak, storedLocally: false }
  }
}

export async function saveReadingSession(token: string, session: ReadingSession) {
  const { id } = await apiRequest<{ id: string }>(`/books/${session.bookId}/reading-sessions`, token, {
    method: 'POST', keepalive: true, body: JSON.stringify({ started_at: session.startedAt }),
  })
  await apiRequest(`/reading-sessions/${id}`, token, {
    method: 'PATCH', keepalive: true,
    body: JSON.stringify({
      ended_at: session.endedAt,
      active_seconds: session.activeSeconds,
      source_pages_read: session.sourcePagesRead,
    }),
  })
}
