import misoReading from './assets/miso-reading.png'
import './MisoSprite.css'

const misoLabels = {
  reading: 'Miso, a black cat with a coral scarf, reading an open book',
  'looking-up': 'Miso looking up from her book',
  listening: 'Miso listening with her ears perked up',
  celebrating: 'Miso smiling and celebrating a finished reading timer',
  'note-buddy': 'Miso sitting with her ears perked up',
  'highlight-buddy': 'Miso looking up from her book',
  'word-buddy': 'Miso sitting with her tail curled',
  happy: 'Miso smiling with her book',
}

export type MisoPose = keyof typeof misoLabels

export default function MisoSprite({ pose, size }: { pose: MisoPose; size: 128 }) {
  return <span className="miso-reading" data-pose={pose} data-size={size} role="img" aria-label={misoLabels[pose]}
    style={{ backgroundImage: `url(${misoReading})` }} />
}
