import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { trackLocalSession, type ReadingSession } from './readingSessions'

type Phase = 'idle' | 'running' | 'paused' | 'complete'
type ActiveTimer = {
  startedAt: string
  plannedMs: number
  remainingMs: number
  resumedAt: number | null
  pages: Set<number>
}

export type TimerSummary = ReadingSession & { streak: number; sync: 'local' | 'pending' | 'saved' | 'failed' | 'unavailable' }

function remaining(timer: ActiveTimer) {
  return Math.max(0, timer.remainingMs - (timer.resumedAt === null ? 0 : performance.now() - timer.resumedAt))
}

export function useReadingTimer(bookId: string, owner: string, saveSession?: (session: ReadingSession) => Promise<void>) {
  const active = useRef<ActiveTimer | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(25 * 60)
  const [summary, setSummary] = useState<TimerSummary | null>(null)

  function finish(completed: boolean) {
    const timer = active.current
    if (!timer) return
    active.current = null
    const left = completed ? 0 : remaining(timer)
    const session: ReadingSession = {
      bookId,
      startedAt: timer.startedAt,
      endedAt: new Date().toISOString(),
      plannedSeconds: timer.plannedMs / 1000,
      activeSeconds: Math.floor((timer.plannedMs - left) / 1000),
      sourcePagesRead: timer.pages.size,
      completed,
    }
    setPhase(completed ? 'complete' : 'idle')
    if (completed) setSeconds(0)
    if (!session.activeSeconds) return

    const { streak, storedLocally } = trackLocalSession(owner, session)
    if (completed) setSummary({ ...session, streak, sync: saveSession ? 'pending' : storedLocally ? 'local' : 'unavailable' })
    if (saveSession) {
      void saveSession(session).then(() => {
        if (completed) setSummary((current) => current?.endedAt === session.endedAt ? { ...current, sync: 'saved' } : current)
      }).catch(() => {
        if (completed) setSummary((current) => current?.endedAt === session.endedAt
          ? { ...current, sync: storedLocally ? 'failed' : 'unavailable' } : current)
      })
    }
  }

  function start(minutes: number, sourcePages: number[]) {
    if (active.current) return
    const plannedMs = minutes * 60_000
    active.current = {
      startedAt: new Date().toISOString(), plannedMs, remainingMs: plannedMs,
      resumedAt: performance.now(), pages: new Set(sourcePages),
    }
    setSeconds(plannedMs / 1000)
    setSummary(null)
    setPhase('running')
  }

  function pause() {
    const timer = active.current
    if (!timer || timer.resumedAt === null) return
    const left = remaining(timer)
    if (!left) {
      finish(true)
      return
    }
    timer.remainingMs = left
    timer.resumedAt = null
    setSeconds(Math.ceil(left / 1000))
    setPhase('paused')
  }

  function resume(sourcePages: number[]) {
    const timer = active.current
    if (!timer || timer.resumedAt !== null) return
    timer.resumedAt = performance.now()
    sourcePages.forEach((page) => timer.pages.add(page))
    setPhase('running')
  }

  function recordPages(sourcePages: number[]) {
    const timer = active.current
    if (timer && timer.resumedAt !== null) sourcePages.forEach((page) => timer.pages.add(page))
  }

  const tick = useEffectEvent(() => {
    const timer = active.current
    if (!timer || timer.resumedAt === null) return
    const left = remaining(timer)
    if (left === 0) finish(true)
    else setSeconds(Math.ceil(left / 1000))
  })
  const pauseWhenHidden = useEffectEvent(() => {
    if (document.hidden) pause()
  })
  const finishOnExit = useEffectEvent(() => finish(false))

  useEffect(() => {
    if (phase !== 'running') return
    const interval = window.setInterval(() => tick(), 250)
    document.addEventListener('visibilitychange', pauseWhenHidden)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', pauseWhenHidden)
    }
  }, [phase])

  useEffect(() => {
    function endSession() { finishOnExit() }
    window.addEventListener('pagehide', endSession)
    return () => {
      window.removeEventListener('pagehide', endSession)
      finishOnExit()
    }
  }, [])

  function dismissSummary() {
    setSummary(null)
    setPhase('idle')
  }

  return { phase, seconds, summary, start, pause, resume, recordPages, finish, dismissSummary }
}
