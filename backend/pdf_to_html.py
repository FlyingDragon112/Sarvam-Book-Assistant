"""Convert a PDF to a reflowable HTML reader using Sarvam Parse."""

from __future__ import annotations

import hashlib
import html
import io
import json
import os
from pathlib import Path
import time
import threading
import uuid

import bleach
from pypdf import PdfReader, PdfWriter
import requests

API = "https://api.sarvam.ai/doc-ai/v1/job"
_CACHE_LOCK = threading.RLock()
VISUAL_TAGS = {"image", "image-caption", "photograph", "chart", "diagram", "signature", "advertisement"}


def render_html(pages: list[dict], title: str) -> str:
    """Render ordered Parse blocks, excluding visuals, into a standalone reader."""
    sections = []
    for page in sorted(pages, key=lambda p: p["page_num"]):
        blocks = []
        for block in sorted(page.get("blocks", []), key=lambda b: b.get("reading_order", 0)):
            kind = block.get("layout_tag", "paragraph").lower().replace("_", "-")
            if kind in VISUAL_TAGS:
                continue
            text = block.get("text") or ""
            if not text.strip():
                continue
            if kind == "table":
                content = bleach.clean(text, tags={"table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "br", "p", "strong", "em", "sup", "sub"}, attributes={"td": ["colspan", "rowspan"], "th": ["colspan", "rowspan"]}, strip=True)
                blocks.append(f'<div class="table-scroll">{content}</div>')
            else:
                tag = {"headline": "h1", "chapter-title": "h1", "section-title": "h2", "sub-headline": "h3", "quote": "blockquote"}.get(kind, "p")
                blocks.append(f'<{tag}>{html.escape(text)}</{tag}>')
        number = int(page["page_num"])
        sections.append(f'<section id="page-{number}"><div class="page-label">Original page {number}</div>{"".join(blocks)}</section>')
    return """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>""" + html.escape(title) + """</title><style>
:root{--size:20px;color-scheme:light dark}*{box-sizing:border-box}
body{margin:0;background:#faf7ef;color:#27251f;font-family:Georgia,serif}
header{position:sticky;top:0;padding:16px 24px;background:#faf7ef;border-bottom:1px solid #d8d2c4;display:flex;gap:18px;align-items:center;flex-wrap:wrap;font:16px system-ui}
header strong{margin-right:auto}button{padding:7px 13px;cursor:pointer}input{vertical-align:middle}
main{max-width:800px;margin:auto;padding:30px 24px 100px;font-size:var(--size);line-height:1.8;overflow-wrap:anywhere}
section{margin-bottom:2.5em}.page-label{font:12px system-ui;color:#777;margin:30px 0;border-top:1px solid #ddd;padding-top:12px}
p{white-space:pre-line}h1,h2,h3{line-height:1.3}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:.5em}.table-scroll{overflow-x:auto}
body.dark,body.dark header{background:#191c20;color:#e7e3db}body.dark header{border-color:#444}
</style></head><body><header><strong>""" + html.escape(title) + """</strong>
<label>Text size <input id="size" type="range" min="14" max="36" value="20"> <output id="value">20px</output></label>
<button id="theme" type="button">Toggle theme</button></header><main>""" + "".join(sections) + """</main>
<script>document.getElementById('size').addEventListener('input',e=>{document.documentElement.style.setProperty('--size',e.target.value+'px');document.getElementById('value').textContent=e.target.value+'px'});document.getElementById('theme').addEventListener('click',()=>document.body.classList.toggle('dark'));</script></body></html>"""


def pdf_to_html(
    pdf_path: str | Path,
    output_path: str | Path | None = None,
    *,
    current_page: int | None = None,
    n: int = 3,
    cache_dir: str | Path = "output/parse_cache",
    api_key: str | None = None,
    language: str = "en-IN",
    timeout: float = 1800,
) -> Path:
    """Parse only uncached pages and save HTML containing all cached pages.

    On attachment (current_page=None), load pages 1..n. On a reading update,
    load current_page..current_page+n, inclusive. Thus n=3 initially loads
    1..3, and current_page=2 loads only 4..5 if 1..3 are already cached.
    Page numbers are one-based. The window is capped at the PDF's last page.
    Cache is persistent and keyed by PDF contents and language. Reuse the same
    cache_dir on every call. Calls in this Python process are serialized to
    avoid duplicate processing. timeout is the polling deadline per remote job.
    """
    if type(n) is not int or n < 1:
        raise ValueError("n must be a positive integer.")
    if current_page is not None and (type(current_page) is not int or current_page < 1):
        raise ValueError("current_page must be a positive integer or None.")
    source = Path(pdf_path).expanduser().resolve()
    if not source.is_file() or source.suffix.lower() != ".pdf":
        raise ValueError("Provide an existing .pdf file.")
    if timeout <= 0:
        raise ValueError("timeout must be positive.")
    pdf_bytes = source.read_bytes()
    reader = PdfReader(io.BytesIO(pdf_bytes))
    if reader.is_encrypted:
        raise ValueError("Please provide an unencrypted PDF.")
    if not reader.pages:
        raise ValueError("The PDF contains no pages.")
    total_pages = len(reader.pages)
    if current_page is not None and current_page > total_pages:
        raise ValueError(f"current_page must be between 1 and {total_pages}.")
    first = current_page or 1
    last = min(total_pages, n if current_page is None else current_page + n)
    target = Path(output_path).expanduser().resolve() if output_path else source.with_suffix(".html")
    if target == source:
        raise ValueError("The output path must differ from the source PDF.")
    digest = hashlib.sha256(pdf_bytes + b"\0parse-v1\0" + language.encode()).hexdigest()
    cache_path = Path(cache_dir).expanduser().resolve() / f"{digest}.json"
    if target == cache_path or source == cache_path:
        raise ValueError("Source, cache, and HTML output paths must differ.")

    with _CACHE_LOCK, requests.Session() as session:
        cached = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
        missing = [number for number in range(first, last + 1) if str(number) not in cached]
        key = api_key or os.environ.get("SARVAM_API_KEY")
        if missing and not key:
            raise ValueError("Set SARVAM_API_KEY before processing uncached pages.")
        if key:
            session.headers["api-subscription-key"] = key

        def call(method: str, endpoint: str, **kwargs) -> dict:
            response = session.request(method, API + endpoint, timeout=(30, 180), **kwargs)
            if not response.ok:
                raise RuntimeError(f"Sarvam returned HTTP {response.status_code} for {endpoint}; check your API key, credits, and request limits.")
            return response.json()

        for offset in range(0, len(missing), 20):
            numbers = missing[offset:offset + 20]
            writer = PdfWriter()
            for number in numbers:
                writer.add_page(reader.pages[number - 1])
            buffer = io.BytesIO()
            writer.write(buffer)
            if buffer.tell() > 100 * 1024 * 1024:
                raise ValueError("A 20-page chunk exceeds Sarvam's 100 MiB limit. Use a smaller PDF.")
            buffer.seek(0)
            job = call("POST", "/parse", files={"file": ("document.pdf", buffer, "application/pdf")}, data={"language": language, "output_format": "json", "content_type": "printed"}, headers={"Idempotency-Key": str(uuid.uuid4())})
            job_id = job["job_id"]
            deadline = time.monotonic() + timeout
            while True:
                status = call("GET", f"/{job_id}/status")["status"]
                if status in {"completed", "partially_completed", "failed", "rejected"}:
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError(f"Timed out waiting for Sarvam job {job_id}. The remote job may still finish.")
                time.sleep(min(5, max(0, deadline - time.monotonic())))
            if status != "completed":
                raise RuntimeError(f"Sarvam job {job_id} ended with {status}; no incomplete HTML was written.")
            result = call("GET", f"/{job_id}/results")
            documents = result.get("documents", [])
            if len(documents) != 1 or documents[0].get("partial") or documents[0].get("error"):
                raise RuntimeError(f"Unexpected or incomplete results for job {job_id}.")
            chunk_pages = documents[0].get("pages", [])
            expected = len(numbers)
            if sorted(p["page_num"] for p in chunk_pages) != list(range(1, expected + 1)):
                raise RuntimeError(f"Missing or duplicate pages in job {job_id}.")
            for page in chunk_pages:
                if page.get("status") in {"failed", "rejected"}:
                    raise RuntimeError(f"A page failed in job {job_id}.")
            for page in chunk_pages:
                number = numbers[page["page_num"] - 1]
                blocks = [{**block, "block_id": f"p{number}-b{index}"} for index, block in enumerate(page.get("blocks", []), 1)]
                cached[str(number)] = {**page, "page_num": number, "blocks": blocks}
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            temporary = cache_path.with_suffix(f".{uuid.uuid4().hex}.tmp")
            temporary.write_text(json.dumps(cached, ensure_ascii=False), encoding="utf-8")
            temporary.replace(cache_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render_html(list(cached.values()), source.stem), encoding="utf-8")
    return target
