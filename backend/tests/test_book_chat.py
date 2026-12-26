import json
import unittest
from unittest.mock import Mock, patch
from uuid import UUID
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.app import app
from backend import api_functions as api


class BookChatTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('reader-id', 'test-token')
        self.book_id = UUID(int=1)
        self.book = {'title': 'Test book', 'total_pdf_pages': 170, 'last_text_anchor': {}}
        self.cursor = {'source_page': 2, 'block_id': 'p2-b1', 'offset': 10}
        self.rows = [self.row(1, 'First page.'), self.row(2, 'Read here. UNREAD END')]
        self.rows[1]['page_content']['blocks'].append({'block_id': 'p2-b2', 'text': 'FUTURE PARAGRAPH'})

    def row(self, number, text):
        return {'page_num_pdf': number, 'page_content': {'blocks': [{'block_id': f'p{number}-b1', 'text': text}]}}

    def run_chat(self, rows=None, cursor=None):
        self.factory = Mock()
        self.factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content='A grounded answer [PDF page 1].'))])
        with patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'}), \
             patch.object(api, 'get_book', return_value=self.book), \
             patch.object(api, '_db_request', return_value=self.rows if rows is None else rows) as database, \
             patch.object(api, 'create_sarvam_client', self.factory):
            result = api.book_chat(self.user, self.book_id, api.BookChatRequest(
                question='Summarize what I have read.', read_until=cursor or self.cursor))
            self.database = database
            return result

    def test_context_excludes_prefetched_and_unread_text(self):
        result = self.run_chat()
        options = self.factory.return_value.chat.completions_v2.call_args.kwargs
        system = options['messages'][0]['content']
        self.assertIn('First page.', system)
        self.assertIn('Read here.', system)
        self.assertNotIn('UNREAD END', system)
        self.assertNotIn('FUTURE PARAGRAPH', system)
        self.assertEqual(options['model'], 'sarvam-105b')
        self.assertIsNone(options['reasoning_effort'])
        self.assertEqual(result['read_through_page'], 2)
        self.assertEqual(self.database.call_args.kwargs['params']['user_id'], 'eq.reader-id')
        self.assertEqual(self.database.call_args.kwargs['params']['and'], '(page_num_pdf.lte.2)')

    def test_going_back_keeps_furthest_saved_boundary(self):
        self.book['last_text_anchor'] = {'read_until': self.cursor}
        result = self.run_chat(cursor={'source_page': 1, 'block_id': 'p1-b1', 'offset': 2})
        self.assertEqual(result['read_through_page'], 2)

    def test_missing_read_page_does_not_silently_summarize_partial_context(self):
        with self.assertRaises(HTTPException) as error:
            self.run_chat(rows=self.rows[1:])
        self.assertEqual(error.exception.status_code, 409)
        self.factory.assert_not_called()

    def test_unicode_boundary_uses_browser_utf16_offsets(self):
        self.run_chat(rows=[self.row(1, 'A😀B UNREAD')], cursor={'source_page': 1, 'block_id': 'p1-b1', 'offset': 4})
        content = self.factory.return_value.chat.completions_v2.call_args.kwargs['messages'][0]['content']
        self.assertIn('A😀B', content)
        self.assertNotIn('UNREAD', content)

    def test_large_reading_is_condensed_without_dropping_tail(self):
        text = 'START ' + 'x' * 65000 + ' END'
        result = self.run_chat(rows=[self.row(1, text)], cursor={'source_page': 1, 'block_id': 'p1-b1', 'offset': len(text)})
        calls = self.factory.return_value.chat.completions_v2.call_args_list
        self.assertEqual(len(calls), 3)
        self.assertIn('END', calls[1].kwargs['messages'][1]['content'])
        self.assertTrue(result['condensed'])

    def test_frontier_is_preserved_in_existing_book_json(self):
        self.book['last_text_anchor'] = {'read_until': self.cursor}
        with patch.object(api, 'get_book', return_value={**self.book, 'text_size': 19}), \
             patch.object(api, '_db_request', return_value=[self.book]) as remote:
            api.update_book(self.user, self.book_id, api.BookUpdate(last_source_page=1,
                last_text_anchor={'block_id': 'p1-b1', 'offset': 0, 'read_until': {'source_page': 1, 'block_id': 'p1-b1', 'offset': 3}}))
            self.assertEqual(remote.call_args.kwargs['body']['last_text_anchor']['read_until'], self.cursor)

    def test_requires_auth(self):
        response = TestClient(app).post(f'/api/books/{self.book_id}/chat', json={
            'question': 'Summary?', 'read_until': self.cursor})
        self.assertEqual(response.status_code, 401)
