import copy
import io
import unittest
from unittest.mock import Mock, patch
from uuid import UUID

from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter

from backend import api_functions as db
from backend.app import app

USER = '11111111-1111-4111-8111-111111111111'
BOOK = UUID('22222222-2222-4222-8222-222222222222')


class PdfPipelineTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
        env.start()
        self.addCleanup(env.stop)
        self.user = db.DatabaseUser(USER, 'user-token')
        writer = PdfWriter()
        for number in range(1, 9):
            writer.add_blank_page(width=100 + number, height=800)
        content = io.BytesIO()
        writer.write(content)
        self.pdf = content.getvalue()
        self.rows = {}
        self.submissions = []
        self.jobs = {}
        self.pending = False
        self.fail_save = False
        self.book = {'id': str(BOOK), 'user_id': USER, 'total_pdf_pages': 8,
                     'pdf_storage_path': f'{USER}/{BOOK}/document.pdf'}

    def database(self, token, table, method='GET', *, params=None, body=None, prefer=''):
        if table == 'books':
            return [copy.deepcopy(self.book)]
        self.assertEqual(table, 'loaded_pages')
        if method == 'POST':
            number = body['page_num_pdf']
            if number in self.rows:
                return []
            self.rows[number] = copy.deepcopy(body)
            return [copy.deepcopy(body)]
        number_filter = (params or {}).get('page_num_pdf', '')
        if number_filter.startswith('eq.'):
            numbers = [int(number_filter[3:])]
        else:
            first = int(number_filter[4:]) if number_filter.startswith('gte.') else 1
            last = int(params['and'].split('lte.')[1].rstrip(')')) if params and 'and' in params else 8
            numbers = list(range(first, last + 1))
        if method == 'PATCH':
            if self.fail_save:
                self.fail_save = False
                raise db.HTTPException(503, 'Simulated database restart')
            rows = []
            for number in numbers:
                if number not in self.rows or self.rows[number]['status'] == 'completed':
                    continue
                self.rows[number].update(copy.deepcopy(body))
                rows.append(copy.deepcopy(self.rows[number]))
            return rows
        return [copy.deepcopy(self.rows[number]) for number in numbers if number in self.rows]

    def sarvam(self, method, path, **kwargs):
        if method == 'POST':
            chunk = kwargs['files']['file'][1].getvalue()
            pdf = PdfReader(io.BytesIO(chunk))
            self.assertEqual(len(pdf.pages), 1)
            number = int(pdf.pages[0].mediabox.width) - 100
            key = kwargs['headers']['Idempotency-Key']
            self.submissions.append((number, key, chunk))
            job = self.jobs.setdefault(key, {'job_id': key, 'number': number})
            return {'job_id': job['job_id']}
        job_id = path.split('/')[1]
        if path.endswith('/status'):
            return {'status': 'pending' if self.pending else 'completed'}
        return {'documents': [{'pages': [{'page_num': 1, 'blocks': [
            {'reading_order': 1, 'layout_tag': 'paragraph', 'text': f"Text for PDF page {self.jobs[job_id]['number']}"},
            {'reading_order': 2, 'layout_tag': 'image', 'text': 'Ignore illustration'},
        ]}]}]}

    def run_window(self, **kwargs):
        with patch('backend.api_functions._db_request', side_effect=self.database), \
             patch('backend.api_functions._storage_request', return_value=Mock(content=self.pdf)), \
             patch('backend.api_functions._sarvam_request', side_effect=self.sarvam):
            return db.load_reader_window(self.user, BOOK, db.LoadWindowRequest(**kwargs))

    def test_initial_three_then_only_four_and_five_are_processed(self):
        self.assertTrue(self.run_window(n=3)['ready'])
        self.assertEqual([item[0] for item in self.submissions], [1, 2, 3])
        self.assertTrue(self.run_window(n=3)['ready'])
        self.assertEqual(len(self.submissions), 3)
        self.assertTrue(self.run_window(current_page=2, n=3)['ready'])
        self.assertEqual([item[0] for item in self.submissions], [1, 2, 3, 4, 5])
        self.assertEqual(self.rows[5]['page_content']['blocks'][0]['block_id'], 'p5-b1')
        self.assertEqual(len(self.rows[5]['page_content']['blocks']), 1)
        self.run_window(current_page=2, n=3)
        self.assertEqual(len(self.submissions), 5)

    def test_pending_jobs_resume_without_resubmitting_after_restart(self):
        self.pending = True
        result = self.run_window(n=1)
        self.assertFalse(result['ready'])
        self.assertEqual(self.rows[1]['status'], 'processing')
        self.pending = False
        result = self.run_window(n=1)
        self.assertTrue(result['ready'])
        self.assertEqual(len(self.submissions), 1)

    def test_submission_retries_use_identical_key_and_pdf_bytes(self):
        self.fail_save = True
        with self.assertRaises(db.HTTPException):
            self.run_window(n=1)
        self.assertEqual(self.rows[1]['status'], 'pending')
        self.assertTrue(self.run_window(n=1)['ready'])
        self.assertEqual(len(self.submissions), 2)
        self.assertEqual(self.submissions[0], self.submissions[1])
        self.assertEqual(len(self.jobs), 1)

    def test_upload_saves_original_pdf_and_book_metadata(self):
        with patch('backend.api_functions._storage_request') as storage, patch('backend.api_functions._db_request', return_value=[self.book]) as database:
            result = db.upload_pdf(self.user, 'Example.pdf', self.pdf)
            self.assertEqual(result['id'], str(BOOK))
            self.assertEqual(storage.call_args.kwargs['content'], self.pdf)
            body = database.call_args.kwargs['body']
            self.assertEqual(body['title'], 'Example')
            self.assertEqual(body['total_pdf_pages'], 8)
            self.assertTrue(body['pdf_storage_path'].startswith(f'{USER}/'))

    def test_upload_endpoint_and_bad_files(self):
        client = TestClient(app)
        with patch('backend.api_functions.database_user', return_value=self.user), patch('backend.api_functions.upload_pdf', return_value=self.book):
            response = client.post('/api/books/upload', files={'file': ('book.pdf', self.pdf, 'application/pdf')}, headers={'Authorization': 'Bearer token'})
            self.assertEqual(response.status_code, 201)
        with self.assertRaises(db.HTTPException) as error:
            db.upload_pdf(self.user, 'bad.pdf', b'not pdf')
        self.assertEqual(error.exception.status_code, 422)

    def test_boundaries_and_configurable_n(self):
        result = self.run_window(n=1)
        self.assertEqual([row['page_num_pdf'] for row in result['pages']], [1])
        result = self.run_window(current_page=7, n=3)
        self.assertEqual([row['page_num_pdf'] for row in result['pages']], [7, 8])
        self.assertEqual([item[0] for item in self.submissions], [1, 7, 8])

    def test_default_first_load_is_five_and_read_ahead_stays_three(self):
        self.run_window()
        self.assertEqual([item[0] for item in self.submissions], [1, 2, 3, 4, 5])
        self.run_window(current_page=2)
        self.assertEqual(len(self.submissions), 5)
        self.run_window(current_page=3)
        self.assertEqual([item[0] for item in self.submissions], [1, 2, 3, 4, 5, 6])

    def test_caller_cannot_substitute_someone_elses_sarvam_job(self):
        self.pending = True
        self.run_window(n=1)
        self.rows[1]['page_content']['_job']['job_id'] = 'some-other-job'
        with patch('backend.api_functions._db_request', side_effect=self.database), patch('backend.api_functions._sarvam_request') as remote:
            result = db.load_reader_window(self.user, BOOK, db.LoadWindowRequest(n=1))
            self.assertEqual(result['pages'][0]['status'], 'failed')
            remote.assert_not_called()
