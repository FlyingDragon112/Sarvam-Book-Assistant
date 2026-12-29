"""Vercel ASGI entrypoint; routes and business logic remain in backend/."""
from backend.app import app

__all__ = ['app']
