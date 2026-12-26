import base64
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException
from pydantic import ValidationError
from sarvamai.core.api_error import ApiError
from backend.api_functions import NarrationRequest, create_page_narration


class NarrationTests(unittest.TestCase):
    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_mp3_and_preferences(self, factory):
        convert = factory.return_value.text_to_speech.convert_stream
        convert.return_value = iter([b'mp3-', b'bytes'])
        response = create_page_narration(NarrationRequest(text='Hello', language='hi', rate=1.5))
        self.assertEqual(base64.b64decode(response['audio']), b'mp3-bytes')
        payload = convert.call_args.kwargs
        self.assertEqual(payload['language_code'], 'hi-IN')
        self.assertEqual(payload['pace'], 1.5)
        self.assertEqual(payload['model'], 'bulbul:v4-flash')

    def test_limits(self):
        for values in ({'text': 'x' * 3501}, {'text': 'hello', 'rate': 3}, {'text': 'hello', 'language': 'xx'}):
            with self.assertRaises(ValidationError):
                NarrationRequest(**values)
        with self.assertRaises(HTTPException) as error:
            create_page_narration(NarrationRequest(text='   '))
        self.assertEqual(error.exception.status_code, 422)

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_upstream_failure_is_not_audio(self, factory):
        factory.return_value.text_to_speech.convert_stream.side_effect = ApiError(status_code=402, body='private upstream details')
        with self.assertRaises(HTTPException) as error:
            create_page_narration(NarrationRequest(text='hello'))
        self.assertEqual(error.exception.status_code, 502)
        self.assertNotIn('private upstream', error.exception.detail)
