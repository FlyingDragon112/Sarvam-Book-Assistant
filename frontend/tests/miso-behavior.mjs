import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

async function importTypeScript(relative) {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const { getMisoGaze, getMisoHoverFrames, isMisoHovered, MISO_POSES, MISO_DEFAULTS } = await importTypeScript('../src/miso/misoConfig.ts')
for (const pose of Object.keys(MISO_POSES)) {
  const count = pose.startsWith('librarian') ? 7 : 12
  const hover = getMisoHoverFrames(pose)
  for (const frame of [hover.frame, hover.alternateFrame]) {
    assert.ok(Number.isInteger(frame) && frame >= 0 && frame < count, `${pose}: hover must stay within its sprite sheet`)
  }
}
assert.equal(MISO_DEFAULTS.trackCursor, true)
assert.equal(MISO_DEFAULTS.reactToHover, true)
const eyes = MISO_POSES.reading.eyes
const bounds = { left: 100, top: 100, width: 128, height: 128 }
const center = { x: 157, y: 155 }
assert.deepEqual(getMisoGaze(center, bounds, eyes), { x: 0, y: 0 })
assert.deepEqual(getMisoGaze(null, bounds, eyes), { x: 0, y: 0 })
assert.equal(getMisoGaze({ x: -10000, y: 155 }, bounds, eyes).x, -3)
assert.equal(getMisoGaze({ x: 10000, y: 155 }, bounds, eyes).x, 3)
assert.equal(getMisoGaze({ x: 157, y: 10000 }, bounds, eyes).y, 2)
assert.equal(getMisoGaze({ x: 20000, y: 310 }, { left: 200, top: 200, width: 256, height: 256 }, eyes).x, 6)
assert.notEqual(MISO_POSES['looking-up'].eyes.top, eyes.top)
assert.equal(MISO_POSES.celebrating.eyes, null)
assert.equal(isMisoHovered(center, bounds), true)
assert.equal(isMisoHovered({ x: 100, y: 100 }, bounds), false, 'Transparent sprite margins must not trigger a reaction')
assert.equal(isMisoHovered({ x: 300, y: 300 }, bounds), false)
assert.equal(isMisoHovered(null, bounds), false, 'Pointer exit and reduced motion must clear the reaction')
assert.equal(isMisoHovered({ x: 314, y: 310 }, { left: 200, top: 200, width: 256, height: 256 }), true)
assert.equal(isMisoHovered(center, { ...bounds, width: 0, height: 0 }), false)

class Surface extends EventTarget {
  counts = new Map()
  addEventListener(type, listener, options) { super.addEventListener(type, listener, options); this.counts.set(type, (this.counts.get(type) ?? 0) + 1) }
  removeEventListener(type, listener, options) { super.removeEventListener(type, listener, options); this.counts.set(type, this.counts.get(type) - 1) }
}
const original = { window: globalThis.window, document: globalThis.document,
  requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame }
const reduced = Object.assign(new EventTarget(), { matches: false })
const fine = Object.assign(new EventTarget(), { matches: true })
const window = new Surface()
window.matchMedia = (query) => query.includes('reduced-motion') ? reduced : fine
const document = Object.assign(new Surface(), { hidden: false })
const frames = new Map()
let frameId = 0
Object.assign(globalThis, { window, document,
  requestAnimationFrame: (callback) => { frames.set(++frameId, callback); return frameId },
  cancelAnimationFrame: (id) => frames.delete(id) })
function flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach((callback) => callback()) }
try {
  const { subscribeMisoPointer } = await importTypeScript('../src/miso/misoPointer.ts')
  const first = []
  const second = []
  const stopFirst = subscribeMisoPointer((point) => first.push(point))
  const stopSecond = subscribeMisoPointer((point) => second.push(point))
  assert.equal(window.counts.get('pointermove'), 1, 'All avatars must share one pointer listener')
  window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 25, clientY: 50 }))
  window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 30, clientY: 60 }))
  assert.equal(frames.size, 1, 'Pointer events must be coalesced into one frame')
  flush()
  assert.deepEqual(first.at(-1), { x: 30, y: 60 })
  assert.deepEqual(second.at(-1), first.at(-1))
  window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'touch', clientX: 1, clientY: 2 }))
  assert.equal(frames.size, 0, 'Touch must not drive eye tracking')
  reduced.matches = true
  reduced.dispatchEvent(new Event('change'))
  flush()
  assert.equal(first.at(-1), null)
  assert.equal(second.at(-1), null)
  stopFirst()
  assert.equal(window.counts.get('pointermove'), 1)
  stopSecond()
  assert.equal(window.counts.get('pointermove'), 0, 'Last avatar must clean up shared listeners')
  assert.equal(frames.size, 0)
  console.log('Miso shared pointer behavior, scale-aware gaze/hover, pose geometry, reduced motion, touch handling, and cleanup: passed')
} finally {
  Object.assign(globalThis, original)
}
