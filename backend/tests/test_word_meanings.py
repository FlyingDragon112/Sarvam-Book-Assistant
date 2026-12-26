import json
import unittest
from uuid import UUID
from unittest.mock import Mock, patch
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.app import app
from backend.api_functions import (WordMeaningRequest, lookup_word_meaning, DatabaseUser,
    SavedWordTranslationRequest, translate_saved_word)


class WordMeaningTests(unittest.TestCase):
    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions._db_request')
    @patch('backend.api_functions.create_sarvam_client')
    def test_translation_uses_owned_saved_definition(self, factory, database):
        database.return_value = [{'word': 'bank', 'meaning': 'The land alongside a river.'}]
        factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content=json.dumps({
            'term': 'किनारा', 'explanation': 'नदी के किनारे की भूमि।', 'example': 'नदी का किनारा सुंदर है।'})))])
        user = DatabaseUser('reader-id', 'test-token')
        result = translate_saved_word(user, UUID(int=1), SavedWordTranslationRequest(language='hi'))
        options = factory.return_value.chat.completions_v2.call_args.kwargs
        self.assertEqual(json.loads(options['messages'][1]['content'])['saved_meaning'], 'The land alongside a river.')
        self.assertEqual(result['meaning'], 'The land alongside a river.')
        self.assertEqual(database.call_args.kwargs['params']['user_id'], 'eq.reader-id')
        schema = options['response_format']['json_schema']['schema']
        self.assertNotIn('meaning', schema['properties'])
        self.assertIsNone(options['reasoning_effort'])

    @patch('backend.api_functions._db_request', return_value=[])
    @patch('backend.api_functions.create_sarvam_client')
    def test_missing_or_unowned_word_is_not_translated(self, factory, database):
        with self.assertRaises(HTTPException) as error:
            translate_saved_word(DatabaseUser('reader', 'token'), UUID(int=1), SavedWordTranslationRequest())
        self.assertEqual(error.exception.status_code, 404)
        factory.assert_not_called()

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_context_model_and_reasoning_disabled(self, factory):
        output = {'meaning': 'The land alongside a river.', 'translation': {
            'term': 'किनारा', 'explanation': 'नदी का किनारा।', 'example': 'वह नदी के किनारे बैठी।'}}
        completion = factory.return_value.chat.completions_v2
        completion.return_value = Mock(choices=[Mock(message=Mock(content=json.dumps(output)))])
        result = lookup_word_meaning(WordMeaningRequest(word='bank', context='She sat on the river bank.', language='hi'))
        options = completion.call_args.kwargs
        self.assertEqual(options['model'], 'sarvam-105b')
        self.assertIsNone(options['reasoning_effort'])
        self.assertEqual(json.loads(options['messages'][1]['content'].split('Input data:\n')[1])['surrounding_sentence'], 'She sat on the river bank.')
        self.assertEqual(options['response_format']['type'], 'json_schema')
        self.assertTrue(options['response_format']['json_schema']['strict'])
        self.assertEqual(result['translations']['hi']['term'], 'किनारा')

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_malformed_output_is_rejected(self, factory):
        factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content='invalid json'))])
        with self.assertRaises(HTTPException) as error:
            lookup_word_meaning(WordMeaningRequest(word='bank'))
        self.assertEqual(error.exception.status_code, 502)
        self.assertEqual(factory.return_value.chat.completions_v2.call_count, 2)

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_empty_response_is_retried_once(self, factory):
        valid = {'meaning': 'River edge.', 'translation': {'term': 'किनारा',
            'explanation': 'नदी का किनारा।', 'example': 'नदी का किनारा सुंदर है।'}}
        factory.return_value.chat.completions_v2.side_effect = [
            Mock(choices=[Mock(message=Mock(content=''))]),
            Mock(choices=[Mock(message=Mock(content=json.dumps(valid)))])]
        result = lookup_word_meaning(WordMeaningRequest(word='bank'))
        self.assertEqual(result['meaning'], 'River edge.')

    def test_auth_required(self):
        response = TestClient(app).post('/api/reader/word-meaning', json={'word': 'bank'})
        self.assertEqual(response.status_code, 401)
