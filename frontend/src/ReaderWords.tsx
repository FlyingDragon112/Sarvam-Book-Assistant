import MisoNotebook from './MisoNotebook'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  defaultExplanationLanguage, meaningLanguages, lookupWord,
  type ExplanationLanguage, type SavedWord, type WordLookupRequest, type WordMeaning,
} from './wordMeanings'
import { useWordTranslation } from './useWordTranslation'
import './ReaderWords.css'

function SpeakerIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3Zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" /></svg>
}

function LanguageOptions({ languages = meaningLanguages }: { languages?: ReadonlyArray<(typeof meaningLanguages)[number]> }) {
  return languages.map(({ code, name, native }) => <option key={code} value={code}>{name} · {native}</option>)
}

type DialogProps = {
  token?: string
  request: WordLookupRequest
  existing?: SavedWord
  onClose: () => void
  onPronounce: (word: string) => void
  onSave: (meaning: WordMeaning, request: WordLookupRequest) => Promise<void>
}

export function WordMeaningDialog({ request, existing, onClose, onPronounce, onSave, token }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)
  const [result, setResult] = useState<WordMeaning | null>(null)
  const [loading, setLoading] = useState(!existing)
  const [lookupError, setLookupError] = useState('')
  const [lookupAttempt, setLookupAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const entry = existing ?? result
  const translated = useWordTranslation(entry ?? undefined, language, token)
  const translation = translated.translation
  const currentLanguage = meaningLanguages.find(({ code }) => code === language)
  const moreLanguages = meaningLanguages.slice(5)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    if (existing) return
    const controller = new AbortController()
    void lookupWord({ ...request, language: 'en' }, controller.signal, token).then((meaning) => {
      if (!controller.signal.aborted) setResult(meaning)
    }).catch((error) => {
      if (!controller.signal.aborted) setLookupError(error instanceof Error ? error.message : 'Couldn’t look up this word. Try again.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [request, existing, token, lookupAttempt])

  function changeLanguage(next: ExplanationLanguage) {
    setLanguage(next)
    setLookupError('')
  }

  async function saveWord() {
    if (!entry || existing || saving) return
    setSaving(true)
    setSaveError('')
    try {
      await onSave(entry, request)
    } catch {
      setSaveError('Couldn’t save this word. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="reader-word-dialog" aria-labelledby="reader-word-heading"
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="reader-word-heading">
        <div>
          <h2 id="reader-word-heading">{entry?.word ?? request.word}</h2>
          <button type="button" className="reader-word-icon" aria-label="Pronounce word"
            onClick={() => onPronounce(entry?.word ?? request.word)}><SpeakerIcon /></button>
        </div>
        <button type="button" className="reader-word-close" aria-label="Close word meaning" onClick={onClose}>×</button>
      </header>
      {loading && <p role="status">Looking up the meaning…</p>}
      {lookupError && <p role="alert">{lookupError}</p>}
      {lookupError && <button type="button" className="demo-pill" onClick={() => { setLookupError(''); setLoading(true); setLookupAttempt((attempt) => attempt + 1) }}>Retry</button>}
      {entry && <>
        <p className="reader-word-definition" lang="en" aria-label="English definition">{entry.meaning}</p>
        <div className="reader-language-picker" role="group" aria-label="Explain in">
          <span>Explain in</span>
          <div className="reader-language-options">
            {meaningLanguages.slice(0, 5).map(({ code, name, native }) => (
              <button key={code} type="button" lang={code} aria-label={name} aria-pressed={language === code}
                onClick={() => changeLanguage(code)}>{native}</button>
            ))}
            <select aria-label="More explanation languages"
              value={moreLanguages.some(({ code }) => code === language) ? language : ''}
              onChange={(event) => changeLanguage(event.target.value as ExplanationLanguage)}>
              <option value="" disabled>More</option>
              <LanguageOptions languages={moreLanguages} />
            </select>
          </div>
        </div>
        {language !== 'en' && <section className="reader-word-translation" aria-label={`${currentLanguage?.name} meaning`} aria-live="polite">
          <h3><span lang={language}>{currentLanguage?.native}</span> · Meaning</h3>
          {translation ? (
            <div lang={language}>
              <strong>{translation.term}</strong>
              <p>{translation.explanation}</p>
              {translation.example && <p className="reader-word-example">{translation.example}</p>}
            </div>
          ) : translated.error ? <><p role="alert">{translated.error}</p><button type="button" className="demo-pill" onClick={translated.retry}>Retry translation</button></>
            : <p role="status">Translating the meaning into {currentLanguage?.name}…</p>}
        </section>}
        <footer className="reader-word-footer">
          <span>Sarvam 105B</span>
          <button type="button" className="demo-primary" disabled={saving || Boolean(existing)}
            onClick={() => void saveWord()}>{existing ? 'Word saved' : saving ? 'Saving…' : 'Save word'}</button>
        </footer>
        {saveError && <p role="alert">{saveError}</p>}
      </>}
    </dialog>
  )
}

function SavedWordCard({ word, language, token, deleting, onPronounce, onPage, onDelete }: {
  word: SavedWord; language: ExplanationLanguage; token?: string; deleting: boolean
  onPronounce: (word: string) => void; onPage: (page: number) => void; onDelete: (word: SavedWord) => Promise<void>
}) {
  const translated = useWordTranslation(word, language, token)
  const languageName = meaningLanguages.find(({ code }) => code === language)?.name
  return (
    <article className="reader-saved-word">
      <header>
        <div>
          <h3>{word.word}</h3>
          <button type="button" className="reader-word-icon" aria-label={`Pronounce ${word.word}`} onClick={() => onPronounce(word.word)}><SpeakerIcon /></button>
        </div>
        <div>
          <button type="button" className="reader-word-page" onClick={() => onPage(word.page)}>Page {word.page}</button>
          <button type="button" className="reader-word-icon" aria-label={`Delete ${word.word}`}
            title="Delete word" disabled={deleting} onClick={() => void onDelete(word)}>×</button>
        </div>
      </header>
      {language === 'en' ? <p lang="en">{word.meaning}</p> : translated.translation ? <div lang={language}>
        <strong>{translated.translation.term}</strong>
        <p>{translated.translation.explanation}</p>
        {translated.translation.example && <p className="reader-word-example">{translated.translation.example}</p>}
      </div> : translated.error ? <><p role="alert">{translated.error}</p><button type="button" className="demo-pill" onClick={translated.retry}>Retry translation</button></>
        : <p role="status">Translating into {languageName}…</p>}
    </article>
  )
}

export function SavedWordsPanel({ words, onLookup, onPronounce, onPage, onDelete, happy, token }: {
  token?: string
  happy: boolean
  onDelete: (word: SavedWord) => Promise<void>
  words: SavedWord[]
  onLookup: (word: string) => void
  onPronounce: (word: string) => void
  onPage: (page: number) => void
}) {
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (query.trim()) onLookup(query)
  }

  async function remove(word: SavedWord) {
    if (deleting !== null) return
    setDeleting(word.id ?? word.word)
    setDeleteError('')
    try { await onDelete(word) }
    catch { setDeleteError('Couldn’t delete this word. Please try again.') }
    finally { setDeleting(null) }
  }

  const lookupForm = (
    <form className="reader-word-search" onSubmit={submit}>
      <input type="search" aria-label="Look up a word" placeholder="Look up a word" value={query} maxLength={200}
        onChange={(event) => setQuery(event.target.value)} />
      <button type="submit" className="reader-word-icon" aria-label="Look up" disabled={!query.trim()}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></svg>
      </button>
    </form>
  )

  return (
    <MisoNotebook tab="Words" hasItems={words.length > 0} happy={happy} footer={lookupForm}>
      <div className="reader-saved-words">
        {deleteError && <p role="alert">{deleteError}</p>}
        {words.length > 0 && (
          <label className="reader-word-display-language">
            Explanation language
            <select aria-label="Explanation language" value={language} onChange={(event) => setLanguage(event.target.value as ExplanationLanguage)}>
              <LanguageOptions />
            </select>
          </label>
        )}
        {words.map((word) => <SavedWordCard key={word.id ?? word.word} word={word} language={language} token={token}
          deleting={deleting !== null} onPronounce={onPronounce} onPage={onPage} onDelete={remove} />)}
      </div>
    </MisoNotebook>
  )
}
