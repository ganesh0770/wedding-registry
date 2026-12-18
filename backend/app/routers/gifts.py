import asyncio
import re
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user, get_optional_user, require_wedding_owner
from app.exceptions import AppError
from app.limiter import limiter
from app.models import GiftItem, User
from app.schemas import GiftClaimRequest, GiftCreateRequest, GiftOwnerDTO, GiftPublicDTO, GiftUpdateRequest
from app.storage import generate_presigned_upload, public_media_url, upload_public_object

router = APIRouter(tags=["gifts"])
PUBLIC_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}
MAX_GIFT_IMAGE_SIZE = 10 * 1024 * 1024


@router.post("/weddings/{slug}/gift-media/presign")
async def presign_registry_gift_image(
    filename: str = Query(min_length=1, max_length=180),
    content_type: str = Query(min_length=1, max_length=100),
    file_size: int = Query(ge=1, le=10 * 1024 * 1024),
    wedding=Depends(require_wedding_owner),
):
    if not (content_type.startswith("image/") and content_type in {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}):
        raise AppError(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_IMAGE", "Please upload a JPEG, PNG, WebP, GIF, or AVIF image.")
    if not all((settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY, settings.R2_BUCKET_NAME, settings.R2_PUBLIC_URL)):
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_NOT_CONFIGURED", "Public gift image storage is not configured.")
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", filename.replace("\\", "/").rsplit("/", 1)[-1])[:100] or "gift-image"
    key = f"registry-gifts/{wedding.id}/{uuid.uuid4()}_{safe_name}"
    try:
        upload_url = generate_presigned_upload(key, content_type)
        image_url = public_media_url(key)
    except Exception as error:
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "Could not prepare the public gift image upload.") from error
    return {"upload_url": upload_url, "key": key, "public_url": image_url, "expires_in": 600, "max_file_size": 10 * 1024 * 1024}


@router.post("/weddings/{slug}/gift-media")
async def upload_registry_gift_image(
    file: UploadFile = File(...),
    wedding=Depends(require_wedding_owner),
):
    content_type = (file.content_type or "").lower()
    if content_type not in PUBLIC_IMAGE_TYPES:
        raise AppError(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_IMAGE", "Please upload a JPEG, PNG, WebP, GIF, or AVIF image.")
    body = await file.read(MAX_GIFT_IMAGE_SIZE + 1)
    if len(body) > MAX_GIFT_IMAGE_SIZE:
        raise AppError(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "IMAGE_TOO_LARGE", "Gift images must be 10 MB or smaller.")
    if not body:
        raise AppError(status.HTTP_422_UNPROCESSABLE_ENTITY, "EMPTY_IMAGE", "Choose an image file to upload.")
    if not all((settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY, settings.R2_BUCKET_NAME, settings.R2_PUBLIC_URL)):
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_NOT_CONFIGURED", "Public gift image storage is not configured.")

    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", (file.filename or "gift-image").replace("\\", "/").rsplit("/", 1)[-1])[:100] or "gift-image"
    key = f"registry-gifts/{wedding.id}/{uuid.uuid4()}_{safe_name}"
    try:
        await asyncio.to_thread(upload_public_object, key, content_type, body)
        image_url = public_media_url(key)
    except Exception as error:
        raise AppError(status.HTTP_503_SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "Could not upload the gift image. Check the storage credentials and try again.") from error
    return {"public_url": image_url}


@router.post("/weddings/{slug}/gifts", response_model=GiftOwnerDTO, status_code=status.HTTP_201_CREATED)
async def add_gift(
    payload: GiftCreateRequest,
    wedding=Depends(require_wedding_owner),
    db: AsyncSession = Depends(get_db),
):
    gift = GiftItem(
        wedding_id=wedding.id,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        category=payload.category.strip(),
        image_url=payload.image_url,
        external_url=payload.external_url,
        price_hint=payload.price_hint,
        allow_group_contribution=payload.allow_group_contribution,
        sort_order=payload.sort_order,
    )
    db.add(gift)
    await db.commit()
    await db.refresh(gift)
    return gift


@router.patch("/gifts/{gift_id}", response_model=GiftOwnerDTO)
async def update_gift(
    gift_id: uuid.UUID,
    payload: GiftUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(GiftItem).options(selectinload(GiftItem.wedding)).where(GiftItem.id == gift_id))
    gift = result.scalar_one_or_none()
    if not gift:
        raise AppError(status.HTTP_404_NOT_FOUND, "GIFT_NOT_FOUND", "Gift item not found.")
    if gift.wedding.owner_id != user.id:
        raise AppError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "Only the registry host can edit this gift.")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(gift, field, value.strip() if isinstance(value, str) else value)

    await db.commit()
    await db.refresh(gift)
    return gift


@router.delete("/gifts/{gift_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_gift(
    gift_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(GiftItem).options(selectinload(GiftItem.wedding)).where(GiftItem.id == gift_id))
    gift = result.scalar_one_or_none()
    if not gift:
        raise AppError(status.HTTP_404_NOT_FOUND, "GIFT_NOT_FOUND", "Gift item not found.")
    if gift.wedding.owner_id != user.id:
        raise AppError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "Only the registry host can delete this gift.")

    await db.delete(gift)
    await db.commit()


@router.post("/gifts/{gift_id}/claim", response_model=GiftPublicDTO)
@limiter.limit("20/minute")
async def claim_gift(
    gift_id: uuid.UUID,
    payload: GiftClaimRequest,
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    guest_name = (payload.claimed_by_name or (user.full_name if user else None) or "").strip()
    if len(guest_name) < 2:
        raise AppError(status.HTTP_422_UNPROCESSABLE_ENTITY, "NAME_REQUIRED", "Please provide your name to claim a gift.")

    guest_email = str(payload.claimed_by_email) if payload.claimed_by_email else (user.email if user else None)
    message = payload.claimed_message.strip() if payload.claimed_message else None
    now = datetime.now(UTC)

    stmt = (
        update(GiftItem)
        .where(GiftItem.id == gift_id, GiftItem.is_claimed.is_(False))
        .values(
            is_claimed=True,
            claimed_by_user_id=user.id if user else None,
            claimed_by_name=guest_name,
            claimed_by_email=guest_email,
            claimed_message=message,
            claimed_at=now,
        )
        .returning(GiftItem)
    )

    result = await db.execute(stmt)
    claimed_gift = result.scalar_one_or_none()

    if claimed_gift is None:
        await db.rollback()
        exists_res = await db.execute(select(GiftItem.id).where(GiftItem.id == gift_id))
        if not exists_res.scalar_one_or_none():
            raise AppError(status.HTTP_404_NOT_FOUND, "GIFT_NOT_FOUND", "Gift item not found.")
        raise AppError(
            status.HTTP_409_CONFLICT,
            "ALREADY_CLAIMED",
            "This gift was just selected by another guest! Please choose another item.",
        )

    await db.commit()
    return claimed_gift


@router.post("/gifts/{gift_id}/unclaim", response_model=GiftPublicDTO)
async def unclaim_gift(
    gift_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(GiftItem).options(selectinload(GiftItem.wedding)).where(GiftItem.id == gift_id))
    gift = result.scalar_one_or_none()
    if not gift:
        raise AppError(status.HTTP_404_NOT_FOUND, "GIFT_NOT_FOUND", "Gift item not found.")

    is_owner = gift.wedding.owner_id == user.id
    is_claimer = gift.claimed_by_user_id is not None and gift.claimed_by_user_id == user.id

    if not (is_owner or is_claimer):
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FORBIDDEN",
            "Only the wedding couple or the guest who claimed this gift can release it.",
        )

    gift.is_claimed = False
    gift.claimed_by_user_id = None
    gift.claimed_by_name = None
    gift.claimed_by_email = None
    gift.claimed_message = None
    gift.claimed_at = None

    await db.commit()
    await db.refresh(gift)
    return gift
