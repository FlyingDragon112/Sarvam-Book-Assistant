import json
import unittest
from unittest.mock import Mock, patch
from uuid import UUID
import httpx
from fastapi import HTTPException
from sarvamai import SarvamAI
from backend import api_functions as api


class PrismTests(unittest.TestCase):
    def client(self, related=0.99, current_book=0.99):
        client = Mock()
        client.decisions.create.return_value = Mock(answers={
            'related': Mock(noul=related), 'current_book': Mock(noul=current_book)})
        return client

    def test_followup_context_and_book_title_are_supplied(self):
        client = self.client()
        history = [{'role': 'user', 'content': 'Explain Mira’s choice.'}, {'role': 'assistant', 'content': 'Mira chose to ask the keeper.'}]
        result = api._classify_book_question(client, 'The Lantern Keeper', 'Why did she do that?', history, 'Mira found a key.')
        options = client.decisions.create.call_args.kwargs
        self.assertEqual(options['model'], 'sarvam-prism')
        state = json.loads(options['state'])
        self.assertEqual(state['recent_conversation'], history)
        self.assertEqual(state['current_book_title'], 'The Lantern Keeper')
        self.assertTrue(result['related'])
        self.assertEqual(options['questions']['related']['type'], 'noul')
        self.assertNotIn('temperature', options)
        self.assertNotIn('max_tokens', options)

    def run_chat(self, client):
        book = {'title': 'The Lantern Keeper', 'total_pdf_pages': 170, 'last_text_anchor': {}}
        rows = [{'page_num_pdf': 1, 'page_content': {'blocks': [{'block_id': 'p1-b1', 'text': 'Mira found a key.'}]}}]
        with patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'}), patch.object(api, 'get_book', return_value=book), \
             patch.object(api, '_db_request', return_value=rows), patch.object(api, 'create_sarvam_client', return_value=client):
            return api.book_chat(api.DatabaseUser('reader', 'token'), UUID(int=1), api.BookChatRequest(
                question='What is the weather today?', read_until={'source_page': 1, 'block_id': 'p1-b1', 'offset': 17}))

    def test_unrelated_question_never_reaches_105b(self):
        client = self.client(related=0.02)
        result = self.run_chat(client)
        self.assertFalse(result['related'])
        self.assertIn('book-related', result['answer'])
        client.chat.completions_v2.assert_not_called()

    def test_prism_failure_does_not_bypass_the_gate(self):
        client = self.client()
        client.decisions.create.side_effect = httpx.ConnectError('not connected')
        with self.assertLogs(api.logger, level='WARNING'), self.assertRaises(HTTPException) as error:
            self.run_chat(client)
        self.assertEqual(error.exception.status_code, 503)
        client.chat.completions_v2.assert_not_called()

    def test_general_book_questions_can_use_literary_knowledge(self):
        client = self.client(current_book=0.01)
        client.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content='A novella is a short novel.'))])
        result = self.run_chat(client)
        self.assertTrue(result['related'])
        self.assertIn('general literary knowledge', client.chat.completions_v2.call_args.kwargs['messages'][0]['content'])
        client.decisions.create.assert_called_once()

    def test_state_is_bounded_for_prism_context_window(self):
        client = self.client()
        api._classify_book_question(client, 'Book', 'Why?', [{'role': 'user', 'content': 'क' * 6000}] * 10, 'क' * 200000)
        state = client.decisions.create.call_args.kwargs['state']
        self.assertLess(len(state.encode('utf-8')), 16000)

    def test_actual_sdk_decisions_serialization(self):
        def handle(request):
            self.assertEqual(request.url.path, '/v2/systemone')
            payload = json.loads(request.content)
            self.assertEqual(payload['model'], 'sarvam-prism')
            self.assertEqual(payload['questions']['related']['type'], 'noul')
            return httpx.Response(200, json={'model': 'sarvam-prism', 'answers': {
                'related': {'type': 'noul', 'noul': 0.98}, 'current_book': {'type': 'noul', 'noul': 0.95}},
                'usage': {'input_tokens': 100, 'output_tokens': 0}})
        with httpx.Client(transport=httpx.MockTransport(handle)) as transport:
            client = SarvamAI(api_subscription_key='test-key', httpx_client=transport)
            self.assertTrue(api._classify_book_question(client, 'Book', 'Summarize this passage.', [], 'Mira finds a key.')['related'])
