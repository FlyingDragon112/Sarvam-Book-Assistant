type Point = { x: number; y: number } | null
type Listener = (point: Point) => void

const listeners = new Set<Listener>()
let stop: (() => void) | undefined
let current: Point = null

function start() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(any-pointer: fine)')
  let point: Point = null
  let frame = 0

  function publish() {
    frame = 0
    current = !reducedMotion.matches && finePointer.matches ? point : null
    listeners.forEach((listener) => listener(current))
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(publish) }
  function follow(event: PointerEvent) {
    if (event.pointerType === 'touch') return
    point = { x: event.clientX, y: event.clientY }
    schedule()
  }
  function reset() { point = null; schedule() }
  function visibility() { if (document.hidden) reset(); else schedule() }

  window.addEventListener('pointermove', follow, { passive: true })
  window.addEventListener('blur', reset)
  window.addEventListener('resize', schedule)
  window.addEventListener('scroll', schedule, true)
  document.addEventListener('mouseleave', reset)
  document.addEventListener('visibilitychange', visibility)
  reducedMotion.addEventListener('change', reset)
  finePointer.addEventListener('change', reset)

  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', follow)
    window.removeEventListener('blur', reset)
    window.removeEventListener('resize', schedule)
    window.removeEventListener('scroll', schedule, true)
    document.removeEventListener('mouseleave', reset)
    document.removeEventListener('visibilitychange', visibility)
    reducedMotion.removeEventListener('change', reset)
    finePointer.removeEventListener('change', reset)
    current = null
  }
}

/** Every mounted Miso shares one pointer listener and one animation frame. */
export function subscribeMisoPointer(listener: Listener) {
  listeners.add(listener)
  if (!stop) stop = start()
  listener(current)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) { stop?.(); stop = undefined }
  }
}
