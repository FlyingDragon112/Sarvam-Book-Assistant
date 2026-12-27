import type { CSSProperties } from 'react'
import misoReading from './assets/miso-reading.png'
import misoLibrarian from './assets/miso-librarian.png'
import fluffyReading from './assets/fluffy-reading.png'
import fluffyLibrarian from './assets/fluffy-librarian.png'
import misoWearables from './assets/miso-wearables.png'
import fluffyWearables from './assets/fluffy-wearables.png'
import { petAccessories, readingPets, useReadingPet, type PetId } from './petContext'
import { getMisoHoverFrames, MISO_DEFAULTS, MISO_HOVER, MISO_POSES, type MisoPose } from './miso/misoConfig'
import { useMisoBehavior } from './miso/useMisoBehavior'
import './MisoSprite.css'

export type { MisoPose } from './miso/misoConfig'
export type MisoSpriteProps = {
  pet?: PetId
  pose?: MisoPose
  size?: number
  trackCursor?: boolean
  reactToHover?: boolean
  className?: string
  label?: string
}

/** Shared mascot: pages choose placement and pose, not pointer behavior. */
export default function MisoSprite({ pet, pose = MISO_DEFAULTS.pose, size = MISO_DEFAULTS.size,
  trackCursor = MISO_DEFAULTS.trackCursor, reactToHover = MISO_DEFAULTS.reactToHover, className = '', label }: MisoSpriteProps) {
  const { petId, outfits } = useReadingPet()
  const character = pet ?? petId
  const fluffyNotes = character === 'fluffy' && pose === 'note-buddy'
  const spritePose = fluffyNotes ? 'word-buddy' : pose
  const config = MISO_POSES[spritePose]
  const description = fluffyNotes ? 'sitting with floppy ears' : config.description
  const { sprite, tracking, eyes } = useMisoBehavior(spritePose, trackCursor, reactToHover)
  const actualSize = Number.isFinite(size) && size > 0 ? size : MISO_DEFAULTS.size
  const librarian = pose === 'librarian' || pose === 'librarian-asleep'
  const hoverFrames = getMisoHoverFrames(pose)
  const artwork = character === 'fluffy'
    ? (librarian ? fluffyLibrarian : fluffyReading)
    : (librarian ? misoLibrarian : misoReading)
  const wearables = character === 'fluffy' ? fluffyWearables : misoWearables
  const outfit = outfits[character]
  const style = {
    backgroundImage: `url(${artwork})`, '--miso-frame-count': librarian ? 7 : 12, '--miso-size': `${actualSize}px`, '--miso-frame': config.frame,
    '--miso-eye-left': eyes?.left ?? 0, '--miso-eye-right': eyes?.right ?? 0,
    '--miso-eye-top': eyes?.top ?? 0, '--miso-eye-width': eyes?.width ?? 0, '--miso-eye-height': eyes?.height ?? 0,
    '--miso-hover-frame': hoverFrames.frame, '--miso-giggle-frame': hoverFrames.alternateFrame,
    '--miso-giggle-duration': `${MISO_HOVER.duration}ms`,
    '--miso-blush-left': MISO_HOVER.blush.left, '--miso-blush-right': MISO_HOVER.blush.right,
    '--miso-blush-top': MISO_HOVER.blush.top, '--miso-blush-width': MISO_HOVER.blush.width,
    '--miso-blush-height': MISO_HOVER.blush.height,
  } as CSSProperties

  return <span ref={sprite} className={`miso-reading ${className}`.trim()} data-pose={pose} data-pet={character}
    data-size={actualSize} data-track-cursor={tracking || undefined} role="img" aria-label={label ?? `${readingPets[character].name} ${description}`} style={style}>
    {tracking && <span className="miso-tracking-eyes" aria-hidden="true">
      <span className="miso-tracking-eye miso-tracking-eye-left"><i /></span>
      <span className="miso-tracking-eye miso-tracking-eye-right"><i /></span>
    </span>}
    {reactToHover && <span className="miso-blush" aria-hidden="true"><i /><i /></span>}
    {reactToHover && <span className="miso-hearts" aria-hidden="true"><i /><i /><i /></span>}
    {petAccessories.map(({ id }, row) => outfit.includes(id) && (
      <span key={id} className="miso-wearable" data-accessory={id} aria-hidden="true" style={{
        backgroundImage: `url(${wearables})`,
        backgroundPositionY: `calc(var(--miso-size) * -${row + (librarian ? petAccessories.length : 0)})`,
      }} />
    ))}
  </span>
}
