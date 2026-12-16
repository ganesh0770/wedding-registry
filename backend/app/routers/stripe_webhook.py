import hashlib
import hmac
import json
import logging
import time
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import get_db
from app.exceptions import AppError
from app.models import ConversationParticipant, Message, User
from app.routers.chat import _message_dto

router = APIRouter(prefix="/stripe", tags=["stripe"])
logger = logging.getLogger(__name__)
SIGNATURE_TOLERANCE_SECONDS = 300


def _verify_stripe_signature(payload: bytes, signature_header: str, secret: str) -> bool:
    timestamp: int | None = None
    signatures: list[str] = []
    for item in signature_header.split(","):
        key, separator, value = item.partition("=")
        if not separator:
            continue
        if key == "t":
            try:
                timestamp = int(value)
            except ValueError:
                return False
        elif key == "v1":
            signatures.append(value)

    if timestamp is None or abs(time.time() - timestamp) > SIGNATURE_TOLERANCE_SECONDS or not signatures:
        return False
    signed_payload = str(timestamp).encode() + b"." + payload
    expected_signature = hmac.new(secret.encode(), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected_signature, signature) for signature in signatures)


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    db: AsyncSession = Depends(get_db),
):
    if not settings.STRIPE_WEBHOOK_SECRET:
        logger.error("Stripe webhook received without STRIPE_WEBHOOK_SECRET configured.")
        raise AppError(503, "STRIPE_WEBHOOK_NOT_CONFIGURED", "Stripe webhook verification is not configured.")

    payload = await request.body()
    if len(payload) > 1_000_000:
        raise AppError(413, "WEBHOOK_TOO_LARGE", "Stripe webhook payload is too large.")
    if not stripe_signature or not _verify_stripe_signature(payload, stripe_signature, settings.STRIPE_WEBHOOK_SECRET):
        logger.warning("Rejected Stripe webhook with an invalid signature.")
        raise AppError(400, "INVALID_STRIPE_SIGNATURE", "Stripe webhook signature is invalid.")
    try:
        event = json.loads(payload)
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise AppError(400, "INVALID_STRIPE_EVENT", "Stripe webhook payload is invalid.") from error
    if not isinstance(event, dict):
        raise AppError(400, "INVALID_STRIPE_EVENT", "Stripe webhook payload is invalid.")

    event_type = event.get("type")
    if event_type not in {"checkout.session.completed", "checkout.session.expired"}:
        return {"received": True}

    event_data = event.get("data")
    if not isinstance(event_data, dict) or not isinstance(event_data.get("object"), dict):
        return {"received": True}
    session = event_data["object"]
    metadata = session.get("metadata") or {}
    try:
        message_id = uuid.UUID(metadata["message_id"])
        conversation_id = uuid.UUID(metadata["conversation_id"])
    except (KeyError, TypeError, ValueError):
        logger.warning("Ignored Stripe checkout event without valid EverGift metadata.")
        return {"received": True}
    session_id = session.get("id")
    if not isinstance(session_id, str):
        return {"received": True}

    message_result = await db.execute(select(Message).where(Message.id == message_id).with_for_update())
    message = message_result.scalar_one_or_none()
    if (
        message is None
        or message.message_type != "payment_request"
        or message.conversation_id != conversation_id
        or message.payment_session_id != session_id
    ):
        logger.warning("Ignored Stripe checkout event that did not match a payment request.")
        return {"received": True}
    if message.payment_status != "pending":
        return {"received": True}

    message.payment_status = "paid" if event_type == "checkout.session.completed" else "cancelled"
    if message.payment_status == "paid":
        message.payment_paid_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(message)

    sender = await db.get(User, message.sender_id)
    if sender is None:
        logger.error("Payment request sender %s no longer exists.", message.sender_id)
        return {"received": True}
    participant_ids = (
        await db.execute(
            select(ConversationParticipant.user_id).where(
                ConversationParticipant.conversation_id == conversation_id
            )
        )
    ).scalars()
    event_payload = {
        "type": "message_update",
        "conversation_id": str(conversation_id),
        "message": _message_dto(message, sender).model_dump(mode="json"),
    }
    for participant_id in participant_ids:
        await connection_manager.send_to_user(participant_id, event_payload)
    return {"received": True}
