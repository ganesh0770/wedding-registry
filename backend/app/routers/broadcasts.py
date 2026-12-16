import asyncio
import logging
import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field, field_validator, model_validator
from sqlalchemy import and_, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.chat_manager import connection_manager
from app.database import AsyncSessionLocal, get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.models import (
    BroadcastList,
    BroadcastMessage,
    BroadcastRecipient,
    Message,
    MessageReceipt,
    User,
)
from app.push_notifications import send_push_to_user
from app.routers.chat import (
    _ensure_direct_conversation,
    _message_dto,
    _presigned_media_url,
    _storage_is_configured,
)
from app.schemas import StrictBase

router = APIRouter(prefix="/broadcasts", tags=["broadcasts"])
logger = logging.getLogger(__name__)
_TEMPLATE_KEYS = {
    "announcement": "Announcement",
    "wedding_update": "Wedding update",
    "registry_reminder": "Registry reminder",
    "thank_you": "Thank you",
}


class BroadcastListCreateRequest(StrictBase):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    recipient_ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A list name is required.")
        return value


class BroadcastRecipientAddRequest(StrictBase):
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class BroadcastSendRequest(StrictBase):
    content: str | None = Field(default=None, max_length=10000)
    message_type: Literal["text", "image", "file"] = "text"
    media_key: str | None = Field(default=None, max_length=1024)
    media_filename: str | None = Field(default=None, max_length=255)
    media_content_type: str | None = Field(default=None, max_length=128)
    media_size: int | None = Field(default=None, ge=1, le=25 * 1024 * 1024)
    scheduled_at: datetime | None = None
    template_key: Literal["announcement", "wedding_update", "registry_reminder", "thank_you"] | None = None

    @field_validator("scheduled_at")
    @classmethod
    def normalize_schedule(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Scheduled times must include a timezone.")
            return value.astimezone(UTC)
        return value

    @model_validator(mode="after")
    def validate_content(self):
        self.content = self.content.strip() if self.content else None
        if self.message_type == "text":
            if not self.content or any(
                (self.media_key, self.media_filename, self.media_content_type, self.media_size)
            ):
                raise ValueError("Text broadcasts require content and cannot include media.")
        elif not all((self.media_key, self.media_filename, self.media_content_type, self.media_size)):
            raise ValueError("Media broadcasts require a key, filename, content type, and size.")
        elif self.message_type == "image" and not (self.media_content_type or "").startswith("image/"):
            raise ValueError("Image broadcasts require an image content type.")
        return self


class BroadcastMuteRequest(StrictBase):
    muted: bool


async def _require_broadcast(db: AsyncSession, broadcast_id: uuid.UUID) -> BroadcastList:
    broadcast = await db.get(BroadcastList, broadcast_id)
    if broadcast is None:
        raise AppError(404, "BROADCAST_NOT_FOUND", "This broadcast list does not exist.")
    return broadcast


async def _require_owner(
    db: AsyncSession, broadcast_id: uuid.UUID, user_id: uuid.UUID
) -> BroadcastList:
    broadcast = await _require_broadcast(db, broadcast_id)
    if broadcast.owner_id != user_id:
        raise AppError(403, "NOT_BROADCAST_OWNER", "Only the list owner can manage this broadcast.")
    return broadcast


async def _validate_recipients(
    db: AsyncSession,
    owner_id: uuid.UUID,
    user_ids: list[uuid.UUID],
) -> list[uuid.UUID]:
    recipient_ids = set(user_ids)
    if owner_id in recipient_ids:
        raise AppError(422, "OWNER_CANNOT_BE_RECIPIENT", "The list owner cannot be a recipient.")
    if not recipient_ids:
        return []
    rows = await db.execute(select(User.id, User.is_ai).where(User.id.in_(recipient_ids)))
    found = {user_id: is_ai for user_id, is_ai in rows}
    if set(found) != recipient_ids:
        raise AppError(404, "RECIPIENT_NOT_FOUND", "One or more selected users could not be found.")
    if any(found.values()):
        raise AppError(422, "AI_CANNOT_BE_RECIPIENT", "The EverGift Assistant cannot receive broadcasts.")
    return sorted(recipient_ids, key=str)


async def _send_broadcast_locked(
    db: AsyncSession,
    broadcast_message_id: uuid.UUID,
) -> tuple[dict | None, int, int]:
    result = await db.execute(
        select(BroadcastMessage)
        .where(BroadcastMessage.id == broadcast_message_id)
        .with_for_update()
    )
    broadcast_message = result.scalar_one_or_none()
    if broadcast_message is None:
        raise AppError(404, "BROADCAST_MESSAGE_NOT_FOUND", "This broadcast message does not exist.")
    if broadcast_message.sent_at is not None:
        return None, 0, 0
    now = datetime.now(UTC)
    if broadcast_message.scheduled_at and broadcast_message.scheduled_at > now:
        return None, 0, 0

    broadcast = await _require_broadcast(db, broadcast_message.list_id)
    sender = await db.get(User, broadcast_message.sender_id)
    if sender is None:
        raise AppError(404, "BROADCAST_SENDER_NOT_FOUND", "The broadcast sender no longer exists.")
    recipients = (
        await db.execute(
            select(BroadcastRecipient, User)
            .join(User, User.id == BroadcastRecipient.user_id)
            .where(BroadcastRecipient.list_id == broadcast.id)
            .order_by(BroadcastRecipient.user_id)
            .with_for_update(of=BroadcastRecipient)
        )
    ).all()
    user_ids = sorted(
        {
            broadcast_message.sender_id,
            *(recipient.user_id for recipient, _ in recipients if recipient.muted_at is None),
        },
        key=str,
    )
    await db.execute(
        select(User.id).where(User.id.in_(user_ids)).order_by(User.id).with_for_update()
    )
    media_url = None
    if broadcast_message.media_key:
        if not _storage_is_configured():
            raise AppError(503, "STORAGE_NOT_CONFIGURED", "Broadcast media storage is not configured.")
        media_url = _presigned_media_url(broadcast_message.media_key)

    sent_count = 0
    skipped_count = 0
    delivered_messages: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID, dict]] = []
    for recipient, _recipient_user in recipients:
        if recipient.muted_at is not None:
            skipped_count += 1
            logger.info("Skipping a muted broadcast recipient.")
            continue

        conversation_id, _ = await _ensure_direct_conversation(
            db, broadcast_message.sender_id, recipient.user_id
        )
        existing = await db.execute(
            select(Message)
            .where(
                Message.broadcast_message_id == broadcast_message.id,
                Message.conversation_id == conversation_id,
            )
            .limit(1)
        )
        message = existing.scalar_one_or_none()
        if message is None:
            message = Message(
                conversation_id=conversation_id,
                sender_id=broadcast_message.sender_id,
                content=broadcast_message.content,
                message_type="broadcast",
                media_key=broadcast_message.media_key,
                media_filename=broadcast_message.media_filename,
                media_content_type=broadcast_message.media_content_type,
                media_size=broadcast_message.media_size,
                broadcast_message_id=broadcast_message.id,
            )
            db.add(message)
            await db.flush()
            db.add(MessageReceipt(message_id=message.id, user_id=recipient.user_id))
            await db.flush()
            sent_count += 1
        delivered_messages.append(
            (
                recipient.user_id,
                conversation_id,
                message.id,
                _message_dto(message, sender, media_url).model_dump(mode="json"),
            )
        )

    broadcast_message.sent_at = now
    await db.commit()
    event = {
        "type": "broadcast_sent",
        "broadcast_id": str(broadcast.id),
        "broadcast_message_id": str(broadcast_message.id),
        "sent_count": sent_count,
        "skipped_muted_count": skipped_count,
    }
    return {
        "event": event,
        "messages": delivered_messages,
        "sender_id": broadcast_message.sender_id,
    }, sent_count, skipped_count


async def _dispatch_broadcast_notifications(
    db: AsyncSession,
    dispatch: dict | None,
) -> None:
    if dispatch is None:
        return
    delivered_message_ids = []
    for recipient_id, conversation_id, message_id, message in dispatch["messages"]:
        event = {"type": "message", "conversation_id": str(conversation_id), "message": message}
        online = connection_manager.is_online(recipient_id)
        delivered = await connection_manager.send_to_user(recipient_id, event)
        await connection_manager.send_to_user(dispatch["sender_id"], event)
        if delivered:
            delivered_message_ids.append(message_id)
        await connection_manager.send_to_user(
            recipient_id,
            {
                "type": "broadcast_received",
                "broadcast_id": dispatch["event"]["broadcast_id"],
                "broadcast_message_id": dispatch["event"]["broadcast_message_id"],
                "conversation_id": str(conversation_id),
            },
        )
        if not delivered and not online:
            sender_name = message["sender_name"]
            await send_push_to_user(db, recipient_id, sender_name)
    if delivered_message_ids:
        await db.execute(
            update(MessageReceipt)
            .where(MessageReceipt.message_id.in_(delivered_message_ids))
            .values(delivered_at=datetime.now(UTC))
        )
        await db.commit()
    await connection_manager.send_to_user(dispatch["sender_id"], dispatch["event"])


async def send_broadcast_message(broadcast_message_id: uuid.UUID) -> tuple[int, int]:
    async with AsyncSessionLocal() as db:
        dispatch, sent_count, skipped_count = await _send_broadcast_locked(db, broadcast_message_id)
        await _dispatch_broadcast_notifications(db, dispatch)
        return sent_count, skipped_count


async def catch_up_scheduled_broadcasts() -> None:
    failed_ids: set[uuid.UUID] = set()
    while True:
        statement = select(BroadcastMessage.id).where(
            BroadcastMessage.sent_at.is_(None),
            or_(
                BroadcastMessage.scheduled_at.is_(None),
                BroadcastMessage.scheduled_at <= datetime.now(UTC),
            ),
        )
        if failed_ids:
            statement = statement.where(BroadcastMessage.id.not_in(failed_ids))
        async with AsyncSessionLocal() as db:
            pending_ids = list((await db.execute(statement.order_by(BroadcastMessage.scheduled_at).limit(100))).scalars())
        if not pending_ids:
            return
        for broadcast_message_id in pending_ids:
            try:
                await send_broadcast_message(broadcast_message_id)
            except Exception:
                failed_ids.add(broadcast_message_id)
                logger.exception("Could not deliver a scheduled broadcast.")


async def scheduled_broadcast_loop() -> None:
    while True:
        try:
            await catch_up_scheduled_broadcasts()
        except Exception:
            logger.exception("Scheduled broadcast processing failed.")
        await asyncio.sleep(60)





@router.get("")
async def list_broadcast_lists(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    owned = list(
        (
            await db.execute(
                select(BroadcastList).where(BroadcastList.owner_id == user.id).order_by(BroadcastList.created_at.desc())
            )
        ).scalars()
    )
    subscriptions = (
        await db.execute(
            select(BroadcastList, BroadcastRecipient.muted_at)
            .join(BroadcastRecipient, BroadcastRecipient.list_id == BroadcastList.id)
            .where(BroadcastRecipient.user_id == user.id)
            .order_by(BroadcastList.created_at.desc())
        )
    ).all()
    lists = [(broadcast, True, None) for broadcast in owned]
    lists.extend((broadcast, False, muted_at) for broadcast, muted_at in subscriptions)
    if not lists:
        return []
    ids = [broadcast.id for broadcast, _, _ in lists]
    counts = (
        await db.execute(
            select(BroadcastRecipient.list_id, func.count(BroadcastRecipient.user_id))
            .where(BroadcastRecipient.list_id.in_(ids))
            .group_by(BroadcastRecipient.list_id)
        )
    ).all()
    count_by_list = dict(counts)
    return [
        {
            "id": broadcast.id,
            "owner_id": broadcast.owner_id,
            "name": broadcast.name,
            "description": broadcast.description,
            "created_at": broadcast.created_at,
            "is_owner": is_owner,
            "muted_at": muted_at,
            "recipient_count": count_by_list.get(broadcast.id, 0),
        }
        for broadcast, is_owner, muted_at in lists
    ]


@router.post("")
async def create_broadcast_list(
    payload: BroadcastListCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    recipient_ids = await _validate_recipients(db, user.id, payload.recipient_ids)
    broadcast = BroadcastList(
        owner_id=user.id,
        name=payload.name,
        description=payload.description.strip() if payload.description else None,
    )
    db.add(broadcast)
    await db.flush()
    db.add_all(
        BroadcastRecipient(list_id=broadcast.id, user_id=user_id)
        for user_id in recipient_ids
    )
    await db.commit()
    return {"id": broadcast.id, "name": broadcast.name, "recipient_count": len(recipient_ids)}


@router.get("/templates")
async def list_broadcast_templates(user: User = Depends(get_current_user)):
    del user
    return [{"key": key, "label": label} for key, label in _TEMPLATE_KEYS.items()]


@router.post("/{broadcast_id}/recipients")
async def add_broadcast_recipients(
    broadcast_id: uuid.UUID,
    payload: BroadcastRecipientAddRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_owner(db, broadcast_id, user.id)
    recipient_ids = await _validate_recipients(db, user.id, payload.user_ids)
    added = 0
    for user_id in recipient_ids:
        if await db.get(BroadcastRecipient, (broadcast.id, user_id)) is None:
            db.add(BroadcastRecipient(list_id=broadcast.id, user_id=user_id))
            added += 1
    await db.commit()
    return {"list_id": broadcast.id, "added_count": added}


@router.delete("/{broadcast_id}/recipients/{user_id}")
async def remove_broadcast_recipient(
    broadcast_id: uuid.UUID,
    user_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_owner(db, broadcast_id, user.id)
    recipient = await db.get(BroadcastRecipient, (broadcast.id, user_id))
    if recipient is None:
        raise AppError(404, "BROADCAST_RECIPIENT_NOT_FOUND", "This user is not on the broadcast list.")
    await db.delete(recipient)
    await db.commit()
    return {"list_id": broadcast.id, "user_id": user_id, "removed": True}


@router.post("/{broadcast_id}/mute")
async def mute_broadcast_list(
    broadcast_id: uuid.UUID,
    payload: BroadcastMuteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    recipient = await db.get(BroadcastRecipient, (broadcast_id, user.id))
    if recipient is None:
        raise AppError(404, "BROADCAST_RECIPIENT_NOT_FOUND", "You are not subscribed to this broadcast list.")
    recipient.muted_at = None if not payload.muted else datetime.now(UTC)
    await db.commit()
    return {"list_id": broadcast_id, "muted": payload.muted}


@router.post("/{broadcast_id}/send")
async def create_broadcast_message(
    broadcast_id: uuid.UUID,
    payload: BroadcastSendRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_owner(db, broadcast_id, user.id)
    if payload.media_key and (
        not payload.media_key.startswith(f"chat/{user.id}/") or ".." in payload.media_key
    ):
        raise AppError(403, "INVALID_MEDIA_KEY", "You can only attach files uploaded to your own chat storage.")
    if payload.message_type != "text" and not _storage_is_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Broadcast media storage is not configured.")

    message = BroadcastMessage(
        list_id=broadcast.id,
        sender_id=user.id,
        content=payload.content,
        media_key=payload.media_key,
        media_filename=payload.media_filename,
        media_content_type=payload.media_content_type,
        media_size=payload.media_size,
        message_type=payload.message_type,
        scheduled_at=payload.scheduled_at,
        template_key=payload.template_key,
    )
    db.add(message)
    await db.commit()
    if message.scheduled_at and message.scheduled_at > datetime.now(UTC):
        return {
            "id": message.id,
            "status": "scheduled",
            "scheduled_at": message.scheduled_at,
        }
    dispatch, sent_count, skipped_count = await _send_broadcast_locked(db, message.id)
    await _dispatch_broadcast_notifications(db, dispatch)
    return {
        "id": message.id,
        "status": "sent",
        "sent_count": sent_count,
        "skipped_muted_count": skipped_count,
    }


@router.get("/{broadcast_id}/stats")
async def get_broadcast_stats(
    broadcast_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_owner(db, broadcast_id, user.id)
    recipients = (
        await db.execute(
            select(BroadcastRecipient, User)
            .join(User, User.id == BroadcastRecipient.user_id)
            .where(BroadcastRecipient.list_id == broadcast.id)
            .order_by(User.full_name)
        )
    ).all()
    recipient_stats = {
        recipient.user_id: {
            "user_id": recipient.user_id,
            "full_name": recipient_user.full_name,
            "muted": recipient.muted_at is not None,
            "sent": 0,
            "delivered": 0,
            "read": 0,
            "replied": 0,
        }
        for recipient, recipient_user in recipients
    }
    reply = aliased(Message)
    stats_rows = await db.execute(
        select(
            MessageReceipt.user_id,
            MessageReceipt.delivered_at,
            MessageReceipt.read_at,
            exists(
                select(1).where(
                    reply.conversation_id == Message.conversation_id,
                    reply.sender_id == MessageReceipt.user_id,
                    reply.created_at > Message.created_at,
                    reply.message_type != "broadcast",
                    reply.deleted_at.is_(None),
                )
            ).label("replied"),
        )
        .join(Message, Message.id == MessageReceipt.message_id)
        .join(BroadcastMessage, BroadcastMessage.id == Message.broadcast_message_id)
        .where(
            BroadcastMessage.list_id == broadcast.id,
            MessageReceipt.user_id.in_(list(recipient_stats)),
            BroadcastMessage.sent_at.is_not(None),
        )
    )
    totals = {"sent": 0, "delivered": 0, "read": 0, "replied": 0}
    for recipient_id, delivered_at, read_at, replied in stats_rows:
        stats = recipient_stats[recipient_id]
        stats["sent"] += 1
        stats["delivered"] += int(delivered_at is not None)
        stats["read"] += int(read_at is not None)
        stats["replied"] += int(replied)
        totals["sent"] += 1
        totals["delivered"] += int(delivered_at is not None)
        totals["read"] += int(read_at is not None)
        totals["replied"] += int(replied)
    return {"broadcast_id": broadcast.id, **totals, "recipients": list(recipient_stats.values())}


@router.get("/{broadcast_id}")
async def get_broadcast_detail(
    broadcast_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_broadcast(db, broadcast_id)
    is_owner = broadcast.owner_id == user.id
    if is_owner:
        recipients = (
            await db.execute(
                select(BroadcastRecipient, User)
                .join(User, User.id == BroadcastRecipient.user_id)
                .where(BroadcastRecipient.list_id == broadcast.id)
                .order_by(User.full_name)
            )
        ).all()
    else:
        recipient = await db.get(BroadcastRecipient, (broadcast.id, user.id))
        if recipient is None:
            raise AppError(403, "NOT_BROADCAST_RECIPIENT", "You are not a recipient of this broadcast list.")
        recipients = [(recipient, user)]

    message_statement = select(BroadcastMessage).where(BroadcastMessage.list_id == broadcast.id)
    if not is_owner:
        message_statement = (
            message_statement.join(Message, Message.broadcast_message_id == BroadcastMessage.id)
            .join(
                MessageReceipt,
                and_(
                    MessageReceipt.message_id == Message.id,
                    MessageReceipt.user_id == user.id,
                ),
            )
            .where(BroadcastMessage.sent_at.is_not(None))
        )
    messages = list(
        (
            await db.execute(
                message_statement.order_by(BroadcastMessage.created_at.desc()).limit(50)
            )
        ).scalars()
    )
    muted_at = next((recipient.muted_at for recipient, _ in recipients if recipient.user_id == user.id), None)
    return {
        "id": broadcast.id,
        "owner_id": broadcast.owner_id,
        "name": broadcast.name,
        "description": broadcast.description,
        "created_at": broadcast.created_at,
        "is_owner": is_owner,
        "muted_at": muted_at,
        "recipients": [
            {
                "user_id": recipient.user_id,
                "full_name": recipient_user.full_name,
                "muted_at": recipient.muted_at,
            }
            for recipient, recipient_user in recipients
        ],
        "messages": [
            {
                "id": message.id,
                "content": message.content,
                "message_type": message.message_type,
                "media_filename": message.media_filename,
                "template_key": message.template_key,
                "scheduled_at": message.scheduled_at,
                "sent_at": message.sent_at,
            }
            for message in messages
        ],
    }


@router.delete("/{broadcast_id}")
async def delete_broadcast_list(
    broadcast_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    broadcast = await _require_owner(db, broadcast_id, user.id)
    await db.delete(broadcast)
    await db.commit()
    return {"id": broadcast_id, "deleted": True}
