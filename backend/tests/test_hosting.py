import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import app, frontend_dist
from backend.api_functions import AuthResponse


class HostingTests(unittest.TestCase):
    def test_prefixed_health_and_auth(self):
        client = TestClient(app)
        self.assertEqual(client.get("/api/health").json(), {"status": "ok"})
        self.assertEqual(client.get("/api/auth/me").status_code, 401)
        with patch("backend.api_functions.authenticate", return_value=AuthResponse(message="Logged in.")) as authenticate:
            response = client.post("/api/auth/login", json={"email": "reader@example.com", "password": "password"})
            self.assertEqual(response.status_code, 200)
            authenticate.assert_called_once()

    @unittest.skipUnless((frontend_dist / "index.html").is_file(), "Build frontend first")
    def test_frontend_served_by_fastapi(self):
        client = TestClient(app)
        response = client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response.headers["content-type"])
        self.assertIn('<div id="root">', response.text)
        asset = next((frontend_dist / "assets").glob("*.js"))
        self.assertEqual(client.get(f"/assets/{asset.name}").status_code, 200)
        self.assertEqual(client.get("/api/nonexistent").status_code, 404)
