"""Optional live Auth/DB smoke test, with no PDF upload or Sarvam usage.

Uses an existing account from LIVE_TEST_EMAIL/LIVE_TEST_PASSWORD; cleans up its
own temporary metadata record and signs out only the test's newly created session.
"""

import os
from uuid import UUID, uuid4

from fastapi.testclient import TestClient

from backend.app import app
from backend import api_functions as api


def main():
    email, password = os.environ.get('LIVE_TEST_EMAIL'), os.environ.get('LIVE_TEST_PASSWORD')
    if not email or not password:
        raise RuntimeError('Configure an existing test account.')
    client = TestClient(app)
    login = client.post('/api/auth/login', json={'email': email, 'password': password})
    assert login.status_code == 200, f'Login failed: HTTP {login.status_code}'
    assert 'refresh_token' not in login.json()['session']
    assert 'HttpOnly' in login.headers['set-cookie']
    restored_client = TestClient(app)
    restored_client.cookies.update(client.cookies)
    restored = restored_client.post('/api/auth/refresh')
    assert restored.status_code == 200, f'Restore failed: HTTP {restored.status_code}'
    token = restored.json()['session']['access_token']
    user = api.database_user(token)
    print('Live cookie-based session restore and token rotation passed.', flush=True)
    book = None
    try:
        book = api.create_book(user, api.BookCreate(title='Temporary font preference test',
            pdf_storage_path=f'{user.user_id}/{uuid4()}/document.pdf', total_pdf_pages=3))
        book_id = UUID(book['id'])
        api.update_book(user, book_id, api.BookUpdate(text_size=26))
        assert api.get_book(user, book_id)['text_size'] == 26
        api.update_book(user, book_id, api.BookUpdate(last_source_page=2,
            last_text_anchor={'block_id': 'p2-b1', 'offset': 12}))
        saved = api.get_book(user, book_id)
        assert saved['text_size'] == 26
        assert saved['last_text_anchor']['block_id'] == 'p2-b1'
        print('Live per-book text size and position preservation passed.', flush=True)
    finally:
        if book:
            api.delete_record(user, 'books', UUID(book['id']))
        restored_client.post('/api/auth/logout', headers={'Authorization': f'Bearer {token}'})
        assert restored_client.post('/api/auth/refresh').status_code == 401
        print('Test metadata removed; live sign-out passed.', flush=True)


if __name__ == '__main__':
    main()
