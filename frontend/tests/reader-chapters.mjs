import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/readerChapters.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { readerChapters, chapterAt } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const block = (text, start, layoutTag = 'paragraph', sourcePage = 1) => ({
  id: start, text, start, layoutTag, sourcePage, heading: ['chapter-title', 'section-title', 'headline', 'sub-headline'].includes(layoutTag),
})
const blocks = [
  block('Sample Book', 0, 'chapter-title'),
  block('Contents', 15, 'headline'),
  block('Chapter I ........ 8', 30, 'section-title'),
  block('A short preface.', 60),
  block('Chapter I', 100, 'paragraph', 2),
  block('The Arrival', 115, 'chapter-title', 2),
  block('The story begins here.', 140, 'paragraph', 2),
  block('A small detail', 200, 'sub-headline', 3),
  block('Chapter 2 explains the observation.', 220, 'paragraph', 3),
  block('Chapter II: The Journey', 300, 'headline', 4),
  block('First steps', 330, 'section-title', 4),
  block('The journey continues.', 350, 'paragraph', 4),
  block('Chapter II: The Journey', 400, 'headline', 5),
  block('More of the same chapter.', 430, 'paragraph', 5),
]
const chapters = readerChapters(blocks, 'Sample Book')
assert.deepEqual(chapters.map((chapter) => chapter.label), ['Chapter I · The Arrival', 'Chapter II: The Journey'])
assert.equal(chapterAt(chapters, undefined), undefined)
assert.equal(chapterAt(chapters, { start: 60 }), undefined, 'No chapter should be invented for front matter')
assert.equal(chapterAt(chapters, { start: 100 }).label, 'Chapter I · The Arrival')
assert.equal(chapterAt(chapters, { start: 280 }).label, 'Chapter I · The Arrival', 'A later heading on the screen must not replace the chapter at the top')
assert.equal(chapterAt(chapters, { start: 300 }).label, 'Chapter II: The Journey')
assert.equal(chapterAt(chapters, { start: 355 }).label, chapterAt(chapters, { start: 370 }).label, 'Reflow offsets inside a chapter must keep its label')
assert.equal(chapterAt(chapters, { start: 500 }).label, 'Chapter II: The Journey')
assert.equal(chapterAt(readerChapters([...blocks, block('Chapter III', 600, 'chapter-title', 6)], 'Sample Book'), { start: 140 }).label,
  'Chapter I · The Arrival', 'Prefetched chapter markers must not advance the current chapter')
assert.equal(readerChapters([block('A clear unnumbered chapter', 0, 'chapter_title')], 'Book')[0].label, 'A clear unnumbered chapter')
assert.equal(readerChapters([block('अध्याय १', 0)], 'Book')[0].label, 'अध्याय १')
assert.deepEqual(readerChapters([block('Just body text.', 0), block('A section', 20, 'section-title')], 'Book'), [])
console.log('Chapter detection, front matter, cached markers, reflow, prefetch boundaries, running headings, and Indian-language chapter markers: passed')
