import io
import json
import unittest
import httpx
from sarvamai import SarvamAI
from backend.sarvam_client import parse_request


class SdkTransportTests(unittest.TestCase):
    def test_saaras_upload_serialization(self):
        def handle(request):
            self.assertEqual(request.url.path, '/speech-to-text')
            self.assertIn(b'saaras:v4', request.content)
            self.assertIn(b'unknown', request.content)
            self.assertIn(b'codemix', request.content)
            self.assertIn(b'recorded-question', request.content)
            return httpx.Response(200, json={'transcript': 'Explain this passage.', 'language_code': 'en-IN', 'request_id': 'test'})
        with httpx.Client(transport=httpx.MockTransport(handle)) as transport:
            sdk = SarvamAI(api_subscription_key='test-key', httpx_client=transport)
            response = sdk.speech_to_text.transcribe(file=('question.webm', io.BytesIO(b'recorded-question'), 'audio/webm'),
                model='saaras:v4', language_code='unknown', mode='codemix')
            self.assertEqual(response.transcript, 'Explain this passage.')

    def test_reasoning_disabled_is_sent_to_v2(self):
        def handle(request):
            payload = json.loads(request.content)
            self.assertEqual(request.url.path, '/v2/chat/completions')
            self.assertIn('reasoning_effort', payload)
            self.assertIsNone(payload['reasoning_effort'])
            return httpx.Response(200, json={'id': 'test', 'object': 'chat.completion', 'created': 0,
                'model': 'sarvam-105b', 'choices': [{'index': 0, 'finish_reason': 'stop',
                'message': {'role': 'assistant', 'content': '{}'}}],
                'usage': {'prompt_tokens': 1, 'completion_tokens': 1, 'total_tokens': 2}})
        with httpx.Client(transport=httpx.MockTransport(handle)) as transport:
            sdk = SarvamAI(api_subscription_key='test-key', httpx_client=transport)
            sdk.chat.completions_v2(model='sarvam-105b', reasoning_effort=None,
                messages=[{'role': 'user', 'content': 'Define bank.'}], stream=False)

    def test_parse_upload_preserves_idempotency_and_sdk_file_shape(self):
        def handle(request):
            self.assertEqual(request.headers['Idempotency-Key'], 'existing-page-job')
            self.assertIn(b'filename="page.pdf"', request.content)
            self.assertIn(b'%PDF-test', request.content)
            return httpx.Response(200, json={'job_id': 'saved-job', 'run_id': 'run', 'status': 'pending'})
        with httpx.Client(transport=httpx.MockTransport(handle)) as transport:
            sdk = SarvamAI(api_subscription_key='test-key', httpx_client=transport)
            result = parse_request(sdk, 'POST', '/parse',
                files={'file': ('page.pdf', io.BytesIO(b'%PDF-test'), 'application/pdf')},
                data={'language': 'en-IN', 'output_format': 'json', 'content_type': 'printed'},
                headers={'Idempotency-Key': 'existing-page-job'})
            self.assertEqual(result['job_id'], 'saved-job')

    def test_sdk_stream_yields_binary_chunks(self):
        def handle(request):
            self.assertEqual(request.url.path, '/text-to-speech/stream')
            return httpx.Response(200, headers={'Content-Type': 'audio/mpeg'}, content=b'mp3-data')
        with httpx.Client(transport=httpx.MockTransport(handle)) as transport:
            sdk = SarvamAI(api_subscription_key='test-key', httpx_client=transport)
            self.assertEqual(b''.join(sdk.text_to_speech.convert_stream(text='Hello',
                language_code='en-IN', model='bulbul:v4-flash', speaker='shubh_enhi_ads')), b'mp3-data')
