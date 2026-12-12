from fastapi import Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import AppError
from app.models import User, WeddingEvent
from app.security import ACCESS_COOKIE_NAME, decode_access_token


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    token = request.cookies.get(ACCESS_COOKIE_NAME)
    if not token:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header.removeprefix("Bearer ").strip()

    if not token:
        return None

    user_id = decode_access_token(token)
    if not user_id:
        return None

    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


async def get_current_user(
    user: User | None = Depends(get_optional_user),
) -> User:
    if not user:
        raise AppError(
            status.HTTP_401_UNAUTHORIZED, "UNAUTHORIZED", "Authentication required."
        )
    return user


async def require_wedding_owner(
    slug: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WeddingEvent:
    result = await db.execute(select(WeddingEvent).where(WeddingEvent.slug == slug))
    wedding = result.scalar_one_or_none()
    if not wedding:
        raise AppError(
            status.HTTP_404_NOT_FOUND,
            "WEDDING_NOT_FOUND",
            "Wedding registry not found.",
        )
    if wedding.owner_id != user.id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FORBIDDEN",
            "You do not own this wedding registry.",
        )
    return wedding
