<<<<<<< HEAD
import uuid
from datetime import UTC, datetime

from fastapi import Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.exceptions import AppError
from app.models import Message, User, WeddingEvent, WorkspaceGuestAccess
from app.security import (
    ACCESS_COOKIE_NAME,
    IMPERSONATION_COOKIE_NAME,
    decode_access_token,
    decode_impersonation_token,
)
=======
from fastapi import Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.exceptions import AppError
from app.models import User, WeddingEvent
from app.security import ACCESS_COOKIE_NAME, decode_access_token
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d


async def get_optional_user(
    request: Request,
<<<<<<< HEAD
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> User | None:
    impersonation_token = request.cookies.get(IMPERSONATION_COOKIE_NAME)
    if impersonation_token:
        impersonation = decode_impersonation_token(impersonation_token, verify_expiration=False)
        if impersonation and impersonation[3] > int(datetime.now(UTC).timestamp()):
            target_id, admin_id, log_id, _ = impersonation
            result = await db.execute(select(User).where(User.id == target_id))
            user = result.scalar_one_or_none()
            if user:
                request.state.is_impersonating = True
                request.state.impersonator_id = admin_id
                request.state.impersonation_log_id = log_id
                return user
        response.delete_cookie(IMPERSONATION_COOKIE_NAME, path="/", domain=settings.COOKIE_DOMAIN or None)

=======
    db: AsyncSession = Depends(get_db),
) -> User | None:
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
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
<<<<<<< HEAD
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not user:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "UNAUTHORIZED", "Authentication required.")
    if user.suspended_at is not None:
        raise AppError(status.HTTP_403_FORBIDDEN, "ACCOUNT_SUSPENDED", user.suspension_reason or "This account is suspended.")
    if user.is_workspace_guest:
        if request.url.path == "/api/v1/auth/logout" and request.method == "POST":
            return user
        access = await db.get(WorkspaceGuestAccess, user.id)
        if access is None:
            raise AppError(status.HTTP_403_FORBIDDEN, "GUEST_ACCESS_REVOKED", "This vendor chat invitation is no longer active.")
        path = request.url.path
        method = request.method
        allowed = (
            (path == "/api/v1/auth/me" and method == "GET")
            or (path == "/api/v1/auth/ws-token" and method == "GET")
            or (path == "/api/v1/chat/conversations" and method == "GET")
            or (path == "/api/v1/chat/media/presign" and method == "POST")
            or (path == "/api/v1/workspace/guest-chat" and method == "GET")
        )
        parts = path.split("/")
        if len(parts) == 7 and parts[1:5] == ["api", "v1", "chat", "conversations"]:
            try:
                conversation_id = uuid.UUID(parts[5])
            except ValueError:
                conversation_id = None
            allowed = allowed or (
                conversation_id == access.conversation_id
                and parts[6] == "messages"
                and method in {"GET", "POST"}
            ) or (
                conversation_id == access.conversation_id
                and parts[6] == "read"
                and method == "POST"
            )
        if len(parts) == 9 and parts[1:5] == ["api", "v1", "chat", "conversations"]:
            try:
                conversation_id = uuid.UUID(parts[5])
            except ValueError:
                conversation_id = None
            allowed = allowed or (
                conversation_id == access.conversation_id
                and parts[6] == "messages"
                and parts[8] == "transcribe"
                and method == "POST"
            )
        if (
            (len(parts) == 6 and method in {"PATCH", "DELETE"})
            or (len(parts) == 7 and parts[6] == "restore" and method == "POST")
        ) and parts[1:5] == ["api", "v1", "chat", "messages"]:
            try:
                message_id = uuid.UUID(parts[5])
            except ValueError:
                message_id = None
            if message_id:
                assigned_message = await db.execute(
                    select(Message.id).where(
                        Message.id == message_id,
                        Message.conversation_id == access.conversation_id,
                    )
                )
                allowed = allowed or assigned_message.scalar_one_or_none() is not None
        if (
            len(parts) in {7, 8}
            and parts[1:5] == ["api", "v1", "chat", "messages"]
            and parts[6] == "reactions"
            and method in {"GET", "POST", "DELETE"}
        ):
            try:
                message_id = uuid.UUID(parts[5])
            except ValueError:
                message_id = None
            if message_id:
                assigned_message = await db.execute(
                    select(Message.id).where(
                        Message.id == message_id,
                        Message.conversation_id == access.conversation_id,
                    )
                )
                allowed = allowed or assigned_message.scalar_one_or_none() is not None
        if not allowed:
            raise AppError(
                status.HTTP_403_FORBIDDEN,
                "VENDOR_CHAT_ONLY",
                "Vendor guest accounts can access only their assigned chat.",
            )
    return user


async def require_admin(
    request: Request,
    user: User = Depends(get_current_user),
) -> User:
    if getattr(request.state, "is_impersonating", False):
        raise AppError(status.HTTP_403_FORBIDDEN, "IMPERSONATION_ADMIN_FORBIDDEN", "Admin tools are unavailable during impersonation.")
    if user.role not in {"admin", "super_admin"}:
        raise AppError(status.HTTP_403_FORBIDDEN, "ADMIN_REQUIRED", "Administrator access is required.")
    return user


async def require_super_admin(
    request: Request,
    user: User = Depends(get_current_user),
) -> User:
    if getattr(request.state, "is_impersonating", False):
        raise AppError(status.HTTP_403_FORBIDDEN, "IMPERSONATION_ADMIN_FORBIDDEN", "Admin tools are unavailable during impersonation.")
    if user.role != "super_admin":
        raise AppError(status.HTTP_403_FORBIDDEN, "SUPER_ADMIN_REQUIRED", "Super administrator access is required.")
=======
    user: User | None = Depends(get_optional_user),
) -> User:
    if not user:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "UNAUTHORIZED", "Authentication required.")
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
    return user


async def require_wedding_owner(
    slug: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WeddingEvent:
    result = await db.execute(select(WeddingEvent).where(WeddingEvent.slug == slug))
    wedding = result.scalar_one_or_none()
    if not wedding:
        raise AppError(status.HTTP_404_NOT_FOUND, "WEDDING_NOT_FOUND", "Wedding registry not found.")
    if wedding.owner_id != user.id:
        raise AppError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "You do not own this wedding registry.")
    return wedding
