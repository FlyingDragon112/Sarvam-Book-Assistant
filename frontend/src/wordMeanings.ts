import { authenticatedReaderRequest } from './apiClient'

export const explanationLanguages = [
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ' },
] as const

export const meaningLanguages = [{ code: 'en', name: 'English', native: 'English' }, ...explanationLanguages] as const
export type ExplanationLanguage = (typeof meaningLanguages)[number]['code']
export type Translation = { term: string; explanation: string; example?: string }

export type WordMeaning = {
  word: string
  meaning: string
  translations: Partial<Record<ExplanationLanguage, Translation>>
}

export type SavedWord = WordMeaning & { id?: string; page: number }
export type WordLookupRequest = { word: string; page: number; context?: string; language?: ExplanationLanguage }
export type WordLookup = (request: WordLookupRequest, signal: AbortSignal) => Promise<WordMeaning | null>

const previewDefinitions: Record<string, Omit<WordMeaning, 'word'>> = {
  astrolabe: {
    meaning: 'An old instrument used to measure the height of stars and help navigators find their position.',
    translations: {
      hi: { term: 'खगोल-यंत्र', explanation: 'तारों की ऊँचाई नापने और दिशा जानने के लिए इस्तेमाल किया जाने वाला पुराना यंत्र।', example: 'नाविक ने तारों की ऊँचाई नापने के लिए एस्ट्रोलैब का इस्तेमाल किया।' },
      bn: { term: 'অ্যাস্ট্রোল্যাব', explanation: 'তারার উচ্চতা মেপে অবস্থান নির্ণয় করার একটি প্রাচীন যন্ত্র।' },
      ta: { term: 'வானளவுக் கருவி', explanation: 'விண்மீன்களின் உயரத்தை அளந்து இருப்பிடத்தைக் கண்டறியப் பயன்பட்ட பழைய கருவி.' },
      te: { term: 'ఖగోళ కొలత పరికరం', explanation: 'నక్షత్రాల ఎత్తును కొలిచి స్థానాన్ని తెలుసుకోవడానికి వాడిన పాత పరికరం.' },
      mr: { term: 'खगोलमापक यंत्र', explanation: 'ताऱ्यांची उंची मोजून आपले स्थान ठरवण्यासाठी वापरले जाणारे जुने यंत्र.' },
      gu: { term: 'ખગોળમાપક યંત્ર', explanation: 'તારાઓની ઊંચાઈ માપીને સ્થાન જાણવાનું જૂનું સાધન.' },
      kn: { term: 'ಖಗೋಳ ಮಾಪಕ', explanation: 'ನಕ್ಷತ್ರಗಳ ಎತ್ತರವನ್ನು ಅಳೆದು ಸ್ಥಾನವನ್ನು ಕಂಡುಹಿಡಿಯಲು ಬಳಸುತ್ತಿದ್ದ ಹಳೆಯ ಸಾಧನ.' },
      ml: { term: 'ആസ്ട്രോലേബ്', explanation: 'നക്ഷത്രങ്ങളുടെ ഉയരം അളന്ന് സ്ഥാനം കണ്ടെത്താൻ ഉപയോഗിച്ചിരുന്ന പഴയ ഉപകരണം.' },
      pa: { term: 'ਐਸਟ੍ਰੋਲੇਬ', explanation: 'ਤਾਰਿਆਂ ਦੀ ਉਚਾਈ ਮਾਪ ਕੇ ਆਪਣੀ ਸਥਿਤੀ ਦਾ ਪਤਾ ਲਾਉਣ ਵਾਲਾ ਪੁਰਾਣਾ ਯੰਤਰ।' },
      or: { term: 'ଆଷ୍ଟ୍ରୋଲେବ୍', explanation: 'ତାରାଙ୍କ ଉଚ୍ଚତା ମାପି ନିଜ ସ୍ଥାନ ଜାଣିବା ପାଇଁ ବ୍ୟବହୃତ ଏକ ପୁରୁଣା ଯନ୍ତ୍ର।' },
    },
  },
  vellum: {
    meaning: 'Fine parchment made from prepared animal skin, traditionally used for writing and bookbinding.',
    translations: {
      hi: { term: 'चर्मपत्र', explanation: 'लिखने या किताब बाँधने के लिए तैयार की गई बारीक पशु-चमड़ी।' },
      bn: { term: 'চর্মপত্র', explanation: 'লেখা বা বই বাঁধাইয়ের জন্য তৈরি মিহি পশুচর্ম।' },
      ta: { term: 'தோல் சுவடி', explanation: 'எழுதவும் புத்தகம் கட்டவும் பதப்படுத்தப்பட்ட மெல்லிய விலங்குத் தோல்.' },
    },
  },
  spindle: {
    meaning: 'A thin rod that acts as an axis around which another part can turn.',
    translations: {
      hi: { term: 'धुरी', explanation: 'पतली छड़ जिसके चारों ओर कोई पुर्जा घूमता है।' },
      bn: { term: 'ঘূর্ণনদণ্ড', explanation: 'সরু দণ্ড যার চারপাশে অন্য অংশ ঘোরে।' },
      ta: { term: 'சுழல் அச்சு', explanation: 'மற்ற பாகங்கள் சுற்றிச் சுழலும் மெல்லிய தண்டு.' },
    },
  },
  the: {
    meaning: 'A hanging weight that swings back and forth, often to keep time in a clock.',
    translations: {
      hi: { term: 'लोलक', explanation: 'आगे-पीछे झूलने वाला भार, जिसका उपयोग कुछ घड़ियों में समय मापने के लिए होता है।' },
    },
  },
  harbor: {
    meaning: 'A sheltered area of water where boats can safely stop.',
    translations: { hi: { term: 'बंदरगाह', explanation: 'पानी का सुरक्षित क्षेत्र जहाँ नावें और जहाज़ रुक सकते हैं।' } },
  },
}

export const defaultExplanationLanguage: ExplanationLanguage = 'en'

export function normalizeWord(value: string) {
  return value.trim().replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').trim().toLowerCase()
}

export function previewTranslations(word: string): WordMeaning['translations'] {
  const key = normalizeWord(word)
  return Object.hasOwn(previewDefinitions, key) ? previewDefinitions[key].translations : {}
}

export async function lookupWord({ word, context, language = defaultExplanationLanguage }: WordLookupRequest, signal: AbortSignal, token?: string): Promise<WordMeaning> {
  signal.throwIfAborted()
  return authenticatedReaderRequest<WordMeaning>('/reader/word-meaning',
    { word: normalizeWord(word), context: context?.slice(0, 3000) ?? '', language }, signal, token)
}

export function translateSavedWord(id: string, language: ExplanationLanguage, signal: AbortSignal, token?: string) {
  return authenticatedReaderRequest<WordMeaning>(`/words/${id}/translation`, { language }, signal, token)
}

export function translateWordMeaning(entry: WordMeaning & { id?: string }, language: ExplanationLanguage, signal: AbortSignal, token?: string) {
  if (entry.id) return translateSavedWord(entry.id, language, signal, token)
  return authenticatedReaderRequest<WordMeaning>('/reader/word-meaning',
    { word: entry.word, meaning: entry.meaning, language }, signal, token)
}

export function surroundingSentence(text: string, start: number, end: number): string {
  const segments = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)]
  const matching = segments.filter((item) => item.index < end && item.index + item.segment.length > start)
  const sentence = matching.map((item) => item.segment).join('').trim()
  if (sentence.length <= 3000) return sentence
  return text.slice(Math.max(0, start - 1000), Math.min(text.length, Math.max(end, start + 2000))).slice(0, 3000).trim()
}

export function readPreviewWords(bookId: string): SavedWord[] {
  try {
    const stored = JSON.parse(localStorage.getItem(`pageling:preview-words:${bookId}`) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export function savePreviewWords(bookId: string, words: SavedWord[]) {
  localStorage.setItem(`pageling:preview-words:${bookId}`, JSON.stringify(words))
}
