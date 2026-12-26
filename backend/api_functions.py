"""API business logic, called by routes defined in app.py."""

import os
import io
import hashlib
import hmac
import json
from html.parser import HTMLParser
from urllib.parse import quote
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import ClassVar, Literal
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, SecretStr, model_validator
import requests
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError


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
    weekly_goal_minutes: int | None = Field(default=None, ge=0, le=10080)

    model_config = {"str_strip_whitespace": True, "extra": "forbid"}


class ProfileResponse(BaseModel):
    user: AuthUser
    onboarding_required: bool
    name: str | None = None
    objective: str | None = None
    reading_frequency: str | None = None
    weekly_goal_minutes: int | None = None


def _profile(user: dict, row: dict) -> ProfileResponse:
    try:
        return ProfileResponse(
            user=AuthUser.model_validate(user),
            onboarding_required=row.get("onboarding_completed") is not True,
            name=row.get("name"),
            objective=row.get("reading_objective"),
            reading_frequency=row.get("reading_frequency"),
            weekly_goal_minutes=row.get("weekly_goal_minutes"),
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
    user = _user_request("GET", token)
    return _profile(user, _ensure_profile(token, user))


def complete_onboarding(token: str, details: OnboardingRequest) -> ProfileResponse:
    user = _user_request("GET", token)
    _ensure_profile(token, user)
    values = {"name": details.name, "reading_objective": details.objective,
              "reading_frequency": details.reading_frequency, "onboarding_completed": True}
    if "weekly_goal_minutes" in details.model_fields_set:
        values["weekly_goal_minutes"] = details.weekly_goal_minutes
    rows = _db_request(token, "profiles", "PATCH", params={"user_id": f"eq.{user['id']}"}, body=values)
    return _profile(user, _require_row(rows))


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
                        onboarding_required=_ensure_profile(session.access_token, data["user"]).get("onboarding_completed") is not True)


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
                        onboarding_required=_ensure_profile(session.access_token, data["user"]).get("onboarding_completed") is not True)


def authenticate(credentials: LoginRequest) -> AuthResponse:
    """Sign in first; create an account only when sign-in rejects credentials.

    Supabase enforces email uniqueness. An existing account with the wrong
    password cannot be recreated or have its password changed by this flow.
    Other failures (confirmation, rate limits, outages) never trigger signup.
    """
    try:
        return login(credentials)
    except HTTPException as exc:
        if exc.status_code != 401 or exc.detail != "Invalid email or password.":
            raise
    if len(credentials.password.get_secret_value()) < 8:
        raise HTTPException(401, "Invalid email or password. New accounts require at least 8 characters.")
    return signup(SignupRequest(email=credentials.email, password=credentials.password))


def refresh_login(refresh_token: str) -> AuthResponse:
    """Rotate a Supabase refresh token supplied through the HTTP-only cookie."""
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not url.startswith("https://") or not key:
        raise HTTPException(503, "Supabase authentication is not configured.")
    try:
        response = requests.post(f"{url}/auth/v1/token?grant_type=refresh_token",
            headers={"apikey": key}, json={"refresh_token": refresh_token}, timeout=(5, 20))
    except requests.RequestException:
        raise HTTPException(503, "Authentication service is temporarily unavailable.") from None
    if response.status_code in {400, 401, 403, 422}:
        raise HTTPException(401, "Your session expired. Please sign in again.")
    if response.status_code == 429:
        raise HTTPException(429, "Too many authentication attempts. Please try again shortly.")
    if not response.ok:
        raise HTTPException(503, "Authentication service is temporarily unavailable.")
    try:
        data = response.json()
        session = _session(data)
        user = AuthUser.model_validate(data["user"])
    except (ValueError, KeyError, TypeError):
        raise HTTPException(502, "Invalid session from authentication service.") from None
    if session is None:
        raise HTTPException(502, "Authentication service did not return a session.")
    profile = _ensure_profile(session.access_token, data["user"])
    return AuthResponse(message="Session restored.", user=user, session=session,
                        onboarding_required=profile.get("onboarding_completed") is not True)


def logout_session(token: str | None) -> None:
    if not token:
        return
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not url.startswith("https://") or not key:
        return
    try:
        requests.post(f"{url}/auth/v1/logout?scope=local", headers={"apikey": key,
            "Authorization": f"Bearer {token}"}, timeout=(5, 10))
    except requests.RequestException:
        pass  # Local sign-out always clears the browser cookie.


def get_server_info() -> dict[str, str]:
    return {"name": "Reading Book Companion API", "docs": "/docs"}


def get_health() -> dict[str, str]:
    """Liveness check; does not call Sarvam or require external credentials."""
    return {"status": "ok"}


# Database requests always use the caller's token, so Supabase RLS stays active.
TABLES = {"profiles", "books", "loaded_pages", "reading_sessions", "notes", "highlights", "saved_words"}


@dataclass(frozen=True)
class DatabaseUser:
    user_id: str
    token: str = field(repr=False)


def database_user(token: str) -> DatabaseUser:
    user = _user_request("GET", token)
    try:
        return DatabaseUser(str(UUID(user["id"])), token)
    except (KeyError, TypeError, ValueError):
        raise HTTPException(502, "Invalid user from authentication service.") from None


def _db_request(token: str, table: str, method: str = "GET", *, params: dict | None = None,
                body: dict | None = None, prefer: str = "return=representation") -> list[dict]:
    if table not in TABLES:
        raise ValueError("Unsupported database table.")
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not url.startswith("https://") or not key:
        raise HTTPException(503, "Supabase database is not configured.")
    try:
        response = requests.request(
            method, f"{url}/rest/v1/{table}",
            headers={"apikey": key, "Authorization": f"Bearer {token}", "Prefer": prefer},
            params=params, json=body, timeout=(5, 30),
        )
    except requests.RequestException:
        raise HTTPException(503, "Database is temporarily unavailable.") from None
    if response.status_code == 401:
        raise HTTPException(401, "Invalid or expired access token.", headers={"WWW-Authenticate": "Bearer"})
    if response.status_code == 403:
        raise HTTPException(403, "You do not have permission for this database operation.")
    if response.status_code == 429:
        raise HTTPException(429, "Too many database requests. Please try again later.")
    try:
        data = response.json() if response.content else []
    except ValueError:
        raise HTTPException(502, "Invalid response from database.") from None
    if not response.ok:
        code = data.get("code") if isinstance(data, dict) else None
        if code == "23505":
            raise HTTPException(409, "This record already exists.")
        if code == "23503":
            raise HTTPException(409, "The referenced record is missing or belongs to another user.")
        if code in {"23514", "23502", "22P02", "22007"}:
            raise HTTPException(422, "The record does not satisfy the database constraints.")
        if code in {"PGRST205", "42P01", "42703", "PGRST204"}:
            raise HTTPException(503, "Database schema is missing or does not match the configured tables.")
        raise HTTPException(503 if response.status_code >= 500 else 502, "Database operation failed.")
    if not isinstance(data, list) or not all(isinstance(row, dict) for row in data):
        raise HTTPException(502, "Invalid response from database.")
    return data


def _require_row(rows: list[dict]) -> dict:
    if not rows:
        raise HTTPException(404, "Record not found.")
    return rows[0]


def _ensure_profile(token: str, user: dict) -> dict:
    filters = {"user_id": f"eq.{user['id']}", "limit": "1"}
    existing = _db_request(token, "profiles", params=filters)
    if existing:
        return existing[0]
    # One-time import of onboarding completed before the profiles table existed.
    metadata = user.get("user_metadata") or {}
    if not isinstance(metadata, dict):
        metadata = {}
    imported = {
        "user_id": user["id"], "name": metadata.get("name"),
        "reading_objective": metadata.get("objective"),
        "reading_frequency": metadata.get("reading_frequency"),
        "onboarding_completed": metadata.get("onboarding_completed") is True,
    }
    _db_request(token, "profiles", "POST", params={"on_conflict": "user_id"}, body=imported,
                prefer="resolution=ignore-duplicates,return=representation")
    # Re-read to handle concurrent logins without overwriting an existing profile.
    return _require_row(_db_request(token, "profiles", params=filters))


class DatabaseInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PatchInput(DatabaseInput):
    nullable_fields: ClassVar[set[str]] = set()

    @model_validator(mode="after")
    def validate_patch(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        for name in self.model_fields_set:
            if getattr(self, name) is None and name not in self.nullable_fields:
                raise ValueError(f"{name} cannot be null.")
        return self


class ProfileUpdate(PatchInput):
    nullable_fields = {"weekly_goal_minutes"}
    name: str | None = Field(default=None, min_length=1, max_length=100)
    reading_objective: str | None = Field(default=None, min_length=1, max_length=2000)
    reading_frequency: str | None = Field(default=None, min_length=1, max_length=100)
    weekly_goal_minutes: int | None = Field(default=None, ge=0, le=10080)


class BookCreate(DatabaseInput):
    title: str = Field(min_length=1, max_length=500)
    pdf_storage_path: str = Field(min_length=1, max_length=1000)
    total_pdf_pages: int = Field(ge=1)


class BookUpdate(PatchInput):
    nullable_fields = {"last_text_anchor"}
    title: str | None = Field(default=None, min_length=1, max_length=500)
    last_source_page: int | None = Field(default=None, ge=1)
    last_text_anchor: dict | None = None
    status: Literal["reading", "finished"] | None = None
    text_size: int | None = Field(default=None, ge=15, le=30)


class PageSave(DatabaseInput):
    page_content: dict | list | None = None
    status: Literal["pending", "processing", "completed", "failed"] = "completed"

    @model_validator(mode="after")
    def completed_content(self):
        if self.status == "completed" and self.page_content is None:
            raise ValueError("Completed pages require page_content.")
        return self


class SessionCreate(DatabaseInput):
    started_at: AwareDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class SessionUpdate(PatchInput):
    active_seconds: int | None = Field(default=None, ge=0)
    source_pages_read: int | None = Field(default=None, ge=0)
    ended_at: AwareDatetime | None = None


class NoteCreate(DatabaseInput):
    source_page: int = Field(ge=1)
    content: str = Field(min_length=1, max_length=20000)
    text_anchor: dict | None = None
    selected_text: str | None = Field(default=None, max_length=20000)


class NoteUpdate(PatchInput):
    content: str | None = Field(default=None, min_length=1, max_length=20000)


class HighlightCreate(DatabaseInput):
    source_page: int = Field(ge=1)
    text_anchor: dict
    selected_text: str = Field(min_length=1, max_length=20000)
    color: str = Field(default="yellow", min_length=1, max_length=32)


class HighlightUpdate(PatchInput):
    color: str | None = Field(default=None, min_length=1, max_length=32)


class WordCreate(DatabaseInput):
    source_page: int = Field(ge=1)
    word: str = Field(min_length=1, max_length=200)
    meaning: str = Field(min_length=1, max_length=10000)
    context: str | None = Field(default=None, max_length=20000)


class WordUpdate(PatchInput):
    nullable_fields = {"context", "learned_at"}
    meaning: str | None = Field(default=None, min_length=1, max_length=10000)
    context: str | None = Field(default=None, max_length=20000)
    learned_at: AwareDatetime | None = None


def update_profile(token: str, details: ProfileUpdate) -> ProfileResponse:
    user = _user_request("GET", token)
    _ensure_profile(token, user)
    rows = _db_request(token, "profiles", "PATCH", params={"user_id": f"eq.{user['id']}"},
                       body=details.model_dump(mode="json", exclude_unset=True))
    return _profile(user, _require_row(rows))


def list_books(user: DatabaseUser, limit: int, offset: int) -> list[dict]:
    return [_book_response(row) for row in _db_request(user.token, "books", params={"user_id": f"eq.{user.user_id}",
        "order": "created_at.desc,id", "limit": limit, "offset": offset})]


def _book_response(book: dict) -> dict:
    anchor = book.get("last_text_anchor")
    size = anchor.get("font_size", 19) if isinstance(anchor, dict) else 19
    return {**book, "text_size": size if type(size) is int and 15 <= size <= 30 else 19}


def get_book(user: DatabaseUser, book_id: UUID) -> dict:
    return _book_response(_require_row(_db_request(user.token, "books", params={
        "user_id": f"eq.{user.user_id}", "id": f"eq.{book_id}", "limit": "1"})))


def create_book(user: DatabaseUser, details: BookCreate) -> dict:
    # Store bucket-relative paths under the authenticated user's own prefix.
    if not details.pdf_storage_path.startswith(f"{user.user_id}/") or ".." in details.pdf_storage_path.split("/"):
        raise HTTPException(422, "pdf_storage_path must be under your user ID folder.")
    return _require_row(_db_request(user.token, "books", "POST",
        body={**details.model_dump(), "user_id": user.user_id}))


def update_book(user: DatabaseUser, book_id: UUID, details: BookUpdate) -> dict:
    book = get_book(user, book_id)
    values = details.model_dump(mode="json", exclude_unset=True)
    size = values.pop("text_size", None)
    if details.last_source_page is not None and details.last_source_page > book["total_pdf_pages"]:
        raise HTTPException(422, "Reading position exceeds the book's PDF page count.")
    now = datetime.now(timezone.utc).isoformat()
    if "last_source_page" in values or "last_text_anchor" in values:
        values["last_read_at"] = now
    # Keep the per-book preference in existing JSONB: no schema migration needed.
    if "last_text_anchor" in values or size is not None:
        old_anchor = book.get("last_text_anchor")
        old_anchor = old_anchor if isinstance(old_anchor, dict) else {}
        anchor = values.get("last_text_anchor", old_anchor)
        if anchor is None:
            anchor = {}
        values["last_text_anchor"] = {**anchor, "font_size": size if size is not None else book["text_size"]}
    if "status" in values:
        values["finished_at"] = (book.get("finished_at") or now) if values["status"] == "finished" else None
    return _book_response(_require_row(_db_request(user.token, "books", "PATCH", params={
        "user_id": f"eq.{user.user_id}", "id": f"eq.{book_id}"}, body=values)))


def delete_record(user: DatabaseUser, table: str, record_id: UUID) -> None:
    _require_row(_db_request(user.token, table, "DELETE", params={
        "user_id": f"eq.{user.user_id}", "id": f"eq.{record_id}"}))


def _validate_source_page(book: dict, number: int) -> None:
    if number > book["total_pdf_pages"]:
        raise HTTPException(422, "Source page exceeds the book's PDF page count.")


def list_loaded_pages(user: DatabaseUser, book_id: UUID, start_page: int, n: int) -> list[dict]:
    book = get_book(user, book_id)
    _validate_source_page(book, start_page)
    return _db_request(user.token, "loaded_pages", params={
        "user_id": f"eq.{user.user_id}", "book_id": f"eq.{book_id}",
        "page_num_pdf": f"gte.{start_page}",
        "and": f"(page_num_pdf.lte.{min(start_page + n - 1, book['total_pdf_pages'])})",
        "order": "page_num_pdf", "limit": n})


def save_loaded_page(user: DatabaseUser, book_id: UUID, page_num_pdf: int, details: PageSave) -> dict:
    _validate_source_page(get_book(user, book_id), page_num_pdf)
    return _require_row(_db_request(user.token, "loaded_pages", "POST",
        params={"on_conflict": "book_id,page_num_pdf"},
        body={**details.model_dump(), "user_id": user.user_id, "book_id": str(book_id), "page_num_pdf": page_num_pdf},
        prefer="resolution=merge-duplicates,return=representation"))


def list_book_records(user: DatabaseUser, book_id: UUID, table: str, limit: int, offset: int) -> list[dict]:
    get_book(user, book_id)
    order = "started_at.desc,id" if table == "reading_sessions" else "created_at.desc,id"
    return _db_request(user.token, table, params={"user_id": f"eq.{user.user_id}",
        "book_id": f"eq.{book_id}", "order": order, "limit": limit, "offset": offset})


def create_book_record(user: DatabaseUser, book_id: UUID, table: str,
                       details: NoteCreate | HighlightCreate | WordCreate | SessionCreate) -> dict:
    book = get_book(user, book_id)
    values = details.model_dump(mode="json")
    if "source_page" in values:
        _validate_source_page(book, values["source_page"])
    return _require_row(_db_request(user.token, table, "POST",
        body={**values, "user_id": user.user_id, "book_id": str(book_id)}))


def update_record(user: DatabaseUser, table: str, record_id: UUID,
                  details: NoteUpdate | HighlightUpdate | WordUpdate | SessionUpdate) -> dict:
    filters = {"user_id": f"eq.{user.user_id}", "id": f"eq.{record_id}"}
    values = details.model_dump(mode="json", exclude_unset=True)
    if table == "reading_sessions":
        existing = _require_row(_db_request(user.token, table, params=filters))
        if details.ended_at is not None and details.ended_at < datetime.fromisoformat(existing["started_at"].replace("Z", "+00:00")):
            raise HTTPException(422, "Session end must not be before its start.")
        if existing.get("ended_at"):
            raise HTTPException(409, "A completed reading session cannot be changed.")
        if details.active_seconds is not None and details.active_seconds < existing["active_seconds"]:
            raise HTTPException(422, "active_seconds is a cumulative total and cannot decrease.")
        if details.source_pages_read is not None and details.source_pages_read < existing["source_pages_read"]:
            raise HTTPException(422, "source_pages_read is a cumulative total and cannot decrease.")
    return _require_row(_db_request(user.token, table, "PATCH", params=filters, body=values))


MAX_PDF_BYTES = 25 * 1024 * 1024
SARVAM_JOB_API = "https://api.sarvam.ai/doc-ai/v1/job"


class LoadWindowRequest(DatabaseInput):
    current_page: int | None = Field(default=None, ge=1)
    n: int | None = Field(default=None, ge=1, le=20)
    language: str = Field(default="en-IN", min_length=2, max_length=20)
    retry_failed: bool = False


def _signed_parse_job(user: DatabaseUser, book_id: UUID, number: int, job: dict) -> dict:
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        raise HTTPException(503, "Set SARVAM_API_KEY in backend/.env or Render environment settings.")
    values = {name: value for name, value in job.items() if name != "signature"}
    payload = json.dumps([user.user_id, str(book_id), number, values], sort_keys=True, separators=(",", ":")).encode()
    return {**values, "signature": hmac.new(key.encode(), payload, hashlib.sha256).hexdigest()}


def _valid_parse_job(user: DatabaseUser, book_id: UUID, number: int, job: dict) -> bool:
    signature = job.get("signature")
    expected = _signed_parse_job(user, book_id, number, job)["signature"]
    return isinstance(signature, str) and hmac.compare_digest(signature, expected)


def _storage_request(user: DatabaseUser, method: str, path: str, *, content: bytes | None = None,
                      remove_paths: list[str] | None = None) -> requests.Response:
    base = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY")
    if not base.startswith("https://") or not key:
        raise HTTPException(503, "Supabase Storage is not configured.")
    headers = {"apikey": key, "Authorization": f"Bearer {user.token}"}
    options = {}
    if content is not None:
        headers.update({"Content-Type": "application/pdf", "x-upsert": "false"})
        options["data"] = content
    if remove_paths is not None:
        options["json"] = {"prefixes": remove_paths}
    try:
        response = requests.request(method, f"{base}/storage/v1/{path}", headers=headers,
                                     timeout=(10, 60), **options)
    except requests.RequestException:
        raise HTTPException(503, "PDF storage is temporarily unavailable.") from None
    if not response.ok:
        if response.status_code == 401:
            raise HTTPException(401, "Invalid or expired access token.")
        raise HTTPException(503, "Unable to access PDF storage. Check that the private books bucket and owner access policies exist, and that storage is available.")
    return response


def upload_pdf(user: DatabaseUser, filename: str, data: bytes) -> dict:
    if not data or len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "Choose a PDF of 25 MiB or smaller.")
    if not filename.lower().endswith(".pdf") or b"%PDF-" not in data[:1024]:
        raise HTTPException(422, "Choose a valid PDF file.")
    try:
        pdf = PdfReader(io.BytesIO(data))
        if pdf.is_encrypted:
            raise HTTPException(422, "Password-protected PDFs are not supported.")
        count = len(pdf.pages)
        if count < 1:
            raise HTTPException(422, "This PDF has no pages.")
    except (PdfReadError, ValueError, OSError):
        raise HTTPException(422, "This PDF could not be read.") from None
    book_id = uuid4()
    storage_path = f"{user.user_id}/{book_id}/document.pdf"
    _storage_request(user, "POST", f"object/books/{storage_path}", content=data)
    try:
        return _require_row(_db_request(user.token, "books", "POST", body={
            "id": str(book_id), "user_id": user.user_id,
            "title": filename.replace("\\", "/").split("/")[-1][:-4].strip()[:500] or "Untitled book",
            "pdf_storage_path": storage_path, "total_pdf_pages": count,
        }))
    except HTTPException:
        # Avoid an orphan upload when the metadata write fails.
        try:
            _storage_request(user, "DELETE", "object/books", remove_paths=[storage_path])
        except HTTPException:
            pass
        raise


def _all_book_rows(user: DatabaseUser, book_id: UUID, table: str, *, completed_only: bool = False) -> list[dict]:
    rows = []
    while True:
        params = {"user_id": f"eq.{user.user_id}", "book_id": f"eq.{book_id}",
                  "order": "page_num_pdf" if table == "loaded_pages" else "created_at,id",
                  "limit": 1000, "offset": len(rows)}
        if completed_only:
            params["status"] = "eq.completed"
        batch = _db_request(user.token, table, params=params)
        rows.extend(batch)
        if len(batch) < 1000:
            return rows


def get_reader_state(user: DatabaseUser, book_id: UUID) -> dict:
    book = get_book(user, book_id)
    return {"book": book, "pages": _all_book_rows(user, book_id, "loaded_pages", completed_only=True),
            "notes": _all_book_rows(user, book_id, "notes"),
            "highlights": _all_book_rows(user, book_id, "highlights"),
            "words": _all_book_rows(user, book_id, "saved_words")}


def _sarvam_request(method: str, path: str, **kwargs) -> dict:
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        raise HTTPException(503, "Set SARVAM_API_KEY in backend/.env or Render environment settings.")
    headers = {"api-subscription-key": key, **kwargs.pop("headers", {})}
    try:
        response = requests.request(method, SARVAM_JOB_API + path, headers=headers, timeout=(10, 45), **kwargs)
    except requests.RequestException:
        raise HTTPException(503, "Sarvam is temporarily unavailable. Retry to resume the existing page jobs.") from None
    if not response.ok:
        raise HTTPException(503, f"Sarvam returned HTTP {response.status_code}. Check your API key, credits, and rate limits, then retry.")
    try:
        data = response.json()
    except ValueError:
        raise HTTPException(502, "Invalid response from Sarvam.") from None
    if not isinstance(data, dict):
        raise HTTPException(502, "Invalid response from Sarvam.")
    return data


class _TableText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        if data.strip():
            self.parts.append(data.strip())


def _normalize_parsed_page(raw: dict, source_page: int) -> dict:
    skip = {"image", "image-caption", "photograph", "chart", "diagram", "signature", "advertisement"}
    blocks = []
    for index, block in enumerate(sorted(raw.get("blocks", []), key=lambda item: item.get("reading_order", 0)), 1):
        kind = str(block.get("layout_tag", "paragraph")).lower().replace("_", "-")
        text = block.get("text")
        if kind in skip or not isinstance(text, str) or not text.strip():
            continue
        if kind == "table":
            plain = _TableText()
            plain.feed(text)
            text = " | ".join(plain.parts)
        blocks.append({**block, "block_id": f"p{source_page}-b{index}", "layout_tag": kind, "text": text.strip()})
    return {"page_num": source_page, "blocks": blocks}


def _page_filters(user: DatabaseUser, book_id: UUID, number: int) -> dict:
    return {"user_id": f"eq.{user.user_id}", "book_id": f"eq.{book_id}", "page_num_pdf": f"eq.{number}"}


def _update_parse_row(user: DatabaseUser, book_id: UUID, number: int, values: dict) -> dict:
    filters = {**_page_filters(user, book_id, number), "status": "neq.completed"}
    changed = _db_request(user.token, "loaded_pages", "PATCH", params=filters, body=values)
    # Concurrent requests may have completed this page already. Never overwrite it.
    return changed[0] if changed else _require_row(_db_request(user.token, "loaded_pages", params=_page_filters(user, book_id, number)))


def load_reader_window(user: DatabaseUser, book_id: UUID, details: LoadWindowRequest) -> dict:
    """Persist page jobs and poll them once per request; never wait in a loop.

    Attachment: 1..n (default 5). Reading update: current_page..current_page+n
    (default 3 ahead). Explicit n overrides either default.
    Each missing PDF page has its own durable Sarvam job. Saved completed pages
    are never submitted again. Pending submissions reuse a saved idempotency key.
    """
    book = get_book(user, book_id)
    first = details.current_page or 1
    _validate_source_page(book, first)
    n = details.n if details.n is not None else (5 if details.current_page is None else 3)
    last = min(book["total_pdf_pages"], n if details.current_page is None else first + n)
    stored = _db_request(user.token, "loaded_pages", params={
        "user_id": f"eq.{user.user_id}", "book_id": f"eq.{book_id}",
        "page_num_pdf": f"gte.{first}", "and": f"(page_num_pdf.lte.{last})", "order": "page_num_pdf",
    })
    existing = {row["page_num_pdf"]: row for row in stored}
    pdf = None
    output = []
    for number in range(first, last + 1):
        row = existing.get(number)
        if row is None:
            inserted = _db_request(user.token, "loaded_pages", "POST",
                params={"on_conflict": "book_id,page_num_pdf"},
                body={"user_id": user.user_id, "book_id": str(book_id), "page_num_pdf": number,
                      "status": "pending", "page_content": {"_job": _signed_parse_job(user, book_id, number, {"request_id": str(uuid4()), "language": details.language})}},
                prefer="resolution=ignore-duplicates,return=representation")
            row = inserted[0] if inserted else _require_row(_db_request(user.token, "loaded_pages", params=_page_filters(user, book_id, number)))
        if row["status"] == "failed" and details.retry_failed:
            row = _update_parse_row(user, book_id, number, {"status": "pending", "page_content": {
                "_job": _signed_parse_job(user, book_id, number, {"request_id": str(uuid4()), "language": details.language})}})
        if row["status"] in {"pending", "processing"}:
            content = row.get("page_content") or {}
            job = content.get("_job", {}) if isinstance(content, dict) else {}
            if not isinstance(job, dict) or not job.get("request_id") or not _valid_parse_job(user, book_id, number, job):
                row = _update_parse_row(user, book_id, number, {"status": "failed", "page_content": {
                    "error": "The saved page job could not be verified. Retry this page to start a new job."}})
                output.append({"page_num_pdf": number, "status": row["status"], "page_content": None,
                               "error": (row.get("page_content") or {}).get("error")})
                continue
            if not job.get("job_id"):
                if pdf is None:
                    path = str(book["pdf_storage_path"])
                    if not path.startswith(f"{user.user_id}/"):
                        raise HTTPException(403, "The PDF does not belong to this user.")
                    data = _storage_request(user, "GET", f"object/authenticated/books/{quote(path, safe='/')}").content
                    try:
                        pdf = PdfReader(io.BytesIO(data))
                    except (PdfReadError, ValueError):
                        raise HTTPException(422, "The saved PDF could not be read.") from None
                if number > len(pdf.pages):
                    raise HTTPException(422, "The saved PDF has fewer pages than its book record.")
                writer = PdfWriter()
                writer.add_page(pdf.pages[number - 1])
                chunk = io.BytesIO()
                writer.write(chunk)
                chunk.seek(0)
                result = _sarvam_request("POST", "/parse",
                    files={"file": (f"page-{number}.pdf", chunk, "application/pdf")},
                    data={"language": job.get("language", details.language), "output_format": "json", "content_type": "printed"},
                    headers={"Idempotency-Key": job["request_id"]})
                job = _signed_parse_job(user, book_id, number, {**job, "job_id": result["job_id"]})
                row = _update_parse_row(user, book_id, number, {"status": "processing", "page_content": {"_job": job}})
            if row["status"] != "completed":
                state = _sarvam_request("GET", f"/{job['job_id']}/status").get("status")
                if state in {"completed", "partially_completed"}:
                    result = _sarvam_request("GET", f"/{job['job_id']}/results")
                    documents = result.get("documents", [])
                    parsed = documents[0].get("pages", []) if len(documents) == 1 else []
                    if len(parsed) != 1 or documents[0].get("partial") or documents[0].get("error") or parsed[0].get("status") in {"failed", "rejected"}:
                        row = _update_parse_row(user, book_id, number, {"status": "failed", "page_content": {"_job": job, "error": "Sarvam could not extract this page. You can retry it."}})
                    else:
                        row = _update_parse_row(user, book_id, number, {"status": "completed", "page_content": _normalize_parsed_page(parsed[0], number)})
                elif state in {"failed", "rejected"}:
                    row = _update_parse_row(user, book_id, number, {"status": "failed", "page_content": {"_job": job, "error": "Sarvam rejected or failed this page. Check your credits and retry."}})
        output.append({"page_num_pdf": number, "status": row["status"],
                       "page_content": row.get("page_content") if row["status"] == "completed" else None,
                       "error": (row.get("page_content") or {}).get("error") if row["status"] == "failed" else None})
    return {"book_id": str(book_id), "first_page": first, "last_page": last, "total_pdf_pages": book["total_pdf_pages"],
            "ready": all(row["status"] == "completed" for row in output), "pages": output}
