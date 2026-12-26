import { useEffect, useRef, useState } from 'react'
import { authenticatedReaderRequest } from './apiClient'

type Recording = { page: number; phase: 'starting' | 'listening' | 'stopping' | 'review' }
type Clip = { blob: Blob; title: string; content: string; page: number }

export function useVoiceNote(page: number, bookTitle: string, pageContent: string, token?: string,
  kind: 'note' | 'chat' = 'note', onTranscribed?: (text: string) => void) {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [transcript, setTranscript] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const microphone = useRef<MediaStream | null>(null)
  const request = useRef<AbortController | null>(null)
  const generation = useRef(0)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clock = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const clip = useRef<Clip | null>(null)

  function release() {
    clearTimeout(timeout.current)
    clearInterval(clock.current)
    microphone.current?.getTracks().forEach((track) => track.stop())
    microphone.current = null
  }

  useEffect(() => {
    const version = generation
    return () => {
      version.current++
      request.current?.abort()
      if (recorder.current?.state === 'recording') recorder.current.stop()
      clearTimeout(timeout.current)
      clearInterval(clock.current)
      microphone.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  function discard() {
    generation.current++
    request.current?.abort()
    if (recorder.current?.state === 'recording') recorder.current.stop()
    recorder.current = null
    clip.current = null
    release()
    setRecording(null)
    setTranscript('')
    setError('')
  }

  async function processClip(saved: Clip, version: number) {
    const controller = new AbortController()
    request.current = controller
    setRecording({ page: saved.page, phase: 'stopping' })
    setError('')
    const form = new FormData()
    form.append('audio', saved.blob, saved.blob.type.includes('mp4') ? 'note.mp4' : 'note.webm')
    if (kind === 'note') {
      form.append('book_title', saved.title.slice(0, 500))
      form.append('page_content', saved.content.slice(0, 48000))
      form.append('page', String(saved.page))
    }
    let delivered = false
    try {
      const result = await authenticatedReaderRequest<{ text: string; degraded?: string | null }>(
        kind === 'chat' ? '/reader/chat/transcribe' : '/reader/voice-note', form, controller.signal, token)
      if (generation.current !== version) return
      setTranscript(result.text)
      if (kind === 'chat') {
        onTranscribed?.(result.text)
        delivered = true
        clip.current = null
        setRecording(null)
      }
      if (result.degraded) setError('Dictate returned a raw transcript. Please review it before saving.')
    } catch (cause) {
      if (generation.current !== version || controller.signal.aborted) return
      setError(cause instanceof Error ? cause.message : 'Could not process your voice note.')
    } finally {
      if (generation.current === version && !delivered) setRecording({ page: saved.page, phase: 'review' })
    }
  }

  async function startRecording() {
    if (recording || recorder.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording requires a supported browser and HTTPS (or localhost).')
      return
    }
    const version = ++generation.current
    setRecording({ page, phase: 'starting' })
    setTranscript('')
    setElapsed(0)
    setError('')
    clip.current = null
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (generation.current !== version) { stream.getTracks().forEach((track) => track.stop()); return }
      microphone.current = stream
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type))
      const capture = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorder.current = capture
      const chunks: Blob[] = []
      capture.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      capture.onstop = () => {
        if (generation.current !== version) return
        recorder.current = null
        release()
        const saved = { blob: new Blob(chunks, { type: capture.mimeType.split(';', 1)[0].trim() }), title: bookTitle, content: pageContent, page }
        clip.current = saved
        void processClip(saved, version)
      }
      capture.onerror = () => {
        if (generation.current !== version) return
        discard()
        setError('The microphone recording failed. Please try again.')
      }
      capture.start()
      const started = Date.now()
      setRecording({ page, phase: 'listening' })
      clock.current = setInterval(() => setElapsed(Math.min(29, Math.floor((Date.now() - started) / 1000))), 250)
      timeout.current = setTimeout(() => { if (capture.state === 'recording') capture.stop() }, 29000)
    } catch (cause) {
      if (generation.current !== version) return
      release()
      recorder.current = null
      setRecording(null)
      setError(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Allow microphone access to dictate a note.' : 'Could not start your microphone. Please try again.')
    }
  }

  function stopRecording() {
    if (recorder.current?.state === 'recording') {
      setRecording((current) => current ? { ...current, phase: 'stopping' } : current)
      recorder.current.stop()
      release()
    }
  }

  return { recording, transcript, setTranscript, elapsed, error, startRecording, stopRecording, discard,
    retry: () => { if (clip.current) void processClip(clip.current, generation.current) }, canRetry: recording?.phase === 'review' }
}
