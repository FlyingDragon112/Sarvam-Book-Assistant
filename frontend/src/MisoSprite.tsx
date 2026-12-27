import type { CSSProperties } from 'react'
import misoReading from './assets/miso-reading.png'
import { MISO_DEFAULTS, MISO_HOVER, MISO_POSES, type MisoPose } from './miso/misoConfig'
import { useMisoBehavior } from './miso/useMisoBehavior'
import './MisoSprite.css'

export type { MisoPose } from './miso/misoConfig'
export type MisoSpriteProps = {
  pose?: MisoPose
  size?: number
  trackCursor?: boolean
  reactToHover?: boolean
  className?: string
  label?: string
}

/** Shared mascot: pages choose placement and pose, not pointer behavior. */
export default function MisoSprite({ pose = MISO_DEFAULTS.pose, size = MISO_DEFAULTS.size,
  trackCursor = MISO_DEFAULTS.trackCursor, reactToHover = MISO_DEFAULTS.reactToHover, className = '', label }: MisoSpriteProps) {
  const config = MISO_POSES[pose]
  const { sprite, tracking, eyes } = useMisoBehavior(pose, trackCursor, reactToHover)
  const actualSize = Number.isFinite(size) && size > 0 ? size : MISO_DEFAULTS.size
  const style = {
    backgroundImage: `url(${misoReading})`, '--miso-size': `${actualSize}px`, '--miso-frame': config.frame,
    '--miso-eye-left': eyes?.left ?? 0, '--miso-eye-right': eyes?.right ?? 0,
    '--miso-eye-top': eyes?.top ?? 0, '--miso-eye-width': eyes?.width ?? 0, '--miso-eye-height': eyes?.height ?? 0,
    '--miso-hover-frame': MISO_HOVER.frame, '--miso-giggle-frame': MISO_HOVER.alternateFrame,
    '--miso-giggle-duration': `${MISO_HOVER.duration}ms`,
    '--miso-blush-left': MISO_HOVER.blush.left, '--miso-blush-right': MISO_HOVER.blush.right,
    '--miso-blush-top': MISO_HOVER.blush.top, '--miso-blush-width': MISO_HOVER.blush.width,
    '--miso-blush-height': MISO_HOVER.blush.height,
  } as CSSProperties

  return <span ref={sprite} className={`miso-reading ${className}`.trim()} data-pose={pose}
    data-size={actualSize} data-track-cursor={tracking || undefined} role="img" aria-label={label ?? config.label} style={style}>
    {tracking && <span className="miso-tracking-eyes" aria-hidden="true">
      <span className="miso-tracking-eye miso-tracking-eye-left"><i /></span>
      <span className="miso-tracking-eye miso-tracking-eye-right"><i /></span>
    </span>}
    {reactToHover && <span className="miso-blush" aria-hidden="true"><i /><i /></span>}
  </span>
}
