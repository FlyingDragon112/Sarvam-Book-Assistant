import { demoPages } from './demoBook'

export const lineHeights = { Compact: 1.45, Normal: 1.7, Relaxed: 1.95 }
export type LineSpacing = keyof typeof lineHeights

export type ReaderBlock = { id: number; anchorId?: string; sourcePage: number; text: string; start: number; heading: boolean; layoutTag?: string }
export type ReaderFragment = ReaderBlock & { blockOffset: number; end: number }
export type ReaderPage = { fragments: ReaderFragment[]; start: number; end: number }

let offset = 0
export const readerBlocks: ReaderBlock[] = demoPages.flatMap((page, index) => {
  const texts = index === 0 ? [page.heading, ...page.paragraphs] : page.paragraphs
  return texts.map((text, item) => {
    const block = { id: offset, sourcePage: index + 1, text, start: offset, heading: index === 0 && item === 0 }
    offset += text.length + 1
    return block
  })
})

/** Measure actual browser typography and split at word boundaries, never dropping text. */
export function paginateReader(width: number, height: number, fontSize: number, blocks: ReaderBlock[] = readerBlocks, lineHeight = 1.7): ReaderPage[] {
  const measure = document.createElement('article')
  measure.className = 'demo-prose demo-pagination-measure'
  Object.assign(measure.style, { width: `${width}px`, fontSize: `${fontSize}px`, lineHeight })
  document.body.append(measure)
  const pages: ReaderPage[] = []
  let fragments: ReaderFragment[] = []
  const finishPage = () => {
    if (!fragments.length) return
    pages.push({ fragments, start: fragments[0].start, end: fragments[fragments.length - 1].end })
    fragments = []
    measure.replaceChildren()
  }
  try {
    for (const block of blocks) {
      let consumed = 0
      while (consumed < block.text.length) {
        const element = document.createElement(block.heading ? 'h1' : 'p')
        measure.append(element)
        const remaining = block.text.slice(consumed)
        const boundaries = [...remaining.matchAll(/\S+\s*/gu)].map((match) => match.index + match[0].length)
        let low = 0
        let high = boundaries.length
        while (low < high) {
          const middle = Math.ceil((low + high) / 2)
          element.textContent = remaining.slice(0, boundaries[middle - 1])
          const fits = measure.getBoundingClientRect().height <= height - 3
          if (fits) low = middle
          else high = middle - 1
        }
        if (low === 0 && fragments.length) {
          element.remove()
          finishPage()
          continue
        }
        // A single word is the smallest unit; CSS wraps unusually long words.
        const count = boundaries[Math.max(0, low - 1)] ?? remaining.length
        element.textContent = remaining.slice(0, count)
        fragments.push({ ...block, text: element.textContent, blockOffset: consumed,
          start: block.start + consumed, end: block.start + consumed + count })
        consumed += count
        if (consumed < block.text.length) finishPage()
      }
    }
    finishPage()
    return pages
  } finally {
    measure.remove()
  }
}
