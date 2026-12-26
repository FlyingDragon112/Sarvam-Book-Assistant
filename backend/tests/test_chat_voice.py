import unittest
from unittest.mock import Mock, patch
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.app import app
from backend.api_functions import transcribe_chat_question


class ChatVoiceTests(unittest.TestCase):
    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_saaras_sdk_transcription(self, factory):
        factory.return_value.speech_to_text.transcribe.return_value = Mock(transcript='Explain the passage.', language_code='en-IN')
        result = transcribe_chat_question(b'audio', 'question.webm', 'audio/webm;codecs=opus')
        options = factory.return_value.speech_to_text.transcribe.call_args.kwargs
        self.assertEqual(options['model'], 'saaras:v4')
        self.assertEqual(options['language_code'], 'unknown')
        self.assertEqual(options['mode'], 'codemix')
        self.assertEqual(options['file'][1].read(), b'audio')
        self.assertEqual(options['file'][2], 'audio/webm')
        self.assertEqual(result['text'], 'Explain the passage.')

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_silence_and_long_questions_rejected(self, factory):
        for transcript in ['', 'x' * 2001]:
            factory.return_value.speech_to_text.transcribe.return_value = Mock(transcript=transcript)
            with self.assertRaises(HTTPException) as error:
                transcribe_chat_question(b'audio', 'question.webm', 'audio/webm')
            self.assertEqual(error.exception.status_code, 422)

    @patch('backend.api_functions.create_sarvam_client')
    def test_empty_and_oversized_uploads_rejected(self, factory):
        for audio, status in ((b'', 422), (b'a' * 10_000_001, 413)):
            with self.assertRaises(HTTPException) as error:
                transcribe_chat_question(audio, 'question.webm', 'audio/webm')
            self.assertEqual(error.exception.status_code, status)
        factory.assert_not_called()

    def test_endpoint_requires_auth(self):
        response = TestClient(app).post('/api/reader/chat/transcribe', files={'audio': ('question.webm', b'audio', 'audio/webm')})
        self.assertEqual(response.status_code, 401)
