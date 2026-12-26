"""FastAPI application and route definitions.

Run from the repository root with: python -m backend.app
"""

import os
from pathlib import Path

from dotenv import load_dotenv

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Response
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


def access_token(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    if credentials is None:
        raise HTTPException(401, "An access token is required.", headers={"WWW-Authenticate": "Bearer"})
    return credentials.credentials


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


@api.post("/auth/signup", response_model=api_functions.AuthResponse, status_code=201, tags=["Authentication"], deprecated=True)
def signup(credentials: api_functions.SignupRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.signup(credentials)


@api.post("/auth/login", response_model=api_functions.AuthResponse, tags=["Authentication"])
def login(credentials: api_functions.LoginRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.authenticate(credentials)


@api.get("/auth/me", response_model=api_functions.ProfileResponse, tags=["Authentication"])
def profile(response: Response, token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.get_profile(token)


@api.post("/onboarding", response_model=api_functions.ProfileResponse, tags=["Onboarding"])
def complete_onboarding(details: api_functions.OnboardingRequest, response: Response,
                        token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.complete_onboarding(token, details)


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
