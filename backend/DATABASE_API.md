# Supabase database APIs

Start the server from the repository root with `python -m backend.app`.
Interactive documentation is at `/docs`. The existing `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` in `backend/.env` are sufficient; no service-role key
or database password is used.

All table operations use the user's access token and Supabase Row Level
Security. In Swagger, log in through `POST /api/auth/login`, click **Authorize**,
and enter `session.access_token`. Each request must carry:

```text
Authorization: Bearer <access_token>
```

Clients cannot submit a `user_id` or replace another user's ownership. IDs in
paths are UUIDs. Child creation checks ownership of the parent book before
writing. Missing or inaccessible records return 404; validation errors return
422. Data list endpoints support `limit` (1–100) and `offset` (default 0).
The backend does not use an `updated_at` column.

## Profiles and onboarding

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/auth/me` | Current profile and onboarding status |
| POST | `/api/onboarding` | Save answers and complete onboarding |
| PATCH | `/api/profiles/me` | Edit profile or weekly goal |

Login/signup with a session creates a profile if one is missing. Existing Auth
metadata is imported only when creating a missing row, preserving onboarding
completed before the tables existed. Once a row exists, `profiles` is the source
of truth. Database failures do not fall back to old metadata or trigger signup.

Onboarding accepts the existing frontend field names:

```json
{
  "name": "Reader",
  "objective": "Read more regularly",
  "reading_frequency": "daily",
  "weekly_goal_minutes": 120
}
```

`objective` is stored as `reading_objective`. The weekly goal is optional and
omitting it leaves the existing goal intact. Profile PATCH uses database column
names: `name`, `reading_objective`, `reading_frequency`, `weekly_goal_minutes`.

## Books

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/books` | List books / create book metadata |
| GET / PATCH / DELETE | `/api/books/{book_id}` | Read / update / delete metadata |

Create a book after its PDF has been stored:

```json
{
  "title": "My book",
  "pdf_storage_path": "<your-user-uuid>/my-book.pdf",
  "total_pdf_pages": 120
}
```

The PDF path must start with the authenticated user's UUID and `/`. This creates
the database record, not a storage object, and does not verify file existence.
PDF upload and Storage bucket policies are not wired by these endpoints.
Deleting a book cascades its database records; it does not delete a Storage file.

Book PATCH accepts `title`, `last_source_page`, `last_text_anchor`, and `status`.
It also accepts `text_size` (integer 15–30). The API exposes this per-book value
as `text_size`, storing it as `font_size` inside the existing `last_text_anchor`
JSONB column, so no SQL change is needed. Font changes preserve the reading
position, and position changes preserve the saved font. The reader restores it
when opening the book and debounces saves while the slider moves.
Progress updates set `last_read_at`; status changes maintain `finished_at`.
Page positions cannot exceed the book's PDF page count.

## Loaded pages

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/books/{book_id}/pages?start_page=1&n=3` | Retrieve cached PDF pages 1–3 |
| PUT | `/api/books/{book_id}/pages/{page_num_pdf}` | Insert/update one cached page |

```json
{
  "status": "completed",
  "page_content": {"blocks": [{"block_id": "b1", "text": "Page text"}]}
}
```

Upsert uses the unique `(book_id, page_num_pdf)` key. Completed pages require
content; pending/processing/failed pages can have null content. GET returns only
saved rows in the requested range, ordered by PDF page. It does not call Sarvam.
Here `n` is the number of cached rows requested starting at `start_page`;
the standalone parser's initial-load/read-ahead behavior has not changed.

The standalone `pdf_to_html` utility keeps its local cache. The website uses the
durable upload/load flow described below instead, with page jobs and results
saved in `loaded_pages`.

## Reading sessions

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/books/{book_id}/reading-sessions` | List sessions / start one |
| PATCH | `/api/reading-sessions/{session_id}` | Update totals or end a session |

Send `{}` to start a session at the server's current time. Optional `started_at`
must include a timezone. PATCH accepts `active_seconds`, `source_pages_read`,
and `ended_at`. Counters are cumulative totals, not increments: resending the
same totals does not double-count. They cannot decrease. A session that has
ended cannot be edited; its end cannot be earlier than its start.

## Notes, highlights, and words

| Resource | List / create | Update / delete |
|---|---|---|
| Notes | GET / POST `/api/books/{book_id}/notes` | PATCH / DELETE `/api/notes/{note_id}` |
| Highlights | GET / POST `/api/books/{book_id}/highlights` | PATCH / DELETE `/api/highlights/{highlight_id}` |
| Saved words | GET / POST `/api/books/{book_id}/words` | PATCH / DELETE `/api/words/{word_id}` |

Note creation:

```json
{"source_page": 1, "content": "My note", "selected_text": "A passage", "text_anchor": {"block_id": "b1", "start": 0, "end": 9}}
```

Highlight creation:

```json
{"source_page": 1, "selected_text": "A passage", "text_anchor": {"block_id": "b1", "start": 0, "end": 9}, "color": "yellow"}
```

Saved-word creation:

```json
{"source_page": 1, "word": "astrolabe", "meaning": "An instrument for measuring celestial positions", "context": "A brass astrolabe"}
```

Note PATCH edits `content`. Highlight PATCH edits `color`. Word PATCH edits
`meaning`, `context`, and/or `learned_at` (timezone-aware timestamp or null).
Source-page and anchor references stay stable when displayed pages reflow.

The signed-in frontend library now reads books from these APIs. Uploaded books
use the reflowable reader; notes, highlights, source-page progress, and stable
text anchors are saved through the authenticated endpoints. The development
preview keeps the separate hardcoded demo.

## Upload and progressive reading

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/books/upload` | Multipart `file`: validate and save PDF plus book metadata |
| GET | `/api/books/{book_id}/reader` | Saved book, completed pages, notes, highlights, words |
| POST | `/api/books/{book_id}/load` | Start/resume missing page jobs and poll existing jobs once |

Uploads are limited to 25 MiB. The PDF is saved in the private Supabase `books`
bucket under `<user_id>/<book_id>/document.pdf`. Password-protected PDFs are
rejected. The existing bucket must have owner-scoped INSERT, SELECT, and DELETE
policies. The upload is compensated if saving its book metadata fails.

Attach with `{"current_page": null, "n": 5}` to process only PDF pages 1–5.
Read ahead with `{"current_page": 2, "n": 3}` to reuse already completed pages
2–5; at source page 3, only missing page 6 needs processing. `n` is configurable
from 1–20; omitted n defaults to 5 initially and 3 on reading updates. Frontend
`VITE_INITIAL_PAGES` defaults to 5 and `VITE_READ_AHEAD` to 3. The server's `language`
option defaults to `en-IN`. The frontend reports the highest visible source page
after user navigation, rather than treating newly prefetched content as read.

The load endpoint returns `ready` plus each requested page's status/content.
Poll it until ready (the frontend waits two seconds between requests). Job IDs
and submission idempotency keys persist in pending page content, allowing
recovery after restarts or network failures. Completed page results are never
submitted again. Explicit `retry_failed: true` creates a new job only for failed
pages. The provider processes one PDF page per job. The frontend displays only
the contiguous completed prefix, so a failed page cannot silently be skipped.

The frontend paginates extracted text to fit the viewport and font size; displayed
page counts can grow as more source pages arrive. They are separate from original
PDF pages. Progress stores a source page plus stable block ID and character
offset. Reopening a book reloads its saved pages and reading position. Images
remain omitted; extracted tables are shown as plain text for now.

Books, extracted pages, progress, and text size persist across browser refreshes,
devices, and Render restarts. No IndexedDB book storage or browser PDF renderer
is used.

## Persistent login

Login/signup responses set a persistent HTTP-only `pageling_refresh` cookie
scoped to `/api/auth`. Refresh tokens are not returned in the JSON response or
stored in localStorage. The cookie has a 30-day lifetime, `SameSite=Lax`, and
`Secure` on Render; local HTTP development uses a non-Secure cookie by default.
`COOKIE_SECURE=true` can explicitly enforce HTTPS.

- `POST /api/auth/refresh`: restore/renew the session from the cookie, rotate the
  cookie, and return a fresh access token plus onboarding status.
- `POST /api/auth/logout`: clear the cookie and revoke the current Supabase
  session when an access token is supplied. The frontend has Sign out under Profile.

The frontend restores login before showing the app, refreshes access tokens
before expiry, and retries expired API requests once after renewal. Concurrent
refresh requests within the tab share one operation. Transient service outages
do not delete the persistent cookie. Invalid/revoked sessions return to login.
Supabase's configured session limits and clearing browser cookies can also
require signing in again.

## Book chatbot

`POST /api/books/{book_id}/chat` accepts `question`, a `read_until` cursor
(`source_page`, `block_id`, `offset`), and up to ten recent user/assistant turns.
Authentication and book ownership are checked before reading cached pages from
Supabase. Text stops at the furthest displayed passage, including its exact
paragraph offset; prefetched unread content is excluded. This frontier is stored
inside `books.last_text_anchor.read_until`, preserving progress when navigating
backward without adding columns. Older reading positions acquire a frontier when
the reader is next opened; earlier reading activity cannot be reconstructed.

Sarvam 105B answers through the Python SDK with reasoning disabled. Large reading
contexts are condensed in batches that include all read text, and responses expose
`condensed` and `read_through_page`. Condensed context may lose fine details.
Conversation history stays in browser memory for the open reader session and is
sent for follow-ups; it is not written to Supabase. This endpoint never submits
PDF pages for parsing.

## Verification checks

### Chatbot voice input

`POST /api/reader/chat/transcribe` accepts a multipart `audio` upload and requires
an authenticated session. It uses the Python SDK's
`speech_to_text.transcribe(model='saaras:v4', mode='codemix', language_code='unknown')`.
The browser limits recordings to 29 seconds; uploads over 10 MB, silence, and
questions over 2,000 characters are rejected. The response contains `text` and
`language`. Transcripts fill the editable chat draft and are sent to the chatbot
only when the user chooses Send. Audio is not saved in Supabase.

### Running checks

```text
python -m unittest discover -s backend/tests -p "test_*.py"
```

Tests mock upstream Auth/database calls and do not modify live rows. A separate
read-only live schema check confirmed anonymous requests are denied for all
seven tables. The optional live smoke test at `backend/tests/live_pdf_smoke.py`
uses an existing account via `LIVE_TEST_EMAIL`/`LIVE_TEST_PASSWORD`, uploads five
generated pages, consumes Sarvam credits, verifies persistence, and removes its
own temporary book/PDF. It never creates accounts automatically.
