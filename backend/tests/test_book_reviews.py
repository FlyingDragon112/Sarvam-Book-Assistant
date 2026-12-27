import unittest
from unittest.mock import patch
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from backend import api_functions as api


class BookReviewTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('reader-id', 'test-token')
        self.book_id = UUID(int=1)

    def test_review_saves_separately_with_owner_and_server_title(self):
        with patch.object(api, 'get_book', return_value={'title': 'Real book'}) as ownership, \
                patch.object(api, '_db_request', return_value=[{'id': 'review'}]) as remote:
            result = api.save_book_review(self.user, self.book_id,
                api.BookReviewSave(content='  My takeaway  ', rating=4, author='Author'))
            ownership.assert_called_once_with(self.user, self.book_id)
            self.assertEqual(result['id'], 'review')
            self.assertEqual(remote.call_args.args[1], 'book_reviews')
            self.assertEqual(remote.call_args.kwargs['body'], {
                'user_id': 'reader-id', 'book_id': str(self.book_id), 'book_title': 'Real book',
                'content': 'My takeaway', 'rating': 4, 'author': 'Author'})
            self.assertEqual(remote.call_args.kwargs['params']['on_conflict'], 'user_id,book_id')

    def test_unowned_book_cannot_be_reviewed(self):
        with patch.object(api, 'get_book', side_effect=HTTPException(404, 'Record not found.')), \
                patch.object(api, '_db_request') as remote:
            with self.assertRaises(HTTPException):
                api.save_book_review(self.user, self.book_id, api.BookReviewSave(content='Review'))
            remote.assert_not_called()

    def test_whitespace_review_is_rejected(self):
        with patch.object(api, 'get_book', return_value={'title': 'Book'}), patch.object(api, '_db_request') as remote:
            with self.assertRaises(ValidationError):
                api.save_book_review(self.user, self.book_id, api.BookReviewSave(content='   '))
            remote.assert_not_called()

    def test_rating_is_optional_but_must_be_whole_stars(self):
        self.assertIsNone(api.BookReviewSave(content='Review').rating)
        for rating in [0, 6, 3.5, True]:
            with self.assertRaises(ValidationError):
                api.BookReviewSave(content='Review', rating=rating)

    def test_journal_is_scoped_to_authenticated_user(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_book_reviews(self.user, 100, 200)
            self.assertEqual(remote.call_args.args[1], 'book_reviews')
            self.assertEqual(remote.call_args.kwargs['params'], {
                'user_id': 'eq.reader-id', 'order': 'created_at.desc,id', 'limit': 100, 'offset': 200})
