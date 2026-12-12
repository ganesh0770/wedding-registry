import re
import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class StrictBase(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class ResponseBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class SignupRequest(StrictBase):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=2, max_length=120)


class LoginRequest(StrictBase):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserPublicDTO(ResponseBase):
    id: uuid.UUID
    email: EmailStr
    full_name: str
    avatar_url: str | None = None
    bio: str | None = None
    created_at: datetime


class ProfileUpdateRequest(StrictBase):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    avatar_url: str | None = Field(default=None, max_length=512)
    bio: str | None = Field(default=None, max_length=500)


class ChangePasswordRequest(StrictBase):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class GiftCreateRequest(StrictBase):
    title: str = Field(min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    category: str = Field(default="Home & Kitchen", min_length=2, max_length=60)
    image_url: str | None = Field(default=None, max_length=512)
    external_url: str | None = Field(default=None, max_length=512)
    price_hint: str | None = Field(default=None, max_length=40)
    allow_group_contribution: bool = False
    sort_order: int = 0


class GiftUpdateRequest(StrictBase):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    category: str | None = Field(default=None, min_length=2, max_length=60)
    image_url: str | None = Field(default=None, max_length=512)
    external_url: str | None = Field(default=None, max_length=512)
    price_hint: str | None = Field(default=None, max_length=40)
    allow_group_contribution: bool | None = None
    sort_order: int | None = None


class GiftClaimRequest(StrictBase):
    claimed_by_name: str | None = Field(default=None, min_length=2, max_length=120)
    claimed_by_email: EmailStr | None = None
    claimed_message: str | None = Field(default=None, max_length=500)


class GiftPublicDTO(ResponseBase):
    id: uuid.UUID
    wedding_id: uuid.UUID
    title: str
    description: str | None
    category: str
    image_url: str | None
    external_url: str | None
    price_hint: str | None
    allow_group_contribution: bool
    is_claimed: bool
    claimed_by_user_id: uuid.UUID | None
    claimed_by_name: str | None
    claimed_message: str | None
    claimed_at: datetime | None
    sort_order: int
    created_at: datetime


class GiftOwnerDTO(GiftPublicDTO):
    claimed_by_email: str | None


class ClaimedGiftSummaryDTO(GiftPublicDTO):
    wedding_slug: str
    wedding_couple_names: str


class WeddingCreateRequest(StrictBase):
    slug: str = Field(min_length=3, max_length=120)
    couple_names: str = Field(min_length=3, max_length=180)
    wedding_date: date | None = None
    venue_note: str | None = Field(default=None, max_length=255)
    welcome_message: str | None = Field(default=None, max_length=2000)
    theme_preset: str = Field(default="champagne", max_length=40)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not re.match(r"^[a-z0-9]+(?:-[a-z0-9]+)*$", cleaned):
            raise ValueError(
                "Slug must contain only lowercase letters, numbers, and hyphens."
            )
        return cleaned


class WeddingUpdateRequest(StrictBase):
    couple_names: str | None = Field(default=None, min_length=3, max_length=180)
    wedding_date: date | None = None
    venue_note: str | None = Field(default=None, max_length=255)
    welcome_message: str | None = Field(default=None, max_length=2000)
    theme_preset: str | None = Field(default=None, max_length=40)


class WeddingSummaryDTO(ResponseBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    slug: str
    couple_names: str
    wedding_date: date | None
    venue_note: str | None
    welcome_message: str | None
    theme_preset: str
    created_at: datetime
    updated_at: datetime
    total_gifts: int = 0
    claimed_gifts: int = 0


class WeddingDetailPublicDTO(WeddingSummaryDTO):
    is_owner: bool = False
    gifts: list[GiftPublicDTO | GiftOwnerDTO] = []


class ProfileActivityDTO(ResponseBase):
    owned_weddings: list[WeddingSummaryDTO]
    claimed_gifts: list[ClaimedGiftSummaryDTO]
