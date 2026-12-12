from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.dependencies import get_current_user, get_optional_user, require_wedding_owner
from app.exceptions import AppError
from app.models import User, WeddingEvent
from app.schemas import (
    GiftOwnerDTO,
    GiftPublicDTO,
    WeddingCreateRequest,
    WeddingDetailPublicDTO,
    WeddingSummaryDTO,
    WeddingUpdateRequest,
)

router = APIRouter(prefix="/weddings", tags=["weddings"])


def _to_summary(wedding: WeddingEvent) -> WeddingSummaryDTO:
    dto = WeddingSummaryDTO.model_validate(wedding)
    dto.total_gifts = len(wedding.gifts)
    dto.claimed_gifts = sum(1 for g in wedding.gifts if g.is_claimed)
    return dto


@router.get("", response_model=list[WeddingSummaryDTO])
async def list_my_weddings(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(WeddingEvent)
        .options(selectinload(WeddingEvent.gifts))
        .where(WeddingEvent.owner_id == user.id)
        .order_by(WeddingEvent.created_at.desc())
    )
    return [_to_summary(w) for w in result.scalars().all()]


@router.post("", response_model=WeddingSummaryDTO, status_code=status.HTTP_201_CREATED)
async def create_wedding(
    payload: WeddingCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(
        select(WeddingEvent).where(WeddingEvent.slug == payload.slug)
    )
    if existing.scalar_one_or_none():
        raise AppError(
            status.HTTP_409_CONFLICT,
            "SLUG_TAKEN",
            "That registry URL slug is already in use.",
        )

    wedding = WeddingEvent(
        owner_id=user.id,
        slug=payload.slug,
        couple_names=payload.couple_names.strip(),
        wedding_date=payload.wedding_date,
        venue_note=payload.venue_note.strip() if payload.venue_note else None,
        welcome_message=(
            payload.welcome_message.strip() if payload.welcome_message else None
        ),
        theme_preset=payload.theme_preset,
    )
    db.add(wedding)
    await db.commit()
    await db.refresh(wedding)

    dto = WeddingSummaryDTO.model_validate(wedding)
    dto.total_gifts = 0
    dto.claimed_gifts = 0
    return dto


@router.get("/{slug}", response_model=WeddingDetailPublicDTO)
async def get_wedding_by_slug(
    slug: str,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(WeddingEvent)
        .options(selectinload(WeddingEvent.gifts))
        .where(WeddingEvent.slug == slug.lower())
    )
    wedding = result.scalar_one_or_none()
    if not wedding:
        raise AppError(
            status.HTTP_404_NOT_FOUND,
            "WEDDING_NOT_FOUND",
            "Wedding registry not found.",
        )

    is_owner = bool(user and user.id == wedding.owner_id)
    gift_schema = GiftOwnerDTO if is_owner else GiftPublicDTO

    detail = WeddingDetailPublicDTO.model_validate(wedding)
    detail.is_owner = is_owner
    detail.total_gifts = len(wedding.gifts)
    detail.claimed_gifts = sum(1 for g in wedding.gifts if g.is_claimed)
    detail.gifts = [gift_schema.model_validate(g) for g in wedding.gifts]
    return detail


@router.patch("/{slug}", response_model=WeddingSummaryDTO)
async def update_wedding(
    payload: WeddingUpdateRequest,
    wedding: WeddingEvent = Depends(require_wedding_owner),
    db: AsyncSession = Depends(get_db),
):
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(wedding, field, value.strip() if isinstance(value, str) else value)

    await db.commit()
    result = await db.execute(
        select(WeddingEvent)
        .options(selectinload(WeddingEvent.gifts))
        .where(WeddingEvent.id == wedding.id)
    )
    refreshed = result.scalar_one()
    return _to_summary(refreshed)


@router.delete("/{slug}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_wedding(
    wedding: WeddingEvent = Depends(require_wedding_owner),
    db: AsyncSession = Depends(get_db),
):
    print("delete regristry")
    await db.delete(wedding)
    await db.commit()


# @router.delete("/by-id/{wedding_id}", status_code=status.HTTP_204_NO_CONTENT)
# async def delete_wedding_by_id(
#     wedding_id: int,
#     user: User = Depends(get_current_user),
#     db: AsyncSession = Depends(get_db),

# ):
#     result = await db.execute(
#         select(WeddingEvent).where(WeddingEvent.id == wedding_id)
#     )
#     wedding = result.scalar_one_or_none()
#     if not wedding:
#         raise AppError(
#             status.HTTP_404_NOT_FOUND,
#             "WEDDING_NOT_FOUND",
#             "Wedding registry not found.",
#         )
#     if wedding.owner_id != user.id:
#         raise AppError(
#             status.HTTP_403_FORBIDDEN,
#             "NOT_OWNER",
#             "You are not authorized to delete this registry.",
#         )
#     await db.delete(wedding)
#     await db.commit()
