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
IMPERSONATION_COOKIE_NAME = "impersonation_access"


def hash_password(plain_password: str) -> str:
    return password_hasher.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return password_hasher.verify(plain_password, hashed_password)


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(user_id: uuid.UUID, expires_in_seconds: int | None = None) -> str:
    now = datetime.now(UTC)
    expires_at = now + timedelta(seconds=expires_in_seconds) if expires_in_seconds else now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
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


def create_impersonation_token(
    admin_id: uuid.UUID,
    user_id: uuid.UUID,
    log_id: uuid.UUID,
    expires_in_seconds: int = 900,
) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": str(user_id),
            "actor": str(admin_id),
            "log_id": str(log_id),
            "type": "impersonation",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(seconds=expires_in_seconds)).timestamp()),
        },
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )


def decode_impersonation_token(
    token: str,
    *,
    verify_expiration: bool = True,
) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID, int] | None:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            options={"verify_exp": verify_expiration},
        )
        if payload.get("type") != "impersonation":
            return None
        return (
            uuid.UUID(payload["sub"]),
            uuid.UUID(payload["actor"]),
            uuid.UUID(payload["log_id"]),
            int(payload["exp"]),
        )
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        return None


# def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
#     cookie_kwargs = {
#         "httponly": True,
#         # "samesite": "lax",
#         # "secure": settings.COOKIE_SECURE,
#         "samesite": "none",  # <--- MUST BE "none" (not "lax")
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
#         path="/api/v1/auth",  # Note: if your frontend needs to read this, path must be "/"
#         **cookie_kwargs,
#     )


# def clear_auth_cookies(response: Response) -> None:
#     response.delete_cookie(key=ACCESS_COOKIE_NAME, path="/", domain=settings.COOKIE_DOMAIN or None)
#     response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/api/v1/auth", domain=settings.COOKIE_DOMAIN or None)


def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:

    secure = settings.COOKIE_SECURE
    same_site = "none" if secure else "lax"

    cookie_kwargs = {
        "httponly": True,
        "samesite": same_site,
        "secure": secure,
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


def clear_auth_cookies(response: Response) -> None:

    secure = settings.COOKIE_SECURE
    same_site = "none" if secure else "lax"

    cookie_kwargs = {
        "domain": settings.COOKIE_DOMAIN or None,
        "secure": secure,
        "httponly": True,
        "samesite": same_site,
    }

    # Delete access token.
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        path="/",
        **cookie_kwargs,
    )

    # Delete refresh token using the same path.
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/api/v1/auth",
        **cookie_kwargs,
    )

    # Delete impersonation token.
    response.delete_cookie(
        key=IMPERSONATION_COOKIE_NAME,
        path="/",
        **cookie_kwargs,
    )
