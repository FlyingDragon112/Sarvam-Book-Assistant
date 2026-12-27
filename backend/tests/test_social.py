import unittest
from unittest.mock import patch
from uuid import UUID

from fastapi import HTTPException
from backend import api_functions as api


class SocialTests(unittest.TestCase):
    def setUp(self):
        self.user = api.DatabaseUser('reader-id', 'token')

    def test_social_feed_reads_demo_reviews_with_reviewer_names(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_social_reviews(self.user, 20, 40)
            self.assertEqual(remote.call_args.args[1], 'social_demo_reviews')
            filters = remote.call_args.kwargs['params']
            self.assertIn('social_demo_profiles(name,username)', filters['select'])
            self.assertEqual(filters['offset'], 40)

    def test_personal_journal_stays_separate_from_social(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_book_reviews(self.user, 20, 0)
            self.assertEqual(remote.call_args.args[1], 'book_reviews')
            self.assertEqual(remote.call_args.kwargs['params']['user_id'], 'eq.reader-id')

    def test_search_matches_title_or_author_before_pagination(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_social_reviews(self.user, 20, 40, '  Jane Austen  ', 'a-z')
            filters = remote.call_args.kwargs['params']
            self.assertEqual(filters['or'], '(book_title.ilike."%Jane Austen%",author.ilike."%Jane Austen%")')
            self.assertEqual(filters['order'], 'book_title.asc,id')
            self.assertEqual(filters['offset'], 40)

    def test_rating_and_reverse_title_sort_are_stable(self):
        for sort, order in [('rating', 'rating.desc,book_title.asc,id'),
                            ('rating-asc', 'rating.asc,book_title.asc,id'), ('z-a', 'book_title.desc,id')]:
            with patch.object(api, '_db_request', return_value=[]) as remote:
                api.list_social_reviews(self.user, 20, 0, '', sort)
                self.assertEqual(remote.call_args.kwargs['params']['order'], order)
                self.assertNotIn('or', remote.call_args.kwargs['params'])

    def test_unsupported_sort_is_rejected(self):
        with patch.object(api, '_db_request') as remote:
            with self.assertRaises(HTTPException):
                api.list_social_reviews(self.user, 20, 0, '', 'invalid')
            remote.assert_not_called()

    def test_search_quotes_reserved_filter_characters(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_social_reviews(self.user, 20, 0, 'Book, (Vol. 1)')
            self.assertEqual(remote.call_args.kwargs['params']['or'],
                '(book_title.ilike."%Book, (Vol. 1)%",author.ilike."%Book, (Vol. 1)%")')

    def test_saved_list_belongs_to_current_user(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            api.list_reading_list(self.user, 100, 0)
            self.assertEqual(remote.call_args.args[1], 'reading_list')
            self.assertEqual(remote.call_args.kwargs['params']['user_id'], 'eq.reader-id')

    def test_add_uses_server_review_metadata_and_deduplicates_books(self):
        review = {'id': str(UUID(int=1)), 'book_title': 'Jane Eyre', 'author': 'Charlotte Brontë'}
        with patch.object(api, '_db_request', side_effect=[[review], [{'id': 'entry'}]]) as remote:
            self.assertEqual(api.add_social_book_to_reading_list(self.user, UUID(int=1)), {'id': 'entry'})
            self.assertEqual(remote.call_args.args[1], 'reading_list')
            self.assertEqual(remote.call_args.kwargs['body'], {
                'user_id': 'reader-id', 'book_title': 'Jane Eyre', 'author': 'Charlotte Brontë',
                'source_review_id': str(UUID(int=1))})
            self.assertEqual(remote.call_args.kwargs['params']['on_conflict'], 'user_id,book_title,author')

    def test_missing_social_review_cannot_be_saved(self):
        with patch.object(api, '_db_request', return_value=[]) as remote:
            with self.assertRaises(HTTPException) as error:
                api.add_social_book_to_reading_list(self.user, UUID(int=1))
            self.assertEqual(error.exception.status_code, 404)
            self.assertEqual(remote.call_count, 1)

    def test_removal_is_scoped_to_owner(self):
        with patch.object(api, '_db_request', return_value=[{'id': str(UUID(int=2))}]) as remote:
            api.delete_record(self.user, 'reading_list', UUID(int=2))
            self.assertEqual(remote.call_args.args[1:3], ('reading_list', 'DELETE'))
            self.assertEqual(remote.call_args.kwargs['params']['user_id'], 'eq.reader-id')
