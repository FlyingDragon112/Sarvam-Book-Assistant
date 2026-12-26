import type { Book } from './libraryStore'

export const demoPages = [
  {
    heading: 'Chapter 3: The Brass Astrolabe',
    paragraphs: [
      'Mira climbed the clocktower stairs as the last fishing boats returned to the harbor. Above her, the great clock counted a minute that seemed to last longer than any other.',
      'Her grandfather had left a cedar chest beneath the eastern window. Inside, folded linen concealed the instrument he had carried on every voyage.',
      'She set the chest on the floor and listened to the rain. Somewhere below, the lighthouse bell answered the clock.',
    ],
  },
  {
    heading: 'Chapter 3: The Brass Astrolabe',
    paragraphs: [
      'Rain tapped lightly against the high arched windows of the clocktower as Mira knelt beside the cedar chest. The air smelled of old paper, lamp oil, and salt drifting up from the harbor below.',
      'Wrapped in faded indigo linen lay a palm-sized brass astrolabe, its outer ring still warm as though someone had held it minutes before. Along the inner rim, tiny star notches aligned with the harbor lighthouse when she tilted it toward the east.',
      'She turned the dial one click, and a thin strip of vellum slipped from the hollow spindle. Her grandfather’s handwriting was unmistakable: three coordinates, a date in late October, and a single word—listen.',
      'Downstairs, the great pendulum swung through the half-hour, sending a gentle hum through the floorboards beneath her boots.',
    ],
  },
  {
    heading: 'Chapter 3: The Brass Astrolabe',
    paragraphs: [
      'Mira held the vellum to the window. The numbers made a path across the bay, past the familiar channel and into the pale stretch of water her grandfather had never marked on his maps.',
      'When the tide turned, the brass ring shifted beneath her thumb. A single notch caught the light, pointing toward a small island beyond the breakwater.',
      'She folded the instructions into her coat. For the first time since he had left, the harbor looked less like an ending and more like a beginning.',
    ],
  },
]

export function createDemoBook(owner: string): Book {
  return {
    id: `demo-lantern-${owner}`, owner, title: "The Lantern Keeper's Almanac",
    isDemo: true, file: new File([], 'demo.txt', { type: 'text/plain' }),
    pageCount: demoPages.length, page: 2, addedAt: Date.now(), lastReadAt: Date.now(),
    finished: false, readingDays: [],
    notes: {},
  }
}
