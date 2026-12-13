import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Response
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.config import settings

password_hasher = PasswordHash((Argon2Hasher(),))

ACCESS_COOKIE_NAME = "access_token"
REFRESH_COOKIE_NAME = "refresh_token"


def hash_password(plain_password: str) -> str:
    return password_hasher.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return password_hasher.verify(plain_password, hashed_password)


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(user_id: uuid.UUID) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> uuid.UUID | None:
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "access":
            return None
        return uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        return None


def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    cookie_kwargs = {
        "httponly": True,
        "samesite": "lax",
        "secure": settings.COOKIE_SECURE,
        "domain": settings.COOKIE_DOMAIN or None,
    }
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
        **cookie_kwargs,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/v1/auth",
        **cookie_kwargs,
    )


# def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
#     cookie_kwargs = {
#         "httponly": True,
#         # CRITICAL: Must be "none" for cross-domain (Vercel -> Render)
#         # Note: "none" MUST be lowercase.
#         "samesite": "none",
#         # CRITICAL: Must be True if SameSite=None. Browsers block None+Insecure.
#         "secure": True,
#         "domain": settings.COOKIE_DOMAIN or None,
#     }

#     response.set_cookie(
#         key=ACCESS_COOKIE_NAME,
#         value=access_token,
#         max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
#         path="/",
#         **cookie_kwargs,
#     )

#     response.set_cookie(
#         key=REFRESH_COOKIE_NAME,
#         value=refresh_token,
#         max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
#         path="/api/v1/auth",
#         **cookie_kwargs,
#     )


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=ACCESS_COOKIE_NAME, path="/", domain=settings.COOKIE_DOMAIN or None)
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/api/v1/auth", domain=settings.COOKIE_DOMAIN or None)
