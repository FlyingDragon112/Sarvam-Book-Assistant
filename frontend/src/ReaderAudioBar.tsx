import { useState } from 'react'
import { explanationLanguages } from './wordMeanings'
import './ReaderAudioBar.css'

type AudioLanguage = { code: string; name: string }
type AudioPreferences = { rate: number; language: string }
type AudioRequest = AudioPreferences & AudioContext

export type AudioContext = {
  bookId: string
  sourcePage: number
  text: string
}

export type ReaderAudioController = {
  playing: boolean
  elapsedSeconds: number
  durationSeconds: number | null
  waveform?: readonly number[]
  languages?: readonly AudioLanguage[]
  onTogglePlayback: (request: AudioRequest) => void
  onPreferencesChange?: (request: AudioRequest) => void
  onSeek?: (seconds: number) => void
  onDownload?: (request: AudioRequest) => void
}

const playbackRates = [0.75, 1, 1.25, 1.5, 2]
const defaultLanguages: readonly AudioLanguage[] = [{ code: 'en', name: 'English' }, ...explanationLanguages]
const previewWaveform = [10, 20, 28, 16, 24, 12, 32, 20, 10, 26, 18, 30, 14, 22, 12, 28, 18, 24, 14, 26,
  10, 20, 32, 16, 24, 12, 28, 18, 22, 10, 30, 16, 24, 12, 26, 18, 28, 14, 20, 32, 16, 24, 10, 22,
  28, 14, 20, 26, 12, 18, 10, 16]

function formatAudioTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor(total / 60) % 60
  const remainder = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`
}

export default function ReaderAudioBar({ context, audio, onUnavailable }: {
  context: AudioContext
  audio?: ReaderAudioController
  onUnavailable: (message: string) => void
}) {
  const [preferences, setPreferences] = useState<AudioPreferences>({ rate: 1, language: 'en' })
  const languages = audio?.languages?.length ? audio.languages : defaultLanguages
  const language = languages.some(({ code }) => code === preferences.language) ? preferences.language : languages[0].code
  const request = { ...context, ...preferences, language }
  const duration = audio?.durationSeconds ?? null
  const elapsed = audio?.elapsedSeconds ?? 0
  const canSeek = Boolean(audio?.onSeek && duration !== null && duration > 0)
  const bars = audio?.waveform?.length ? audio.waveform : previewWaveform
  const played = duration && duration > 0 ? Math.floor(elapsed / duration * bars.length) : audio ? 0 : 18

  function updatePreferences(next: AudioPreferences) {
    setPreferences(next)
    audio?.onPreferencesChange?.({ ...context, ...next })
  }

  return (
    <footer className="demo-reader-footer reader-audio-bar" aria-label="Reader audio">
      <div className="reader-audio-heading">
        <button type="button" className="reader-audio-play" aria-label={audio?.playing ? 'Pause page narration' : 'Play page narration'}
          onClick={() => audio ? audio.onTogglePlayback(request) : onUnavailable('Page narration will be available when voice-over is connected.')}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            {audio?.playing ? <path d="M7 5h4v14H7zm6 0h4v14h-4z" /> : <path d="M8 5.5a1 1 0 0 1 1.5-.86l10 6.5a1 1 0 0 1 0 1.72l-10 6.5A1 1 0 0 1 8 18.5z" />}
          </svg>
        </button>
        <div>
          <p>Listen to this page</p>
          <span>{formatAudioTime(elapsed)} / {formatAudioTime(duration)}</span>
        </div>
      </div>

      <div className="reader-audio-timeline">
        <div className="reader-audio-waveform" aria-hidden="true">
          {bars.map((height, index) => (
            <i key={index} data-played={index < played} style={{ height: Math.max(2, Math.min(36, height)) }} />
          ))}
        </div>
        {canSeek && (
          <input className="reader-audio-seek" type="range" aria-label="Audio position" min={0} max={duration ?? 0}
            step={0.1} value={Math.min(Math.max(0, elapsed), duration ?? 0)}
            onChange={(event) => audio?.onSeek?.(event.target.valueAsNumber)} />
        )}
      </div>

      <div className="reader-audio-controls">
        <label className="reader-audio-select">
          <select aria-label="Playback speed" value={preferences.rate}
            onChange={(event) => updatePreferences({ rate: Number(event.target.value), language })}>
            {playbackRates.map((rate) => <option key={rate} value={rate}>{rate}x</option>)}
          </select>
        </label>
        <label className="reader-audio-select reader-audio-language">
          <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z" /></svg>
          <select aria-label="Narration language" value={language}
            onChange={(event) => updatePreferences({ rate: preferences.rate, language: event.target.value })}>
            {languages.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
          <svg className="reader-audio-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
        </label>
        <button type="button" className="reader-audio-download" onClick={() => {
          if (audio?.onDownload) audio.onDownload(request)
          else onUnavailable('Audiobook download will be available when voice-over is connected.')
        }}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
          Download audiobook
        </button>
      </div>
    </footer>
  )
}
