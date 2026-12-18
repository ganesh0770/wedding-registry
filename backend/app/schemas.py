import re
import unicodedata
import uuid
from datetime import date, datetime
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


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
    phone_number: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    is_workspace_guest: bool = False
    role: Literal["user", "admin", "super_admin"] = "user"
    suspended_at: datetime | None = None
    suspension_reason: str | None = None
    created_at: datetime
    is_impersonating: bool = False
    impersonated_by_name: str | None = None


class AdminSuspendRequest(StrictBase):
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        reason = value.strip()
        if not reason:
            raise ValueError("A suspension reason is required.")
        return reason


class UserWarningRequest(StrictBase):
    reason: str = Field(min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        reason = value.strip()
        if not reason:
            raise ValueError("A warning reason is required.")
        return reason


class ReportCreateRequest(StrictBase):
    target_type: Literal["message", "user"]
    target_id: uuid.UUID
    reason: str = Field(min_length=5, max_length=1000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        reason = value.strip()
        if len(reason) < 5:
            raise ValueError("Please provide a little more detail.")
        return reason


class ReportResolveRequest(StrictBase):
    status: Literal["resolved", "dismissed"]


class ReportDTO(ResponseBase):
    id: uuid.UUID
    reporter_id: uuid.UUID | None
    target_type: Literal["message", "user"]
    target_id: uuid.UUID
    reason: str
    status: Literal["open", "resolved", "dismissed", "appealed"]
    created_at: datetime
    resolved_by: uuid.UUID | None
    resolved_at: datetime | None


class FeatureFlagUpdateRequest(StrictBase):
    key: str = Field(min_length=1, max_length=100)
    scope: str = Field(default="global", min_length=1, max_length=200)
    enabled: bool
    rollout_percent: int = Field(default=100, ge=0, le=100)


class ImpersonationConsentRequest(StrictBase):
    decision: Literal["consented", "declined"]


class ProfileUpdateRequest(StrictBase):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone_number: str | None = Field(default=None, max_length=24)
    avatar_url: str | None = Field(default=None, max_length=512)
    bio: str | None = Field(default=None, max_length=500)

    @field_validator("phone_number")
    @classmethod
    def validate_phone_number(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        normalized = re.sub(r"[\s().-]", "", value)
        if not re.fullmatch(r"\+?[0-9]{7,20}", normalized):
            raise ValueError("Enter a valid phone number with country code, e.g. +919876543210.")
        return normalized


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
    event_type: Literal["wedding", "reception", "birthday", "engagement", "anniversary", "baby_shower", "housewarming", "graduation", "other"] = (
        "wedding"
    )
    custom_event_name: str | None = Field(default=None, max_length=80)
    wedding_date: date | None = None
    venue_note: str | None = Field(default=None, max_length=255)
    welcome_message: str | None = Field(default=None, max_length=2000)
    theme_preset: str = Field(default="champagne", max_length=40)

    @model_validator(mode="after")
    def validate_custom_event(self):
        if self.event_type == "other" and not (self.custom_event_name and self.custom_event_name.strip()):
            raise ValueError("A custom event name is required when event type is Other.")
        if self.event_type != "other":
            self.custom_event_name = None
        return self

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not re.match(r"^[a-z0-9]+(?:-[a-z0-9]+)*$", cleaned):
            raise ValueError("Slug must contain only lowercase letters, numbers, and hyphens.")
        return cleaned


class WeddingUpdateRequest(StrictBase):
    couple_names: str | None = Field(default=None, min_length=3, max_length=180)
    event_type: (
        Literal["wedding", "reception", "birthday", "engagement", "anniversary", "baby_shower", "housewarming", "graduation", "other"] | None
    ) = None
    custom_event_name: str | None = Field(default=None, max_length=80)
    wedding_date: date | None = None
    venue_note: str | None = Field(default=None, max_length=255)
    welcome_message: str | None = Field(default=None, max_length=2000)
    theme_preset: str | None = Field(default=None, max_length=40)


class WeddingSummaryDTO(ResponseBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    slug: str
    couple_names: str
    event_type: str = "wedding"
    custom_event_name: str | None = None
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


class ChatConversationCreateRequest(StrictBase):
    participant_ids: list[uuid.UUID] = Field(min_length=1, max_length=99)
    is_group: bool = False
    name: str | None = Field(default=None, max_length=120)


class ChatMessageCreateRequest(StrictBase):
    content: str | None = Field(default=None, max_length=10000)
    message_type: Literal["text", "image", "file", "voice"] = "text"
    reply_to_message_id: uuid.UUID | None = None
    media_key: str | None = Field(default=None, max_length=1024)
    media_filename: str | None = Field(default=None, max_length=255)
    media_content_type: str | None = Field(default=None, max_length=128)
    media_size: int | None = Field(default=None, ge=1, le=25 * 1024 * 1024)
    duration_seconds: int | None = Field(default=None, ge=1, le=300)

    @model_validator(mode="after")
    def validate_content_type(self):
        if self.message_type == "text":
            if not self.content or not self.content.strip():
                raise ValueError("Text messages must include content.")
            if any((self.media_key, self.media_filename, self.media_content_type, self.media_size, self.duration_seconds)):
                raise ValueError("Text messages cannot include media fields.")
        else:
            if self.content and self.content.strip():
                raise ValueError("Media messages cannot include message text.")
            if not all((self.media_key, self.media_filename, self.media_content_type, self.media_size)):
                raise ValueError("Media messages require a key, filename, content type, and size.")
            if self.message_type == "voice":
                if self.duration_seconds is None:
                    raise ValueError("Voice messages require a duration.")
                if not self.media_content_type or not self.media_content_type.startswith("audio/"):
                    raise ValueError("Voice messages require an audio content type.")
            elif self.duration_seconds is not None:
                raise ValueError("Only voice messages can include a duration.")
        return self


class ChatMessageEditRequest(StrictBase):
    content: str = Field(min_length=1, max_length=10000)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        content = value.strip()
        if not content:
            raise ValueError("Message content cannot be empty.")
        return content


class ChatPaymentRequest(StrictBase):
    amount_cents: int = Field(gt=0, le=100_000_000)
    description: str = Field(min_length=1, max_length=500)


class StatusCreateRequest(StrictBase):
    content_type: Literal["text", "image"]
    content: str | None = Field(default=None, max_length=500)
    media_key: str | None = Field(default=None, max_length=1024)
    media_filename: str | None = Field(default=None, max_length=255)
    media_content_type: str | None = Field(default=None, max_length=128)
    media_size: int | None = Field(default=None, ge=1, le=25 * 1024 * 1024)
    background_color: Literal["rose", "violet", "amber", "emerald", "sky"] = "rose"

    @model_validator(mode="after")
    def validate_status_payload(self):
        media_fields = (self.media_key, self.media_filename, self.media_content_type, self.media_size)
        if self.content_type == "text":
            if not self.content or not self.content.strip():
                raise ValueError("Text statuses must include content.")
            if any(media_fields):
                raise ValueError("Text statuses cannot include media fields.")
        elif not all(media_fields) or not (self.media_content_type or "").startswith("image/"):
            raise ValueError("Image statuses require image media details.")
        return self


class PushSubscriptionRequest(StrictBase):
    endpoint: str = Field(min_length=1, max_length=2048)
    p256dh: str = Field(min_length=1, max_length=256)
    auth: str = Field(min_length=1, max_length=256)

    @field_validator("endpoint")
    @classmethod
    def validate_endpoint(cls, value: str) -> str:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").lower()
        allowed_host = hostname in {
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "push.services.mozilla.com",
            "web.push.apple.com",
        } or hostname.endswith(".notify.windows.com")
        if parsed.scheme != "https" or not hostname or parsed.username or parsed.password or parsed.port not in (None, 443) or not allowed_host:
            raise ValueError("Push subscription endpoints must use a supported HTTPS push service.")
        return value


class PushSubscriptionDeleteRequest(StrictBase):
    endpoint: str = Field(min_length=1, max_length=2048)

    @field_validator("endpoint")
    @classmethod
    def validate_endpoint(cls, value: str) -> str:
        return PushSubscriptionRequest.validate_endpoint(value)


class ChannelCreateRequest(StrictBase):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    is_public: bool = True
    icon_url: str | None = Field(default=None, max_length=512)


class ChannelPostCreateRequest(StrictBase):
    content: str = Field(min_length=1, max_length=10000)
    media_key: str | None = Field(default=None, max_length=1024)
    parent_post_id: uuid.UUID | None = None

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A channel post cannot be empty.")
        return cleaned


class ChannelDTO(ResponseBase):
    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    is_public: bool
    owner_id: uuid.UUID
    icon_url: str | None
    created_at: datetime
    last_post_at: datetime | None
    subscriber_count: int
    last_post_preview: str | None
    is_member: bool
    is_admin: bool
    unread_count: int


class ChannelPostDTO(ResponseBase):
    id: uuid.UUID
    channel_id: uuid.UUID
    sender_id: uuid.UUID
    sender_name: str
    content: str
    media_key: str | None
    parent_post_id: uuid.UUID | None
    created_at: datetime
    deleted_at: datetime | None


class ChannelMemberDTO(ResponseBase):
    user_id: uuid.UUID
    full_name: str
    role: Literal["owner", "admin", "member"]
    is_banned: bool
    joined_at: datetime


class StatusViewerDTO(ResponseBase):
    id: uuid.UUID
    full_name: str
    avatar_url: str | None = None
    viewed_at: datetime


class StatusDTO(ResponseBase):
    id: uuid.UUID
    user_id: uuid.UUID
    author_name: str
    author_avatar_url: str | None
    content_type: Literal["text", "image"]
    content: str | None
    media_filename: str | None
    media_content_type: str | None
    media_size: int | None
    media_url: str | None = None
    background_color: str
    expires_at: datetime
    created_at: datetime
    view_count: int = 0
    viewers: list[StatusViewerDTO] = Field(default_factory=list)


class StatusAuthorGroupDTO(ResponseBase):
    user_id: uuid.UUID
    full_name: str
    avatar_url: str | None
    statuses: list[StatusDTO]
    has_unseen: bool


class ChatUserDTO(ResponseBase):
    id: uuid.UUID
    full_name: str
    avatar_url: str | None = None
    last_seen_at: datetime | None = None
    is_ai: bool = False


class ChatParticipantDTO(ChatUserDTO):
    joined_at: datetime
    last_read_at: datetime
    role: Literal["admin", "member"] = "member"


class MessageReactionRequest(StrictBase):
    emoji: str = Field(min_length=1, max_length=32)

    @field_validator("emoji")
    @classmethod
    def validate_emoji(cls, value: str) -> str:
        if value != value.strip() or not any(
            unicodedata.category(character) in {"So", "Sk"} or character in {"\u200d", "\ufe0f", "\u20e3"} for character in value
        ):
            raise ValueError("Provide an emoji as a Unicode character, not a shortcode.")
        return value


class MessageReactionGroupDTO(ResponseBase):
    emoji: str
    count: int
    user_reacted: bool


class ReplyPreviewDTO(ResponseBase):
    id: uuid.UUID
    sender_name: str
    snippet: str
    media_content_type: str | None
    media_thumbnail_url: str | None = None
    is_deleted: bool = False


class ChatMessageDTO(ResponseBase):
    id: uuid.UUID
    conversation_id: uuid.UUID
    sender_id: uuid.UUID
    sender_name: str
    sender_avatar_url: str | None
    sender_is_ai: bool = False
    content: str | None
    message_type: Literal["text", "image", "file", "voice", "payment_request", "call", "missed_call", "rejected_call", "broadcast"]
    media_key: str | None
    media_filename: str | None
    media_content_type: str | None
    media_size: int | None
    duration_seconds: int | None = None
    transcript_text: str | None = None
    reply_to_message_id: uuid.UUID | None = None
    reply_to: ReplyPreviewDTO | None = None
    reactions: list[MessageReactionGroupDTO] = Field(default_factory=list)
    broadcast_message_id: uuid.UUID | None = None
    media_url: str | None = None
    payment_amount_cents: int | None = None
    payment_currency: str | None = None
    payment_status: Literal["pending", "paid", "cancelled"] | None = None
    payment_checkout_url: str | None = None
    created_at: datetime
    edited_at: datetime | None
    deleted_at: datetime | None


class SearchResultDTO(ResponseBase):
    kind: Literal["message", "call_transcript", "channel_post"]
    id: uuid.UUID
    conversation_id: uuid.UUID | None
    channel_id: uuid.UUID | None
    sender_id: uuid.UUID
    sender_name: str
    conversation_name: str | None
    channel_name: str | None
    created_at: datetime
    highlight: str
    media_filename: str | None = None
    message: ChatMessageDTO | None = None


class ChatConversationDTO(ResponseBase):
    id: uuid.UUID
    is_group: bool
    name: str | None
    created_at: datetime
    participants: list[ChatParticipantDTO]
    last_message: ChatMessageDTO | None
    unread_count: int
