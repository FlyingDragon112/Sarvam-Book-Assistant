# Pageling — Reading Book Companion

### Read at your pace. Listen in your language. Keep what matters.

Pageling turns a PDF into a comfortable, interactive reading experience. Read with adjustable text, listen to the current page, understand unfamiliar words in context, speak your thoughts into notes, and ask your book questions by typing or speaking—all within the reader.

Built for the [Sarvam AI Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), Pageling brings together document understanding, multilingual language models, speech, and dictation to make reading more accessible and help readers build a lasting habit.

**Working today:** Document AI PDF reading, Sarvam 105B meanings and book chat, Bulbul narration, Dictate voice notes, and Saaras chatbot voice input. **Coming next:** Prism-powered routing, voice journals, and personalized recommendations.

## From a PDF to a reading companion

1. **Bring a book.** Upload a PDF and start reading while the first five pages are prepared.
2. **Make it comfortable.** Adjust text size, spacing, brightness, theme, or focus mode.
3. **Understand a passage.** Look up words in context, translate saved meanings, and ask the chatbot about your reading so far.
4. **Use your voice.** Listen with Bulbul, record a note with Dictate, or speak a chatbot question with Saaras.
5. **Keep your progress.** Return to the saved passage, text size, notes, highlights, and vocabulary in your library.

## The reading experience

### A PDF reader that adapts to you

- **Upload your own PDFs** and open them from your personal library.
- **Read reflowable text:** change the font size and paragraphs move between reading pages, without scrolling through the book text.
- **Start with five PDF pages.** More pages are processed as you read ahead, and completed pages are cached rather than processed again.
- **Keep your place:** reopen a book at your saved reading position, with your preferred text size restored for that book.
- **See real progress:** the page label and progress bar use the original PDF page count.
- **Make reading comfortable** with light and dark themes, brightness, line spacing, and a focus mode with a reading timer.

The current reader focuses on text. PDF images are omitted, and reflow intentionally changes the original page layout.

### Listen to the page

Open **Listen to this page** to hear the text currently visible in the reader. Choose a narration language and playback speed, then play, pause, resume, or stop. Closing the listening bar also stops narration and cancels pending playback requests.

Narration reads the supplied text; choosing a voice language does not translate the book.

### Understand and remember

- **Context-aware meanings:** select a word and get a concise English definition based on its surrounding sentence.
- **Indian-language explanations:** request a translation to understand the meaning in a familiar language.
- **A personal vocabulary:** save words and their English meanings to Supabase. Reopening the book uses the saved definition instead of generating it again.
- **Translations on demand:** for saved words, translations use the English meaning stored in Supabase. The English definition is not generated again; translations are produced when requested rather than stored in the database.
- **Highlights and notes:** highlight passages in different colors, filter highlights, and keep page-linked notes alongside the book.
- **Control what you keep:** delete saved words, notes, or highlights when they are no longer useful.

### Speak your notes

Tap the microphone in Notes, speak naturally, and let **Sarvam Dictate** turn the recording into clean text. The book title, page number, and visible page content provide context for names and unfamiliar terms.

Record for up to **29 seconds**, stop, review and edit the result, then save it as a note. Notes are saved only when you choose Save. Discard releases the microphone and cancels processing.

### Ask your book

Use the **Chatbot** tab to ask questions, explain a passage, or summarize what you have read so far. Sarvam 105B receives cached text from the beginning of the book through your furthest displayed passage, excluding unread text loaded ahead. Larger reading contexts are condensed before answering, and the interface tells you when this happens.

Ask follow-up questions in English or Indian languages. The current conversation stays in memory while the reader is open; conversations are not saved to Supabase. Reading boundaries persist with the book, so moving backward does not reset how far you have read.

Prefer speaking? Record a question with the chatbot microphone. **Saaras v4** transcribes up to 29 seconds of speech with automatic language detection and code-mixed text. Review or edit the question, then choose Send. Discarding a recording or leaving the chatbot tab releases the microphone and cancels pending transcription.

The voice flow is **record → stop → review the transcript → send → receive a book-aware answer**. Transcription never sends a question automatically, and existing typed text is preserved when a spoken question is added. The chatbot uses the same reading context for typed and spoken questions.

### Build a reading habit

Personal onboarding captures your reading goals and preferences. Your library keeps books and their reading state together, while the profile brings reading activity, totals, streaks, and weekly goals into a compact dashboard. Persistent sign-in lets you return after refreshing without signing in again.

## Powered by Sarvam AI

| Product | Role in Pageling | Status |
| --- | --- | --- |
| **Document AI / Parse** | Extracts PDF text into structured reading content; supports progressive page loading and cached results. | **Implemented** |
| **Token Factory — Sarvam 105B** | Context-aware word meanings, translations of saved definitions, and a book chatbot grounded in reading progress. Uses `sarvam-105b` with reasoning disabled. | **Implemented** |
| **Bulbul — Text to Speech** | Narrates the visible page with language and speed controls using `bulbul:v4-flash`. | **Implemented** |
| **Dictate** | Turns recorded speech into clean reader notes, using the book title and page text as context. | **Implemented for note-taking** |
| **Saaras — Speech to Text** | Transcribes recorded chatbot questions with `saaras:v4`, automatic language detection, code-mixed output, and editable review before sending. | **Implemented** |
| **Sarvam Prism** | Planned decision layer for yes/no judgments and routing within the chatbot’s graph-based workflow. | **Planned; workflow design in progress** |

The implemented Sarvam integrations use the **official Sarvam Python SDK** on the backend. API credentials remain on the server.

## Built with Indian languages in mind

Reading should not depend on being equally comfortable in every language. Pageling combines English definitions with explanations and narration options for **Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, and Odia**.

Readers can keep the original book in view while asking for help in a familiar language. Dictate also supports multilingual and code-mixed voice notes, making it easier to capture thoughts naturally.

For example, read an English passage, request a Hindi explanation of a saved word, and speak a follow-up question in Hindi or a mix of Hindi and English. Saaras handles the transcription, and Sarvam 105B answers using the book context.

These are language options for the connected features; full-book translation is not currently implemented.

## What stays with your book

Supabase keeps the PDF, extracted pages, reading position, furthest displayed passage, text-size preference, notes, highlights, and saved English word meanings associated with the reader and book. Refreshing the app restores the signed-in session.

Chat conversations remain in memory for the open reader session. Voice recordings are processed for transcription and are not saved to Supabase. Readers decide when to save a voice note or send a transcribed question.

## Coming next

- **Prism-powered decisions:** route requests through the appropriate steps in the companion workflow.
- **Voice reviews and journals:** turn spoken reflections into a journal entry with takeaways, favorite moments, and a rating when explicitly provided.
- **“What next?” recommendations:** suggest books based on what readers liked and disliked, beyond genre alone.

Features marked as coming next are under development and are not yet connected end to end.

---

**Pageling is being built to help readers understand more, remember more, and keep reading—in the language and format that work for them.**
