import os
import unittest
from unittest.mock import Mock, patch
from uuid import UUID

from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend import api_functions as api
from backend.app import app

USER = '11111111-1111-4111-8111-111111111111'
BOOK = UUID('22222222-2222-4222-8222-222222222222')


class PersistentSessionTests(unittest.TestCase):
    def result(self, refresh='refresh-one'):
        return api.AuthResponse(message='Logged in.', user=api.AuthUser(id=USER),
            session=api.AuthSession(access_token='access', refresh_token=refresh, token_type='bearer', expires_in=3600), onboarding_required=False)

    def test_login_cookie_restores_session_and_rotates_cookie(self):
        client = TestClient(app)
        with patch.dict(os.environ, {'COOKIE_SECURE': 'false'}), patch('backend.api_functions.authenticate', return_value=self.result()):
            response = client.post('/api/auth/login', json={'email': 'reader@example.com', 'password': 'password'})
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('refresh_token', response.json()['session'])
        cookie = response.headers['set-cookie'].lower()
        self.assertIn('httponly', cookie)
        self.assertIn('samesite=lax', cookie)
        self.assertIn('path=/api/auth', cookie)
        self.assertIn('max-age=2592000', cookie)
        with patch.dict(os.environ, {'COOKIE_SECURE': 'false'}), patch('backend.api_functions.refresh_login', return_value=self.result('refresh-two')) as refresh:
            response = client.post('/api/auth/refresh')
            self.assertEqual(response.status_code, 200)
            self.assertNotIn('refresh_token', response.json()['session'])
            refresh.assert_called_once_with('refresh-one')
            self.assertEqual(client.cookies['pageling_refresh'], 'refresh-two')

    def test_secure_cookie_on_render(self):
        client = TestClient(app)
        with patch.dict(os.environ, {'COOKIE_SECURE': 'true'}), patch('backend.api_functions.authenticate', return_value=self.result()):
            response = client.post('/api/auth/login', json={'email': 'reader@example.com', 'password': 'password'})
            self.assertIn('Secure', response.headers['set-cookie'])

    def test_secure_cookie_defaults_on_vercel(self):
        with patch.dict(os.environ, {'VERCEL': '1'}, clear=True), patch('backend.api_functions.authenticate', return_value=self.result()):
            response = TestClient(app).post('/api/auth/login', json={'email': 'reader@example.com', 'password': 'password'})
        self.assertIn('Secure', response.headers['set-cookie'])

    def test_missing_or_invalid_session_is_cleared_but_outage_is_not(self):
        client = TestClient(app)
        self.assertEqual(client.post('/api/auth/refresh').status_code, 401)
        client.cookies.set('pageling_refresh', 'old', path='/api/auth')
        with patch('backend.api_functions.refresh_login', side_effect=HTTPException(503, 'Temporary outage')):
            response = client.post('/api/auth/refresh')
            self.assertEqual(response.status_code, 503)
            self.assertNotIn('set-cookie', response.headers)
        with patch('backend.api_functions.refresh_login', side_effect=HTTPException(401, 'Expired')):
            response = client.post('/api/auth/refresh')
            self.assertEqual(response.status_code, 401)
            self.assertIn('Max-Age=0', response.headers['set-cookie'])

    def test_logout_revokes_current_session_and_deletes_cookie(self):
        client = TestClient(app)
        with patch('backend.api_functions.logout_session') as logout:
            response = client.post('/api/auth/logout', headers={'Authorization': 'Bearer access'})
            self.assertEqual(response.status_code, 200)
            logout.assert_called_once_with('access')
            self.assertIn('Max-Age=0', response.headers['set-cookie'])

    def test_refresh_calls_supabase_with_refresh_token_only(self):
        payload = {'access_token': 'new-access', 'refresh_token': 'new-refresh', 'token_type': 'bearer', 'expires_in': 3600, 'user': {'id': USER}}
        response = Mock(ok=True, status_code=200, json=Mock(return_value=payload))
        with patch.dict(os.environ, {'SUPABASE_URL': 'https://example.supabase.co', 'SUPABASE_PUBLISHABLE_KEY': 'key'}), patch('backend.api_functions.requests.post', return_value=response) as remote, patch('backend.api_functions._ensure_profile', return_value={'onboarding_completed': True}):
            result = api.refresh_login('old-refresh')
            self.assertEqual(result.session.access_token, 'new-access')
            self.assertFalse(result.onboarding_required)
            self.assertEqual(remote.call_args.kwargs['json'], {'refresh_token': 'old-refresh'})


class BookTextSizeTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser(USER, 'access')
        self.book = {'id': str(BOOK), 'total_pdf_pages': 10,
            'last_text_anchor': {'block_id': 'p2-b1', 'offset': 12, 'font_size': 24}}

    def test_text_size_update_preserves_position_without_new_database_column(self):
        with patch('backend.api_functions._db_request', side_effect=[[self.book], [{**self.book, 'last_text_anchor': {**self.book['last_text_anchor'], 'font_size': 28}}]]) as remote:
            result = api.update_book(self.user, BOOK, api.BookUpdate(text_size=28))
            body = remote.call_args.kwargs['body']
            self.assertNotIn('text_size', body)
            self.assertEqual(body['last_text_anchor'], {'block_id': 'p2-b1', 'offset': 12, 'font_size': 28})
            self.assertEqual(result['text_size'], 28)

    def test_position_updates_preserve_saved_text_size(self):
        with patch('backend.api_functions._db_request', side_effect=[[self.book], [self.book]]) as remote:
            api.update_book(self.user, BOOK, api.BookUpdate(last_source_page=3, last_text_anchor={'block_id': 'p3-b1', 'offset': 0}))
            self.assertEqual(remote.call_args.kwargs['body']['last_text_anchor']['font_size'], 24)

    def test_text_size_bounds(self):
        for size in [0, 14, 31, None]:
            with self.subTest(size=size), self.assertRaises(ValueError):
                api.BookUpdate(text_size=size)
