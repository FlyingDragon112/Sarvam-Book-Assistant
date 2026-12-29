# Pageling — Reading Book Companion

**[Try the live app](https://sarvam-book-assistant.vercel.app/)** · **[Watch the demo](https://youtu.be/Hz6aym_BUQk)**

Deploy the frontend and backend together under one URL: [Vercel deployment guide](VERCEL.md).

### Read at your pace. Listen in your language. Keep what matters.

Pageling turns a PDF into a comfortable, interactive reading experience. Read with adjustable text, listen to the current page, understand unfamiliar words in context, speak your thoughts into notes, and ask your book questions by typing or speaking—all within the reader.

Built for the [Sarvam AI Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), Pageling brings together document understanding, multilingual language models, speech, and dictation to make reading more accessible and help readers build a lasting habit.

**Working today:** Document AI PDF reading, Sarvam 105B meanings and book chat, Prism relevance checks, Bulbul narration, Dictate voice notes and reviews, Saaras chatbot voice input, Social reviews, Read Next, and chapter tracking. **Coming next:** personalized recommendations.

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
- **Track your chapter:** the reader shows the current chapter when it can identify chapter headings in the extracted text.
- **Make reading comfortable** with light and dark themes, brightness, line spacing, and a focus mode with a reading timer.

The current reader focuses on text. PDF images are omitted, and reflow intentionally changes the original page layout.

### Listen to the page

Open **Listen to this page** to hear the text currently visible in the reader. Choose a narration language and playback speed, then play, pause, resume, or stop. Closing the listening bar also stops narration and cancels pending playback requests.

Narration reads the supplied text; choosing a voice language does not translate the book.

### Understand and remember

- **Context-aware meanings:** select a word and get a concise English definition based on its surrounding sentence. English is the default.
- **Indian-language explanations:** select a language to see the translated word, definition, and example in that language, in both the lookup dialog and saved Words list.
- **A personal vocabulary:** save words and their English meanings to Supabase. Reopening the book uses the saved definition instead of generating it again.
- **Translations on demand:** for saved words, translations use the English meaning stored in Supabase. The English definition is not generated again; translations are produced when requested rather than stored in the database.
- **Highlights and notes:** highlight passages in different colors, filter highlights, and keep page-linked notes alongside the book.
- **Control what you keep:** delete saved words, notes, or highlights when they are no longer useful.

### Speak your notes

Tap the microphone in Notes, speak naturally, and let **Sarvam Dictate** turn the recording into clean text. The book title, page number, and visible page content provide context for names and unfamiliar terms.

Record for up to **29 seconds**, stop, review and edit the result, then save it as a note. Notes are saved only when you choose Save. Discard releases the microphone and cancels processing.

### Ask your book

Use the **Miso** tab, selected by default when the reader opens, to ask questions, explain a passage, or summarize what you have read so far. Quick-action buttons fill the input bar so you can edit the question before choosing Send. Sarvam 105B receives cached text from the beginning of the book through your furthest displayed passage, excluding unread text loaded ahead. Larger reading contexts are condensed before answering.

**Sarvam Prism checks relevance first.** Questions about the current book, books generally, and reading can proceed to Sarvam 105B. Unrelated questions receive a brief redirect without calling the chat model. Recent conversation helps Prism recognize follow-ups in English and Indian languages. If the relevance check is unavailable, the request stops rather than bypassing it. General book questions can use literary knowledge; questions about the current book stay grounded in the reading so far.

### How Prism filters chatbot questions

Every submitted question—typed or transcribed from voice—passes through a backend check using **`sarvam-prism` and the Python SDK's Decisions API** before any Sarvam 105B answer or context-summary generation.

Prism receives the question, book title, a bounded excerpt of already-read content, and recent conversation. It makes two yes/no decisions: whether the question relates to books or reading, and whether answering it requires the current book's context.

| Question | What happens |
| --- | --- |
| “Summarize what I've read so far.” | Proceeds to 105B with the read portion of the book. |
| “Why did she do that?” | Uses recent messages to recognize the book-related follow-up. |
| “Explain that in Hindi.” | Can continue the preceding book discussion in the requested language. |
| “What is a novella?” | Proceeds as a general literary question. |
| “Recommend a short novel for a beginner.” | Proceeds as a general book recommendation question. |
| “Write a Python function to sort my array.” | An unrelated coding request is redirected without calling 105B. |
| “What's the weather today?” | Redirected to book-related questions without calling 105B. |

These examples describe intended routing; Prism assesses relevance from the question and conversation. Unrelated exchanges are excluded from follow-up context, so they do not distract later book discussions. A failed relevance check produces a retryable error and does not send the question to 105B.

### Follow-ups and voice questions

Ask follow-up questions in English or Indian languages. The current conversation stays in memory while the reader is open; conversations are not saved to Supabase. Reading boundaries persist with the book, so moving backward does not reset how far you have read.

Prefer speaking? Record a question with the chatbot microphone. **Saaras v4** transcribes up to 29 seconds of speech with automatic language detection and code-mixed text. Review or edit the question, then choose Send. Discarding a recording or leaving the chatbot tab releases the microphone and cancels pending transcription.

The voice flow is **record → stop → review the transcript → send → receive a book-aware answer**. Transcription never sends a question automatically, and existing typed text is preserved when a spoken question is added. The chatbot uses the same reading context for typed and spoken questions.

### Build a reading habit

Personal onboarding captures your reading goals and preferences. Your library keeps books and their reading state together, while the profile brings reading activity, totals, streaks, and weekly goals into a compact dashboard. Persistent sign-in lets you return after refreshing without signing in again.

### Review, discover, and plan your next read

- **Voice reviews:** finish a book, choose a whole-star rating, and write or record a review using Dictate. Review and edit the transcript before submitting. Reviews are saved separately from notes and appear in **My Journal** in your library.
- **Social:** browse book reviews, search by book title or author, and sort by rating or title. Open a card to see the full review, reviewer, book, author, and rating.
- **Read Next:** add a book from a Social review to your personal Read Next list, available in your library.

## Powered by Sarvam AI

| Product | Role in Pageling | Status |
| --- | --- | --- |
| **Document AI / Parse** | Extracts PDF text into structured reading content; supports progressive page loading and cached results. | **Implemented** |
| **Token Factory — Sarvam 105B** | Context-aware word meanings, translations of saved definitions, and a book chatbot grounded in reading progress. Uses `sarvam-105b` with reasoning disabled. | **Implemented** |
| **Bulbul — Text to Speech** | Narrates the visible page with language and speed controls using `bulbul:v4-flash`. | **Implemented** |
| **Dictate** | Turns recorded speech into editable notes and book reviews, using book context. | **Implemented for notes and voice reviews** |
| **Saaras — Speech to Text** | Transcribes recorded chatbot questions with `saaras:v4`, automatic language detection, code-mixed output, and editable review before sending. | **Implemented** |
| **Sarvam Prism** | Checks whether questions relate to books or reading before calling 105B, and distinguishes current-book questions from general literary questions. Uses recent conversation for follow-ups. | **Implemented** |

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

- **“What next?” recommendations:** suggest books based on what readers liked and disliked, beyond genre alone.

Features marked as coming next are under development and are not yet connected end to end.

## Run locally

### Prerequisites

- **Python 3.12** and **Node.js 24 with npm**.
- A copy of this repository, opened in a terminal at the project root.
- A **Sarvam API key** with credits and access to Document AI, Token Factory, Prism, Bulbul, Saaras, and Dictate. One backend key is used for these integrations.
- A configured **Supabase project** with email/password authentication, the application's tables, and private PDF storage.

The app expects the Supabase tables `profiles`, `books`, `loaded_pages`, `reading_sessions`, `notes`, `highlights`, and `saved_words`, with policies restricting access to each user's records. PDFs use a **private Storage bucket named `books`**, with owner access policies. These tables and policies must already exist; starting the backend does not create them, and this repository currently does not include a database bootstrap migration.

### 1. Install backend dependencies

From the project root, create and activate a virtual environment.

**Windows PowerShell:**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

**macOS / Linux:**

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

### 2. Configure backend environment variables

Create a file named **`backend/.env`**:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
SARVAM_API_KEY=YOUR_SARVAM_API_KEY
COOKIE_SECURE=false
```

Use the Supabase **project URL**, without `/rest/v1/` at the end. The backend automatically loads this file. `COOKIE_SECURE=false` allows the persistent sign-in cookie to work over local HTTP.

Keep real keys in your local environment file. Do not commit them or put the Sarvam key in a frontend variable.

### 3. Configure the frontend

Create **`frontend/.env.local`**:

```dotenv
VITE_API_URL=/api
API_PROXY_TARGET=http://127.0.0.1:8000
VITE_INITIAL_PAGES=5
VITE_READ_AHEAD=3
```

The frontend sends requests to `/api`, and Vite forwards them to the local FastAPI server. `VITE_INITIAL_PAGES` controls the initial PDF batch; `VITE_READ_AHEAD` controls how many PDF pages to prepare ahead as you read. Already processed pages are reused.

### 4. Start the backend

In the terminal with the virtual environment active, run from the **project root**:

```bash
python -m uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000
```

The API is available at [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health), with interactive documentation at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### 5. Start the frontend

Open a **second terminal**, starting at the project root:

```bash
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite, normally **[http://localhost:5173](http://localhost:5173)**. Keep both terminals running. Sign up or sign in, complete onboarding, and upload a PDF to try the reader.

Allow microphone access when using voice notes or spoken chatbot questions. If email confirmation is enabled in your Supabase project, confirm your address before signing in. Restart Vite after changing frontend environment variables.

---

**Pageling is being built to help readers understand more, remember more, and keep reading—in the language and format that work for them.**
