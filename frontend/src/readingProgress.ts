import type { ReadCursor } from './apiClient'

export function furthestReadCursor(a: ReadCursor | undefined, b: ReadCursor | undefined): ReadCursor | undefined {
  if (!a) return b
  if (!b) return a
  const first = [a.source_page, Number(a.block_id.split('-b')[1]), a.offset]
  const second = [b.source_page, Number(b.block_id.split('-b')[1]), b.offset]
  for (let index = 0; index < first.length; index++) {
    if (first[index] !== second[index]) return first[index] > second[index] ? a : b
  }
  return a
}
