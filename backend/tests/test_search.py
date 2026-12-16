import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.exceptions import AppError
from app.models import (
    CallRecording,
    CallTranscript,
    Channel,
    ChannelMember,
    ChannelPost,
    Conversation,
    ConversationParticipant,
    Message,
    User,
)
from app.routers.search import _message_conditions, _run_search, _validate_search


def test_search_query_is_trimmed() -> None:
    assert _validate_search("  wedding plans  ", None, None) == "wedding plans"


def test_search_rejects_empty_query_and_reversed_date_range() -> None:
    with pytest.raises(AppError, match="Enter a search term"):
        _validate_search("  ", None, None)

    start = datetime.now(UTC)
    with pytest.raises(AppError, match="start date must be before"):
        _validate_search("plans", start, start - timedelta(days=1))


def test_message_search_conditions_scope_membership_and_filters() -> None:
    user_id = uuid.uuid4()
    conversation_id = uuid.uuid4()
    sender_id = uuid.uuid4()
    start = datetime.now(UTC) - timedelta(days=1)
    end = datetime.now(UTC)
    conditions = _message_conditions(
        user_id,
        "wedding",
        conversation_id,
        sender_id,
        start,
        end,
    )
    statement = select(Message).where(*conditions)
    compiled = statement.compile(dialect=postgresql.dialect())

    assert "conversation_participants.user_id" in str(compiled)
    assert "messages.conversation_id" in str(compiled)
    assert "messages.sender_id" in str(compiled)
    assert {user_id, conversation_id, sender_id}.issubset(set(compiled.params.values()))


@pytest.mark.asyncio
async def test_global_search_indexes_content_filenames_transcripts_and_visible_channels() -> None:
    user_id, other_user_id = uuid.uuid4(), uuid.uuid4()
    conversation_id, private_conversation_id = uuid.uuid4(), uuid.uuid4()
    channel_id, private_channel_id = uuid.uuid4(), uuid.uuid4()
    file_message_id, voice_message_id, call_message_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    visible_post_id, private_post_id = uuid.uuid4(), uuid.uuid4()

    engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False, autoflush=False)() as db:
            user = User(
                id=user_id,
                email=f"{user_id}@search-test.invalid",
                password_hash="test",
                full_name="Search Tester",
            )
            other_user = User(
                id=other_user_id,
                email=f"{other_user_id}@search-test.invalid",
                password_hash="test",
                full_name="Private Tester",
            )
            conversation = Conversation(id=conversation_id)
            private_conversation = Conversation(id=private_conversation_id)
            visible_channel = Channel(
                id=channel_id,
                owner_id=user_id,
                name="Visible search channel",
                slug=f"visible-{channel_id}",
                is_public=False,
            )
            private_channel = Channel(
                id=private_channel_id,
                owner_id=other_user_id,
                name="Private search channel",
                slug=f"private-{private_channel_id}",
                is_public=False,
            )
            file_message = Message(
                id=file_message_id,
                conversation_id=conversation_id,
                sender_id=user_id,
                message_type="file",
                media_filename="ceremony-itinerary.pdf",
            )
            voice_message = Message(
                id=voice_message_id,
                conversation_id=conversation_id,
                sender_id=user_id,
                message_type="voice",
                media_filename="voice-note.webm",
                transcript_text="ceremony soundcheck",
                duration_seconds=10,
            )
            call_message = Message(
                id=call_message_id,
                conversation_id=conversation_id,
                sender_id=user_id,
                message_type="call",
            )
            visible_post = ChannelPost(
                id=visible_post_id,
                channel_id=channel_id,
                sender_id=user_id,
                content="ceremony schedule for everyone",
            )
            private_post = ChannelPost(
                id=private_post_id,
                channel_id=private_channel_id,
                sender_id=other_user_id,
                content="ceremony private details",
            )
            recording = CallRecording(
                call_message_id=call_message_id,
                recording_user_id=user_id,
                media_key="search-test/recording.webm",
                upload_id="search-test-upload",
                content_type="audio/webm",
                consent_log=[],
                status="ready",
            )
            db.add_all([user, other_user, conversation, private_conversation])
            await db.flush()
            db.add_all([visible_channel, private_channel])
            await db.flush()
            db.add_all(
                [
                    ConversationParticipant(conversation_id=conversation_id, user_id=user_id),
                    ConversationParticipant(conversation_id=private_conversation_id, user_id=other_user_id),
                    ChannelMember(channel_id=channel_id, user_id=user_id, role="owner"),
                    ChannelMember(channel_id=private_channel_id, user_id=other_user_id, role="owner"),
                    file_message,
                    voice_message,
                    call_message,
                    Message(
                        conversation_id=private_conversation_id,
                        sender_id=other_user_id,
                        content="ceremony secret message",
                    ),
                    visible_post,
                    private_post,
                ]
            )
            await db.flush()
            db.add(recording)
            await db.flush()
            db.add(
                CallTranscript(
                    call_recording_id=recording.id,
                    full_text="ceremony vows and promises",
                    model="test-model",
                    status="ready",
                )
            )
            await db.flush()

            results = await _run_search(
                db, user, "ceremony", None, None, None, None, 20, 0, True
            )

            result_ids = {result["id"] for result in results}
            result_kinds = {result["kind"] for result in results}
            assert file_message_id in {uuid.UUID(value) for value in result_ids}
            assert voice_message_id in {uuid.UUID(value) for value in result_ids}
            assert call_message_id in {uuid.UUID(value) for value in result_ids}
            assert visible_post_id in {uuid.UUID(value) for value in result_ids}
            assert private_post_id not in {uuid.UUID(value) for value in result_ids}
            assert result_kinds == {"message", "call_transcript", "channel_post"}
            assert all("<mark>" in result["highlight"] for result in results)

            filename_results = await _run_search(
                db, user, "itinerary", None, None, None, None, 20, 0, False
            )
            assert filename_results[0]["id"] == str(file_message_id)

            page = await _run_search(db, user, "ceremony", None, None, None, None, 1, 0, True)
            next_page = await _run_search(db, user, "ceremony", None, None, None, None, 1, 1, True)
            assert len(page) == len(next_page) == 1
            assert page[0]["id"] != next_page[0]["id"]

            voice_message.transcript_text = "rehearsal anthem"
            await db.flush()
            ceremony_results = await _run_search(
                db, user, "ceremony", None, None, None, None, 20, 0, False
            )
            rehearsal_results = await _run_search(
                db, user, "rehearsal", None, None, None, None, 20, 0, False
            )
            assert voice_message_id not in {uuid.UUID(result["id"]) for result in ceremony_results}
            assert voice_message_id in {uuid.UUID(result["id"]) for result in rehearsal_results}
    finally:
        await engine.dispose()
