import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from backend.app import app


class UnifiedAuthTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        env = patch.dict("os.environ", {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "test"})
        env.start()
        self.addCleanup(env.stop)
        profiles = patch("backend.api_functions._ensure_profile", side_effect=lambda token, user: {
            "onboarding_completed": user.get("user_metadata", {}).get("onboarding_completed") is True,
        })
        profiles.start()
        self.addCleanup(profiles.stop)

    def response(self, data, status=200):
        return Mock(ok=status < 400, status_code=status, json=Mock(return_value=data))

    def session(self, completed):
        return {"access_token": "access", "refresh_token": "refresh", "expires_in": 3600, "token_type": "bearer", "user": {"id": "user", "user_metadata": {"onboarding_completed": completed}}}

    def test_existing_user_signs_in_without_signup(self):
        with patch("backend.api_functions.requests.post", return_value=self.response(self.session(True))) as remote:
            response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "password"})
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json()["onboarding_required"])
            self.assertEqual(remote.call_count, 1)

    def test_new_user_created_and_sent_to_onboarding(self):
        with patch("backend.api_functions.requests.post", side_effect=[
            self.response({"error_code": "invalid_credentials"}, 400),
            self.response(self.session(False)),
        ]) as remote:
            response = self.client.post("/auth/login", json={"email": "new@example.com", "password": "password"})
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.json()["onboarding_required"])
            self.assertTrue(remote.call_args_list[1].args[0].endswith("/signup"))

    def test_existing_user_wrong_password_is_rejected(self):
        with patch("backend.api_functions.requests.post", side_effect=[
            self.response({"error_code": "invalid_credentials"}, 400),
            self.response({"error_code": "user_already_exists"}, 422),
        ]):
            response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "wrong-password"})
            self.assertEqual(response.status_code, 401)
            self.assertNotIn("session", response.json())

    def test_upstream_failure_does_not_attempt_signup(self):
        for status, code in [(429, "over_request_rate_limit"), (500, "unexpected_failure"), (400, "email_not_confirmed")]:
            with patch("backend.api_functions.requests.post", return_value=self.response({"error_code": code}, status)) as remote:
                self.client.post("/auth/login", json={"email": "reader@example.com", "password": "password"})
                self.assertEqual(remote.call_count, 1)
