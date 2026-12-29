import io
import os
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pypdf import PdfWriter

from backend import api_functions as api
from backend.app import app


class VercelUploadTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('11111111-1111-4111-8111-111111111111', 'user-token')
        self.environment = patch.dict(os.environ, {'SUPABASE_URL': 'https://example.supabase.co',
            'SUPABASE_PUBLISHABLE_KEY': 'sb_publishable_test', 'SARVAM_API_KEY': 'test-signing-key'})
        self.environment.start()
        self.addCleanup(self.environment.stop)
        writer = PdfWriter()
        writer.add_blank_page(width=600, height=800)
        output = io.BytesIO()
        writer.write(output)
        self.pdf = output.getvalue()

    def plan(self):
        return api.prepare_pdf_upload(self.user, api.PdfUploadStart(filename='Novel.pdf', size_bytes=len(self.pdf)))

    def test_plan_uses_only_account_storage_prefix_and_public_key(self):
        plan = self.plan()
        self.assertIn(f'/books/{self.user.user_id}/{plan["ticket"]["book_id"]}/document.pdf', plan['upload_url'])
        self.assertEqual(plan['publishable_key'], 'sb_publishable_test')
        self.assertNotIn('test-signing-key', str(plan))

    def test_completion_validates_pdf_before_saving_metadata(self):
        ticket = api.PdfUploadTicket(**self.plan()['ticket'])
        with patch.object(api, '_storage_request', return_value=Mock(content=self.pdf)) as storage, \
                patch.object(api, '_db_request', side_effect=[[], [{'id': str(ticket.book_id)}]]) as database:
            result = api.complete_pdf_upload(self.user, ticket)
        self.assertEqual(result['id'], str(ticket.book_id))
        self.assertEqual(storage.call_args.kwargs['max_bytes'], api.MAX_PDF_BYTES)
        self.assertEqual(database.call_args.kwargs['body']['total_pdf_pages'], 1)
        self.assertEqual(database.call_args.kwargs['body']['title'], 'Novel')
        self.assertIn('ignore-duplicates', database.call_args.kwargs['prefer'])

    def test_ticket_cannot_be_changed_or_used_by_another_account(self):
        original = self.plan()['ticket']
        for user, changes in [(self.user, {'filename': 'Changed.pdf'}),
                               (api.DatabaseUser('other-user', 'other-token'), {})]:
            with patch.object(api, '_storage_request') as storage, patch.object(api, '_db_request') as database:
                with self.assertRaises(HTTPException) as caught:
                    api.complete_pdf_upload(user, api.PdfUploadTicket(**{**original, **changes}))
                self.assertEqual(caught.exception.status_code, 403)
                storage.assert_not_called()
                database.assert_not_called()

    def test_expired_upload_is_rejected(self):
        values = self.plan()['ticket']
        values['expires_at'] = int(datetime.now(timezone.utc).timestamp()) - 1
        ticket = api.PdfUploadTicket(**values)
        ticket.signature = api._upload_signature(self.user, ticket.book_id, ticket.filename, ticket.size_bytes, ticket.expires_at)
        with self.assertRaises(HTTPException) as caught:
            api.complete_pdf_upload(self.user, ticket)
        self.assertEqual(caught.exception.status_code, 403)

    def test_completion_retry_keeps_existing_reading_position(self):
        ticket = api.PdfUploadTicket(**self.plan()['ticket'])
        with patch.object(api, '_db_request', return_value=[{'last_source_page': 9}]), patch.object(api, '_storage_request') as storage:
            self.assertEqual(api.complete_pdf_upload(self.user, ticket)['last_source_page'], 9)
            storage.assert_not_called()

    def test_incomplete_file_is_removed_without_creating_a_book(self):
        ticket = api.PdfUploadTicket(**self.plan()['ticket'])
        with patch.object(api, '_db_request', return_value=[]) as database, \
                patch.object(api, '_storage_request', return_value=Mock(content=self.pdf[:-5])) as storage:
            with self.assertRaises(HTTPException) as caught:
                api.complete_pdf_upload(self.user, ticket)
        self.assertEqual(caught.exception.status_code, 422)
        self.assertEqual(database.call_count, 1)
        self.assertEqual(storage.call_args.args[1], 'DELETE')

    def test_streamed_storage_download_is_bounded(self):
        response = Mock(ok=True)
        response.iter_content.return_value = iter([b'123', b'456'])
        with patch.object(api.requests, 'request', return_value=response):
            with self.assertRaises(HTTPException) as caught:
                api._storage_request(self.user, 'GET', 'object/test', max_bytes=5)
        self.assertEqual(caught.exception.status_code, 413)
        response.close.assert_called_once()

    def test_storage_outage_preserves_uploaded_file_for_retry(self):
        ticket = api.PdfUploadTicket(**self.plan()['ticket'])
        with patch.object(api, '_db_request', return_value=[]), \
                patch.object(api, '_storage_request', side_effect=HTTPException(503, 'Temporary outage')) as storage:
            with self.assertRaises(HTTPException):
                api.complete_pdf_upload(self.user, ticket)
        self.assertEqual(storage.call_count, 1)
        self.assertEqual(storage.call_args.args[1], 'GET')

    def test_upload_endpoints_require_auth_and_reject_oversized_plans(self):
        client = TestClient(app)
        self.assertEqual(client.post('/api/books/uploads/prepare', json={'filename': 'Book.pdf', 'size_bytes': 10}).status_code, 401)
        self.assertEqual(client.post('/api/books/uploads/complete', json={}).status_code, 401)
        with self.assertRaises(ValidationError):
            api.PdfUploadStart(filename='Book.pdf', size_bytes=api.MAX_PDF_BYTES + 1)

    def test_root_entrypoint_exports_the_same_application(self):
        from app import app as vercel_app
        self.assertIs(vercel_app, app)
        self.assertEqual(TestClient(vercel_app).get('/api/health').status_code, 200)
