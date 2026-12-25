# Project setup

The project contains a Python PDF-processing module and a React + TypeScript
frontend built with Vite and ESLint. Run the commands below from your own copy
of the repository. No globally installed React or Vite is required.

## Prerequisites

- Python 3.10 or newer (the project currently uses Python 3.12).
- Node.js 22.12 or newer, with npm.
- A Sarvam API key with Parse access and available credits, for PDF conversion.

Download Python from [python.org](https://www.python.org/downloads/) and Node.js
from [nodejs.org](https://nodejs.org/). On Windows, enable the Python installer’s
option to add Python to PATH.

Open a terminal in the repository root: the folder containing `requirements.txt`,
`backend`, and `frontend`.

## Python environment

### Windows — PowerShell

```powershell
python -m venv .env
.\.env\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:SARVAM_API_KEY = "your-sarvam-api-key"
```

If `python` is unavailable but the Python launcher is installed, use
`py -3 -m venv .env` for the first command.

If PowerShell blocks activation, you can use the environment directly without
changing execution policies:

```powershell
.\.env\Scripts\python.exe -m pip install -r requirements.txt
$env:SARVAM_API_KEY = "your-sarvam-api-key"
.\.env\Scripts\python.exe
```

### macOS / Linux

```bash
python3 -m venv .env
source .env/bin/activate
python -m pip install -r requirements.txt
export SARVAM_API_KEY="your-sarvam-api-key"
```

On systems where creating the environment reports that `venv` is missing,
install your operating system’s Python venv package, then retry.

The `.env` folder is a Python virtual environment, not a text file for secrets.
Create it locally; do not copy another person’s environment. The API-key setting
above lasts only for the current terminal session. Set it again in new sessions.
Never commit the key or put it in frontend code.

## Frontend

In a separate terminal, starting from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`. Stop the
server with Ctrl+C. The project is already scaffolded; do not run
`npm create vite` again.

Other frontend commands, run inside `frontend`:

```bash
npm run lint
npm run build
npm run preview
```

`build` creates the production files in `frontend/dist`. `preview` serves that
build locally; run `build` first.

## Try PDF processing from Python

In the terminal with the Python environment activated and the API key set,
start `python` from the repository root, then enter:

```python
from backend.pdf_to_html import pdf_to_html

# Replace this with an existing PDF path on your computer.
pdf = "path/to/book.pdf"

# Attachment: process pages 1–3.
html_path = pdf_to_html(pdf, "output/book.html", n=3)

# Report that the reader moved to page 2: process only pages 4–5.
html_path = pdf_to_html(pdf, "output/book.html", current_page=2, n=3)

# Open the HTML result in a browser.
import webbrowser
webbrowser.open(html_path.as_uri())
```

Use a forward-slash path such as `C:/Books/book.pdf` on Windows, or a raw string
such as `r"C:\Books\book.pdf"`.

`n` is configurable. Initially, only pages 1 through `n` are processed. On page
updates, the function processes missing pages from `current_page` through
`current_page + n`, capped at the end of the PDF. Already processed pages are
reused from `output/parse_cache`; keep the same cache directory between calls.
The HTML file contains all cached pages and can be refreshed after each call.
Images are currently omitted. Sarvam processing uploads the requested pages and
uses API credits.

## FastAPI server

From the repository root with the Python environment activated:

```bash
python -m backend.app
```

The server listens on port 8000 by default. Open `http://localhost:8000/docs`
for interactive API documentation or `http://localhost:8000/health` for a health
check. `backend/app.py` defines the server and routes; `backend/api_functions.py`
contains their logic. PDF endpoints are not connected yet.
The PDF example above still calls the Python function directly.

For development with automatic reload, use:

```bash
python -m uvicorn backend.app:app --reload
```

On Render, use `pip install -r requirements.txt` as the build command and
`python -m backend.app` as the start command, with the repository root as the
working directory. The server reads Render's `PORT` automatically. Set
`FRONTEND_ORIGINS` to your frontend's full URL (comma-separated for multiple
origins). Localhost ports 5173 are allowed by default. CORS permits frontend
requests; it is not authentication.

## Supabase signup and login

Enable Email under Authentication in your Supabase project. Set the Site URL
and allowed redirect URLs to your frontend URL in Supabase's URL Configuration.
Email confirmation follows your project's setting; keep it enabled to require
verification before login. For public signup, configure a production SMTP sender
in Supabase: its built-in mail service is restricted and intended for testing.

Set these variables in the backend terminal before starting the server, or in
Render's environment settings:

```powershell
$env:SUPABASE_URL = "https://your-project.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "your-publishable-key"
```

On macOS/Linux, use `export SUPABASE_URL="..."` and
`export SUPABASE_PUBLISHABLE_KEY="..."`. A legacy anon key can instead be set as
`SUPABASE_ANON_KEY`. No secret/service-role key is required. Alternatively, copy
`backend/.env.example` to `backend/.env` and fill in your values. The FastAPI
server automatically loads `backend/.env` at startup, regardless of the working
directory. Existing environment variables (including Render settings) take
priority. Restart the server after editing the file. `backend/.env` is ignored
by Git. The root `.env/` directory remains the Python virtual environment.
Frontend `VITE_` variables do not configure Python.

Both endpoints accept JSON with `email` and `password`:

```json
{"email": "reader@example.com", "password": "your-password"}
```

- `POST /auth/signup`: minimum 8-character password (Supabase may enforce a
  stronger policy). Returns 201. With confirmation enabled, returns a generic
  inbox-check message and no session; it does not guarantee a new account was
  created, since Supabase can hide existing-account information.
- `POST /auth/login`: returns the user and session, including access/refresh
  tokens. Invalid credentials return 401; unconfirmed email returns 403.
- Invalid input returns 422 without echoing the password. Rate limiting returns
  429. Missing configuration or unavailable upstream auth returns 503.

Try these routes at `/docs`. Password handling is delegated to Supabase and
passwords are not stored locally. These endpoints return tokens in JSON; wiring
frontend session management, token refresh/logout, and protected routes is still
separate work.

For the full test suite, install test dependencies and run:

```bash
python -m pip install -r requirements-dev.txt
python -m unittest discover -s backend/tests -p "test_*.py"
```

Auth tests mock Supabase and do not create accounts or send emails.

## Onboarding state

Successful login now includes `onboarding_required`. React should show onboarding
when it is `true`, and the library when it is `false`. An existing account with
unfinished onboarding still returns `true`. Signup without a verified session
returns `null`; verify the email and log in before deciding which screen to show.

`GET /auth/me` retrieves the current user, saved onboarding details, and the same
flag. `POST /onboarding` saves the details and marks onboarding complete:

```json
{"name": "Reader", "objective": "Read more regularly", "reading_frequency": "daily"}
```

Both routes require `Authorization: Bearer <access_token>`. In `/docs`, use the
Authorize button with the access token returned by login. The server delegates
token validation to Supabase and never accepts a user ID to choose whose profile
to update. Onboarding data is saved in Supabase Auth user metadata; no SQL tables
or migrations are needed. This flag controls navigation only, not authorization
or roles, since users can edit their own metadata.

## Python tests

From the repository root with the Python environment active:

```bash
python -m unittest backend.tests.test_pdf_to_html
```

These tests mock Sarvam requests and do not require an API key or credits.
