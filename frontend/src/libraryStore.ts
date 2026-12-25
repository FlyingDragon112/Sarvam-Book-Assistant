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

let database: Promise<IDBDatabase> | undefined

function openLibrary() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pageling-library', 1)
    request.onupgradeneeded = () => {
      const books = request.result.createObjectStore('books', { keyPath: 'id' })
      books.createIndex('owner', 'owner')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => {
    database = undefined
    throw error
  })
  return database
}

export async function loadBooks(owner: string): Promise<Book[]> {
  const db = await openLibrary()
  return new Promise((resolve, reject) => {
    const request = db.transaction('books').objectStore('books').index('owner').getAll(owner)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function addBook(book: Book): Promise<void> {
  const db = await openLibrary()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('books', 'readwrite')
    transaction.objectStore('books').add(book)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function updateBook(id: string, update: (book: Book) => Book): Promise<Book> {
  const db = await openLibrary()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('books', 'readwrite')
    const store = transaction.objectStore('books')
    const request = store.get(id)
    let updated: Book
    request.onsuccess = () => {
      const book: Book | undefined = request.result
      if (!book) {
        transaction.abort()
        return
      }
      updated = update(book)
      if (updated !== book) store.put(updated)
    }
    transaction.oncomplete = () => resolve(updated)
    transaction.onabort = () => reject(transaction.error ?? new Error('This book could not be found.'))
  })
}

export function offsetDay(date: Date, offset: number) {
  const day = new Date(date)
  day.setDate(day.getDate() + offset)
  return day
}

export function dayKey(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}
