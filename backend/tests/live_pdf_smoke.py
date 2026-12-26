"""Optional live smoke test; requires LIVE_TEST_EMAIL and LIVE_TEST_PASSWORD.

Uses Sarvam credits for five generated pages, then deletes its own test book/PDF.
Not included in unittest discovery. Run with python -m backend.tests.live_pdf_smoke.
"""

import io
import os
import time
from uuid import UUID

from dotenv import load_dotenv
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from backend import api_functions as api


def sample_pdf() -> bytes:
    writer = PdfWriter()
    font = writer._add_object(DictionaryObject({NameObject('/Type'): NameObject('/Font'),
        NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')}))
    for number in range(1, 6):
        page = writer.add_blank_page(width=612, height=792)
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        stream = DecodedStreamObject()
        commands = [f'BT /F1 16 Tf 50 740 Td (Reader pipeline test - page {number}) Tj']
        for line in ['This is an original generated test document.', 'It checks upload, extraction, saved pages, and reading progress.',
                     'The library should keep these pages after the reader is reopened.', f'This sentence belongs to source page {number}.']:
            commands.append(f'0 -30 Td ({line}) Tj')
        commands.append('ET')
        stream.set_data('\n'.join(commands).encode())
        page[NameObject('/Contents')] = writer._add_object(stream)
    data = io.BytesIO()
    writer.write(data)
    return data.getvalue()


def main():
    load_dotenv('backend/.env')
    email, password = os.environ.get('LIVE_TEST_EMAIL'), os.environ.get('LIVE_TEST_PASSWORD')
    if not email or not password:
        raise RuntimeError('Set LIVE_TEST_EMAIL and LIVE_TEST_PASSWORD to an existing test account.')
    # Sign in only: never create a test account or send email automatically.
    auth = api._auth_request('token?grant_type=password', api.LoginRequest(email=email, password=password))
    user = api.database_user(auth['access_token'])
    book = None
    try:
        book = api.upload_pdf(user, 'Generated reader smoke test.pdf', sample_pdf())
        book_id = UUID(book['id'])
        print('Live PDF upload and metadata save passed.', flush=True)
        for current in [None, 2]:
            deadline = time.monotonic() + 600
            while True:
                result = api.load_reader_window(user, book_id, api.LoadWindowRequest(current_page=current, n=3))
                failed = next((row for row in result['pages'] if row['status'] == 'failed'), None)
                if failed:
                    raise RuntimeError(failed['error'])
                print(f"Window {result['first_page']}–{result['last_page']}: " + ', '.join(row['status'] for row in result['pages']), flush=True)
                if result['ready']:
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError('Live Parse jobs did not finish within ten minutes.')
                time.sleep(3)
        rows = api.get_reader_state(user, book_id)['pages']
        assert [row['page_num_pdf'] for row in rows] == [1, 2, 3, 4, 5]
        assert all(row['page_content']['blocks'] for row in rows)
        api.update_book(user, book_id, api.BookUpdate(last_source_page=2,
            last_text_anchor={'block_id': rows[1]['page_content']['blocks'][0]['block_id'], 'offset': 0}))
        assert api.get_reader_state(user, book_id)['book']['last_source_page'] == 2
        print('Live page cache and saved reading position passed.', flush=True)
    finally:
        if book:
            try:
                api._storage_request(user, 'DELETE', 'object/books', remove_paths=[book['pdf_storage_path']])
            finally:
                api.delete_record(user, 'books', UUID(book['id']))
            print('Temporary test book and PDF removed.', flush=True)


if __name__ == '__main__':
    main()
