import asyncio
import re
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.models import GiftItem, User, UserSession, WeddingEvent
from app.routers.auth import _issue_session_tokens
from app.schemas import (
    ChangePasswordRequest,
    ClaimedGiftSummaryDTO,
    ProfileActivityDTO,
    ProfileUpdateRequest,
    UserPublicDTO,
    WeddingSummaryDTO,
)
from app.security import hash_password, verify_password
from app.storage import generate_presigned_upload, public_media_url, upload_public_object

router = APIRouter(prefix="/profile", tags=["profile"])
PUBLIC_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}
MAX_AVATAR_SIZE = 8 * 1024 * 1024


@router.post("/avatar/presign")
async def presign_profile_avatar(
    filename: str = Query(min_length=1, max_length=180),
    content_type: str = Query(min_length=1, max_length=100),
    file_size: int = Query(ge=1, le=8 * 1024 * 1024),
    user: User = Depends(get_current_user),
):
    if content_type not in {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}:
        raise AppError(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_IMAGE", "Please upload a JPEG, PNG, WebP, GIF, or AVIF profile image.")
    if not all((settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY, settings.R2_BUCKET_NAME, settings.R2_PUBLIC_URL)):
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_NOT_CONFIGURED", "Public profile image storage is not configured.")
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", filename.replace("\\", "/").rsplit("/", 1)[-1])[:100] or "avatar"
    key = f"user-avatars/{user.id}/{uuid.uuid4()}_{safe_name}"
    try:
        upload_url = generate_presigned_upload(key, content_type)
        image_url = public_media_url(key)
    except Exception as error:
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "Could not prepare the public profile image upload.") from error
    return {"upload_url": upload_url, "key": key, "public_url": image_url, "expires_in": 600, "max_file_size": 8 * 1024 * 1024}


@router.post("/avatar")
async def upload_profile_avatar(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    content_type = (file.content_type or "").lower()
    if content_type not in PUBLIC_IMAGE_TYPES:
        raise AppError(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_IMAGE", "Please upload a JPEG, PNG, WebP, GIF, or AVIF profile image.")
    body = await file.read(MAX_AVATAR_SIZE + 1)
    if len(body) > MAX_AVATAR_SIZE:
        raise AppError(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "IMAGE_TOO_LARGE", "Profile photos must be 8 MB or smaller.")
    if not body:
        raise AppError(status.HTTP_422_UNPROCESSABLE_ENTITY, "EMPTY_IMAGE", "Choose a profile photo to upload.")
    if not all((settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY, settings.R2_BUCKET_NAME, settings.R2_PUBLIC_URL)):
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_NOT_CONFIGURED", "Public profile image storage is not configured.")

    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", (file.filename or "avatar").replace("\\", "/").rsplit("/", 1)[-1])[:100] or "avatar"
    key = f"user-avatars/{user.id}/{uuid.uuid4()}_{safe_name}"
    try:
        await asyncio.to_thread(upload_public_object, key, content_type, body)
        image_url = public_media_url(key)
    except Exception as error:
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "Could not upload the profile photo. Check the storage credentials and try again.") from error
    return {"public_url": image_url}


@router.get("", response_model=UserPublicDTO)
async def get_profile(user: User = Depends(get_current_user)):
    return user


@router.patch("", response_model=UserPublicDTO)
async def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(user, field, value.strip() if isinstance(value, str) else value)

    await db.commit()
    await db.refresh(user)
    return user


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_PASSWORD",
            "Current password is incorrect.",
        )

    user.password_hash = hash_password(payload.new_password)
    await db.execute(update(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).values(revoked_at=datetime.now(UTC)))
    await _issue_session_tokens(db, user, request, response)
    return {"status": "password_updated"}


@router.get("/activity", response_model=ProfileActivityDTO)
async def get_profile_activity(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    weddings_res = await db.execute(
        select(WeddingEvent)
        .options(selectinload(WeddingEvent.gifts))
        .where(WeddingEvent.owner_id == user.id)
        .order_by(WeddingEvent.created_at.desc())
    )
    owned_weddings = []
    for w in weddings_res.scalars().all():
        summary = WeddingSummaryDTO.model_validate(w)
        summary.total_gifts = len(w.gifts)
        summary.claimed_gifts = sum(1 for g in w.gifts if g.is_claimed)
        owned_weddings.append(summary)

    gifts_res = await db.execute(
        select(GiftItem)
        .options(selectinload(GiftItem.wedding))
        .where(GiftItem.claimed_by_user_id == user.id, GiftItem.is_claimed.is_(True))
        .order_by(GiftItem.claimed_at.desc())
    )
    claimed_gifts = []
    for g in gifts_res.scalars().all():
        item = ClaimedGiftSummaryDTO(
            **{k: getattr(g, k) for k in ClaimedGiftSummaryDTO.model_fields if hasattr(g, k)},
            wedding_slug=g.wedding.slug,
            wedding_couple_names=g.wedding.couple_names,
        )
        claimed_gifts.append(item)

    return ProfileActivityDTO(owned_weddings=owned_weddings, claimed_gifts=claimed_gifts)
