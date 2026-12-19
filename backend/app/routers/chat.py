import asyncio
import json
import logging
import re
import uuid
import uuid as uuid_module
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from urllib.parse import quote, urlparse

import httpx
from botocore.exceptions import BotoCoreError
from fastapi import APIRouter, Depends, File, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from pydantic import ValidationError
from slowapi.util import get_remote_address
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.limiter import limiter
from app.models import (
    Conversation,
    ConversationParticipant,
    GiftItem,
    Message,
    MessageDeletionBackup,
    MessageHidden,
    MessageReaction,
    MessageReceipt,
    Status,
    User,
    WeddingEvent,
    WorkspaceGuestAccess,
)
from app.push_notifications import send_push_to_user
from app.schemas import (
    ChatConversationCreateRequest,
    ChatConversationDTO,
    ChatMessageCreateRequest,
    ChatMessageDTO,
    ChatMessageEditRequest,
    ChatParticipantDTO,
    ChatPaymentRequest,
    ChatUserDTO,
    MessageReactionGroupDTO,
    MessageReactionRequest,
    ReplyPreviewDTO,
)
from app.security import ACCESS_COOKIE_NAME, decode_access_token
from app.storage import (
    LOCAL_MEDIA_DIR,
    delete_storage_object,
    generate_presigned_download,
    get_s3_client,
    r2_private_storage_configured,
    upload_private_object,
    uses_local_media,
)

router = APIRouter(prefix="/chat", tags=["chat"])
websocket_router = APIRouter(prefix="/chat", tags=["chat"])
logger = logging.getLogger(__name__)
AI_FALLBACK_RESPONSE = "I'm here to help with your EverGift registry. Add an OPENAI_API_KEY to enable tailored answers."


def _storage_is_configured() -> bool:
    return r2_private_storage_configured() or uses_local_media()


def _storage_client():
    """Keep shared R2 call-recording routes using the configured S3 client."""
    return get_s3_client()


def _reaction_rate_limit_key(request: Request) -> str:
    token = request.cookies.get(ACCESS_COOKIE_NAME)
    if not token:
        auth_header = request.headers.get("Authorization", "")
        token = auth_header.removeprefix("Bearer ").strip() if auth_header.startswith("Bearer ") else None
    user_id = decode_access_token(token) if token else None
    return f"user:{user_id}" if user_id else get_remote_address(request)


def _presigned_media_url(media_key: str) -> str:
    if uses_local_media():
        return f"{settings.LOCAL_CHAT_MEDIA_BASE_URL.rstrip('/')}/{quote(media_key, safe='/')}"
    if not r2_private_storage_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Chat file storage is not configured.")
    try:
        return generate_presigned_download(media_key)
    except Exception as error:
        raise AppError(503, "STORAGE_UNAVAILABLE", "Could not create a secure download link.") from error


def _safe_filename(filename: str) -> str:
    base_name = filename.replace("\\", "/").rsplit("/", 1)[-1]
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", base_name).strip("._")
    return (safe_name or "upload")[:180]


async def _build_ai_context(db: AsyncSession, user_id: uuid.UUID) -> str:
    weddings = (
        (await db.execute(select(WeddingEvent).where(WeddingEvent.owner_id == user_id).order_by(WeddingEvent.created_at.desc()).limit(25)))
        .scalars()
        .all()
    )
    gift_counts = await db.execute(
        select(
            GiftItem.wedding_id,
            func.count(GiftItem.id),
            func.count(GiftItem.id).filter(GiftItem.is_claimed.is_(True)),
        )
        .join(WeddingEvent, WeddingEvent.id == GiftItem.wedding_id)
        .where(WeddingEvent.owner_id == user_id)
        .group_by(GiftItem.wedding_id)
    )
    counts_by_wedding = {wedding_id: (total_count, claimed_count) for wedding_id, total_count, claimed_count in gift_counts}
    if not weddings:
        snapshot = "No wedding registries are set up yet."
    else:
        snapshot_lines = []
        for wedding in weddings:
            total, claimed = counts_by_wedding.get(wedding.id, (0, 0))
            wedding_date = wedding.wedding_date.isoformat() if wedding.wedding_date else "not set"
            snapshot_lines.append(f"- {wedding.couple_names}: date {wedding_date}; {total} gifts, {claimed} claimed.")
        snapshot = "\n".join(snapshot_lines)
    return (
        "You are the EverGift registry concierge. Answer clearly and warmly. Use the private registry "
        "snapshot below for account-specific facts; do not invent facts that are absent. "
        "You may also offer general wedding-planning suggestions.\n\n"
        f"Registry snapshot for this account:\n{snapshot}"
    )


async def _openai_content_stream(messages: list[dict[str, str]]):
    if not settings.OPENAI_API_KEY:
        yield AI_FALLBACK_RESPONSE
        return

    request_body = {"model": settings.OPENAI_MODEL, "messages": messages, "stream": True}
    headers = {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}
    timeout = httpx.Timeout(70.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(2):
            retry_after_backoff = False
            async with client.stream(
                "POST",
                "https://api.openai.com/v1/chat/completions",
                headers=headers,
                json=request_body,
            ) as response:
                if response.status_code == 429 and attempt == 0:
                    await response.aread()
                    retry_after_backoff = True
                elif response.status_code == 429:
                    raise RuntimeError("The assistant is busy. Please try again shortly.")
                elif response.status_code >= 400:
                    raise RuntimeError("The assistant could not complete the response.")
                else:
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            return
                        try:
                            chunk = json.loads(data)
                        except json.JSONDecodeError as error:
                            raise RuntimeError("The assistant response stream was invalid.") from error
                        content = chunk.get("choices", [{}])[0].get("delta", {}).get("content")
                        if isinstance(content, str) and content:
                            yield content
                    return
            if retry_after_backoff:
                await asyncio.sleep(1)


async def _broadcast_ai_event(participant_ids: list[uuid.UUID], event: dict[str, object]) -> None:
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, event)


async def _create_stripe_checkout_session(
    message: Message,
    description: str,
    amount_cents: int,
    currency: str,
) -> tuple[str, str]:
    if not settings.STRIPE_SECRET_KEY:
        raise RuntimeError("Stripe is not configured.")
    if not re.fullmatch(r"[a-z]{3}", currency):
        raise RuntimeError("Stripe currency must be a three-letter code.")

    frontend_origin = settings.FRONTEND_ORIGIN.rstrip("/")
    checkout_form = {
        "mode": "payment",
        "success_url": f"{frontend_origin}/chat?payment=success&session_id={{CHECKOUT_SESSION_ID}}",
        "cancel_url": f"{frontend_origin}/chat?payment=cancelled",
        "client_reference_id": str(message.id),
        "line_items[0][price_data][currency]": currency,
        "line_items[0][price_data][unit_amount]": str(amount_cents),
        "line_items[0][price_data][product_data][name]": description,
        "line_items[0][quantity]": "1",
        "metadata[message_id]": str(message.id),
        "metadata[conversation_id]": str(message.conversation_id),
    }
    async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
        response = await client.post(
            "https://api.stripe.com/v1/checkout/sessions",
            data=checkout_form,
            headers={
                "Authorization": f"Bearer {settings.STRIPE_SECRET_KEY}",
                "Idempotency-Key": f"chat-payment-{message.id}",
            },
        )
    response.raise_for_status()
    session = response.json()
    session_id = session.get("id")
    checkout_url = session.get("url")
    if (
        not isinstance(session_id, str)
        or len(session_id) > 255
        or not isinstance(checkout_url, str)
        or len(checkout_url) > 1024
        or urlparse(checkout_url).scheme != "https"
    ):
        raise RuntimeError("Stripe returned an invalid checkout session.")
    return session_id, checkout_url


async def _generate_ai_reply(conversation_id: uuid.UUID, requester_id: uuid.UUID) -> None:
    participant_ids: list[uuid.UUID] = []
    try:
        async with AsyncSessionLocal() as db:
            participant_ids = (
                (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id)))
                .scalars()
                .all()
            )
            ai_result = await db.execute(
                select(User)
                .join(ConversationParticipant, ConversationParticipant.user_id == User.id)
                .where(
                    ConversationParticipant.conversation_id == conversation_id,
                    User.is_ai.is_(True),
                )
            )
            ai_user = ai_result.scalar_one_or_none()
            if ai_user is None or requester_id not in participant_ids:
                raise RuntimeError("The assistant conversation is no longer available.")
            if settings.E2EE_ENABLED:
                raise RuntimeError("The assistant is disabled while end-to-end encryption is enabled.")

            await _broadcast_ai_event(
                participant_ids,
                {"type": "ai_start", "conversation_id": str(conversation_id)},
            )
            system_prompt = await _build_ai_context(db, requester_id)
            history = (
                (
                    await db.execute(
                        select(Message)
                        .where(
                            Message.conversation_id == conversation_id,
                            Message.deleted_at.is_(None),
                            Message.message_type == "text",
                        )
                        .order_by(Message.created_at.desc(), Message.id.desc())
                        .limit(30)
                    )
                )
                .scalars()
                .all()
            )
            openai_messages = [{"role": "system", "content": system_prompt}]
            for message in reversed(history):
                role = "assistant" if message.sender_id == ai_user.id else "user"
                openai_messages.append({"role": role, "content": message.content or ""})

            chunks: list[str] = []
            async for content in _openai_content_stream(openai_messages):
                chunks.append(content)
                await _broadcast_ai_event(
                    participant_ids,
                    {
                        "type": "ai_chunk",
                        "conversation_id": str(conversation_id),
                        "content": content,
                    },
                )
            answer = "".join(chunks).strip()
            if not answer:
                raise RuntimeError("The assistant returned an empty response.")

            ai_message = Message(
                conversation_id=conversation_id,
                sender_id=ai_user.id,
                content=answer,
                message_type="text",
            )
            db.add(ai_message)
            await db.flush()
            db.add_all(
                MessageReceipt(message_id=ai_message.id, user_id=participant_id) for participant_id in participant_ids if participant_id != ai_user.id
            )
            await db.commit()
            await db.refresh(ai_message)
            dto = _message_dto(ai_message, ai_user)
        await _broadcast_ai_event(
            participant_ids,
            {
                "type": "ai_done",
                "conversation_id": str(conversation_id),
                "message": dto.model_dump(mode="json"),
            },
        )
    except Exception as error:
        logger.exception("AI reply generation failed for conversation %s.", conversation_id)
        message = str(error) if isinstance(error, RuntimeError) else "EverGift Assistant could not respond. Please try again."
        await _broadcast_ai_event(
            participant_ids,
            {
                "type": "ai_error",
                "conversation_id": str(conversation_id),
                "error": message,
            },
        )


async def _on_last_disconnect(user_id: uuid.UUID) -> None:
    last_seen_at = datetime.now(UTC)
    async with AsyncSessionLocal() as db:
        user = await db.get(User, user_id)
        await db.execute(update(User).where(User.id == user_id).values(last_seen_at=last_seen_at))
        guest_access = await db.get(WorkspaceGuestAccess, user_id) if user and user.is_workspace_guest else None
        guest_peers = (
            list(
                (
                    await db.execute(
                        select(ConversationParticipant.user_id).where(
                            ConversationParticipant.conversation_id == guest_access.conversation_id,
                            ConversationParticipant.user_id != user_id,
                        )
                    )
                ).scalars()
            )
            if guest_access
            else []
        )
        await db.commit()
    if not connection_manager.is_online(user_id):
        event = {
            "type": "presence",
            "user_id": str(user_id),
            "online": False,
            "last_seen_at": last_seen_at.isoformat(),
        }
        if guest_access:
            for peer_id in guest_peers:
                await connection_manager.send_to_user(peer_id, event)
        else:
            await connection_manager.broadcast(event)


connection_manager.last_disconnect_handler = _on_last_disconnect


@dataclass
class ActiveCall:
    call_id: str
    conversation_id: uuid.UUID
    caller_id: uuid.UUID
    callee_id: uuid.UUID
    caller_name: str
    media: str
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    accepted_at: datetime | None = None


active_calls: dict[str, ActiveCall] = {}
call_state_lock = asyncio.Lock()
CALL_SIGNAL_TYPES = {"call_offer", "call_answer", "call_ice", "call_hangup", "call_reject"}
MAX_CALL_SIGNAL_SIZE = 128_000


def _message_dto(
    message: Message,
    sender: User,
    media_url: str | None = None,
    reply_to: ReplyPreviewDTO | None = None,
    reactions: list[MessageReactionGroupDTO] | None = None,
) -> ChatMessageDTO:
    if message.media_key and media_url is None and _storage_is_configured():
        try:
            media_url = _presigned_media_url(message.media_key)
        except Exception:
            media_url = None
    return ChatMessageDTO(
        id=message.id,
        conversation_id=message.conversation_id,
        sender_id=message.sender_id,
        sender_name=sender.full_name,
        sender_avatar_url=sender.avatar_url,
        sender_is_ai=sender.is_ai,
        content=message.content,
        message_type=message.message_type,
        media_key=message.media_key,
        media_filename=message.media_filename,
        media_content_type=message.media_content_type,
        media_size=message.media_size,
        duration_seconds=message.duration_seconds,
        transcript_text=message.transcript_text,
        reply_to_message_id=message.reply_to_message_id,
        reply_to=reply_to,
        reactions=reactions or [],
        broadcast_message_id=message.broadcast_message_id,
        media_url=media_url,
        payment_amount_cents=message.payment_amount_cents,
        payment_currency=message.payment_currency,
        payment_status=message.payment_status,
        payment_checkout_url=message.payment_checkout_url,
        created_at=message.created_at,
        edited_at=message.edited_at,
        deleted_at=message.deleted_at,
    )


async def _message_dtos(
    db: AsyncSession,
    rows: list[tuple[Message, User]],
    viewer_id: uuid.UUID,
) -> list[ChatMessageDTO]:
    if not rows:
        return []

    messages = [message for message, _ in rows]
    reply_ids = {message.reply_to_message_id for message in messages if message.reply_to_message_id}
    reply_rows = (
        (
            await db.execute(
                select(Message, User)
                .join(User, User.id == Message.sender_id)
                .where(Message.id.in_(reply_ids))
                .where(
                    ~select(MessageHidden.message_id)
                    .where(
                        MessageHidden.message_id == Message.id,
                        MessageHidden.user_id == viewer_id,
                    )
                    .exists()
                )
            )
        ).all()
        if reply_ids
        else []
    )
    reply_by_id: dict[uuid.UUID, tuple[Message, User]] = {parent.id: (parent, sender) for parent, sender in reply_rows}

    visible_message_ids = [message.id for message in messages if message.deleted_at is None]
    reaction_rows = (
        (
            await db.execute(
                select(
                    MessageReaction.message_id,
                    MessageReaction.emoji,
                    func.count(MessageReaction.user_id).label("count"),
                    func.bool_or(MessageReaction.user_id == viewer_id).label("user_reacted"),
                )
                .where(MessageReaction.message_id.in_(visible_message_ids))
                .group_by(MessageReaction.message_id, MessageReaction.emoji)
            )
        ).all()
        if visible_message_ids
        else []
    )
    reactions_by_message: dict[uuid.UUID, list[MessageReactionGroupDTO]] = defaultdict(list)
    for message_id, emoji, count, user_reacted in reaction_rows:
        reactions_by_message[message_id].append(MessageReactionGroupDTO(emoji=emoji, count=count, user_reacted=user_reacted))

    dtos: list[ChatMessageDTO] = []
    for message, sender in rows:
        reply_to = None
        parent_data = reply_by_id.get(message.reply_to_message_id) if message.deleted_at is None else None
        if parent_data:
            parent, parent_sender = parent_data
            is_deleted = parent.deleted_at is not None
            if is_deleted:
                snippet = "Message deleted"
            elif parent.message_type == "image":
                snippet = "Image"
            elif parent.message_type == "voice":
                snippet = "Voice message"
            elif parent.message_type == "file":
                snippet = parent.media_filename or "File"
            elif parent.message_type == "payment_request":
                snippet = "Payment request"
            else:
                snippet = parent.content or "Message"
            thumbnail_url = None
            if not is_deleted and parent.media_key and (parent.media_content_type or "").startswith("image/") and _storage_is_configured():
                thumbnail_url = _presigned_media_url(parent.media_key)
            reply_to = ReplyPreviewDTO(
                id=parent.id,
                sender_name=parent_sender.full_name,
                snippet=snippet[:180],
                media_content_type=None if is_deleted else parent.media_content_type,
                media_thumbnail_url=thumbnail_url,
                is_deleted=is_deleted,
            )
        dtos.append(
            _message_dto(
                message,
                sender,
                reply_to=reply_to,
                reactions=reactions_by_message.get(message.id, []),
            )
        )
    return dtos


async def _resolve_reply_target(
    db: AsyncSession,
    conversation_id: uuid.UUID,
    reply_to_message_id: uuid.UUID | None,
) -> uuid.UUID | None:
    if reply_to_message_id is None:
        return None
    parent = await db.get(Message, reply_to_message_id)
    if parent is None or parent.conversation_id != conversation_id or parent.deleted_at is not None:
        raise AppError(404, "REPLY_TARGET_NOT_FOUND", "This message cannot be replied to.")
    target_id = parent.reply_to_message_id or parent.id
    if target_id != parent.id:
        root = await db.get(Message, target_id)
        if root is None or root.conversation_id != conversation_id or root.deleted_at is not None:
            raise AppError(404, "REPLY_TARGET_NOT_FOUND", "This message cannot be replied to.")
    return target_id


async def _get_message_for_user(
    db: AsyncSession,
    message_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    include_deleted: bool = False,
    lock: bool = False,
) -> Message:
    statement = (
        select(Message)
        .join(
            ConversationParticipant,
            ConversationParticipant.conversation_id == Message.conversation_id,
        )
        .where(
            Message.id == message_id,
            ConversationParticipant.user_id == user_id,
        )
    )
    if not include_deleted:
        statement = statement.where(Message.deleted_at.is_(None))
    if lock:
        statement = statement.with_for_update(of=Message)
    message = (await db.execute(statement)).scalar_one_or_none()
    if message is None:
        raise AppError(404, "MESSAGE_NOT_FOUND", "This message is unavailable.")
    return message


async def _reaction_groups(
    db: AsyncSession,
    message_id: uuid.UUID,
    viewer_id: uuid.UUID,
) -> list[MessageReactionGroupDTO]:
    rows = (
        await db.execute(
            select(
                MessageReaction.emoji,
                func.count(MessageReaction.user_id).label("count"),
                func.bool_or(MessageReaction.user_id == viewer_id).label("user_reacted"),
            )
            .where(MessageReaction.message_id == message_id)
            .group_by(MessageReaction.emoji)
            .order_by(MessageReaction.emoji)
        )
    ).all()
    return [MessageReactionGroupDTO(emoji=emoji, count=count, user_reacted=user_reacted) for emoji, count, user_reacted in rows]


async def _toggle_message_reaction(
    db: AsyncSession,
    message_id: uuid.UUID,
    user_id: uuid.UUID,
    emoji: str,
) -> str:
    inserted = await db.execute(
        pg_insert(MessageReaction)
        .values(message_id=message_id, user_id=user_id, emoji=emoji)
        .on_conflict_do_nothing()
        .returning(MessageReaction.message_id)
    )
    if inserted.scalar_one_or_none() is not None:
        return "added"
    deleted = await db.execute(
        delete(MessageReaction)
        .where(
            MessageReaction.message_id == message_id,
            MessageReaction.user_id == user_id,
            MessageReaction.emoji == emoji,
        )
        .returning(MessageReaction.message_id)
    )
    return "removed" if deleted.scalar_one_or_none() is not None else "added"


async def _broadcast_message_reactions(
    db: AsyncSession,
    message: Message,
    user_id: uuid.UUID,
    emoji: str,
    action: str,
) -> None:
    participant_ids = (
        (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == message.conversation_id)))
        .scalars()
        .all()
    )
    reaction_rows = (await db.execute(select(MessageReaction.emoji, MessageReaction.user_id).where(MessageReaction.message_id == message.id))).all()
    users_by_emoji: dict[str, set[uuid.UUID]] = defaultdict(set)
    for reaction_emoji, reaction_user_id in reaction_rows:
        users_by_emoji[reaction_emoji].add(reaction_user_id)

    for participant_id in participant_ids:
        payload = {
            "type": f"reaction_{action}",
            "conversation_id": str(message.conversation_id),
            "message_id": str(message.id),
            "emoji": emoji,
            "user_id": str(user_id),
            "reactions": [
                MessageReactionGroupDTO(
                    emoji=reaction_emoji,
                    count=len(reaction_users),
                    user_reacted=participant_id in reaction_users,
                ).model_dump(mode="json")
                for reaction_emoji, reaction_users in sorted(users_by_emoji.items())
            ],
        }
        await connection_manager.send_to_user(participant_id, payload)


async def _broadcast_message_event(
    db: AsyncSession,
    conversation_id: uuid.UUID,
    payload: dict,
) -> None:
    participant_ids = (
        (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))).scalars().all()
    )
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, payload)


async def purge_expired_message_backups_once() -> None:
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as db:
        backups = (
            (
                await db.execute(
                    select(MessageDeletionBackup)
                    .where(MessageDeletionBackup.expires_at <= now)
                    .order_by(MessageDeletionBackup.expires_at)
                    .limit(100)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        for backup in backups:
            media_key = backup.payload.get("media_key")
            if media_key:
                if not _storage_is_configured():
                    logger.warning("Cannot purge an expired deleted message attachment without storage configuration.")
                    backup.payload = {"media_key": media_key}
                    continue
                try:
                    await asyncio.to_thread(delete_storage_object, media_key)
                except Exception:
                    logger.exception("Could not purge an expired deleted message attachment.")
                    backup.payload = {"media_key": media_key}
                    continue
            await db.delete(backup)
        await db.commit()


async def message_deletion_retention_loop() -> None:
    while True:
        try:
            await purge_expired_message_backups_once()
        except Exception:
            logger.exception("Message deletion retention pass failed.")
        await asyncio.sleep(60)


async def _persist_call_history(
    db: AsyncSession,
    call: ActiveCall,
    message_type: str,
    duration_seconds: int = 0,
) -> None:
    sender = await db.get(User, call.caller_id)
    if sender is None:
        logger.warning("Cannot persist call history because caller %s no longer exists.", call.caller_id)
        return

    message_id = uuid.UUID(call.call_id)
    message = await db.get(Message, message_id)
    status = {
        "call": "completed",
        "missed_call": "missed",
        "rejected_call": "rejected",
    }.get(message_type, "completed")
    content = json.dumps(
        {
            "duration_seconds": max(0, duration_seconds),
            "media": call.media,
            "direction": "outgoing",
            "status": status,
        }
    )
    if message is None:
        message = Message(
            id=message_id,
            conversation_id=call.conversation_id,
            sender_id=call.caller_id,
            content=content,
            message_type=message_type,
        )
        db.add(message)
    else:
        message.content = content
        message.message_type = message_type
    await db.commit()
    await db.refresh(message)

    dto = _message_dto(message, sender)
    event = {
        "type": "message",
        "conversation_id": str(call.conversation_id),
        "message": dto.model_dump(mode="json"),
    }
    participant_ids = (
        await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == call.conversation_id))
    ).scalars()
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, event)


async def _handle_call_signal(websocket: WebSocket, user_id: uuid.UUID, event: dict) -> None:
    if len(json.dumps(event)) > MAX_CALL_SIGNAL_SIZE:
        return
    event_type = event.get("type")
    if event_type == "call_offer":
        try:
            conversation_id = uuid.UUID(str(event.get("conversation_id")))
            call_id = str(uuid.UUID(str(event.get("call_id"))))
            callee_id = uuid.UUID(str(event.get("to_user_id")))
        except ValueError:
            return
        media = event.get("media")
        offer = event.get("offer")
        if media not in ("audio", "video") or not isinstance(offer, dict) or callee_id == user_id:
            return

        async with AsyncSessionLocal() as db:
            conversation = await db.get(Conversation, conversation_id)
            if conversation is None or conversation.is_group:
                return
            participant_ids = set(
                (
                    await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))
                ).scalars()
            )
            caller = await db.get(User, user_id)
            if participant_ids != {user_id, callee_id} or caller is None:
                return

            call = ActiveCall(
                call_id=call_id,
                conversation_id=conversation_id,
                caller_id=user_id,
                callee_id=callee_id,
                caller_name=caller.full_name,
                media=media,
            )
            async with call_state_lock:
                now = datetime.now(UTC)
                expired_calls = [key for key, active_call in active_calls.items() if (now - active_call.created_at).total_seconds() > 300]
                for key in expired_calls:
                    active_calls.pop(key, None)
                if call_id in active_calls:
                    return
                active_calls[call_id] = call

            call_message = Message(
                id=uuid.UUID(call_id),
                conversation_id=conversation_id,
                sender_id=user_id,
                content=json.dumps(
                    {
                        "duration_seconds": 0,
                        "media": media,
                        "direction": "outgoing",
                        "status": "ringing",
                    }
                ),
                message_type="call",
            )
            db.add(call_message)
            db.add(MessageReceipt(message_id=call_message.id, user_id=callee_id))
            try:
                await db.commit()
            except Exception:
                await db.rollback()
                async with call_state_lock:
                    active_calls.pop(call_id, None)
                raise

            offer_event = {
                "type": "call_offer",
                "call_id": call_id,
                "conversation_id": str(conversation_id),
                "from_user_id": str(user_id),
                "from_user_name": caller.full_name,
                "media": media,
                "offer": offer,
            }
            if not connection_manager.is_online(callee_id) or not await connection_manager.send_to_user(callee_id, offer_event):
                async with call_state_lock:
                    active_calls.pop(call_id, None)
                await _persist_call_history(db, call, "missed_call")
                await connection_manager.send_to_user(
                    user_id,
                    {
                        "type": "call_unavailable",
                        "call_id": call_id,
                        "conversation_id": str(conversation_id),
                    },
                )
        return

    call_id = event.get("call_id")
    if not isinstance(call_id, str):
        return
    async with call_state_lock:
        call = active_calls.get(call_id)
        if call is None or user_id not in (call.caller_id, call.callee_id):
            return

        if event_type == "call_answer":
            answer = event.get("answer")
            if user_id != call.callee_id or not isinstance(answer, dict):
                return
            if call.accepted_at is not None:
                await websocket.send_json({"type": "call_answered_elsewhere", "call_id": call_id})
                return
            call.accepted_at = datetime.now(UTC)
            peer_id = call.caller_id
            forwarded = {
                "type": "call_answer",
                "call_id": call.call_id,
                "conversation_id": str(call.conversation_id),
                "answer": answer,
            }
            await connection_manager.send_to_user(
                call.callee_id,
                {"type": "call_answered_elsewhere", "call_id": call.call_id},
                exclude_socket=websocket,
            )
        elif event_type == "call_ice":
            candidate = event.get("candidate")
            if not isinstance(candidate, dict) and candidate is not None:
                return
            peer_id = call.callee_id if user_id == call.caller_id else call.caller_id
            forwarded = {
                "type": "call_ice",
                "call_id": call.call_id,
                "conversation_id": str(call.conversation_id),
                "candidate": candidate,
            }
        elif event_type == "call_reject":
            if user_id != call.callee_id or call.accepted_at is not None:
                return
            active_calls.pop(call.call_id, None)
            peer_id = call.caller_id
            duration = 0
            message_type = "rejected_call"
            forwarded = {
                "type": "call_reject",
                "call_id": call.call_id,
                "conversation_id": str(call.conversation_id),
            }
        elif event_type == "call_hangup":
            active_calls.pop(call.call_id, None)
            peer_id = call.callee_id if user_id == call.caller_id else call.caller_id
            reason = event.get("reason")
            if call.accepted_at is not None:
                duration = int((datetime.now(UTC) - call.accepted_at).total_seconds())
                message_type = "call"
            elif user_id == call.caller_id and reason == "timeout":
                duration = 0
                message_type = "missed_call"
            else:
                duration = 0
                message_type = None
            forwarded = {
                "type": "call_hangup",
                "call_id": call.call_id,
                "conversation_id": str(call.conversation_id),
                "reason": reason if reason in ("timeout", "cancelled") else None,
            }
        else:
            return

    if event_type in ("call_hangup", "call_reject") and message_type:
        async with AsyncSessionLocal() as db:
            await _persist_call_history(db, call, message_type, duration)
    elif event_type == "call_hangup" and message_type is None:
        async with AsyncSessionLocal() as db:
            message = await db.get(Message, uuid.UUID(call.call_id))
            if message is not None:
                await db.delete(message)
                await db.commit()
    elif event_type == "call_answer":
        async with AsyncSessionLocal() as db:
            message = await db.get(Message, uuid.UUID(call.call_id))
            if message is not None:
                message.content = json.dumps(
                    {
                        "duration_seconds": 0,
                        "media": call.media,
                        "direction": "outgoing",
                        "status": "active",
                    }
                )
                await db.commit()
    if event_type == "call_reject":
        await connection_manager.send_to_user(
            call.callee_id,
            {"type": "call_answered_elsewhere", "call_id": call.call_id},
            exclude_socket=websocket,
        )
    await connection_manager.send_to_user(peer_id, forwarded)


async def _require_membership(db: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID) -> ConversationParticipant:
    result = await db.execute(
        select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
    )
    participant = result.scalar_one_or_none()
    if not participant:
        raise AppError(403, "NOT_A_PARTICIPANT", "You are not a participant in this conversation.")
    return participant


def _not_hidden_for_user(user_id: uuid.UUID):
    return (
        ~select(MessageHidden.message_id)
        .where(
            MessageHidden.message_id == Message.id,
            MessageHidden.user_id == user_id,
        )
        .exists()
    )


async def _list_conversations(db: AsyncSession, user_id: uuid.UUID) -> list[ChatConversationDTO]:
    result = await db.execute(
        select(Conversation)
        .join(ConversationParticipant, ConversationParticipant.conversation_id == Conversation.id)
        .where(ConversationParticipant.user_id == user_id)
    )
    conversations = result.scalars().all()
    if not conversations:
        return []

    conversation_ids = [conversation.id for conversation in conversations]
    participant_rows = await db.execute(
        select(ConversationParticipant, User)
        .join(User, User.id == ConversationParticipant.user_id)
        .where(ConversationParticipant.conversation_id.in_(conversation_ids))
    )
    participants_by_conversation: dict[uuid.UUID, list[ChatParticipantDTO]] = defaultdict(list)
    for participant, user in participant_rows:
        participants_by_conversation[participant.conversation_id].append(
            ChatParticipantDTO(
                id=user.id,
                full_name=user.full_name,
                avatar_url=user.avatar_url,
                last_seen_at=user.last_seen_at,
                is_ai=user.is_ai,
                joined_at=participant.joined_at,
                last_read_at=participant.last_read_at,
                role=participant.role,
            )
        )

    latest_messages = (
        select(
            Message.id.label("id"),
            func.row_number()
            .over(
                partition_by=Message.conversation_id,
                order_by=(Message.created_at.desc(), Message.id.desc()),
            )
            .label("position"),
        )
        .where(Message.conversation_id.in_(conversation_ids), _not_hidden_for_user(user_id))
        .subquery()
    )
    message_rows = await db.execute(
        select(Message, User)
        .join(User, User.id == Message.sender_id)
        .join(latest_messages, latest_messages.c.id == Message.id)
        .where(latest_messages.c.position == 1)
    )
    last_message_rows = message_rows.all()
    last_message_dtos = await _message_dtos(db, last_message_rows, user_id)
    last_message_by_conversation = {message.conversation_id: dto for (message, _), dto in zip(last_message_rows, last_message_dtos, strict=True)}

    unread_rows = await db.execute(
        select(ConversationParticipant.conversation_id, func.count(Message.id))
        .join(
            Message,
            and_(
                Message.conversation_id == ConversationParticipant.conversation_id,
                Message.created_at > ConversationParticipant.last_read_at,
                Message.sender_id != user_id,
            ),
        )
        .where(ConversationParticipant.user_id == user_id)
        .where(Message.deleted_at.is_(None), _not_hidden_for_user(user_id))
        .group_by(ConversationParticipant.conversation_id)
    )
    unread_by_conversation = {conversation_id: count for conversation_id, count in unread_rows}

    summaries = [
        ChatConversationDTO(
            id=conversation.id,
            is_group=conversation.is_group,
            name=conversation.name,
            created_at=conversation.created_at,
            participants=participants_by_conversation.get(conversation.id, []),
            last_message=last_message_by_conversation.get(conversation.id),
            unread_count=unread_by_conversation.get(conversation.id, 0),
        )
        for conversation in conversations
    ]
    summaries.sort(key=lambda item: item.last_message.created_at if item.last_message else item.created_at, reverse=True)
    return summaries


@router.get("/users", response_model=list[ChatUserDTO])
async def search_chat_users(
    query: str = Query(default="", max_length=80),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cleaned_query = query.strip()
    if len(cleaned_query) < 2:
        return []

    pattern = f"%{cleaned_query}%"
    result = await db.execute(
        select(User)
        .where(
            User.id != user.id,
            User.is_ai.is_(False),
            User.is_workspace_guest.is_(False),
            or_(User.full_name.ilike(pattern), User.email.ilike(pattern)),
        )
        .order_by(User.full_name)
        .limit(20)
    )
    return [
        ChatUserDTO(
            id=item.id,
            full_name=item.full_name,
            avatar_url=item.avatar_url,
            last_seen_at=item.last_seen_at,
            is_ai=item.is_ai,
        )
        for item in result.scalars()
    ]


@router.get("/conversations", response_model=list[ChatConversationDTO])
async def list_conversations(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _list_conversations(db, user.id)


@router.post("/media/presign")
async def presign_chat_media(
    filename: str = Query(min_length=1, max_length=512),
    content_type: str = Query(min_length=1, max_length=128),
    user: User = Depends(get_current_user),
):
    # This legacy presign endpoint is only valid for R2 uploads. Local
    # development uploads use /media/upload and must not make presigning
    # appear configured when R2 credentials are absent.
    if not r2_private_storage_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Chat file storage is not configured.")
    if not re.fullmatch(r"[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+", content_type):
        raise AppError(422, "INVALID_CONTENT_TYPE", "A valid media content type is required.")
    media_key = f"chat/{user.id}/{uuid.uuid4()}_{_safe_filename(filename)}"
    try:
        upload_url = _storage_client().generate_presigned_url(
            "put_object",
            Params={"Bucket": settings.R2_BUCKET_NAME, "Key": media_key, "ContentType": content_type},
            ExpiresIn=600,
        )
    except BotoCoreError as error:
        raise AppError(503, "STORAGE_UNAVAILABLE", "Could not prepare the file upload.") from error
    return {"upload_url": upload_url, "key": media_key, "expires_in": 600}


MAX_CHAT_MEDIA_SIZE = 25 * 1024 * 1024


@router.post("/media/upload")
async def upload_chat_media(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    content_type = (file.content_type or "application/octet-stream").lower()
    if not re.fullmatch(r"[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+", content_type):
        raise AppError(422, "INVALID_CONTENT_TYPE", "The selected file has an unsupported content type.")
    body = await file.read(MAX_CHAT_MEDIA_SIZE + 1)
    if len(body) > MAX_CHAT_MEDIA_SIZE:
        raise AppError(413, "MEDIA_TOO_LARGE", "Chat attachments must be 25 MB or smaller.")
    if not body:
        raise AppError(422, "EMPTY_MEDIA", "Choose a file to upload.")
    if not _storage_is_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Chat media storage is not configured.")

    filename = _safe_filename(file.filename or "upload")
    media_key = f"chat/{user.id}/{uuid_module.uuid4()}_{filename}"
    try:
        await asyncio.to_thread(upload_private_object, media_key, content_type, body)
    except Exception as error:
        logger.exception("Chat attachment upload failed for user %s.", user.id)
        raise AppError(503, "STORAGE_UNAVAILABLE", "Could not upload this attachment. Check the server storage configuration.") from error
    return {
        "media_key": media_key,
        "media_filename": filename,
        "media_content_type": content_type,
        "media_size": len(body),
    }


@router.get("/media/{media_key:path}")
async def download_local_chat_media(
    media_key: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not uses_local_media() or ".." in media_key.split("/"):
        raise AppError(404, "MEDIA_NOT_FOUND", "This attachment is unavailable.")

    result = await db.execute(
        select(Message.media_content_type)
        .join(ConversationParticipant, ConversationParticipant.conversation_id == Message.conversation_id)
        .where(
            Message.media_key == media_key,
            Message.deleted_at.is_(None),
            ConversationParticipant.user_id == user.id,
        )
    )
    content_type = result.scalar_one_or_none()
    if content_type is None:
        status_result = await db.execute(
            select(Status.media_content_type).where(
                Status.media_key == media_key,
                Status.expires_at > datetime.now(UTC),
            )
        )
        content_type = status_result.scalar_one_or_none()
    if content_type is None:
        raise AppError(404, "MEDIA_NOT_FOUND", "This attachment is unavailable.")

    path = (LOCAL_MEDIA_DIR / media_key).resolve()
    if LOCAL_MEDIA_DIR.resolve() not in path.parents or not path.is_file():
        raise AppError(404, "MEDIA_NOT_FOUND", "This attachment is unavailable.")
    return FileResponse(path, media_type=content_type)


@router.post("/ai/start")
async def start_ai_conversation(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if settings.E2EE_ENABLED:
        raise AppError(503, "AI_DISABLED_E2EE", "EverGift Assistant is unavailable while end-to-end encryption is enabled.")
    ai_result = await db.execute(select(User).where(User.is_ai.is_(True)))
    ai_user = ai_result.scalar_one_or_none()
    if ai_user is None:
        raise AppError(503, "AI_UNAVAILABLE", "EverGift Assistant is not available.")

    peer_conversation_ids = select(ConversationParticipant.conversation_id).where(ConversationParticipant.user_id == ai_user.id)
    own_conversation_ids = select(ConversationParticipant.conversation_id).where(ConversationParticipant.user_id == user.id)
    existing = await db.execute(
        select(Conversation.id)
        .where(
            Conversation.is_group.is_(False),
            Conversation.id.in_(peer_conversation_ids),
            Conversation.id.in_(own_conversation_ids),
        )
        .limit(1)
    )
    existing_id = existing.scalar_one_or_none()
    if existing_id:
        return {"id": existing_id, "reused": True}

    now = datetime.now(UTC)
    conversation = Conversation(is_group=False)
    db.add(conversation)
    await db.flush()
    db.add_all(
        [
            ConversationParticipant(
                conversation_id=conversation.id,
                user_id=participant_id,
                joined_at=now,
                last_read_at=now,
            )
            for participant_id in (user.id, ai_user.id)
        ]
    )
    await db.commit()
    return {"id": conversation.id, "reused": False}


async def _ensure_direct_conversation(
    db: AsyncSession,
    first_user_id: uuid.UUID,
    second_user_id: uuid.UUID,
) -> tuple[uuid.UUID, bool]:
    participant_ids = sorted({first_user_id, second_user_id})
    await db.execute(select(User.id).where(User.id.in_(participant_ids)).order_by(User.id).with_for_update())
    existing = await db.execute(
        select(Conversation.id)
        .where(
            Conversation.is_group.is_(False),
            Conversation.id.in_(select(ConversationParticipant.conversation_id).where(ConversationParticipant.user_id == first_user_id)),
            Conversation.id.in_(select(ConversationParticipant.conversation_id).where(ConversationParticipant.user_id == second_user_id)),
        )
        .order_by(Conversation.created_at)
        .limit(1)
    )
    existing_id = existing.scalar_one_or_none()
    if existing_id:
        return existing_id, True

    conversation = Conversation(is_group=False)
    db.add(conversation)
    await db.flush()
    now = datetime.now(UTC)
    db.add_all(
        ConversationParticipant(
            conversation_id=conversation.id,
            user_id=participant_id,
            joined_at=now,
            last_read_at=now,
        )
        for participant_id in participant_ids
    )
    await db.flush()
    return conversation.id, False


@router.post("/conversations")
async def create_conversation(
    payload: ChatConversationCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    participant_ids = set(payload.participant_ids)
    participant_ids.discard(user.id)
    if not participant_ids:
        raise AppError(422, "PARTICIPANTS_REQUIRED", "Select at least one other participant.")

    if not payload.is_group and len(participant_ids) != 1:
        raise AppError(422, "DIRECT_MESSAGE_REQUIRES_ONE_PARTICIPANT", "A direct conversation must have exactly one other participant.")

    group_name = (payload.name or "").strip()
    if payload.is_group and not group_name:
        raise AppError(422, "GROUP_NAME_REQUIRED", "A name is required for group conversations.")

    found_users = await db.execute(select(User.id, User.is_ai).where(User.id.in_(participant_ids)))
    found_user_rows = found_users.all()
    if {found_id for found_id, _ in found_user_rows} != participant_ids:
        raise AppError(404, "PARTICIPANT_NOT_FOUND", "One or more selected users could not be found.")
    if any(is_ai for _, is_ai in found_user_rows):
        raise AppError(422, "AI_CONVERSATION_REQUIRED", "Use the EverGift Assistant button to start an AI conversation.")

    if not payload.is_group:
        other_user_id = next(iter(participant_ids))
        conversation_id, reused = await _ensure_direct_conversation(db, user.id, other_user_id)
        await db.commit()
        return {"id": conversation_id, "reused": reused}

    now = datetime.now(UTC)
    conversation = Conversation(
        is_group=payload.is_group,
        name=group_name if payload.is_group else None,
    )
    db.add(conversation)
    await db.flush()
    db.add_all(
        [
            ConversationParticipant(
                conversation_id=conversation.id,
                user_id=participant_id,
                joined_at=now,
                last_read_at=now,
                role="admin" if payload.is_group and participant_id == user.id else "member",
            )
            for participant_id in {user.id, *participant_ids}
        ]
    )
    await db.commit()
    return {"id": conversation.id, "reused": False}


@router.post("/conversations/{conversation_id}/participants")
async def add_conversation_participant(
    conversation_id: uuid.UUID,
    user_id: uuid.UUID = Query(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_membership(db, conversation_id, user.id)
    conversation = await db.get(Conversation, conversation_id)
    if not conversation or not conversation.is_group:
        raise AppError(409, "GROUP_ONLY", "Participants can only be added to group conversations.")

    existing = await db.execute(
        select(ConversationParticipant.user_id).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
    )
    if existing.scalar_one_or_none() is not None:
        raise AppError(409, "ALREADY_A_PARTICIPANT", "This user is already in the group.")
    if await db.get(User, user_id) is None:
        raise AppError(404, "PARTICIPANT_NOT_FOUND", "This user could not be found.")

    participant_count = await db.scalar(
        select(func.count()).select_from(ConversationParticipant).where(ConversationParticipant.conversation_id == conversation_id)
    )
    if participant_count >= 100:
        raise AppError(409, "GROUP_FULL", "Groups can have up to 100 participants.")

    now = datetime.now(UTC)
    db.add(
        ConversationParticipant(
            conversation_id=conversation_id,
            user_id=user_id,
            joined_at=now,
            last_read_at=now,
            role="member",
        )
    )
    await db.commit()

    participant_ids = (
        await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))
    ).scalars()
    event = {
        "type": "conversation_update",
        "conversation_id": str(conversation_id),
        "action": "member_added",
        "user_id": str(user_id),
    }
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, event)
    return {"conversation_id": conversation_id, "user_id": user_id, "role": "member"}


@router.delete("/conversations/{conversation_id}/participants/{user_id}")
async def remove_conversation_participant(
    conversation_id: uuid.UUID,
    user_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await _require_membership(db, conversation_id, user.id)
    conversation = await db.get(Conversation, conversation_id)
    if not conversation or not conversation.is_group:
        raise AppError(409, "GROUP_ONLY", "Participants can only be removed from group conversations.")

    target_result = await db.execute(
        select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
    )
    target = target_result.scalar_one_or_none()
    if target is None:
        raise AppError(404, "PARTICIPANT_NOT_FOUND", "This user is not in the group.")
    if user.id != user_id and actor.role != "admin":
        raise AppError(403, "ADMIN_REQUIRED", "Only a group admin can remove another member.")

    previous_participants = (
        (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))).scalars().all()
    )
    db.delete(target)
    await db.flush()

    remaining_result = await db.execute(
        select(ConversationParticipant)
        .where(ConversationParticipant.conversation_id == conversation_id)
        .order_by(ConversationParticipant.joined_at, ConversationParticipant.user_id)
    )
    remaining = remaining_result.scalars().all()
    if remaining and not any(participant.role == "admin" for participant in remaining):
        remaining[0].role = "admin"

    await db.commit()
    event = {
        "type": "conversation_update",
        "conversation_id": str(conversation_id),
        "action": "member_removed",
        "user_id": str(user_id),
    }
    for participant_id in previous_participants:
        await connection_manager.send_to_user(participant_id, event)
    return {"conversation_id": conversation_id, "user_id": user_id, "removed": True}


@router.get("/conversations/{conversation_id}/messages", response_model=list[ChatMessageDTO])
async def list_messages(
    conversation_id: uuid.UUID,
    before: datetime | None = None,
    around: uuid.UUID | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_membership(db, conversation_id, user.id)
    if around is not None:
        target = await db.get(Message, around)
        if target is None or target.conversation_id != conversation_id:
            raise AppError(404, "MESSAGE_NOT_FOUND", "This message is unavailable.")
        is_hidden = await db.execute(
            select(MessageHidden.message_id).where(
                MessageHidden.message_id == target.id,
                MessageHidden.user_id == user.id,
            )
        )
        if is_hidden.scalar_one_or_none() is not None:
            raise AppError(404, "MESSAGE_NOT_FOUND", "This message is unavailable.")
        before_rows = (
            await db.execute(
                select(Message, User)
                .join(User, User.id == Message.sender_id)
                .where(
                    Message.conversation_id == conversation_id,
                    _not_hidden_for_user(user.id),
                    (Message.created_at < target.created_at) | ((Message.created_at == target.created_at) & (Message.id < target.id)),
                )
                .order_by(Message.created_at.desc(), Message.id.desc())
                .limit(limit // 2)
            )
        ).all()
        after_rows = (
            await db.execute(
                select(Message, User)
                .join(User, User.id == Message.sender_id)
                .where(
                    Message.conversation_id == conversation_id,
                    _not_hidden_for_user(user.id),
                    (Message.created_at > target.created_at) | ((Message.created_at == target.created_at) & (Message.id >= target.id)),
                )
                .order_by(Message.created_at, Message.id)
                .limit(limit - limit // 2)
            )
        ).all()
        return await _message_dtos(db, [*reversed(before_rows), *after_rows], user.id)
    statement = (
        select(Message, User)
        .join(User, User.id == Message.sender_id)
        .where(Message.conversation_id == conversation_id, _not_hidden_for_user(user.id))
    )
    if before:
        statement = statement.where(Message.created_at < before)
    result = await db.execute(statement.order_by(Message.created_at.desc(), Message.id.desc()).limit(limit))
    rows = result.all()
    return await _message_dtos(db, list(reversed(rows)), user.id)


@router.post("/messages/{message_id}/reactions")
@limiter.limit("30/minute", key_func=_reaction_rate_limit_key)
async def toggle_message_reaction(
    request: Request,
    message_id: uuid.UUID,
    payload: MessageReactionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await _get_message_for_user(db, message_id, user.id)
    action = await _toggle_message_reaction(db, message.id, user.id, payload.emoji)
    await db.commit()
    reactions = await _reaction_groups(db, message.id, user.id)
    await _broadcast_message_reactions(db, message, user.id, payload.emoji, action)
    return {
        "message_id": message.id,
        "emoji": payload.emoji,
        "action": action,
        "reactions": reactions,
    }


@router.delete("/messages/{message_id}/reactions/{emoji}")
@limiter.limit("30/minute", key_func=_reaction_rate_limit_key)
async def remove_message_reaction(
    request: Request,
    message_id: uuid.UUID,
    emoji: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        validated = MessageReactionRequest(emoji=emoji).emoji
    except ValidationError as error:
        raise AppError(422, "INVALID_REACTION", "Provide a valid Unicode emoji.") from error
    message = await _get_message_for_user(db, message_id, user.id)
    deleted = await db.execute(
        delete(MessageReaction)
        .where(
            MessageReaction.message_id == message.id,
            MessageReaction.user_id == user.id,
            MessageReaction.emoji == validated,
        )
        .returning(MessageReaction.message_id)
    )
    removed = deleted.scalar_one_or_none() is not None
    if removed:
        await db.commit()
        reactions = await _reaction_groups(db, message.id, user.id)
        await _broadcast_message_reactions(db, message, user.id, validated, "removed")
    else:
        reactions = await _reaction_groups(db, message.id, user.id)
    return {"message_id": message.id, "emoji": validated, "removed": removed, "reactions": reactions}


@router.get("/messages/{message_id}/reactions", response_model=list[MessageReactionGroupDTO])
async def list_message_reactions(
    message_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await _get_message_for_user(db, message_id, user.id)
    return await _reaction_groups(db, message.id, user.id)


@router.patch("/messages/{message_id}", response_model=ChatMessageDTO)
async def edit_message(
    message_id: uuid.UUID,
    payload: ChatMessageEditRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await _get_message_for_user(db, message_id, user.id, lock=True)
    if message.sender_id != user.id:
        raise AppError(403, "MESSAGE_EDIT_FORBIDDEN", "You can only edit your own messages.")
    if datetime.now(UTC) - message.created_at > timedelta(minutes=15):
        raise AppError(403, "MESSAGE_EDIT_WINDOW_EXPIRED", "Messages can only be edited for 15 minutes.")
    if message.message_type != "text":
        raise AppError(422, "MESSAGE_NOT_EDITABLE", "Only text messages can be edited.")

    message.content = payload.content
    message.edited_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(message)
    dto = (await _message_dtos(db, [(message, user)], user.id))[0]
    event_message = dto.model_copy(update={"reactions": []})
    await _broadcast_message_event(
        db,
        message.conversation_id,
        {
            "type": "message_updated",
            "conversation_id": str(message.conversation_id),
            "message": event_message.model_dump(mode="json"),
        },
    )
    return dto


@router.delete("/messages/{message_id}")
async def delete_message(
    message_id: uuid.UUID,
    for_everyone: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await _get_message_for_user(
        db,
        message_id,
        user.id,
        include_deleted=True,
        lock=True,
    )
    participant = await _require_membership(db, message.conversation_id, user.id)
    if not for_everyone:
        await db.execute(pg_insert(MessageHidden).values(message_id=message.id, user_id=user.id).on_conflict_do_nothing())
        await db.commit()
        await connection_manager.send_to_user(
            user.id,
            {
                "type": "message_hidden",
                "conversation_id": str(message.conversation_id),
                "message_id": str(message.id),
                "user_id": str(user.id),
            },
        )
        return {"message_id": message.id, "for_everyone": False, "hidden": True}

    if message.sender_id != user.id and participant.role != "admin":
        raise AppError(403, "MESSAGE_DELETE_FORBIDDEN", "Only the sender or a group admin can delete this message for everyone.")
    if message.deleted_at is not None:
        raise AppError(409, "MESSAGE_ALREADY_DELETED", "This message has already been deleted.")

    now = datetime.now(UTC)
    backup_payload = {
        "content": message.content,
        "media_key": message.media_key,
        "media_filename": message.media_filename,
        "media_content_type": message.media_content_type,
        "media_size": message.media_size,
        "duration_seconds": message.duration_seconds,
        "transcript_text": message.transcript_text,
        "payment_amount_cents": message.payment_amount_cents,
        "payment_currency": message.payment_currency,
        "payment_status": message.payment_status,
        "payment_checkout_url": message.payment_checkout_url,
    }
    db.add(
        MessageDeletionBackup(
            message_id=message.id,
            payload=backup_payload,
            expires_at=now + timedelta(minutes=5),
        )
    )
    message.content = None
    message.media_key = None
    message.media_filename = None
    message.media_content_type = None
    message.media_size = None
    message.duration_seconds = None
    message.transcript_text = None
    message.payment_amount_cents = None
    message.payment_currency = None
    message.payment_status = None
    message.payment_checkout_url = None
    message.search_vector = None
    message.deleted_at = now
    await db.execute(delete(MessageReaction).where(MessageReaction.message_id == message.id))
    await db.commit()
    await db.refresh(message)

    dto = (await _message_dtos(db, [(message, user)], user.id))[0]
    await _broadcast_message_event(
        db,
        message.conversation_id,
        {
            "type": "message_deleted",
            "conversation_id": str(message.conversation_id),
            "message_id": str(message.id),
            "message": dto.model_dump(mode="json"),
        },
    )
    return {"message_id": message.id, "for_everyone": True, "hidden": False, "message": dto}


@router.post("/messages/{message_id}/restore", response_model=ChatMessageDTO)
async def restore_deleted_message(
    message_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await _get_message_for_user(
        db,
        message_id,
        user.id,
        include_deleted=True,
        lock=True,
    )
    participant = await _require_membership(db, message.conversation_id, user.id)
    if message.sender_id != user.id and participant.role != "admin":
        raise AppError(403, "MESSAGE_RESTORE_FORBIDDEN", "Only the sender or a group admin can restore this message.")
    if message.deleted_at is None:
        raise AppError(409, "MESSAGE_NOT_DELETED", "This message has not been deleted.")

    backup = (
        await db.execute(select(MessageDeletionBackup).where(MessageDeletionBackup.message_id == message.id).with_for_update())
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if backup is None or backup.expires_at <= now or now - message.deleted_at > timedelta(minutes=5):
        raise AppError(410, "MESSAGE_RESTORE_WINDOW_EXPIRED", "The 5-minute restore window has expired.")

    for field_name, value in backup.payload.items():
        setattr(message, field_name, value)
    message.deleted_at = None
    await db.delete(backup)
    await db.commit()
    await db.refresh(message)
    dto = (await _message_dtos(db, [(message, user)], user.id))[0]
    event_message = dto.model_copy(update={"reactions": []})
    await _broadcast_message_event(
        db,
        message.conversation_id,
        {
            "type": "message_updated",
            "conversation_id": str(message.conversation_id),
            "message": event_message.model_dump(mode="json"),
        },
    )
    return dto


@router.post("/conversations/{conversation_id}/messages", response_model=ChatMessageDTO)
async def send_message(
    conversation_id: uuid.UUID,
    payload: ChatMessageCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_membership(db, conversation_id, user.id)
    reply_to_message_id = await _resolve_reply_target(db, conversation_id, payload.reply_to_message_id)
    content = payload.content.strip() if payload.content else None
    if payload.message_type == "text" and not content:
        raise AppError(422, "MESSAGE_REQUIRED", "Message content cannot be empty.")
    if payload.media_key and (not payload.media_key.startswith(f"chat/{user.id}/") or ".." in payload.media_key):
        raise AppError(403, "INVALID_MEDIA_KEY", "You can only attach files uploaded to your own chat storage.")
    if payload.message_type == "image" and not (payload.media_content_type or "").startswith("image/"):
        raise AppError(422, "INVALID_MEDIA_TYPE", "Image messages require an image content type.")
    if payload.message_type == "voice" and not (payload.media_content_type or "").startswith("audio/"):
        raise AppError(422, "INVALID_MEDIA_TYPE", "Voice messages require an audio content type.")
    if settings.E2EE_ENABLED or payload.message_type != "text":
        ai_member = await db.execute(
            select(User.id)
            .join(ConversationParticipant, ConversationParticipant.user_id == User.id)
            .where(
                ConversationParticipant.conversation_id == conversation_id,
                User.is_ai.is_(True),
            )
        )
        has_ai_member = ai_member.scalar_one_or_none() is not None
        if settings.E2EE_ENABLED and has_ai_member:
            raise AppError(503, "AI_DISABLED_E2EE", "EverGift Assistant is unavailable while end-to-end encryption is enabled.")
        if payload.message_type != "text" and has_ai_member:
            raise AppError(422, "AI_TEXT_ONLY", "EverGift Assistant conversations support text messages only.")
    if payload.message_type != "text" and not _storage_is_configured():
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Chat file storage is not configured.")
    message = Message(
        conversation_id=conversation_id,
        sender_id=user.id,
        content=content,
        message_type=payload.message_type,
        media_key=payload.media_key,
        media_filename=payload.media_filename,
        media_content_type=payload.media_content_type,
        media_size=payload.media_size,
        duration_seconds=payload.duration_seconds,
        reply_to_message_id=reply_to_message_id,
    )
    db.add(message)
    await db.flush()
    participant_ids = list(
        (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))).scalars()
    )
    db.add_all([MessageReceipt(message_id=message.id, user_id=participant_id) for participant_id in participant_ids if participant_id != user.id])
    await db.commit()
    await db.refresh(message)

    dto = (await _message_dtos(db, [(message, user)], user.id))[0]
    event = {
        "type": "message",
        "conversation_id": str(conversation_id),
        "message": dto.model_dump(mode="json"),
    }
    delivered_to: list[uuid.UUID] = []
    for participant_id in participant_ids:
        recipient_is_online = connection_manager.is_online(participant_id)
        if await connection_manager.send_to_user(participant_id, event):
            delivered_to.append(participant_id)
        elif participant_id != user.id and not recipient_is_online:
            await send_push_to_user(db, participant_id, user.full_name)
    if delivered_to:
        delivered_at = datetime.now(UTC)
        await db.execute(
            update(MessageReceipt)
            .where(MessageReceipt.message_id == message.id, MessageReceipt.user_id.in_(delivered_to))
            .values(delivered_at=delivered_at)
        )
        await db.commit()
    if payload.message_type == "text" and not settings.E2EE_ENABLED:
        ai_member = await db.execute(select(User.id).where(User.id.in_(participant_ids), User.is_ai.is_(True)).limit(1))
        if ai_member.scalar_one_or_none() is not None:
            asyncio.create_task(_generate_ai_reply(conversation_id, user.id))
    return dto


@router.post("/conversations/{conversation_id}/messages/{message_id}/transcribe")
@limiter.limit("3/minute")
async def transcribe_voice_message(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_membership(db, conversation_id, user.id)
    message = await db.get(Message, message_id)
    if message is None or message.conversation_id != conversation_id or message.message_type != "voice":
        raise AppError(404, "VOICE_MESSAGE_NOT_FOUND", "This voice message does not exist.")
    if message.transcript_text is not None:
        return {"message_id": message.id, "transcript_text": message.transcript_text}
    if not settings.OPENAI_API_KEY:
        raise AppError(503, "TRANSCRIPTION_NOT_CONFIGURED", "Voice transcription is unavailable until an OpenAI API key is configured.")
    if not _storage_is_configured() or not message.media_key:
        raise AppError(503, "STORAGE_NOT_CONFIGURED", "Voice message storage is unavailable.")

    try:
        audio_data = bytearray()
        if uses_local_media():
            local_path = (LOCAL_MEDIA_DIR / message.media_key).resolve()
            if LOCAL_MEDIA_DIR.resolve() not in local_path.parents:
                raise RuntimeError("INVALID_LOCAL_MEDIA_PATH")
            audio_data.extend(await asyncio.to_thread(local_path.read_bytes))
        else:
            media_url = _presigned_media_url(message.media_key)
            async with httpx.AsyncClient(timeout=90) as client:
                async with client.stream("GET", media_url) as media_response:
                    media_response.raise_for_status()
                    async for chunk in media_response.aiter_bytes():
                        if len(audio_data) + len(chunk) > 25 * 1024 * 1024:
                            raise RuntimeError("VOICE_FILE_TOO_LARGE")
                        audio_data.extend(chunk)
        if len(audio_data) > 25 * 1024 * 1024:
            raise RuntimeError("VOICE_FILE_TOO_LARGE")
        async with httpx.AsyncClient(timeout=90) as client:
            transcription = None
            for attempt in range(3):
                response = await client.post(
                    "https://api.openai.com/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                    data={"model": settings.WHISPER_MODEL},
                    files={
                        "file": (
                            message.media_filename or "voice-message",
                            bytes(audio_data),
                            message.media_content_type or "application/octet-stream",
                        )
                    },
                )
                if response.status_code == 429 or response.status_code >= 500:
                    if attempt < 2:
                        await asyncio.sleep(2**attempt)
                        continue
                response.raise_for_status()
                result = response.json()
                if not isinstance(result, dict) or not isinstance(result.get("text"), str):
                    raise RuntimeError("TRANSCRIPTION_INVALID_RESPONSE")
                transcription = result["text"].strip()
                break
            if transcription is None:
                raise RuntimeError("TRANSCRIPTION_RETRY_EXHAUSTED")
    except (httpx.HTTPError, json.JSONDecodeError, RuntimeError) as error:
        logger.warning("Voice message transcription failed (%s).", type(error).__name__)
        raise AppError(502, "TRANSCRIPTION_FAILED", "Could not transcribe this audio message. Please try again.") from error

    message.transcript_text = transcription
    await db.commit()
    await db.refresh(message)
    sender = await db.get(User, message.sender_id)
    if sender is None:
        raise AppError(404, "MESSAGE_SENDER_NOT_FOUND", "This message sender is no longer available.")
    dto = _message_dto(message, sender)
    event = {
        "type": "message",
        "conversation_id": str(conversation_id),
        "message": dto.model_dump(mode="json"),
    }
    participant_ids = (
        await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))
    ).scalars()
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, event)
    return {"message_id": message.id, "transcript_text": transcription}


@router.post("/conversations/{conversation_id}/payment-request", response_model=ChatMessageDTO)
async def create_payment_request(
    conversation_id: uuid.UUID,
    payload: ChatPaymentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_membership(db, conversation_id, user.id)
    if settings.E2EE_ENABLED:
        raise AppError(503, "PAYMENTS_DISABLED_E2EE", "Payments are unavailable while end-to-end encryption is enabled.")

    ai_participant = await db.execute(
        select(User.id)
        .join(ConversationParticipant, ConversationParticipant.user_id == User.id)
        .where(
            ConversationParticipant.conversation_id == conversation_id,
            User.is_ai.is_(True),
        )
    )
    if ai_participant.scalar_one_or_none() is not None:
        raise AppError(422, "PAYMENTS_UNAVAILABLE", "Payment requests are not available in AI conversations.")

    description = payload.description.strip()
    if not description:
        raise AppError(422, "DESCRIPTION_REQUIRED", "A payment description is required.")
    currency = settings.STRIPE_CURRENCY.lower()
    message = Message(
        conversation_id=conversation_id,
        sender_id=user.id,
        content=description,
        message_type="payment_request",
        payment_amount_cents=payload.amount_cents,
        payment_currency=currency,
        payment_status="pending",
    )
    db.add(message)
    await db.flush()

    try:
        session_id, checkout_url = await _create_stripe_checkout_session(
            message,
            description,
            payload.amount_cents,
            currency,
        )
    except (httpx.HTTPError, RuntimeError, json.JSONDecodeError) as error:
        await db.rollback()
        logger.exception("Could not create Stripe Checkout session for conversation %s.", conversation_id)
        raise AppError(502, "STRIPE_ERROR", "Could not create a secure payment link. Please try again.") from error

    message.payment_session_id = session_id
    message.payment_checkout_url = checkout_url
    participant_ids = (
        (await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))).scalars().all()
    )
    db.add_all(MessageReceipt(message_id=message.id, user_id=participant_id) for participant_id in participant_ids if participant_id != user.id)
    await db.commit()
    await db.refresh(message)

    dto = _message_dto(message, user)
    event = {
        "type": "message",
        "conversation_id": str(conversation_id),
        "message": dto.model_dump(mode="json"),
    }
    delivered_to: list[uuid.UUID] = []
    for participant_id in participant_ids:
        recipient_is_online = connection_manager.is_online(participant_id)
        if await connection_manager.send_to_user(participant_id, event):
            delivered_to.append(participant_id)
        elif participant_id != user.id and not recipient_is_online:
            await send_push_to_user(db, participant_id, user.full_name)
    if delivered_to:
        delivered_at = datetime.now(UTC)
        await db.execute(
            update(MessageReceipt)
            .where(MessageReceipt.message_id == message.id, MessageReceipt.user_id.in_(delivered_to))
            .values(delivered_at=delivered_at)
        )
        await db.commit()
    return dto


@router.post("/conversations/{conversation_id}/read")
async def mark_conversation_read(
    conversation_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    participant = await _require_membership(db, conversation_id, user.id)
    read_at = datetime.now(UTC)
    participant.last_read_at = read_at
    unread_message_ids = select(Message.id).where(
        Message.conversation_id == conversation_id,
        Message.sender_id != user.id,
        Message.created_at <= read_at,
    )
    await db.execute(
        update(MessageReceipt)
        .where(
            MessageReceipt.user_id == user.id,
            MessageReceipt.read_at.is_(None),
            MessageReceipt.message_id.in_(unread_message_ids),
        )
        .values(read_at=read_at, delivered_at=func.coalesce(MessageReceipt.delivered_at, read_at))
    )
    await db.commit()
    participant_ids = await db.execute(select(ConversationParticipant.user_id).where(ConversationParticipant.conversation_id == conversation_id))
    event = {
        "type": "read",
        "conversation_id": str(conversation_id),
        "user_id": str(user.id),
        "read_at": read_at.isoformat(),
    }
    for participant_id in participant_ids.scalars():
        await connection_manager.send_to_user(participant_id, event)
    return {"conversation_id": conversation_id, "last_read_at": read_at}


@router.websocket("/ws")
async def chat_websocket(websocket: WebSocket, token: str = Query()):
    user_id = decode_access_token(token)
    if not user_id:
        await websocket.close(code=4401, reason="Invalid or expired websocket token.")
        return

    async with AsyncSessionLocal() as db:
        user = await db.get(User, user_id)
        if user is None:
            await websocket.close(code=4401, reason="User not found.")
            return
        last_seen_at = user.last_seen_at
        is_workspace_guest = user.is_workspace_guest
        guest_access = await db.get(WorkspaceGuestAccess, user_id) if is_workspace_guest else None
        if is_workspace_guest and guest_access is None:
            await websocket.close(code=4403, reason="Vendor chat access is no longer active.")
            return
        guest_conversation_id = guest_access.conversation_id if guest_access else None
        guest_peer_ids = (
            list(
                (
                    await db.execute(
                        select(ConversationParticipant.user_id).where(
                            ConversationParticipant.conversation_id == guest_conversation_id,
                            ConversationParticipant.user_id != user_id,
                        )
                    )
                ).scalars()
            )
            if guest_conversation_id
            else []
        )

    first_connection = await connection_manager.connect(user_id, websocket, restricted=is_workspace_guest)
    try:
        online_users = connection_manager.online_user_ids()
        if is_workspace_guest:
            online_users = [peer_id for peer_id in guest_peer_ids if peer_id in online_users]
        await websocket.send_json({"type": "presence_snapshot", "online": [str(item) for item in online_users]})
        if first_connection:
            presence_event = {
                "type": "presence",
                "user_id": str(user_id),
                "online": True,
                "last_seen_at": last_seen_at.isoformat() if last_seen_at else None,
            }
            if is_workspace_guest:
                for peer_id in guest_peer_ids:
                    await connection_manager.send_to_user(peer_id, presence_event)
            else:
                await connection_manager.broadcast(presence_event)

        while True:
            try:
                event = await websocket.receive_json()
            except ValueError:
                continue
            if not isinstance(event, dict):
                continue
            if event.get("type") in CALL_SIGNAL_TYPES:
                if is_workspace_guest:
                    continue
                try:
                    await _handle_call_signal(websocket, user_id, event)
                except Exception:
                    logger.exception("Could not process WebRTC signaling event for user %s.", user_id)
                continue
            if event.get("type") != "typing":
                continue
            try:
                conversation_id = uuid.UUID(str(event.get("conversation_id")))
            except ValueError:
                continue
            if is_workspace_guest and conversation_id != guest_conversation_id:
                continue

            async with AsyncSessionLocal() as db:
                membership = await db.execute(
                    select(ConversationParticipant.user_id).where(
                        ConversationParticipant.conversation_id == conversation_id,
                        ConversationParticipant.user_id == user_id,
                    )
                )
                if membership.scalar_one_or_none() is None:
                    continue
                sender = await db.get(User, user_id)
                recipients = await db.execute(
                    select(ConversationParticipant.user_id).where(
                        ConversationParticipant.conversation_id == conversation_id,
                        ConversationParticipant.user_id != user_id,
                    )
                )
                sender_name = sender.full_name if sender else "Someone"
                for recipient_id in recipients.scalars():
                    await connection_manager.send_to_user(
                        recipient_id,
                        {
                            "type": "typing",
                            "conversation_id": str(conversation_id),
                            "user_id": str(user_id),
                            "user_name": sender_name,
                        },
                    )
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        await connection_manager.remove_socket(user_id, websocket)
