"""FastAPI application and route definitions.

Run from the repository root with: python -m backend.app
"""

import os
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv

from fastapi import APIRouter, Cookie, Depends, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend import api_functions

load_dotenv(Path(__file__).with_name(".env"), override=False)

app = FastAPI(title="Reading Book Companion API", version="0.1.0")
api = APIRouter()
frontend_dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
bearer = HTTPBearer(auto_error=False)
REFRESH_COOKIE = "pageling_refresh"


def set_session_cookie(response: Response, result: api_functions.AuthResponse) -> None:
    if result.session:
        secure = os.environ.get("COOKIE_SECURE", "true" if os.environ.get("RENDER") or os.environ.get("VERCEL") else "false").lower() == "true"
        response.set_cookie(REFRESH_COOKIE, result.session.refresh_token, max_age=30 * 24 * 60 * 60,
                            httponly=True, secure=secure, samesite="lax", path="/api/auth")


def access_token(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    if credentials is None:
        raise HTTPException(401, "An access token is required.", headers={"WWW-Authenticate": "Bearer"})
    return credentials.credentials


def current_database_user(response: Response, token: str = Depends(access_token)) -> api_functions.DatabaseUser:
    response.headers["Cache-Control"] = "no-store"
    return api_functions.database_user(token)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request, exc: RequestValidationError):
    # FastAPI's default validation response can echo submitted passwords.
    errors = [{"loc": error["loc"], "msg": error["msg"], "type": error["type"]} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})

@app.get("/", tags=["Server"])
def root():
    if (frontend_dist / "index.html").is_file():
        return FileResponse(frontend_dist / "index.html")
    return api_functions.get_server_info()


@api.get("/health", tags=["Server"])
def health() -> dict[str, str]:
    return api_functions.get_health()


@api.post("/auth/signup", response_model=api_functions.AuthResponse, response_model_exclude={"session": {"refresh_token"}}, status_code=201, tags=["Authentication"], deprecated=True)
def signup(credentials: api_functions.SignupRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    result = api_functions.signup(credentials)
    set_session_cookie(response, result)
    return result


@api.post("/auth/login", response_model=api_functions.AuthResponse, response_model_exclude={"session": {"refresh_token"}}, tags=["Authentication"])
def login(credentials: api_functions.LoginRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    result = api_functions.authenticate(credentials)
    set_session_cookie(response, result)
    return result


@api.post("/auth/refresh", response_model=api_functions.AuthResponse, response_model_exclude={"session": {"refresh_token"}}, tags=["Authentication"])
def refresh(response: Response, refresh_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE)):
    response.headers["Cache-Control"] = "no-store"
    if not refresh_token:
        return JSONResponse(status_code=401, content={"detail": "No saved session. Please sign in."}, headers={"Cache-Control": "no-store"})
    try:
        result = api_functions.refresh_login(refresh_token)
    except HTTPException as error:
        if error.status_code != 401:
            raise
        failure = JSONResponse(status_code=401, content={"detail": error.detail}, headers={"Cache-Control": "no-store"})
        failure.delete_cookie(REFRESH_COOKIE, path="/api/auth")
        return failure
    set_session_cookie(response, result)
    return result


@api.post("/auth/logout", tags=["Authentication"])
def logout(response: Response, credentials: HTTPAuthorizationCredentials | None = Depends(bearer)):
    api_functions.logout_session(credentials.credentials if credentials else None)
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")
    response.headers["Cache-Control"] = "no-store"
    return {"message": "Logged out."}


@api.get("/auth/me", response_model=api_functions.ProfileResponse, tags=["Authentication"])
def profile(response: Response, token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.get_profile(token)


@api.post("/onboarding", response_model=api_functions.ProfileResponse, tags=["Onboarding"])
def complete_onboarding(details: api_functions.OnboardingRequest, response: Response,
                        token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.complete_onboarding(token, details)


@api.patch("/profiles/me", response_model=api_functions.ProfileResponse, tags=["Profiles"])
def update_profile(details: api_functions.ProfileUpdate, response: Response, token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.update_profile(token, details)


@api.get("/books", tags=["Books"])
def list_books(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
               user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_books(user, limit, offset)


@api.post("/books/samples/{sample_id}", tags=["Books"])
def start_sample_book(sample_id: str, user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.start_sample_book(user, sample_id)


@api.post("/books/upload", status_code=201, tags=["Books"])
def upload_pdf(file: UploadFile = File(...), user: api_functions.DatabaseUser = Depends(current_database_user)):
    try:
        data = file.file.read(api_functions.MAX_PDF_BYTES + 1)
        return api_functions.upload_pdf(user, file.filename or "document.pdf", data)
    finally:
        file.file.close()


@api.post('/books/uploads/prepare', tags=['Books'])
def prepare_pdf_upload(details: api_functions.PdfUploadStart,
                       user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.prepare_pdf_upload(user, details)


@api.post('/books/uploads/complete', tags=['Books'])
def complete_pdf_upload(details: api_functions.PdfUploadTicket,
                        user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.complete_pdf_upload(user, details)


@api.get("/books/{book_id}/reader", tags=["Reader"])
def reader_state(book_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.get_reader_state(user, book_id)


@api.post("/books/{book_id}/load", tags=["Reader"])
def load_reader_window(book_id: UUID, details: api_functions.LoadWindowRequest,
                        user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.load_reader_window(user, book_id, details)


@api.post("/books", status_code=201, tags=["Books"])
def create_book(details: api_functions.BookCreate, user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_book(user, details)


@api.get("/books/{book_id}", tags=["Books"])
def get_book(book_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.get_book(user, book_id)


@api.patch("/books/{book_id}", tags=["Books"])
def update_book(book_id: UUID, details: api_functions.BookUpdate,
                user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.update_book(user, book_id, details)


@api.delete("/books/{book_id}", status_code=204, tags=["Books"])
def delete_book(book_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    api_functions.delete_record(user, "books", book_id)
    return Response(status_code=204)


@api.get("/books/{book_id}/pages", tags=["Loaded pages"])
def list_pages(book_id: UUID, start_page: int = Query(1, ge=1), n: int = Query(3, ge=1, le=100),
               user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_loaded_pages(user, book_id, start_page, n)


@api.put("/books/{book_id}/pages/{page_num_pdf}", tags=["Loaded pages"])
def save_page(book_id: UUID, page_num_pdf: int, details: api_functions.PageSave,
              user: api_functions.DatabaseUser = Depends(current_database_user)):
    if page_num_pdf < 1:
        raise HTTPException(422, "PDF page numbers start at 1.")
    return api_functions.save_loaded_page(user, book_id, page_num_pdf, details)


@api.get("/books/{book_id}/reading-sessions", tags=["Reading sessions"])
def list_reading_sessions(book_id: UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                          user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_book_records(user, book_id, "reading_sessions", limit, offset)


@api.get('/reading-sessions', tags=['Reading sessions'])
def account_reading_sessions(limit: int = Query(100, ge=1, le=100), offset: int = Query(0, ge=0),
                              user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_user_reading_sessions(user, limit, offset)


@api.post("/books/{book_id}/reading-sessions", status_code=201, tags=["Reading sessions"])
def start_reading_session(book_id: UUID, details: api_functions.SessionCreate,
                          user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_book_record(user, book_id, "reading_sessions", details)


@api.patch("/reading-sessions/{session_id}", tags=["Reading sessions"])
def update_reading_session(session_id: UUID, details: api_functions.SessionUpdate,
                           user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.update_record(user, "reading_sessions", session_id, details)


@api.get('/reviews', tags=['Book reviews'])
def list_reviews(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_book_reviews(user, limit, offset)


@api.get('/social/reviews', tags=['Social'])
def social_reviews(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                    search: str = Query('', max_length=200), sort: str = Query('rating', pattern='^(rating|rating-asc|a-z|z-a)$'),
                    user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_social_reviews(user, limit, offset, search, sort)


@api.get('/reading-list', tags=['Reading list'])
def reading_list(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                  user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_reading_list(user, limit, offset)


@api.post('/social/reviews/{review_id}/reading-list', tags=['Reading list'])
def add_social_book(review_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.add_social_book_to_reading_list(user, review_id)


@api.delete('/reading-list/{entry_id}', status_code=204, tags=['Reading list'])
def remove_reading_list_entry(entry_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    api_functions.delete_record(user, 'reading_list', entry_id)
    return Response(status_code=204)


@api.put('/books/{book_id}/review', tags=['Book reviews'])
def save_review(book_id: UUID, details: api_functions.BookReviewSave,
                user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.save_book_review(user, book_id, details)


@api.get("/books/{book_id}/notes", tags=["Notes"])
def list_notes(book_id: UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
               user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_book_records(user, book_id, "notes", limit, offset)


@api.post("/books/{book_id}/notes", status_code=201, tags=["Notes"])
def create_note(book_id: UUID, details: api_functions.NoteCreate,
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_book_record(user, book_id, "notes", details)


@api.patch("/notes/{note_id}", tags=["Notes"])
def update_note(note_id: UUID, details: api_functions.NoteUpdate,
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.update_record(user, "notes", note_id, details)


@api.delete("/notes/{note_id}", status_code=204, tags=["Notes"])
def delete_note(note_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    api_functions.delete_record(user, "notes", note_id)
    return Response(status_code=204)


@api.get("/books/{book_id}/highlights", tags=["Highlights"])
def list_highlights(book_id: UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
                    user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_book_records(user, book_id, "highlights", limit, offset)


@api.post("/books/{book_id}/highlights", status_code=201, tags=["Highlights"])
def create_highlight(book_id: UUID, details: api_functions.HighlightCreate,
                      user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_book_record(user, book_id, "highlights", details)


@api.patch("/highlights/{highlight_id}", tags=["Highlights"])
def update_highlight(highlight_id: UUID, details: api_functions.HighlightUpdate,
                      user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.update_record(user, "highlights", highlight_id, details)


@api.delete("/highlights/{highlight_id}", status_code=204, tags=["Highlights"])
def delete_highlight(highlight_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    api_functions.delete_record(user, "highlights", highlight_id)
    return Response(status_code=204)


@api.get("/books/{book_id}/words", tags=["Saved words"])
def list_words(book_id: UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
               user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.list_book_records(user, book_id, "saved_words", limit, offset)


@api.post("/books/{book_id}/words", status_code=201, tags=["Saved words"])
def create_word(book_id: UUID, details: api_functions.WordCreate,
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_book_record(user, book_id, "saved_words", details)


@api.patch("/words/{word_id}", tags=["Saved words"])
def update_word(word_id: UUID, details: api_functions.WordUpdate,
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.update_record(user, "saved_words", word_id, details)


@api.delete("/words/{word_id}", status_code=204, tags=["Saved words"])
def delete_word(word_id: UUID, user: api_functions.DatabaseUser = Depends(current_database_user)):
    api_functions.delete_record(user, "saved_words", word_id)
    return Response(status_code=204)


@api.post('/words/{word_id}/translation', tags=['Saved words'])
def translate_word(word_id: UUID, details: api_functions.SavedWordTranslationRequest,
                   user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.translate_saved_word(user, word_id, details)


@api.post('/reader/narration', tags=['Reader'])
def page_narration(details: api_functions.NarrationRequest,
                   user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.create_page_narration(details)


@api.post('/reader/voice-note', tags=['Reader'])
def voice_note(audio: UploadFile = File(...), book_title: str = Form(..., min_length=1, max_length=500),
               page_content: str = Form('', max_length=48000), page: int = Form(..., ge=1),
               user: api_functions.DatabaseUser = Depends(current_database_user)):
    try:
        content = audio.file.read(10_000_001)
        return api_functions.dictate_voice_note(content, 'voice-note' + ('.mp4' if 'mp4' in (audio.content_type or '') else '.webm'),
            audio.content_type or 'application/octet-stream', book_title, page_content, page)
    finally:
        audio.file.close()


@api.post('/reader/word-meaning', tags=['Reader'])
def word_meaning(details: api_functions.WordMeaningRequest,
                 user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.lookup_word_meaning(details)


@api.post('/reader/chat/transcribe', tags=['Reader'])
def transcribe_question(audio: UploadFile = File(...),
                         user: api_functions.DatabaseUser = Depends(current_database_user)):
    try:
        content_type = audio.content_type or 'application/octet-stream'
        return api_functions.transcribe_chat_question(audio.file.read(10_000_001),
            'question.mp4' if 'mp4' in content_type else 'question.webm', content_type)
    finally:
        audio.file.close()


@api.post('/books/{book_id}/chat', tags=['Reader'])
def chat_about_book(book_id: UUID, details: api_functions.BookChatRequest,
                     user: api_functions.DatabaseUser = Depends(current_database_user)):
    return api_functions.book_chat(user, book_id, details)


app.include_router(api, prefix="/api")
# Preserve existing unprefixed API clients; the website uses /api exclusively.
app.include_router(api, include_in_schema=False)
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "backend.app:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
    )
