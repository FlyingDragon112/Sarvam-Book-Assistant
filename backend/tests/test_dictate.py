import unittest
from unittest.mock import Mock, patch
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.app import app
from backend.api_functions import dictate_voice_note


class DictateTests(unittest.TestCase):
    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_audio_and_page_context_sent_to_sdk(self, factory):
        factory.return_value.dictate.transcribe.return_value = Mock(
            text='The keeper is patient.', degraded=None, language_code='en-IN')
        result = dictate_voice_note(b'recorded audio', 'note.webm', 'audio/webm;codecs=opus',
            'The Lantern Keeper', 'Mira studies the astrolabe.', 9)
        options = factory.return_value.dictate.transcribe.call_args.kwargs
        self.assertEqual(options['model'], 'dictate-v1')
        self.assertIn('The Lantern Keeper', options['context']['text'])
        self.assertIn('Mira studies the astrolabe.', options['context']['reference'])
        self.assertIn('page 9', options['context']['text'])
        self.assertEqual(options['file'][1].read(), b'recorded audio')
        self.assertEqual(options['file'][2], 'audio/webm')
        self.assertEqual(result['text'], 'The keeper is patient.')

    @patch('backend.api_functions.create_sarvam_client')
    def test_empty_and_oversized_audio_rejected_before_sdk(self, factory):
        for audio, status in ((b'', 422), (b'x' * 10_000_001, 413)):
            with self.assertRaises(HTTPException) as error:
                dictate_voice_note(audio, 'note.webm', 'audio/webm', 'Book', 'Page', 1)
            self.assertEqual(error.exception.status_code, status)
        factory.assert_not_called()

    def test_endpoint_requires_auth(self):
        response = TestClient(app).post('/api/reader/voice-note', files={'audio': ('note.webm', b'audio', 'audio/webm')},
            data={'book_title': 'Book', 'page_content': 'Page', 'page': '1'})
        self.assertEqual(response.status_code, 401)
