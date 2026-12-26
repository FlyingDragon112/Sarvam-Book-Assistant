import os
import unittest
from unittest.mock import Mock, patch
from uuid import UUID

import requests
from fastapi.testclient import TestClient

from backend import api_functions as db
from backend.app import app

USER = "11111111-1111-4111-8111-111111111111"
BOOK = "22222222-2222-4222-8222-222222222222"
RECORD = "33333333-3333-4333-8333-333333333333"


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.headers = {"Authorization": "Bearer access"}
        env = patch.dict(os.environ, {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "public-key"})
        env.start()
        self.addCleanup(env.stop)

    def response(self, data, status=200):
        return Mock(ok=status < 400, status_code=status, content=b"json", json=Mock(return_value=data))

    def test_database_uses_caller_token_and_filters_owner(self):
        with patch("backend.api_functions.requests.request", side_effect=[
            self.response({"id": USER}), self.response([{"id": BOOK, "user_id": USER}]),
        ]) as remote:
            response = self.client.get("/api/books?limit=10&offset=5", headers=self.headers)
            self.assertEqual(response.status_code, 200)
            args = remote.call_args
            self.assertTrue(args.args[1].endswith("/rest/v1/books"))
            self.assertEqual(args.kwargs["headers"]["Authorization"], "Bearer access")
            self.assertEqual(args.kwargs["headers"]["apikey"], "public-key")
            self.assertEqual(args.kwargs["params"]["user_id"], f"eq.{USER}")
            self.assertEqual(args.kwargs["params"]["offset"], 5)

    def test_all_protected_routes_require_login(self):
        for path in ["/api/books", f"/api/books/{BOOK}/pages", f"/api/books/{BOOK}/notes", f"/api/books/{BOOK}/highlights", f"/api/books/{BOOK}/words", f"/api/books/{BOOK}/reading-sessions"]:
            self.assertEqual(self.client.get(path).status_code, 401)

    def test_create_children_sets_owner_and_checks_parent(self):
        for collection, payload, table in [
            ("notes", {"source_page": 1, "content": "A note"}, "notes"),
            ("highlights", {"source_page": 1, "selected_text": "Text", "text_anchor": {"block_id": "b1"}}, "highlights"),
            ("words", {"source_page": 1, "word": "word", "meaning": "meaning"}, "saved_words"),
            ("reading-sessions", {}, "reading_sessions"),
        ]:
            with self.subTest(collection=collection), patch("backend.api_functions._user_request", return_value={"id": USER}), patch("backend.api_functions._db_request", side_effect=[
                [{"id": BOOK, "total_pdf_pages": 10}], [{"id": RECORD}],
            ]) as remote:
                response = self.client.post(f"/api/books/{BOOK}/{collection}", json=payload, headers=self.headers)
                self.assertEqual(response.status_code, 201, response.text)
                self.assertEqual(remote.call_args.args[1], table)
                self.assertEqual(remote.call_args.kwargs["body"]["user_id"], USER)
                self.assertEqual(remote.call_args.kwargs["body"]["book_id"], BOOK)

    def test_cannot_supply_owner_or_use_missing_parent(self):
        with patch("backend.api_functions._user_request", return_value={"id": USER}), patch("backend.api_functions._db_request", return_value=[]) as remote:
            response = self.client.post(f"/api/books/{BOOK}/notes", json={"source_page": 1, "content": "note", "user_id": USER}, headers=self.headers)
            self.assertEqual(response.status_code, 422)
            remote.assert_not_called()
            response = self.client.post(f"/api/books/{BOOK}/notes", json={"source_page": 1, "content": "note"}, headers=self.headers)
            self.assertEqual(response.status_code, 404)
            self.assertEqual(remote.call_count, 1)

    def test_loaded_page_upsert_and_ordered_window(self):
        with patch("backend.api_functions._user_request", return_value={"id": USER}), patch("backend.api_functions._db_request", side_effect=[
            [{"total_pdf_pages": 10}], [{"page_num_pdf": 3}],
        ]) as remote:
            response = self.client.put(f"/api/books/{BOOK}/pages/3", json={"page_content": {"blocks": []}}, headers=self.headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(remote.call_args.kwargs["params"]["on_conflict"], "book_id,page_num_pdf")
            self.assertIn("merge-duplicates", remote.call_args.kwargs["prefer"])
        with patch("backend.api_functions._user_request", return_value={"id": USER}), patch("backend.api_functions._db_request", side_effect=[
            [{"total_pdf_pages": 10}], [],
        ]) as remote:
            self.client.get(f"/api/books/{BOOK}/pages?start_page=4&n=3", headers=self.headers)
            self.assertEqual(remote.call_args.kwargs["params"]["page_num_pdf"], "gte.4")
            self.assertEqual(remote.call_args.kwargs["params"]["and"], "(page_num_pdf.lte.6)")

    def test_invalid_source_page_never_writes(self):
        with patch("backend.api_functions._user_request", return_value={"id": USER}), patch("backend.api_functions._db_request", return_value=[{"total_pdf_pages": 2}]) as remote:
            response = self.client.post(f"/api/books/{BOOK}/notes", json={"source_page": 3, "content": "note"}, headers=self.headers)
            self.assertEqual(response.status_code, 422)
            self.assertEqual(remote.call_count, 1)

    def test_profile_row_overrides_old_metadata(self):
        user = {"id": USER, "user_metadata": {"onboarding_completed": True}}
        with patch("backend.api_functions._db_request", return_value=[{"user_id": USER, "onboarding_completed": False}]) as remote:
            self.assertFalse(db._ensure_profile("access", user)["onboarding_completed"])
            self.assertEqual(remote.call_count, 1)

    def test_imports_legacy_profile_once_without_overwriting(self):
        user = {"id": USER, "user_metadata": {"name": "Reader", "objective": "Learn", "onboarding_completed": True}}
        with patch("backend.api_functions._db_request", side_effect=[[], [], [{"user_id": USER, "onboarding_completed": True}]]) as remote:
            self.assertTrue(db._ensure_profile("access", user)["onboarding_completed"])
            self.assertEqual(remote.call_args_list[1].kwargs["body"]["reading_objective"], "Learn")
            self.assertIn("ignore-duplicates", remote.call_args_list[1].kwargs["prefer"])

    def test_db_failure_does_not_trigger_signup(self):
        payload = {"access_token": "access", "refresh_token": "refresh", "expires_in": 3600, "token_type": "bearer", "user": {"id": USER}}
        with patch("backend.api_functions.requests.post", return_value=self.response(payload)) as auth, patch("backend.api_functions._db_request", side_effect=db.HTTPException(401, "Invalid or expired access token.")):
            response = self.client.post("/api/auth/login", json={"email": "reader@example.com", "password": "password"})
            self.assertEqual(response.status_code, 401)
            self.assertEqual(auth.call_count, 1)

    def test_errors_are_mapped_without_exposing_database_details(self):
        for status, code, expected in [(400, "23514", 422), (409, "23505", 409), (404, "PGRST205", 503), (403, "42501", 403)]:
            with self.subTest(code=code), patch("backend.api_functions.requests.request", return_value=self.response({"code": code, "message": "private database detail"}, status)):
                with self.assertRaises(db.HTTPException) as error:
                    db._db_request("access", "books")
                self.assertEqual(error.exception.status_code, expected)
                self.assertNotIn("private", error.exception.detail)
        with patch("backend.api_functions.requests.request", side_effect=requests.Timeout):
            with self.assertRaises(db.HTTPException) as error:
                db._db_request("access", "books")
            self.assertEqual(error.exception.status_code, 503)

    def test_update_delete_and_session_constraints(self):
        user = db.DatabaseUser(USER, "access")
        with patch("backend.api_functions._db_request", return_value=[]):
            with self.assertRaises(db.HTTPException) as error:
                db.delete_record(user, "notes", UUID(RECORD))
            self.assertEqual(error.exception.status_code, 404)
        with patch("backend.api_functions._db_request", return_value=[{"started_at": "2026-01-01T10:00:00Z", "active_seconds": 50, "source_pages_read": 1, "ended_at": None}]):
            with self.assertRaises(db.HTTPException) as error:
                db.update_record(user, "reading_sessions", UUID(RECORD), db.SessionUpdate(active_seconds=20))
            self.assertEqual(error.exception.status_code, 422)
