import { useEffect, useState } from 'react'
import { translateWordMeaning, type ExplanationLanguage, type Translation, type WordMeaning } from './wordMeanings'

export function useWordTranslation(entry: (WordMeaning & { id?: string }) | undefined, language: ExplanationLanguage, token?: string) {
  const [results, setResults] = useState<Record<string, Translation>>({})
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const word = entry?.word
  const meaning = entry?.meaning
  const id = entry?.id
  const key = JSON.stringify([id, word, meaning, language])
  const translation = results[key] ?? entry?.translations[language]
  const error = failure?.key === key ? failure.message : ''

  useEffect(() => {
    if (!word || !meaning || language === 'en' || translation) return
    const controller = new AbortController()
    void translateWordMeaning({ id, word, meaning, translations: {} }, language, controller.signal, token).then((result) => {
      const translated = result.translations[language]
      if (!translated) throw new Error('The translation was incomplete. Please retry.')
      if (!controller.signal.aborted) setResults((current) => ({ ...current, [key]: translated }))
    }).catch((cause) => {
      if (!controller.signal.aborted) setFailure({ key, message: cause instanceof Error ? cause.message : 'Could not translate the meaning.' })
    })
    return () => controller.abort()
  }, [word, meaning, id, language, translation, key, token, attempt])

  return { translation, error, loading: language !== 'en' && Boolean(entry) && !translation && !error,
    retry: () => { setFailure(null); setAttempt((value) => value + 1) } }
}
