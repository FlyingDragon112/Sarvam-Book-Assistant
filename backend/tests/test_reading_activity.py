import unittest
from unittest.mock import patch
from uuid import UUID
from backend import api_functions as api


class ReadingActivityTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('reader-id', 'test-token')
        self.book = {'id': str(UUID(int=1)), 'total_pdf_pages': 170, 'text_size': 24,
            'last_text_anchor': {'font_size': 24, 'reading_days': ['2026-12-24', '2026-12-25']}}

    def test_progress_preserves_previous_days_and_uses_supplied_local_date(self):
        with patch.object(api, 'get_book', return_value=self.book), patch.object(api, '_db_request', return_value=[self.book]) as remote:
            api.update_book(self.user, UUID(int=1), api.BookUpdate(last_source_page=9,
                last_text_anchor={'block_id': 'p9-b1', 'offset': 0}, reading_days=['2026-12-26']))
            body = remote.call_args.kwargs['body']
            self.assertNotIn('reading_days', body)
            self.assertEqual(body['last_text_anchor']['reading_days'], ['2026-12-24', '2026-12-25', '2026-12-26'])
            self.assertEqual(body['last_text_anchor']['font_size'], 24)

    def test_repeat_reads_do_not_duplicate_or_remove_history(self):
        with patch.object(api, 'get_book', return_value=self.book), patch.object(api, '_db_request', return_value=[self.book]) as remote:
            api.update_book(self.user, UUID(int=1), api.BookUpdate(last_source_page=2,
                last_text_anchor={'block_id': 'p2-b1', 'offset': 0}, reading_days=['2026-12-25', '2026-12-25']))
            self.assertEqual(remote.call_args.kwargs['body']['last_text_anchor']['reading_days'], ['2026-12-24', '2026-12-25'])

    def test_font_change_does_not_record_a_reading_day(self):
        with patch.object(api, 'get_book', return_value=self.book), patch.object(api, '_db_request', return_value=[self.book]) as remote:
            api.update_book(self.user, UUID(int=1), api.BookUpdate(text_size=25))
            body = remote.call_args.kwargs['body']
            self.assertNotIn('last_read_at', body)
            self.assertEqual(body['last_text_anchor']['reading_days'], ['2026-12-24', '2026-12-25'])

    def test_history_reads_are_scoped_to_authenticated_user(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_user_reading_sessions(self.user, 100, 0)
            self.assertEqual(remote.call_args.kwargs['params']['user_id'], 'eq.reader-id')
            self.assertEqual(remote.call_args.args[1], 'reading_sessions')
