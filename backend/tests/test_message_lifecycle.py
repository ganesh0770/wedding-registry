import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.exceptions import AppError
from app.models import Conversation, ConversationParticipant, Message, MessageDeletionBackup, User
from app.routers.chat import delete_message, edit_message, list_messages, restore_deleted_message
from app.schemas import ChatMessageEditRequest


async def _create_chat(db):
    user_id, other_user_id, conversation_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    user = User(
        id=user_id,
        email=f"{user_id}@message-lifecycle.invalid",
        password_hash="test",
        full_name="Message Owner",
    )
    other_user = User(
        id=other_user_id,
        email=f"{other_user_id}@message-lifecycle.invalid",
        password_hash="test",
        full_name="Conversation Member",
    )
    conversation = Conversation(id=conversation_id)
    db.add_all([user, other_user, conversation])
    await db.flush()
    db.add_all(
        [
            ConversationParticipant(conversation_id=conversation_id, user_id=user_id),
            ConversationParticipant(conversation_id=conversation_id, user_id=other_user_id),
        ]
    )
    message = Message(
        conversation_id=conversation_id,
        sender_id=user_id,
        content="Original message",
    )
    db.add(message)
    await db.flush()
    return user, other_user, conversation, message


@pytest.mark.asyncio
async def test_edit_delete_tombstone_and_restore(monkeypatch) -> None:
    engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False, autoflush=False)() as db:
            user, _, conversation, message = await _create_chat(db)

            async def no_op_send(*_args):
                return None

            monkeypatch.setattr("app.routers.chat.connection_manager.send_to_user", no_op_send)

            edited = await edit_message(
                message.id,
                ChatMessageEditRequest(content="Edited message"),
                user=user,
                db=db,
            )
            assert edited.content == "Edited message"
            assert edited.edited_at is not None

            deleted = await delete_message(
                message.id,
                for_everyone=True,
                user=user,
                db=db,
            )
            tombstone = deleted["message"]
            assert tombstone.deleted_at is not None
            assert tombstone.content is None
            assert tombstone.media_key is None
            assert tombstone.payment_checkout_url is None

            visible = await list_messages(
                conversation.id,
                before=None,
                around=None,
                limit=50,
                user=user,
                db=db,
            )
            assert len(visible) == 1
            assert visible[0].content is None
            assert visible[0].deleted_at is not None

            restored = await restore_deleted_message(message.id, user=user, db=db)
            assert restored.content == "Edited message"
            assert restored.deleted_at is None
            assert await db.get(MessageDeletionBackup, message.id) is None

            message.created_at = datetime.now(UTC) - timedelta(minutes=16)
            await db.flush()
            with pytest.raises(AppError) as expired_edit:
                await edit_message(
                    message.id,
                    ChatMessageEditRequest(content="Too late"),
                    user=user,
                    db=db,
                )
            assert expired_edit.value.status_code == 403

            await delete_message(message.id, for_everyone=True, user=user, db=db)
            backup = await db.get(MessageDeletionBackup, message.id)
            assert backup is not None
            backup.expires_at = datetime.now(UTC) - timedelta(seconds=1)
            message.deleted_at = datetime.now(UTC) - timedelta(minutes=6)
            await db.flush()
            with pytest.raises(AppError) as expired_restore:
                await restore_deleted_message(message.id, user=user, db=db)
            assert expired_restore.value.status_code == 410
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_delete_for_me_only_hides_message_for_requesting_user(monkeypatch) -> None:
    engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False, autoflush=False)() as db:
            user, other_user, conversation, message = await _create_chat(db)

            async def no_op_send(*_args):
                return None

            monkeypatch.setattr("app.routers.chat.connection_manager.send_to_user", no_op_send)
            with pytest.raises(AppError) as forbidden_delete:
                await delete_message(message.id, for_everyone=True, user=other_user, db=db)
            assert forbidden_delete.value.status_code == 403
            result = await delete_message(message.id, for_everyone=False, user=user, db=db)
            assert result["hidden"] is True

            hidden_messages = await list_messages(
                conversation.id,
                before=None,
                around=None,
                limit=50,
                user=user,
                db=db,
            )
            visible_messages = await list_messages(
                conversation.id,
                before=None,
                around=None,
                limit=50,
                user=other_user,
                db=db,
            )
            assert hidden_messages == []
            assert [item.id for item in visible_messages] == [message.id]
    finally:
        await engine.dispose()
