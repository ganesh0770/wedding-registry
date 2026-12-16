import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.exceptions import AppError
from app.models import Conversation, ConversationParticipant, Message, User
from app.routers.chat import (
    _broadcast_message_reactions,
    _message_dtos,
    _resolve_reply_target,
    _toggle_message_reaction,
)
from app.schemas import MessageReactionRequest


def test_reaction_accepts_unicode_emoji_and_rejects_shortcode() -> None:
    assert MessageReactionRequest(emoji="❤️").emoji == "❤️"
    assert MessageReactionRequest(emoji="👩‍❤️‍👨").emoji == "👩‍❤️‍👨"
    with pytest.raises(ValidationError, match="Unicode character"):
        MessageReactionRequest(emoji=":heart:")


@pytest.mark.asyncio
async def test_reply_to_reply_is_normalized_to_original_message() -> None:
    conversation_id = uuid.uuid4()
    root = SimpleNamespace(
        id=uuid.uuid4(),
        conversation_id=conversation_id,
        reply_to_message_id=None,
        deleted_at=None,
    )
    reply = SimpleNamespace(
        id=uuid.uuid4(),
        conversation_id=conversation_id,
        reply_to_message_id=root.id,
        deleted_at=None,
    )
    db = SimpleNamespace(get=AsyncMock(side_effect=[reply, root]))

    assert await _resolve_reply_target(db, conversation_id, reply.id) == root.id
    assert db.get.await_count == 2


@pytest.mark.asyncio
async def test_reply_target_must_be_in_the_same_conversation() -> None:
    db = SimpleNamespace(
        get=AsyncMock(
            return_value=SimpleNamespace(
                id=uuid.uuid4(),
                conversation_id=uuid.uuid4(),
                reply_to_message_id=None,
                deleted_at=None,
            )
        )
    )

    with pytest.raises(AppError, match="cannot be replied to"):
        await _resolve_reply_target(db, uuid.uuid4(), uuid.uuid4())


@pytest.mark.asyncio
async def test_reaction_toggle_and_reply_preview_use_persisted_state(monkeypatch) -> None:
    user_id, other_user_id = uuid.uuid4(), uuid.uuid4()
    conversation_id = uuid.uuid4()
    parent_id, reply_id = uuid.uuid4(), uuid.uuid4()
    engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False, autoflush=False)() as db:
            user = User(
                id=user_id,
                email=f"{user_id}@reaction-test.invalid",
                password_hash="test",
                full_name="Reaction Tester",
            )
            other_user = User(
                id=other_user_id,
                email=f"{other_user_id}@reaction-test.invalid",
                password_hash="test",
                full_name="Reply Author",
            )
            conversation = Conversation(id=conversation_id)
            db.add_all([user, other_user, conversation])
            await db.flush()
            parent = Message(
                id=parent_id,
                conversation_id=conversation_id,
                sender_id=other_user_id,
                content="This message will be deleted",
            )
            reply = Message(
                id=reply_id,
                conversation_id=conversation_id,
                sender_id=user_id,
                content="Reply",
                reply_to_message_id=parent_id,
            )
            db.add_all(
                [
                    ConversationParticipant(conversation_id=conversation_id, user_id=user_id),
                    ConversationParticipant(conversation_id=conversation_id, user_id=other_user_id),
                    parent,
                    reply,
                ]
            )
            await db.flush()

            assert await _toggle_message_reaction(db, parent_id, user_id, "❤️") == "added"
            assert await _toggle_message_reaction(db, parent_id, other_user_id, "❤️") == "added"
            reactions = await _message_dtos(db, [(parent, other_user)], user_id)
            assert [(item.emoji, item.count, item.user_reacted) for item in reactions[0].reactions] == [
                ("❤️", 2, True)
            ]
            assert await _toggle_message_reaction(db, parent_id, user_id, "❤️") == "removed"
            remaining = await _message_dtos(db, [(parent, other_user)], user_id)
            assert remaining[0].reactions[0].count == 1
            events = {}

            async def capture_event(recipient_id, event):
                events[recipient_id] = event

            monkeypatch.setattr("app.routers.chat.connection_manager.send_to_user", capture_event)
            await _broadcast_message_reactions(db, parent, user_id, "❤️", "removed")
            assert events[user_id]["reactions"] == [{"emoji": "❤️", "count": 1, "user_reacted": False}]
            assert events[other_user_id]["reactions"] == [{"emoji": "❤️", "count": 1, "user_reacted": True}]

            parent.deleted_at = parent.created_at
            reply_dto = (await _message_dtos(db, [(reply, user)], user_id))[0]
            assert reply_dto.reply_to is not None
            assert reply_dto.reply_to.snippet == "Message deleted"
            assert reply_dto.reply_to.is_deleted
    finally:
        await engine.dispose()
