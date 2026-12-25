# Reading Book Companion — PDF import

Python function using Sarvam Parse with a persistent page cache. Images are
omitted. HTML includes selectable text, font-size controls, and themes.

```python
from backend.pdf_to_html import pdf_to_html

# Attachment: process pages 1–3.
html_path = pdf_to_html("book.pdf", "output/book.html", n=3)

# Move to page 2: process ONLY pages 4–5.
html_path = pdf_to_html("book.pdf", "output/book.html", current_page=2, n=3)

# Move to page 3: process ONLY page 6.
html_path = pdf_to_html("book.pdf", "output/book.html", current_page=3, n=3)
```

Set SARVAM_API_KEY in the environment or pass api_key=. Dependencies are listed
in backend/requirements.txt. There is no CLI entry point.

On attachment (current_page=None), request pages 1 through n. On reading updates,
request current_page through current_page+n, inclusive. Only uncached pages are
sent to Sarvam. Page numbering starts at 1 and ranges stop at the PDF's last page.
The positive integer n can change on any call. Jumping ahead does not parse the
skipped pages; moving backward reuses cached results.

Cache files live in output/parse_cache by default. Override with cache_dir= and
reuse that directory on subsequent calls. Cache identity includes PDF contents,
language, and a parser version. Successful chunks are saved immediately.

The return value is the HTML file's Path. HTML contains all cached pages in
original order. Open or refresh that file in a browser. The function is
synchronous; the future frontend must report page changes by calling it.

Threads in one Python process are serialized to avoid duplicate parsing.
Multiple server processes need a shared job lock before deployment. Failed or
partial chunks raise an exception. Interrupted remote jobs that have not yet
been cached are not automatically recovered; retrying them can incur new charges.
PDFs are sent to Sarvam in chunks of at most 20 missing pages.

Documentation: https://docs.sarvam.ai/doc-ai/parse/overview
