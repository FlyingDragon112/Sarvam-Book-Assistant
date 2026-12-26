import os
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from backend.app import app


class OnboardingTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        env = patch.dict(os.environ, {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "test-key"})
        env.start()
        self.addCleanup(env.stop)

    def response(self, data, status=200):
        return Mock(ok=status < 400, status_code=status, json=Mock(return_value=data))

    def test_login_checks_completion_instead_of_account_existence(self):
        for completed, expected in [(None, True), (False, True), (True, False)]:
            user = {"id": "existing-user", "email": "reader@example.com", "user_metadata": {"onboarding_completed": completed}}
            session = {"access_token": "access", "refresh_token": "refresh", "expires_in": 3600, "token_type": "bearer", "user": user}
            with self.subTest(completed=completed), patch("backend.api_functions.requests.post", return_value=self.response(session)), patch("backend.api_functions._ensure_profile", return_value={"onboarding_completed": completed}):
                response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "password"})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["onboarding_required"], expected)

    def test_complete_and_retrieve_onboarding(self):
        details = {"name": "Reader", "objective": "Build a reading habit", "reading_frequency": "daily"}
        user = {"id": "user-id", "email": "reader@example.com"}
        profile = {"user_id": "user-id", "name": "Reader", "reading_objective": details["objective"], "reading_frequency": "daily", "onboarding_completed": True}
        with patch("backend.api_functions._user_request", return_value=user), patch("backend.api_functions._ensure_profile", return_value=profile), patch("backend.api_functions._db_request", return_value=[profile]) as remote:
            response = self.client.post("/onboarding", json=details, headers={"Authorization": "Bearer access"})
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json()["onboarding_required"])
            self.assertEqual(remote.call_args.args[:3], ("access", "profiles", "PATCH"))
            self.assertEqual(remote.call_args.kwargs["body"], {"name": details["name"], "reading_objective": details["objective"], "reading_frequency": "daily", "onboarding_completed": True})
            response = self.client.get("/auth/me", headers={"Authorization": "Bearer access"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["name"], "Reader")
            self.assertFalse(response.json()["onboarding_required"])

    def test_auth_and_invalid_input(self):
        with patch("backend.api_functions.requests.request") as remote:
            self.assertEqual(self.client.get("/auth/me").status_code, 401)
            self.assertEqual(self.client.post("/onboarding", json={}).status_code, 401)
            self.assertEqual(self.client.post("/onboarding", json={"name": "  ", "objective": "Read", "reading_frequency": "daily"}, headers={"Authorization": "Bearer access"}).status_code, 422)
            remote.assert_not_called()
        with patch("backend.api_functions.requests.request", return_value=self.response({}, 401)):
            self.assertEqual(self.client.get("/auth/me", headers={"Authorization": "Bearer expired"}).status_code, 401)

    def test_profile_failure_does_not_claim_onboarding_complete(self):
        with patch("backend.api_functions.requests.request", return_value=self.response({}, 500)):
            response = self.client.get("/auth/me", headers={"Authorization": "Bearer access"})
            self.assertEqual(response.status_code, 502)
