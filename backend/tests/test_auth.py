import os
import unittest
from unittest.mock import Mock, patch

import requests
from fastapi.testclient import TestClient

from backend.app import app


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.env = patch.dict(os.environ, {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "test-key"})
        self.env.start()
        self.addCleanup(self.env.stop)
        profiles = patch("backend.api_functions._ensure_profile", return_value={"onboarding_completed": False})
        profiles.start()
        self.addCleanup(profiles.stop)

    def remote(self, payload, status=200):
        return Mock(ok=status < 400, status_code=status, json=Mock(return_value=payload))

    def test_signup_requires_confirmation(self):
        with patch("backend.api_functions.requests.post", return_value=self.remote({"id": "user-id", "email": "reader@example.com"})) as remote:
            response = self.client.post("/auth/signup", json={"email": "reader@example.com", "password": "test-password"})
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.json()["session"])
        self.assertIsNone(response.json()["user"])
        self.assertTrue(remote.call_args.args[0].endswith("/auth/v1/signup"))

    def test_login_returns_session(self):
        payload = {"access_token": "access", "refresh_token": "refresh", "expires_in": 3600, "token_type": "bearer", "user": {"id": "user-id", "email": "reader@example.com"}}
        with patch("backend.api_functions.requests.post", return_value=self.remote(payload)) as remote:
            response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "test-password"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["session"]["access_token"], "access")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(remote.call_args.kwargs["json"]["password"], "test-password")

    def test_errors_and_secret_redaction(self):
        for status, payload, expected in [
            (400, {"error_code": "invalid_credentials"}, 401),
            (400, {"error_code": "email_not_confirmed"}, 403),
            (429, {}, 429),
            (500, {"message": "internal-secret"}, 503),
        ]:
            with self.subTest(status=status, payload=payload), patch("backend.api_functions.requests.post", return_value=self.remote(payload, status)):
                response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "test-password"})
                self.assertEqual(response.status_code, expected)
                self.assertNotIn("internal-secret", response.text)
        with patch("backend.api_functions.requests.post") as remote:
            response = self.client.post("/auth/signup", json={"email": "invalid", "password": "secret"})
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("secret", response.text)
            remote.assert_not_called()

    def test_missing_configuration_and_network_error(self):
        with patch.dict(os.environ, {}, clear=True):
            response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "test-password"})
            self.assertEqual(response.status_code, 503)
        with patch("backend.api_functions.requests.post", side_effect=requests.Timeout):
            response = self.client.post("/auth/login", json={"email": "reader@example.com", "password": "test-password"})
            self.assertEqual(response.status_code, 503)
