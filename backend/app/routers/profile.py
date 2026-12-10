from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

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

router = APIRouter(prefix="/profile", tags=["profile"])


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
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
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
            **{
                k: getattr(g, k)
                for k in ClaimedGiftSummaryDTO.model_fields
                if hasattr(g, k)
            },
            wedding_slug=g.wedding.slug,
            wedding_couple_names=g.wedding.couple_names,
        )
        claimed_gifts.append(item)

    return ProfileActivityDTO(
        owned_weddings=owned_weddings, claimed_gifts=claimed_gifts
    )
