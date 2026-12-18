from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.limiter import limiter
from app.models import AuditLog, ImpersonationLog, User, UserSession
from app.schemas import LoginRequest, SignupRequest, UserPublicDTO
from app.security import (
    IMPERSONATION_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    clear_auth_cookies,
    create_access_token,
    decode_impersonation_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    set_auth_cookies,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])


async def _issue_session_tokens(db: AsyncSession, user: User, request: Request, response: Response) -> None:
    raw_refresh = generate_refresh_token()
    session = UserSession(
        user_id=user.id,
        refresh_token_hash=hash_refresh_token(raw_refresh),
        user_agent=request.headers.get("User-Agent", "")[:512],
        ip_address=request.client.host if request.client else None,
        expires_at=datetime.now(UTC) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(session)
    await db.commit()

    access_token = create_access_token(user.id)
    set_auth_cookies(response, access_token, raw_refresh)


@router.post("/signup", response_model=UserPublicDTO, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
async def signup(
    payload: SignupRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    normalized_email = payload.email.lower().strip()
    existing = await db.execute(select(User).where(User.email == normalized_email))
    if existing.scalar_one_or_none():
        raise AppError(status.HTTP_409_CONFLICT, "EMAIL_IN_USE", "An account with this email already exists.")

    user = User(
        email=normalized_email,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
    )
    db.add(user)
    await db.flush()
    await _issue_session_tokens(db, user, request, response)
    return user


@router.post("/login", response_model=UserPublicDTO)
@limiter.limit("10/minute")
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    normalized_email = payload.email.lower().strip()
    result = await db.execute(select(User).where(User.email == normalized_email))
    user = result.scalar_one_or_none()

    if not user or not verify_password(payload.password, user.password_hash):
        raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password.")
    if user.suspended_at is not None:
        raise AppError(status.HTTP_403_FORBIDDEN, "ACCOUNT_SUSPENDED", user.suspension_reason or "This account is suspended.")

    await _issue_session_tokens(db, user, request, response)
    return user


@router.post("/refresh", response_model=UserPublicDTO)
async def refresh_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        clear_auth_cookies(response)
        raise AppError(status.HTTP_401_UNAUTHORIZED, "MISSING_REFRESH_TOKEN", "Session expired. Please log in.")

    token_hash = hash_refresh_token(raw_refresh)
    now = datetime.now(UTC)

    result = await db.execute(select(UserSession).where(UserSession.refresh_token_hash == token_hash))
    session = result.scalar_one_or_none()

    if not session or session.revoked_at is not None or session.expires_at <= now:
        clear_auth_cookies(response)
        raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_SESSION", "Session invalid or expired.")

    session.revoked_at = now
    user_res = await db.execute(select(User).where(User.id == session.user_id))
    user = user_res.scalar_one_or_none()
    if not user or user.suspended_at is not None:
        clear_auth_cookies(response)
        if user and user.suspended_at is not None:
            raise AppError(status.HTTP_403_FORBIDDEN, "ACCOUNT_SUSPENDED", user.suspension_reason or "This account is suspended.")
        raise AppError(status.HTTP_401_UNAUTHORIZED, "USER_NOT_FOUND", "Account not found.")

    await _issue_session_tokens(db, user, request, response)
    return user


# @router.post("/logout")
# async def logout(
#     request: Request,
#     response: Response,
#     db: AsyncSession = Depends(get_db),
# ):
#     raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
#     if raw_refresh:
#         token_hash = hash_refresh_token(raw_refresh)
#         await db.execute(
#             update(UserSession)
#             .where(UserSession.refresh_token_hash == token_hash, UserSession.revoked_at.is_(None))
#             .values(revoked_at=datetime.now(UTC))
#         )
#         await db.commit()

#     clear_auth_cookies(response)
#     return {"status": "logged_out"}


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    # Read refresh token from browser cookie.
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)

    # Revoke the current database session.
    if raw_refresh:
        token_hash = hash_refresh_token(raw_refresh)

        await db.execute(
            update(UserSession)
            .where(UserSession.refresh_token_hash == token_hash, UserSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )

        await db.commit()

    # Remove authentication cookies.
    clear_auth_cookies(response)

    # Prevent caching of logout response.
    response.headers["Cache-Control"] = "no-store"

    return {"status": "logged_out"}


@router.post("/logout-all")
async def logout_all(
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(update(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).values(revoked_at=datetime.now(UTC)))
    await db.commit()
    clear_auth_cookies(response)
    return {"status": "all_sessions_revoked"}


@router.get("/me", response_model=UserPublicDTO)
async def get_me(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = UserPublicDTO.model_validate(user)
    if getattr(request.state, "is_impersonating", False):
        admin = await db.get(User, request.state.impersonator_id)
        result = result.model_copy(
            update={
                "is_impersonating": True,
                "impersonated_by_name": admin.full_name if admin else "Support administrator",
            }
        )
    return result


@router.get("/ws-token")
async def get_ws_token(user: User = Depends(get_current_user)):
    return {"token": create_access_token(user.id, expires_in_seconds=60), "expires_in": 60}


@router.post("/impersonation/end")
async def end_impersonation(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    token = request.cookies.get(IMPERSONATION_COOKIE_NAME)
    impersonation = decode_impersonation_token(token, verify_expiration=False) if token else None
    ended = False
    if impersonation:
        _, admin_id, log_id, _ = impersonation
        log = await db.get(ImpersonationLog, log_id)
        if log and log.admin_id == admin_id and log.ended_at is None:
            log.ended_at = datetime.now(UTC)
            db.add(
                AuditLog(
                    actor_id=admin_id,
                    action="impersonation_ended",
                    target_type="user",
                    target_id=str(log.user_id),
                    metadata_json={"impersonation_log_id": str(log.id)},
                )
            )
            await db.commit()
            ended = True
    response.delete_cookie(
        IMPERSONATION_COOKIE_NAME,
        path="/",
        domain=settings.COOKIE_DOMAIN or None,
    )
    return {"ended": ended}
