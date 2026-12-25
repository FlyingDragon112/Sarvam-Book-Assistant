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

The frontend and Python function are currently separate. There is no backend
HTTP server yet, and the frontend does not report page changes automatically.
The example above calls the function directly to demonstrate that behavior.

## Python tests

From the repository root with the Python environment active:

```bash
python -m unittest backend.test_pdf_to_html
```

These tests mock Sarvam requests and do not require an API key or credits.
