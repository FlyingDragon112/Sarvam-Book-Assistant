"""API business logic, called by routes defined in app.py."""

import os

from fastapi import HTTPException
from pydantic import BaseModel, EmailStr, Field, SecretStr
import requests


class LoginRequest(BaseModel):
    email: EmailStr
    password: SecretStr = Field(min_length=1, max_length=1024)


class SignupRequest(LoginRequest):
    password: SecretStr = Field(min_length=8, max_length=1024)


class AuthUser(BaseModel):
    id: str
    email: str | None = None


class AuthSession(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str
    expires_in: int
    expires_at: int | None = None


class AuthResponse(BaseModel):
    message: str
    user: AuthUser | None = None
    session: AuthSession | None = None
    onboarding_required: bool | None = None


class OnboardingRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    objective: str = Field(min_length=1, max_length=2000)
    reading_frequency: str = Field(min_length=1, max_length=100)

    model_config = {"str_strip_whitespace": True, "extra": "forbid"}


class ProfileResponse(BaseModel):
    user: AuthUser
    onboarding_required: bool
    name: str | None = None
    objective: str | None = None
    reading_frequency: str | None = None


def _needs_onboarding(user: dict) -> bool:
    metadata = user.get("user_metadata") or {}
    return metadata.get("onboarding_completed") is not True


def _profile(user: dict) -> ProfileResponse:
    try:
        metadata = user.get("user_metadata") or {}
        return ProfileResponse(
            user=AuthUser.model_validate(user),
            onboarding_required=_needs_onboarding(user),
            name=metadata.get("name"),
            objective=metadata.get("objective"),
            reading_frequency=metadata.get("reading_frequency"),
        )
    except (ValueError, AttributeError):
        raise HTTPException(502, "Invalid user profile from authentication service.") from None


def _user_request(method: str, token: str, metadata: dict | None = None) -> dict:
    """Supabase validates the bearer token; never trust a client-provided user ID."""
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not url.startswith("https://") or not key:
        raise HTTPException(503, "Supabase authentication is not configured.")
    kwargs = {"json": {"data": metadata}} if metadata is not None else {}
    try:
        response = requests.request(
            method, f"{url}/auth/v1/user",
            headers={"apikey": key, "Authorization": f"Bearer {token}"},
            timeout=(5, 20), **kwargs,
        )
    except requests.RequestException:
        raise HTTPException(503, "Authentication service is temporarily unavailable.") from None
    if response.status_code in {401, 403}:
        raise HTTPException(401, "Invalid or expired access token.", headers={"WWW-Authenticate": "Bearer"})
    if response.status_code == 429:
        raise HTTPException(429, "Too many requests. Please try again later.")
    if not response.ok:
        raise HTTPException(502, "Unable to read or update the user profile.")
    try:
        data = response.json()
    except ValueError:
        raise HTTPException(502, "Invalid user from authentication service.") from None
    if not isinstance(data, dict):
        raise HTTPException(502, "Invalid user from authentication service.")
    return data


def get_profile(token: str) -> ProfileResponse:
    return _profile(_user_request("GET", token))


def complete_onboarding(token: str, details: OnboardingRequest) -> ProfileResponse:
    metadata = {**details.model_dump(), "onboarding_completed": True}
    return _profile(_user_request("PUT", token, metadata))


def _auth_request(path: str, credentials: LoginRequest) -> dict:
    """Use Supabase's public Auth REST API without shared user-session state."""
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not url.startswith("https://") or not key:
        raise HTTPException(503, "Supabase authentication is not configured.")
    try:
        response = requests.post(
            f"{url}/auth/v1/{path}",
            headers={"apikey": key, "Content-Type": "application/json"},
            json={"email": str(credentials.email), "password": credentials.password.get_secret_value()},
            timeout=(5, 20),
        )
    except requests.RequestException:
        raise HTTPException(503, "Authentication service is temporarily unavailable.") from None
    try:
        data = response.json()
    except ValueError:
        raise HTTPException(502, "Invalid response from authentication service.") from None
    if not isinstance(data, dict):
        raise HTTPException(502, "Invalid response from authentication service.")
    if not response.ok:
        code = data.get("error_code") or data.get("code")
        if response.status_code == 429:
            raise HTTPException(429, "Too many authentication attempts. Please try again later.")
        if response.status_code >= 500:
            raise HTTPException(503, "Authentication service is temporarily unavailable.")
        if code == "email_not_confirmed":
            raise HTTPException(403, "Verify your email before logging in.")
        if code == "invalid_credentials":
            raise HTTPException(401, "Invalid email or password.")
        if code in {"user_already_exists", "email_exists"}:
            raise HTTPException(401, "Invalid email or password.")
        if code in {"bad_jwt", "no_authorization", "unexpected_audience"} or response.status_code == 401:
            raise HTTPException(503, "Authentication service configuration error.")
        if path.startswith("token"):
            raise HTTPException(401, "Invalid email or password.")
        if code == "weak_password":
            raise HTTPException(400, "Password does not meet the configured password requirements.")
        raise HTTPException(400, "Unable to sign up. Check your details or try logging in.")
    return data


def _session(data: dict) -> AuthSession | None:
    if not data.get("access_token"):
        return None
    try:
        return AuthSession.model_validate(data)
    except ValueError:
        raise HTTPException(502, "Invalid session from authentication service.") from None


def signup(credentials: SignupRequest) -> AuthResponse:
    data = _auth_request("signup", credentials)
    session = _session(data)
    # With confirmation enabled, Supabase returns a user without session tokens.
    # Do not expose that user: existing-account responses can be obfuscated.
    if session is None:
        return AuthResponse(message="If registration is available for this email, check your inbox to confirm it.")
    try:
        user = AuthUser.model_validate(data["user"])
    except (KeyError, ValueError):
        raise HTTPException(502, "Invalid user from authentication service.") from None
    return AuthResponse(message="Account created.", user=user, session=session,
                        onboarding_required=_needs_onboarding(data["user"]))


def login(credentials: LoginRequest) -> AuthResponse:
    data = _auth_request("token?grant_type=password", credentials)
    session = _session(data)
    if session is None:
        raise HTTPException(502, "Authentication service did not return a session.")
    try:
        user = AuthUser.model_validate(data["user"])
    except (KeyError, ValueError):
        raise HTTPException(502, "Invalid user from authentication service.") from None
    return AuthResponse(message="Logged in.", user=user, session=session,
                        onboarding_required=_needs_onboarding(data["user"]))


def authenticate(credentials: LoginRequest) -> AuthResponse:
    """Sign in first; create an account only when sign-in rejects credentials.

    Supabase enforces email uniqueness. An existing account with the wrong
    password cannot be recreated or have its password changed by this flow.
    Other failures (confirmation, rate limits, outages) never trigger signup.
    """
    try:
        return login(credentials)
    except HTTPException as exc:
        if exc.status_code != 401:
            raise
    if len(credentials.password.get_secret_value()) < 8:
        raise HTTPException(401, "Invalid email or password. New accounts require at least 8 characters.")
    return signup(SignupRequest(email=credentials.email, password=credentials.password))


def get_server_info() -> dict[str, str]:
    return {"name": "Reading Book Companion API", "docs": "/docs"}


def get_health() -> dict[str, str]:
    """Liveness check; does not call Sarvam or require external credentials."""
    return {"status": "ok"}
