import type { ReaderBlock, ReaderFragment } from './readerPagination'

export type ReaderChapter = { label: string; start: number; sourcePage: number }
const chapterPrefix = /^(?:chapter|chap\.?|अध्याय|অধ্যায়|அத்தியாயம்|అధ్యాయం|ಅಧ್ಯಾಯ|അധ്യായം|પ્રકરણ|ਪਾਠ|ଅଧ୍ୟାୟ)\s+(?:\p{N}+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?=$|[\s:：.\-–—])/iu
const normalise = (value: string) => value.replace(/\s+/gu, ' ').trim()
const identity = (value: string) => normalise(value).toLocaleLowerCase()

/** Read chapter markers already stored by Parse; never infer from prefetched page counts. */
export function readerChapters(blocks: ReaderBlock[], bookTitle: string): ReaderChapter[] {
  const chapters: ReaderChapter[] = []
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index]
    const label = normalise(block.text)
    const tag = block.layoutTag?.toLowerCase().replaceAll('_', '-')
    if (!label || label.length > 180 || identity(label) === identity(bookTitle)) continue
    if (tag === 'table' || /\.{2,}|…/u.test(label)) continue // Contents rows are not chapter starts.
    const numberMatch = chapterPrefix.exec(label)
    const numbered = Boolean(numberMatch)
    const numberOnly = Boolean(numberMatch && /^\s*[:：.\-–—]?\s*$/u.test(label.slice(numberMatch[0].length)))
    const explicit = tag === 'chapter-title'
    // Untagged, short standalone chapter markers support older cached Parse pages.
    const standalone = numberOnly
    if (!explicit && !(numbered && (block.heading || standalone))) continue
    let display = label
    const next = blocks[index + 1]
    if (numberOnly && next?.heading && !chapterPrefix.test(normalise(next.text))
      && identity(next.text) !== identity(bookTitle) && normalise(next.text).length <= 100
      && next.sourcePage <= block.sourcePage + 1) {
      display = `${label} · ${normalise(next.text)}`
      // A separate chapter title immediately after its number is one chapter.
      index++
    }
    if (identity(chapters.at(-1)?.label ?? '') === identity(display)) continue
    chapters.push({ label: display, start: block.start, sourcePage: block.sourcePage })
  }
  return chapters
}

export function chapterAt(chapters: ReaderChapter[], firstVisible: Pick<ReaderFragment, 'start'> | undefined) {
  if (!firstVisible) return undefined
  let current: ReaderChapter | undefined
  for (const chapter of chapters) {
    if (chapter.start > firstVisible.start) break
    current = chapter
  }
  return current
}
