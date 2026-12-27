import { apiRequest } from './apiClient'

export type ReadingListEntry = { id: string; book_title: string; author: string }

export async function loadReadingList(token: string, signal?: AbortSignal) {
  const entries: ReadingListEntry[] = []
  for (let offset = 0; ; offset += 100) {
    const batch = await apiRequest<ReadingListEntry[]>(`/reading-list?limit=100&offset=${offset}`, token, { signal })
    entries.push(...batch)
    if (batch.length < 100) return entries
  }
}
