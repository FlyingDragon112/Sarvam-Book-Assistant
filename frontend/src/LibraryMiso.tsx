import { useEffect, useState } from 'react'
import MisoSprite from './MisoSprite'
import { useReadingPet } from './petContext'
import type { Book } from './libraryStore'
import './LibraryMiso.css'

export default function LibraryMiso({ books, currentBook, readToday, waved, onWave, onOpenBook }: {
  books: Book[]
  currentBook?: Book
  readToday: boolean
  waved: boolean
  onWave: (value: true) => void
  onOpenBook: (id: string) => void
}) {
  const { pet } = useReadingPet()
  const [welcomeWave] = useState(!waved)
  const wave = readToday && welcomeWave
  useEffect(() => {
    if (wave) onWave(true)
  }, [wave, onWave])

  const byRecent = [...books].sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt))
  const baseBooks = byRecent.filter((book) => !book.finished).slice(0, 2)
  const finishedBooks = byRecent.filter((book) => book.finished).slice(0, 5)
  const stack = [...finishedBooks, baseBooks[0], baseBooks[1]]
  const hint = !readToday ? 'Zzz… read a page to wake me.'
    : currentBook ? `Page ${currentBook.page} is waiting.` : 'Ready for your next book?'
  const sprite = <MisoSprite pose={readToday ? 'librarian' : 'librarian-asleep'}
    reactToHover={false} className={wave ? 'library-miso-wave' : undefined} />

  return (
    <aside className="library-librarian" aria-label={`${pet.name}, your librarian`}>
      <div className="library-miso-bubble"><p>{hint}</p></div>
      {currentBook ? (
        <button type="button" className="library-miso-resume" title={currentBook.title}
          aria-label={`Resume ${currentBook.title} on page ${currentBook.page}`}
          onClick={() => onOpenBook(currentBook.id)}>{sprite}</button>
      ) : <div className="library-miso-perch">{sprite}</div>}
      <div className="library-miso-stack" aria-label={`${pet.name}’s stack of books`} role="group">
        {stack.map((book, index) => book ? (
          <button key={book.id} type="button" className="library-miso-book"
            data-finished={book.finished} title={book.title} aria-label={`Open ${book.title}`}
            onClick={() => onOpenBook(book.id)} />
        ) : <span key={`base-${index}`} className="library-miso-book" aria-hidden="true" />)}
      </div>
    </aside>
  )
}
