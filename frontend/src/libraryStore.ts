import { createDemoBook } from './demoBook'
import type { CloudBook, ReadPosition } from './apiClient'

export type Book = {
  id: string
  owner: string
  title: string
  file: File
  pageCount: number
  page: number
  addedAt: number
  lastReadAt: number | null
  finished: boolean
  readingDays: string[]
  notes: Record<number, string>
  isDemo?: boolean
  sampleId?: string
  lastAnchor?: ReadPosition | null
  textSize?: number
}

export function cloudBookToBook(book: CloudBook, owner: string): Book {
  return {
    id: book.id, owner, title: book.title, sampleId: book.sample_id,
    file: new File([], 'cloud.pdf', { type: 'application/pdf' }),
    pageCount: book.total_pdf_pages, page: book.last_source_page, lastAnchor: book.last_text_anchor,
    textSize: book.text_size ?? book.last_text_anchor?.font_size ?? 19,
    addedAt: Date.parse(book.created_at), lastReadAt: book.last_read_at ? Date.parse(book.last_read_at) : null,
    finished: book.status === 'finished', readingDays: [...new Set([
      ...(book.last_text_anchor?.reading_days ?? []).flatMap((key) => {
        const parts = key.split('-').map(Number)
        const date = new Date(parts[0], parts[1] - 1, parts[2])
        return Number.isFinite(date.getTime()) ? [dayKey(date)] : []
      }),
      ...(book.last_read_at ? [dayKey(new Date(book.last_read_at))] : []),
    ])], notes: {},
  }
}

// Temporary session state until the backend library APIs are connected.
// Nothing is persisted to browser storage; a page refresh clears this map.
const books = new Map<string, Book>()

export async function loadBooks(owner: string): Promise<Book[]> {
  const demo = createDemoBook(owner)
  if (!books.has(demo.id)) books.set(demo.id, demo)
  return structuredClone([...books.values()].filter((book) => book.owner === owner))
}

export async function addBook(book: Book): Promise<void> {
  if (books.has(book.id)) throw new Error('This book already exists.')
  books.set(book.id, structuredClone(book))
}

export async function updateBook(id: string, update: (book: Book) => Book): Promise<Book> {
  const book = books.get(id)
  if (!book) throw new Error('This book could not be found.')
  const updated = update(structuredClone(book))
  books.set(id, structuredClone(updated))
  return updated
}

export function offsetDay(date: Date, offset: number) {
  const day = new Date(date)
  day.setDate(day.getDate() + offset)
  return day
}

export function dayKey(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

export function storageDayKey(key: string) {
  const [year, month, day] = key.split('-')
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}
