import { apiRequest } from './apiClient'
import { dayKey, offsetDay } from './libraryStore'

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

export function trackLocalSession(owner: string, session: ReadingSession) {
  const key = sessionStorageKey(owner)
  const history = readReadingSessions(owner)
  const sessions = [...history, session].slice(-1000)
  const days = new Set(sessions
    .filter((item) => item.activeSeconds > 0 && item.sourcePagesRead > 0)
    .map((item) => dayKey(new Date(item.endedAt))))
  const today = new Date(session.endedAt)
  let streak = 0
  for (let day = days.has(dayKey(today)) ? today : offsetDay(today, -1); days.has(dayKey(day)); day = offsetDay(day, -1)) {
    streak++
  }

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
