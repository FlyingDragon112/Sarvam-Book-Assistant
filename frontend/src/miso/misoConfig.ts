export const MISO_DEFAULTS = { size: 128, pose: 'reading', trackCursor: true, reactToHover: true } as const
export const MISO_HOVER = {
  frame: 10, alternateFrame: 11, duration: 720, cooldown: 1800,
  hitbox: { left: 12, top: 12, right: 114, bottom: 120 },
  blush: { left: 28, right: 76, top: 62, width: 12, height: 6 },
} as const

export type MisoEyes = { left: number; right: number; top: number; width: number; height: number }
const readingEyes: MisoEyes = { left: 30, right: 66, top: 46, width: 18, height: 18 }
const raisedEyes: MisoEyes = { ...readingEyes, top: 42 }
const listeningEyes: MisoEyes = { ...readingEyes, top: 44 }

export const MISO_POSES = {
  librarian: { frame: 0, eyes: readingEyes, description: 'sitting on her stack of books' },
  'librarian-asleep': { frame: 6, eyes: null, description: 'curled up asleep on her stack of books' },
  reading: { frame: 0, eyes: readingEyes, description: 'reading an open book' },
  'looking-up': { frame: 7, eyes: raisedEyes, description: 'looking up from her book' },
  listening: { frame: 8, eyes: listeningEyes, description: 'listening with her ears perked up' },
  celebrating: { frame: 10, eyes: null, description: 'smiling and celebrating a finished reading timer' },
  'note-buddy': { frame: 8, eyes: listeningEyes, description: 'sitting with her ears perked up' },
  'highlight-buddy': { frame: 7, eyes: raisedEyes, description: 'looking up from her book' },
  'word-buddy': { frame: 4, eyes: readingEyes, description: 'sitting with her tail curled' },
  happy: { frame: 10, eyes: null, description: 'smiling with her book' },
} as const

export type MisoPose = keyof typeof MISO_POSES

export function getMisoHoverFrames(pose: MisoPose) {
  // Librarian artwork has seven columns; reading artwork has twelve.
  return pose === 'librarian' || pose === 'librarian-asleep'
    ? { frame: 0, alternateFrame: 1 }
    : { frame: MISO_HOVER.frame, alternateFrame: MISO_HOVER.alternateFrame }
}

export function isMisoHovered(point: { x: number; y: number } | null,
  bounds: { left: number; top: number; width: number; height: number }) {
  if (!point || bounds.width <= 0 || bounds.height <= 0) return false
  const x = (point.x - bounds.left) / bounds.width * 128
  const y = (point.y - bounds.top) / bounds.height * 128
  return x >= MISO_HOVER.hitbox.left && x <= MISO_HOVER.hitbox.right
    && y >= MISO_HOVER.hitbox.top && y <= MISO_HOVER.hitbox.bottom
}

export function getMisoGaze(point: { x: number; y: number } | null,
  bounds: { left: number; top: number; width: number; height: number }, eyes: MisoEyes) {
  if (!point || !bounds.width || !bounds.height) return { x: 0, y: 0 }
  const scale = bounds.width / 128
  const centerX = (eyes.left + eyes.right + eyes.width) / 2
  const centerY = eyes.top + eyes.height / 2
  const dx = point.x - (bounds.left + centerX / 128 * bounds.width)
  const dy = point.y - (bounds.top + centerY / 128 * bounds.height)
  const distance = Math.max(80 * scale, Math.hypot(dx, dy))
  return { x: Math.round(dx / distance * 3) * scale, y: Math.round(dy / distance * 2) * scale }
}
