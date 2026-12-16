import uuid
from datetime import datetime
from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import ValidationError

from app.exceptions import AppError
from app.routers.broadcasts import (
    BroadcastSendRequest,
    _ensure_direct_conversation,
    _validate_recipients,
)


def test_broadcast_payload_requires_text_or_complete_media() -> None:
    with pytest.raises(ValidationError, match="require content"):
        BroadcastSendRequest(content="  ")

    with pytest.raises(ValidationError, match="require a key"):
        BroadcastSendRequest(message_type="file")

    payload = BroadcastSendRequest(
        message_type="image",
        media_key="chat/user/photo.png",
        media_filename="photo.png",
        media_content_type="image/png",
        media_size=10,
    )
    assert payload.content is None


def test_broadcast_schedule_requires_timezone() -> None:
    with pytest.raises(ValidationError, match="include a timezone"):
        BroadcastSendRequest(content="Update", scheduled_at=datetime(2030, 1, 1))


@pytest.mark.asyncio
async def test_recipient_validation_deduplicates_and_rejects_ai_users() -> None:
    owner_id = uuid.uuid4()
    recipient_id = uuid.uuid4()
    db = AsyncMock()
    db.execute.return_value = [(recipient_id, False)]

    assert await _validate_recipients(db, owner_id, [recipient_id, recipient_id]) == [recipient_id]

    db.execute.return_value = [(recipient_id, True)]
    with pytest.raises(AppError, match="Assistant cannot receive"):
        await _validate_recipients(db, owner_id, [recipient_id])

    with pytest.raises(AppError, match="owner cannot be a recipient"):
        await _validate_recipients(db, owner_id, [owner_id])


@pytest.mark.asyncio
async def test_direct_conversation_helper_reuses_existing_conversation() -> None:
    conversation_id = uuid.uuid4()
    existing = MagicMock()
    existing.scalar_one_or_none.return_value = conversation_id
    db = AsyncMock()
    db.execute.side_effect = [MagicMock(), existing]

    assert await _ensure_direct_conversation(db, uuid.uuid4(), uuid.uuid4()) == (conversation_id, True)
    db.flush.assert_not_awaited()
