import { useEffect, useRef, useState } from 'react'
import { lineHeights, type LineSpacing } from './readerPagination'
import type { TimerSummary, useReadingTimer } from './useReadingTimer'
import './ReaderControls.css'

type ControlsProps = {
  timer: ReturnType<typeof useReadingTimer>
  sourcePages: number[]
  fontSize: number
  brightness: number
  spacing: LineSpacing
  dark: boolean
  focus: boolean
  onFontSize: (size: number) => void
  onBrightness: (level: number) => void
  onSpacing: (spacing: LineSpacing) => void
  onTheme: (dark: boolean) => void
  onFocus: () => void
}

const presets = [10, 25, 45] as const

function BookIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1 2-2 5-2 9-1V5c-4-1-7-1-9 1v14" /></svg>
}

export function ReaderToolbar({ timer, sourcePages, fontSize, brightness, spacing, dark, focus,
  onFontSize, onBrightness, onSpacing, onTheme, onFocus }: ControlsProps) {
  const [menu, setMenu] = useState<'timer' | 'display' | null>(null)
  const [preset, setPreset] = useState<(typeof presets)[number] | 'custom'>(25)
  const [custom, setCustom] = useState('25')
  const anchor = useRef<HTMLDivElement>(null)
  const minutes = preset === 'custom' ? Number(custom) : preset
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 180
  const inProgress = timer.phase === 'running' || timer.phase === 'paused'
  const seconds = timer.phase === 'idle' ? (valid ? minutes : 25) * 60 : timer.seconds
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  useEffect(() => {
    if (!menu) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setMenu(null)
    }
    function dismissWithEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(null)
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissWithEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissWithEscape)
    }
  }, [menu])

  return (
    <div className="reader-toolbar" ref={anchor}>
      <button type="button" className="demo-pill reader-timer-toggle" aria-label={`Focus timer, ${clock}`}
        aria-expanded={menu === 'timer'} onClick={() => setMenu(menu === 'timer' ? null : 'timer')}>
        <span aria-hidden="true">◷</span> {clock}
      </button>
      <button type="button" className="demo-pill reader-display-toggle" aria-label="Display settings" title="Display settings"
        aria-expanded={menu === 'display'} onClick={() => setMenu(menu === 'display' ? null : 'display')}>
        {menu === 'display' ? 'Aa' : <BookIcon />}
      </button>
      <button type="button" className="demo-pill reader-focus-toggle" aria-label={focus ? 'Exit focus' : 'Enter focus mode'}
        title={focus ? 'Exit focus' : 'Focus mode'} onClick={onFocus}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" /></svg>
        {focus && <span>Exit focus</span>}
      </button>

      {menu === 'timer' && (
        <section className="reader-toolbar-popover reader-timer-menu" aria-labelledby="reader-timer-heading">
          <div className="reader-popover-heading">
            <h2 id="reader-timer-heading">Focus timer</h2>
            <span>{timer.phase === 'idle' ? 'Ready' : timer.phase}</span>
          </div>
          <div className="reader-popover-options" role="group" aria-label="Reading duration">
            {presets.map((minutes) => <button key={minutes} type="button" className="demo-pill"
              disabled={inProgress} aria-pressed={preset === minutes} onClick={() => setPreset(minutes)}>{minutes} min</button>)}
            <button type="button" className="demo-pill" disabled={inProgress} aria-pressed={preset === 'custom'}
              onClick={() => setPreset('custom')}>Custom</button>
          </div>
          {preset === 'custom' && (
            <label className="reader-custom-time">Minutes
              <input type="number" min={1} max={180} step={1} value={custom} disabled={inProgress}
                onChange={(event) => setCustom(event.target.value)} />
            </label>
          )}
          <div className="reader-popover-options">
            {inProgress && (
              <button type="button" className="demo-pill" onClick={() => { timer.finish(false); setMenu(null) }}>End session</button>
            )}
            <button type="button" className="demo-primary reader-timer-action" disabled={!valid || timer.phase === 'complete'}
              onClick={() => {
                if (timer.phase === 'running') timer.pause()
                else if (timer.phase === 'paused') timer.resume(sourcePages)
                else timer.start(minutes, sourcePages)
                setMenu(null)
              }}>
              {timer.phase === 'running' ? 'Pause' : timer.phase === 'paused' ? 'Resume' : 'Start reading'}
            </button>
          </div>
        </section>
      )}

      {menu === 'display' && (
        <section className="reader-toolbar-popover" aria-labelledby="reader-display-heading">
          <div className="reader-popover-heading">
            <h2 id="reader-display-heading">Display settings</h2>
            <button type="button" className="reader-popover-close" aria-label="Close display settings" onClick={() => setMenu(null)}>×</button>
          </div>
          <label className="reader-display-range">
            <span>Text size <output>{fontSize}px</output></span>
            <input aria-label="Reading text size" type="range" min={15} max={30} value={fontSize}
              onChange={(event) => onFontSize(event.target.valueAsNumber)} />
          </label>
          <div className="reader-display-options" role="group" aria-label="Line spacing">
            <span>Line spacing</span>
            <div className="reader-popover-options">
              {(Object.keys(lineHeights) as LineSpacing[]).map((option) => (
                <button key={option} type="button" className="demo-pill" aria-pressed={spacing === option}
                  onClick={() => onSpacing(option)}>{option}</button>
              ))}
            </div>
          </div>
          <label className="reader-display-range">
            <span>Brightness <output>{brightness}%</output></span>
            <input aria-label="Reading brightness" type="range" min={45} max={100} value={brightness}
              onChange={(event) => onBrightness(event.target.valueAsNumber)} />
          </label>
          <div className="reader-display-options" role="group" aria-label="Theme">
            <span>Theme</span>
            <div className="reader-popover-options">
              <button type="button" className="demo-pill" aria-pressed={!dark} onClick={() => onTheme(false)}>Light</button>
              <button type="button" className="demo-pill" aria-pressed={dark} onClick={() => onTheme(true)}>Dark</button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

export function ReadingTimerSummary({ summary, onBreak, onContinue }: {
  summary: TimerSummary
  onBreak: () => void
  onContinue: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const minutes = summary.plannedSeconds / 60

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog ref={dialog} className="reader-timer-summary" aria-labelledby="reader-summary-heading"
      onCancel={(event) => { event.preventDefault(); onContinue() }}>
      <div className="reader-summary-icon" aria-hidden="true">✓</div>
      <h2 id="reader-summary-heading">{minutes} {minutes === 1 ? 'minute' : 'minutes'} done!</h2>
      <p>{summary.sourcePagesRead} {summary.sourcePagesRead === 1 ? 'source page' : 'source pages'} read · {summary.streak} day streak</p>
      {summary.sync === 'pending' && <p className="reader-summary-status" role="status">Saving your session…</p>}
      {summary.sync === 'failed' && <p className="reader-summary-status" role="status">Saved in this browser. Account sync failed.</p>}
      {summary.sync === 'unavailable' && <p className="reader-summary-status" role="status">Couldn’t save this session.</p>}
      <div className="reader-summary-actions">
        <button type="button" className="demo-pill" onClick={onBreak}>Take a break</button>
        <button type="button" className="demo-primary" onClick={onContinue}>Keep reading</button>
      </div>
    </dialog>
  )
}
