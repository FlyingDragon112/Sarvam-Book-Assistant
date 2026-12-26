import tempfile
import io
import unittest
from pathlib import Path
from unittest.mock import patch

from pypdf import PdfReader, PdfWriter

from backend.pdf_to_html import pdf_to_html, render_html


class FakeResponse:
    ok = True

    def __init__(self, payload):
        self.payload = payload

    def json(self):
        return self.payload

    def model_dump(self, **kwargs):
        return self.payload


class ConversionTests(unittest.TestCase):
    def test_splits_long_pdf_and_preserves_page_numbers(self):
        submissions = []

        def request(_session, method, url, **kwargs):
            if method == "POST":
                submissions.append(kwargs)
                return FakeResponse({"job_id": str(len(submissions))})
            if url.endswith("/status"):
                return FakeResponse({"status": "completed"})
            count = 20 if "/1/" in url else 1
            return FakeResponse({"documents": [{"pages": [
                {"page_num": n, "blocks": [{"text": f"Text {n}", "layout_tag": "paragraph", "reading_order": 1}]}
                for n in range(1, count + 1)
            ]}]})

        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "book.pdf"
            writer = PdfWriter()
            for _ in range(21):
                writer.add_blank_page(width=600, height=800)
            writer.write(source)
            with patch("backend.pdf_to_html.parse_request", side_effect=lambda *args, **kwargs: request(*args, **kwargs).json()):
                result = pdf_to_html(source, api_key="test-key", n=21, cache_dir=Path(directory) / "cache")
            self.assertEqual(len(submissions), 2)
            self.assertIn('id="page-21"', result.read_text(encoding="utf-8"))

    def test_reader_excludes_visuals_and_sanitizes_content(self):
        output = render_html([{"page_num": 1, "blocks": [
            {"reading_order": 2, "layout_tag": "paragraph", "text": "<script>bad()</script>"},
            {"reading_order": 1, "layout_tag": "section-title", "text": "First"},
            {"reading_order": 3, "layout_tag": "image", "text": "OMIT THIS IMAGE"},
            {"reading_order": 4, "layout_tag": "table", "text": '<table onclick="bad()"><tr><td rowspan="2">Cell</td></tr></table>'},
        ]}], "<Book>")
        self.assertNotIn("OMIT THIS IMAGE", output)
        self.assertNotIn("onclick", output)
        self.assertIn('rowspan="2"', output)
        self.assertIn("&lt;script&gt;", output)
        self.assertLess(output.index("<h2>First"), output.index("&lt;script&gt;"))

    def test_partial_job_does_not_write_html(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "book.pdf"
            writer = PdfWriter()
            writer.add_blank_page(width=600, height=800)
            writer.write(source)
            with patch("backend.pdf_to_html.parse_request", side_effect=[{"job_id": "test"}, {"status": "partially_completed"}]):
                with self.assertRaisesRegex(RuntimeError, "partially_completed"):
                    pdf_to_html(source, api_key="test-key", cache_dir=Path(directory) / "cache")
            self.assertFalse(source.with_suffix(".html").exists())

    def test_sliding_window_only_sends_missing_pages(self):
        submissions = []

        def request(_session, method, url, **kwargs):
            if method == "POST":
                uploaded = PdfReader(io.BytesIO(kwargs["files"]["file"][1].getvalue()))
                submissions.append([int(page.mediabox.width) for page in uploaded.pages])
                return FakeResponse({"job_id": str(len(submissions))})
            if url.endswith("/status"):
                return FakeResponse({"status": "completed"})
            return FakeResponse({"documents": [{"pages": [
                {"page_num": index, "blocks": [{"text": f"Original {number}", "reading_order": 1}]}
                for index, number in enumerate(submissions[-1], 1)
            ]}]})

        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "book.pdf"
            writer = PdfWriter()
            for number in range(1, 11):
                writer.add_blank_page(width=number, height=800)
            writer.write(source)
            options = {"api_key": "test-key", "cache_dir": Path(directory) / "cache"}
            with patch("backend.pdf_to_html.parse_request", side_effect=lambda *args, **kwargs: request(*args, **kwargs).json()):
                pdf_to_html(source, n=3, **options)
                self.assertEqual(submissions, [[1, 2, 3]])
                pdf_to_html(source, current_page=2, n=3, **options)
                self.assertEqual(submissions[-1], [4, 5])
                pdf_to_html(source, current_page=2, n=3, **options)
                pdf_to_html(source, current_page=1, n=1, **options)
                self.assertEqual(len(submissions), 2)
                pdf_to_html(source, current_page=9, n=3, **options)
                self.assertEqual(submissions[-1], [9, 10])
                result = pdf_to_html(source, current_page=5, n=3, **options)
                self.assertEqual(submissions[-1], [6, 7, 8])
            with patch.dict("os.environ", {}, clear=True), patch("backend.pdf_to_html.parse_request") as remote:
                pdf_to_html(source, current_page=2, n=3, cache_dir=options["cache_dir"])
                remote.assert_not_called()
            self.assertIn("Original 5", result.read_text(encoding="utf-8"))
            self.assertIn('id="page-10"', result.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
