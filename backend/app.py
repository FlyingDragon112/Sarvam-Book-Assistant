"""FastAPI application and route definitions.

Run from the repository root with: python -m backend.app
"""

import os
from pathlib import Path

from dotenv import load_dotenv

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend import api_functions

load_dotenv(Path(__file__).with_name(".env"), override=False)

app = FastAPI(title="Reading Book Companion API", version="0.1.0")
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

# Comma-separated frontend URLs; set this to the Render frontend URL on deploy.
origins = [
    origin.strip().rstrip("/")
    for origin in os.environ.get(
        "FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/", tags=["Server"])
def root() -> dict[str, str]:
    return api_functions.get_server_info()


@app.get("/health", tags=["Server"])
def health() -> dict[str, str]:
    return api_functions.get_health()


@app.post("/auth/signup", response_model=api_functions.AuthResponse, status_code=201, tags=["Authentication"], deprecated=True)
def signup(credentials: api_functions.SignupRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.signup(credentials)


@app.post("/auth/login", response_model=api_functions.AuthResponse, tags=["Authentication"])
def login(credentials: api_functions.LoginRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.authenticate(credentials)


@app.get("/auth/me", response_model=api_functions.ProfileResponse, tags=["Authentication"])
def profile(response: Response, token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.get_profile(token)


@app.post("/onboarding", response_model=api_functions.ProfileResponse, tags=["Onboarding"])
def complete_onboarding(details: api_functions.OnboardingRequest, response: Response,
                        token: str = Depends(access_token)):
    response.headers["Cache-Control"] = "no-store"
    return api_functions.complete_onboarding(token, details)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "backend.app:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
    )
