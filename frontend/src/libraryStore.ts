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
}

// Temporary session state until the backend library APIs are connected.
// Nothing is persisted to browser storage; a page refresh clears this map.
const books = new Map<string, Book>()

export async function loadBooks(owner: string): Promise<Book[]> {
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
