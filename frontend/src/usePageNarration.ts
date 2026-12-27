import { useEffect, useRef, useState } from 'react'
import { narrationRequest } from './apiClient'
import type { AudioContext, AudioRequest, ReaderAudioController } from './ReaderAudioBar'

export function splitNarrationText(text: string) {
  const chunks: string[] = []
  let remaining = text.trim()
  while (remaining.length > 3500) {
    const boundary = remaining.lastIndexOf(' ', 3500)
    const end = boundary > 0 ? boundary : 3500
    chunks.push(remaining.slice(0, end))
    remaining = remaining.slice(end).trimStart()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

export function usePageNarration(context: AudioContext, onError: (message: string) => void, token?: string): ReaderAudioController {
  const player = useRef<HTMLAudioElement | null>(null)
  const pending = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [elapsedSeconds, setElapsed] = useState(0)
  const [durationSeconds, setDuration] = useState<number | null>(null)

  function stop() {
    generation.current++
    pending.current?.abort()
    pending.current = null
    if (player.current) {
      player.current.pause()
      player.current.removeAttribute('src')
      player.current.load()
      player.current = null
    }
    setPlaying(false)
    setLoading(false)
    setElapsed(0)
    setDuration(null)
  }

  useEffect(() => {
    const counter = generation
    return () => {
      counter.current += 1
      pending.current?.abort()
      player.current?.pause()
      player.current?.removeAttribute('src')
      player.current = null
      setPlaying(false)
      setLoading(false)
      setElapsed(0)
      setDuration(null)
    }
  }, [context.bookId, context.sourcePage, context.text])

  async function start(request: AudioRequest) {
    if (loading) { stop(); return }
    if (player.current) {
      if (!player.current.paused) { player.current.pause(); setPlaying(false); return }
      try { await player.current.play(); setPlaying(true) }
      catch { onError('Could not play audio. Please press Play again.') }
      return
    }
    const chunks = splitNarrationText(request.text)
    if (!chunks.length) { onError('There is no text to read on this page.'); return }
    const version = ++generation.current
    let index = 0
    let completedSeconds = 0
    async function next() {
      if (version !== generation.current) return
      if (index >= chunks.length) { player.current = null; setPlaying(false); return }
      const controller = new AbortController()
      pending.current = controller
      setLoading(true)
      try {
        const result = await narrationRequest(chunks[index], request.language, request.rate, controller.signal, token)
        if (version !== generation.current) return
        const element = new Audio(`data:${result.content_type};base64,${result.audio}`)
        player.current = element
        element.ontimeupdate = () => {
          if (version === generation.current) setElapsed(completedSeconds + element.currentTime)
        }
        element.onloadedmetadata = () => {
          if (version === generation.current) setDuration(index === chunks.length - 1 && Number.isFinite(element.duration)
            ? completedSeconds + element.duration : null)
        }
        element.onended = () => {
          if (version !== generation.current) return
          completedSeconds += Number.isFinite(element.duration) ? element.duration : element.currentTime
          index++
          player.current = null
          void next()
        }
        element.onerror = () => { if (version === generation.current) { stop(); onError('Could not play narration. Please try again.') } }
        await element.play()
        if (version !== generation.current) { element.pause(); return }
        setPlaying(true)
      } catch (error) {
        if (version !== generation.current || controller.signal.aborted) return
        stop()
        onError(error instanceof Error ? error.message : 'Could not generate narration.')
      } finally {
        if (version === generation.current) { pending.current = null; setLoading(false) }
      }
    }
    await next()
  }

  return { playing, loading, elapsedSeconds, durationSeconds, onTogglePlayback: (request) => { void start(request) },
    onStop: stop, onPreferencesChange: stop }
}
