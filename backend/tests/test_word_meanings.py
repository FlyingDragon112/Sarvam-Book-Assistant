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
        self.assertEqual(json.loads(options['messages'][1]['content'].split('Input data:\n')[1])['saved_meaning'], 'The land alongside a river.')
        self.assertEqual(result['meaning'], 'The land alongside a river.')
        self.assertEqual(database.call_args.kwargs['params']['user_id'], 'eq.reader-id')
        self.assertNotIn('response_format', options)
        self.assertEqual(options['reasoning_effort'], 'none')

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
        result = lookup_word_meaning(WordMeaningRequest(word='bank', language='hi'))
        self.assertEqual(result['meaning'], 'River edge.')

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_default_english_lookup_does_not_generate_translation(self, factory):
        factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(
            content=json.dumps({'meaning': 'Land beside a river.'})))])
        details = WordMeaningRequest(word='bank')
        self.assertEqual(details.language, 'en')
        result = lookup_word_meaning(details)
        self.assertEqual(result['translations'], {})
        schema = factory.return_value.chat.completions_v2.call_args.kwargs['response_format']['json_schema']['schema']
        self.assertNotIn('translation', schema['properties'])

    @patch('backend.api_functions._db_request', return_value=[{'word': 'bank', 'meaning': 'Saved river-edge definition.'}])
    @patch('backend.api_functions.create_sarvam_client')
    def test_english_saved_definition_requires_no_generation(self, factory, database):
        result = translate_saved_word(DatabaseUser('reader', 'token'), UUID(int=1), SavedWordTranslationRequest(language='en'))
        self.assertEqual(result['meaning'], 'Saved river-edge definition.')
        self.assertEqual(result['translations'], {})
        factory.assert_not_called()

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions._db_request', return_value=[{'word': 'bank', 'meaning': 'Land beside a river.'}])
    @patch('backend.api_functions.create_sarvam_client')
    def test_wrong_language_response_is_not_accepted(self, factory, database):
        factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(content=json.dumps({
            'term': 'bank', 'explanation': 'Land beside a river.', 'example': 'She sat there.'})))])
        with self.assertRaises(HTTPException) as error:
            translate_saved_word(DatabaseUser('reader', 'token'), UUID(int=1), SavedWordTranslationRequest(language='hi'))
        self.assertEqual(error.exception.status_code, 502)
        self.assertEqual(factory.return_value.chat.completions_v2.call_count, 2)

    @patch.dict('os.environ', {'SARVAM_API_KEY': 'test-key'})
    @patch('backend.api_functions.create_sarvam_client')
    def test_narrow_translations_use_explicit_v2_nonreasoning(self, factory):
        from backend.api_functions import translate_word_definition
        for language, translation in {
            'hi': {'term': 'संकीर्ण', 'explanation': 'कम चौड़ाई वाला; चौड़ा नहीं।', 'example': 'यह रास्ता संकीर्ण है।'},
            'bn': {'term': 'সরু', 'explanation': 'প্রস্থ কম; চওড়া নয়।', 'example': 'রাস্তাটি সরু।'},
        }.items():
            factory.return_value.chat.completions_v2.return_value = Mock(choices=[Mock(message=Mock(
                content=json.dumps(translation, ensure_ascii=False)))])
            result = translate_word_definition('narrow', 'Having a small width; not wide.', language)
            self.assertEqual(result['translations'][language], translation)
            self.assertEqual(result['meaning'], 'Having a small width; not wide.')
            options = factory.return_value.chat.completions_v2.call_args.kwargs
            self.assertEqual(options['model'], 'sarvam-105b')
            self.assertEqual(options['reasoning_effort'], 'none')
            self.assertNotIn('response_format', options)

    def test_auth_required(self):
        response = TestClient(app).post('/api/reader/word-meaning', json={'word': 'bank'})
        self.assertEqual(response.status_code, 401)
