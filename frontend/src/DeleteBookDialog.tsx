import { useEffect, useRef, useState } from 'react'

export default function DeleteBookDialog({ title, onCancel, onConfirm }: {
  title: string; onCancel: () => void; onConfirm: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  async function confirm() {
    if (deleting) return
    setDeleting(true)
    setError('')
    try { await onConfirm() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete this book. Please try again.') }
    finally { setDeleting(false) }
  }
  return <dialog ref={dialog} className="library-delete-dialog" role="alertdialog"
    aria-labelledby="delete-book-title" aria-describedby="delete-book-description"
    onCancel={(event) => { event.preventDefault(); if (!deleting) onCancel() }}>
    <header><h2 id="delete-book-title">Delete book?</h2>
      <button type="button" className="library-delete-close" aria-label="Close delete confirmation" disabled={deleting} onClick={onCancel}>×</button>
    </header>
    <p className="library-delete-title">{title}</p>
    <p id="delete-book-description">This permanently removes the book and its saved reading data from your library. This cannot be undone.</p>
    {error && <p className="feedback feedback-error" role="alert">{error}</p>}
    <div className="library-delete-actions">
      <button type="button" className="library-outline" autoFocus disabled={deleting} onClick={onCancel}>Cancel</button>
      <button type="button" className="library-delete-confirm" disabled={deleting} onClick={() => void confirm()}>{deleting ? 'Deleting…' : 'Delete book'}</button>
    </div>
  </dialog>
}
