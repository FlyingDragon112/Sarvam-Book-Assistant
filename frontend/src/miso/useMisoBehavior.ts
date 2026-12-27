import { useEffect, useRef } from 'react'
import { getMisoGaze, isMisoHovered, MISO_HOVER, MISO_POSES, type MisoPose } from './misoConfig'
import { subscribeMisoPointer } from './misoPointer'

export function useMisoBehavior(pose: MisoPose, trackCursor: boolean, reactToHover: boolean) {
  const sprite = useRef<HTMLSpanElement>(null)
  const eyes = MISO_POSES[pose].eyes
  const tracking = trackCursor && eyes !== null

  useEffect(() => {
    const element = sprite.current
    if (!element || (!tracking && !reactToHover)) return
    let hovered = false
    let nextGiggleAt = 0
    let timer = 0
    const unsubscribe = subscribeMisoPointer((point) => {
      const bounds = element.getBoundingClientRect()
      if (tracking && eyes) {
        const gaze = getMisoGaze(point, bounds, eyes)
        element.style.setProperty('--miso-gaze-x', `${gaze.x}px`)
        element.style.setProperty('--miso-gaze-y', `${gaze.y}px`)
      }
      const nextHovered = reactToHover && isMisoHovered(point, bounds)
      if (nextHovered === hovered) return
      hovered = nextHovered
      if (hovered) {
        element.dataset.misoHover = 'true'
        if (Date.now() >= nextGiggleAt) {
          nextGiggleAt = Date.now() + MISO_HOVER.cooldown
          element.dataset.misoGiggling = 'true'
          window.clearTimeout(timer)
          timer = window.setTimeout(() => { delete element.dataset.misoGiggling }, MISO_HOVER.duration)
        }
      } else {
        window.clearTimeout(timer)
        delete element.dataset.misoHover
        delete element.dataset.misoGiggling
      }
    })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      delete element.dataset.misoHover
      delete element.dataset.misoGiggling
      element.style.removeProperty('--miso-gaze-x')
      element.style.removeProperty('--miso-gaze-y')
    }
  }, [tracking, eyes, reactToHover])

  return { sprite, tracking, eyes }
}
