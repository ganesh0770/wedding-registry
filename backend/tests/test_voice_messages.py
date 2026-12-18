import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import Request
from pydantic import ValidationError

from app.exceptions import AppError
from app.routers import chat as chat_router
from app.schemas import ChatMessageCreateRequest


def voice_payload(**changes: object) -> dict:
    payload: dict = {
        "content": None,
        "message_type": "voice",
        "media_key": f"chat/{uuid.uuid4()}/voice.webm",
        "media_filename": "voice-message.webm",
        "media_content_type": "audio/webm",
        "media_size": 1024,
        "duration_seconds": 300,
    }
    payload.update(changes)
    return payload


def test_voice_message_accepts_supported_metadata_and_five_minute_limit() -> None:
    payload = ChatMessageCreateRequest(**voice_payload())
    assert payload.message_type == "voice"
    assert payload.duration_seconds == 300


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"duration_seconds": 301}, "less than or equal to 300"),
        ({"duration_seconds": None}, "require a duration"),
        ({"media_content_type": "video/webm"}, "audio content type"),
        ({"message_type": "file", "duration_seconds": 10}, "Only voice messages"),
        ({"content": "not allowed"}, "cannot include message text"),
    ],
)
def test_voice_message_rejects_invalid_duration_or_media(changes: dict, message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        ChatMessageCreateRequest(**voice_payload(**changes))


@pytest.mark.asyncio
async def test_voice_transcription_returns_clear_error_without_openai_key(monkeypatch: pytest.MonkeyPatch) -> None:
    conversation_id = uuid.uuid4()
    message_id = uuid.uuid4()
    monkeypatch.setattr(chat_router.settings, "OPENAI_API_KEY", "")
    monkeypatch.setattr(chat_router, "_require_membership", AsyncMock())
    message = SimpleNamespace(
        id=message_id,
        conversation_id=conversation_id,
        message_type="voice",
        transcript_text=None,
        media_key="chat/user/voice.webm",
    )
    db = AsyncMock()
    db.get.return_value = message
    request = Request(
        {
            "type": "http",
            "method": "POST",
            "path": f"/api/v1/chat/conversations/{conversation_id}/messages/{message_id}/transcribe",
            "headers": [],
            "scheme": "http",
            "server": ("test", 80),
            "client": ("test", 1234),
        }
    )

    with pytest.raises(AppError) as error:
        await chat_router.transcribe_voice_message(
            conversation_id,
            message_id,
            request,
            user=SimpleNamespace(id=uuid.uuid4()),
            db=db,
        )

    assert error.value.code == "TRANSCRIPTION_NOT_CONFIGURED"
