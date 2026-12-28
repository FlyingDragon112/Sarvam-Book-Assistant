import unittest
from unittest.mock import patch
from uuid import UUID

from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend import api_functions as api, sample_books
from backend.app import app


class SampleBookTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('11111111-1111-4111-8111-111111111111', 'reader-token')
        self.other = api.DatabaseUser('22222222-2222-4222-8222-222222222222', 'other-token')

    def test_new_copy_has_stable_identity_and_uses_bundled_pdf(self):
        with patch.object(api, '_db_request', side_effect=lambda *args, **kw: [kw['body']] if 'body' in kw else []) as db:
            book = api.start_sample_book(self.user, 'hamlet')
            other_book = api.start_sample_book(self.other, 'hamlet')

        self.assertNotEqual(book['id'], other_book['id'])
        self.assertEqual(book['title'], 'Hamlet')
        self.assertEqual(book['sample_id'], 'hamlet')
        self.assertEqual(other_book['sample_id'], 'hamlet')
        upload = {'id': book['id'], 'user_id': self.user.user_id, 'pdf_storage_path': 'ordinary-upload.pdf'}
        self.assertNotIn('sample_id', api._book_response(upload))
        self.assertGreater(book['total_pdf_pages'], 0)
        self.assertEqual(db.call_args.kwargs['params'], {'on_conflict': 'id'})
        self.assertIn('ignore-duplicates', db.call_args.kwargs['prefer'])
        self.assertTrue(sample_books.bundled_pdf(self.user.user_id, UUID(book['id']), book['pdf_storage_path']).is_file())
        self.assertIsNone(sample_books.bundled_pdf(self.other.user_id, UUID(book['id']), book['pdf_storage_path']))

    def test_existing_copy_and_concurrent_insert_preserve_saved_page(self):
        book_id = sample_books.sample_copy_id(self.user.user_id, 'alchemist')
        saved = {'id': str(book_id), 'last_source_page': 12, 'status': 'reading'}
        with patch.object(api, '_db_request', side_effect=[[saved]]) as database:
            self.assertEqual(api.start_sample_book(self.user, 'alchemist')['last_source_page'], 12)
            database.assert_called_once()

        # First lookup saw no row. Another request inserted the book before our insert.
        with patch.object(api, '_db_request', side_effect=[[], [], [saved]]) as database:
            self.assertEqual(api.start_sample_book(self.user, 'alchemist')['last_source_page'], 12)
            self.assertEqual(database.call_count, 3)

    def test_only_known_samples_can_be_started(self):
        with patch.object(api, '_db_request') as database:
            with self.assertRaises(HTTPException) as error:
                api.start_sample_book(self.user, 'missing')
            self.assertEqual(error.exception.status_code, 404)
            database.assert_not_called()

    def test_start_endpoint_requires_a_signed_in_account(self):
        client = TestClient(app)
        self.assertEqual(client.post('/api/books/samples/hamlet').status_code, 401)
        with patch.object(api, 'database_user', return_value=self.user), \
                patch.object(api, 'start_sample_book', return_value={'id': 'existing'}) as start:
            response = client.post('/api/books/samples/hamlet', headers={'Authorization': 'Bearer token'})
        self.assertEqual(response.json()['id'], 'existing')
        start.assert_called_once_with(self.user, 'hamlet')

    def test_reader_submits_bundled_page_without_uploading_a_copy(self):
        book_id = sample_books.sample_copy_id(self.user.user_id, 'hamlet')
        book = {'total_pdf_pages': 144, 'pdf_storage_path': sample_books.sample_copy_path(self.user.user_id, 'hamlet')}
        with patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'}), \
                patch.object(api, 'get_book', return_value=book), \
                patch.object(api, '_db_request', side_effect=lambda *args, **kw: [kw['body']] if 'body' in kw else []), \
                patch.object(api, '_update_parse_row', return_value={'status': 'processing'}), \
                patch.object(api, '_storage_request') as storage, \
                patch.object(api, '_sarvam_request', side_effect=[{'job_id': 'job'}, {'status': 'pending'}]) as parser:
            result = api.load_reader_window(self.user, book_id, api.LoadWindowRequest(n=1))
        storage.assert_not_called()
        self.assertEqual(result['pages'][0]['status'], 'processing')
        file = parser.call_args_list[0].kwargs['files']['file'][1]
        self.assertEqual(len(api.PdfReader(file).pages), 1)
