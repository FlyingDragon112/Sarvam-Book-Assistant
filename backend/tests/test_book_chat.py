import json
import unittest
from unittest.mock import Mock, patch
from uuid import UUID
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sarvamai.core.api_error import ApiError
from backend.app import app
from backend import api_functions as api


class BookChatTests(unittest.TestCase):
    def test_natural_language_first_answer_needs_no_json_wrapper(self):
        client = Mock()
        client.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(
            content='Mira found a brass key and decided to ask the keeper about it.'))])
        answer = api._chat_completion(client, [
            {'role': 'system', 'content': 'Answer using the excerpt.'},
            {'role': 'user', 'content': 'Mira found a key. Summarize this passage.'}])
        self.assertIn('brass key', answer)
        client.chat.completions_v2.assert_called_once()
        self.assertNotIn('response_format', client.chat.completions_v2.call_args.kwargs)

    def test_empty_answer_is_retried_once(self):
        client = Mock()
        client.chat.completions_v2.side_effect = [
            Mock(choices=[Mock(message=Mock(content=''))]),
            Mock(choices=[Mock(message=Mock(content='{"answer":"Recovered answer."}'))])]
        with self.assertLogs(api.logger, level='WARNING'):
            answer = api._chat_completion(client, [{'role': 'user', 'content': 'Summary?'}])
        self.assertEqual(answer, 'Recovered answer.')
        self.assertEqual(client.chat.completions_v2.call_count, 2)

    def test_temporary_upstream_failure_is_retried_once(self):
        client = Mock()
        client.chat.completions_v2.side_effect = [ApiError(status_code=503, body={'error': {'code': 'unavailable'}}),
            Mock(choices=[Mock(message=Mock(content='{"answer":"Recovered answer."}'))])]
        with self.assertLogs(api.logger, level='WARNING'):
            self.assertEqual(api._chat_completion(client, []), 'Recovered answer.')

    def test_persistent_empty_answer_stops_after_two_attempts(self):
        client = Mock()
        client.chat.completions_v2.return_value = Mock(choices=[])
        with self.assertLogs(api.logger, level='WARNING'), self.assertRaises(HTTPException) as error:
            api._chat_completion(client, [])
        self.assertEqual(error.exception.status_code, 502)
        self.assertEqual(client.chat.completions_v2.call_count, 2)

    def test_render_errors_distinguish_credentials_credits_and_rate_limits(self):
        self.assertIn('SARVAM_API_KEY', api._chat_upstream_error(401).detail)
        self.assertIn('credits', api._chat_upstream_error(402).detail)
        self.assertEqual(api._chat_upstream_error(429).status_code, 429)
        self.assertEqual(api._chat_upstream_error(503).status_code, 503)

    def setUp(self):
        self.user = api.DatabaseUser('reader-id', 'test-token')
        self.book_id = UUID(int=1)
        self.book = {'title': 'Test book', 'total_pdf_pages': 170, 'last_text_anchor': {}}
        self.cursor = {'source_page': 2, 'block_id': 'p2-b1', 'offset': 10}
        self.rows = [self.row(1, 'First page.'), self.row(2, 'Read here. UNREAD END')]
        self.rows[1]['page_content']['blocks'].append({'block_id': 'p2-b2', 'text': 'FUTURE PARAGRAPH'})

    def row(self, number, text):
        return {'page_num_pdf': number, 'page_content': {'blocks': [{'block_id': f'p{number}-b1', 'text': text}]}}

    def run_chat(self, rows=None, cursor=None, replies=None):
        self.factory = Mock()
        self.factory.return_value.decisions.create.return_value = Mock(answers={
            'related': Mock(noul=0.99), 'current_book': Mock(noul=0.99)})
        self.factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content='{"answer":"A grounded answer [PDF page 1]."}'))])
        if replies is not None:
            self.factory.return_value.chat.completions_v2.side_effect = [
                Mock(choices=[Mock(message=Mock(content=json.dumps({'answer': answer})))]) for answer in replies]
        with patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'}), \
             patch.object(api, 'get_book', return_value=self.book), \
             patch.object(api, '_db_request', return_value=self.rows if rows is None else rows) as database, \
             patch.object(api, 'create_sarvam_client', self.factory):
            result = api.book_chat(self.user, self.book_id, api.BookChatRequest(
                question='Summarize what I have read.', read_until=cursor or self.cursor))
            self.database = database
            return result

    def test_first_message_ellipsis_is_repaired_before_returning(self):
        with self.assertLogs(api.logger, level='WARNING'):
            result = self.run_chat(replies=['...', 'The first page introduces the setting; the reader then reaches the next passage.'])
        self.assertNotEqual(result['answer'], '...')
        self.assertEqual(self.factory.return_value.chat.completions_v2.call_count, 2)
        messages = self.factory.return_value.chat.completions_v2.call_args.kwargs['messages']
        self.assertEqual([message['role'] for message in messages], ['system', 'user'])
        self.assertIn('First page.', messages[-1]['content'])
        self.assertIn('Reader question:\nSummarize what I have read.', messages[-1]['content'])
        self.assertIn('preceding generation', messages[0]['content'])

    def test_placeholder_never_becomes_a_successful_first_reply(self):
        with self.assertLogs(api.logger, level='WARNING'), self.assertRaises(HTTPException) as error:
            self.run_chat(replies=['...', '… ????'])
        self.assertEqual(error.exception.status_code, 502)

    def test_meaningful_answers_allow_indian_languages(self):
        for answer in ['Mira found a key.', 'मीरा को एक चाबी मिली।', 'மீரா ஒரு சாவியைக் கண்டாள்.']:
            self.assertEqual(api.ChatAnswer(answer=answer).answer, answer)
        for answer in ['...', '…', '???', '   ', 'Your answer here']:
            with self.assertRaises(ValueError):
                api.ChatAnswer(answer=answer)

    def test_context_excludes_prefetched_and_unread_text(self):
        result = self.run_chat()
        options = self.factory.return_value.chat.completions_v2.call_args.kwargs
        system = options['messages'][-1]['content']
        self.assertIn('First page.', system)
        self.assertIn('Read here.', system)
        self.assertNotIn('UNREAD END', system)
        self.assertNotIn('FUTURE PARAGRAPH', system)
        self.assertEqual(options['model'], 'sarvam-105b')
        self.assertIsNone(options['reasoning_effort'])
        self.assertNotIn('response_format', options, 'Chat replies must use the working natural-language generation path')
        self.assertEqual(options['max_tokens'], 4096)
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
        content = self.factory.return_value.chat.completions_v2.call_args.kwargs['messages'][-1]['content']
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
