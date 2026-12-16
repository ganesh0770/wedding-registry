import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.limiter import limiter
from app.models import (
    CallRecording,
    CallTranscript,
    Channel,
    ChannelMember,
    ChannelPost,
    Conversation,
    ConversationParticipant,
    Message,
    MessageHidden,
    User,
)
from app.routers.chat import _message_dto
from app.schemas import SearchResultDTO

router = APIRouter(prefix="/search", tags=["search"])
HIGHLIGHT_OPTIONS = "StartSel=<mark>, StopSel=</mark>, MaxWords=35, MinWords=15"


def _validate_search(q: str, from_date: datetime | None, to_date: datetime | None) -> str:
    cleaned = q.strip()
    if not cleaned:
        raise AppError(422, "SEARCH_QUERY_REQUIRED", "Enter a search term.")
    if from_date and from_date.tzinfo is None:
        raise AppError(422, "INVALID_SEARCH_DATE", "The start date must include a timezone.")
    if to_date and to_date.tzinfo is None:
        raise AppError(422, "INVALID_SEARCH_DATE", "The end date must include a timezone.")
    if from_date and to_date and from_date > to_date:
        raise AppError(422, "INVALID_SEARCH_RANGE", "The start date must be before the end date.")
    return cleaned


def _message_conditions(
    user_id: uuid.UUID,
    ts_query: Any,
    conversation_id: uuid.UUID | None,
    sender_id: uuid.UUID | None,
    from_date: datetime | None,
    to_date: datetime | None,
) -> list[Any]:
    conditions = [
        ConversationParticipant.user_id == user_id,
        Message.deleted_at.is_(None),
        ~select(MessageHidden.message_id).where(
            MessageHidden.message_id == Message.id,
            MessageHidden.user_id == user_id,
        ).exists(),
        Message.search_vector.op("@@")(ts_query),
    ]
    if conversation_id:
        conditions.append(Message.conversation_id == conversation_id)
    if sender_id:
        conditions.append(Message.sender_id == sender_id)
    if from_date:
        conditions.append(Message.created_at >= from_date)
    if to_date:
        conditions.append(Message.created_at <= to_date)
    return conditions


async def _search_chat_messages(
    db: AsyncSession,
    user: User,
    q: str,
    conversation_id: uuid.UUID | None,
    sender_id: uuid.UUID | None,
    from_date: datetime | None,
    to_date: datetime | None,
    fetch_limit: int,
) -> list[tuple[dict[str, Any], float]]:
    ts_query = func.plainto_tsquery("simple", q)
    message_statement = (
        select(
            Message,
            User,
            Conversation,
            func.ts_headline(
                "simple",
                func.concat_ws(
                    " ",
                    Message.content,
                    func.regexp_replace(
                        func.coalesce(Message.media_filename, ""),
                        "[^[:alnum:]]+",
                        " ",
                        "g",
                    ),
                    Message.transcript_text,
                ),
                ts_query,
                HIGHLIGHT_OPTIONS,
            ).label("highlight"),
            func.ts_rank(Message.search_vector, ts_query).label("rank"),
        )
        .join(User, User.id == Message.sender_id)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .join(
            ConversationParticipant,
            and_(
                ConversationParticipant.conversation_id == Message.conversation_id,
                ConversationParticipant.user_id == user.id,
            ),
        )
        .where(
            *_message_conditions(user.id, ts_query, conversation_id, sender_id, from_date, to_date)
        )
        .order_by(func.ts_rank(Message.search_vector, ts_query).desc(), Message.created_at.desc(), Message.id.desc())
        .limit(fetch_limit)
    )
    rows = (await db.execute(message_statement)).all()
    results: list[tuple[dict[str, Any], float]] = []
    for message, sender, conversation, highlight, rank in rows:
        result = SearchResultDTO(
            kind="message",
            id=message.id,
            conversation_id=message.conversation_id,
            channel_id=None,
            sender_id=sender.id,
            sender_name=sender.full_name,
            conversation_name=conversation.name,
            channel_name=None,
            created_at=message.created_at,
            highlight=highlight,
            media_filename=message.media_filename,
            message=_message_dto(message, sender),
        )
        results.append((result.model_dump(mode="json"), float(rank or 0)))

    transcript_conditions = [
        ConversationParticipant.user_id == user.id,
        Message.deleted_at.is_(None),
        ~select(MessageHidden.message_id).where(
            MessageHidden.message_id == Message.id,
            MessageHidden.user_id == user.id,
        ).exists(),
        CallRecording.deleted_at.is_(None),
        CallTranscript.status == "ready",
        CallTranscript.search_vector.op("@@")(ts_query),
    ]
    if conversation_id:
        transcript_conditions.append(Message.conversation_id == conversation_id)
    if sender_id:
        transcript_conditions.append(Message.sender_id == sender_id)
    if from_date:
        transcript_conditions.append(Message.created_at >= from_date)
    if to_date:
        transcript_conditions.append(Message.created_at <= to_date)
    transcript_statement = (
        select(
            CallRecording,
            Message,
            User,
            Conversation,
            CallTranscript,
            func.ts_headline("simple", CallTranscript.full_text, ts_query, HIGHLIGHT_OPTIONS).label("highlight"),
            func.ts_rank(CallTranscript.search_vector, ts_query).label("rank"),
        )
        .join(CallTranscript, CallTranscript.call_recording_id == CallRecording.id)
        .join(Message, Message.id == CallRecording.call_message_id)
        .join(User, User.id == Message.sender_id)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .join(
            ConversationParticipant,
            and_(
                ConversationParticipant.conversation_id == Message.conversation_id,
                ConversationParticipant.user_id == user.id,
            ),
        )
        .where(*transcript_conditions)
        .order_by(
            func.ts_rank(CallTranscript.search_vector, ts_query).desc(),
            Message.created_at.desc(),
            Message.id.desc(),
        )
        .limit(fetch_limit)
    )
    transcript_rows = (await db.execute(transcript_statement)).all()
    for _, message, sender, conversation, _, highlight, rank in transcript_rows:
        result = SearchResultDTO(
            kind="call_transcript",
            id=message.id,
            conversation_id=message.conversation_id,
            channel_id=None,
            sender_id=sender.id,
            sender_name=sender.full_name,
            conversation_name=conversation.name,
            channel_name=None,
            created_at=message.created_at,
            highlight=highlight,
            message=_message_dto(message, sender),
        )
        results.append((result.model_dump(mode="json"), float(rank or 0)))
    return results


async def _search_channel_posts(
    db: AsyncSession,
    user: User,
    q: str,
    sender_id: uuid.UUID | None,
    from_date: datetime | None,
    to_date: datetime | None,
    fetch_limit: int,
) -> list[tuple[dict[str, Any], float]]:
    ts_query = func.plainto_tsquery("simple", q)
    conditions = [
        ChannelMember.user_id == user.id,
        ChannelMember.is_banned.is_(False),
        ChannelPost.deleted_at.is_(None),
        ChannelPost.search_vector.op("@@")(ts_query),
    ]
    if sender_id:
        conditions.append(ChannelPost.sender_id == sender_id)
    if from_date:
        conditions.append(ChannelPost.created_at >= from_date)
    if to_date:
        conditions.append(ChannelPost.created_at <= to_date)
    statement = (
        select(
            ChannelPost,
            User,
            Channel,
            func.ts_headline("simple", ChannelPost.content, ts_query, HIGHLIGHT_OPTIONS).label("highlight"),
            func.ts_rank(ChannelPost.search_vector, ts_query).label("rank"),
        )
        .join(User, User.id == ChannelPost.sender_id)
        .join(Channel, Channel.id == ChannelPost.channel_id)
        .join(
            ChannelMember,
            and_(
                ChannelMember.channel_id == ChannelPost.channel_id,
                ChannelMember.user_id == user.id,
            ),
        )
        .where(*conditions)
        .order_by(
            func.ts_rank(ChannelPost.search_vector, ts_query).desc(),
            ChannelPost.created_at.desc(),
            ChannelPost.id.desc(),
        )
        .limit(fetch_limit)
    )
    rows = (await db.execute(statement)).all()
    return [
        (
            SearchResultDTO(
                kind="channel_post",
                id=post.id,
                conversation_id=None,
                channel_id=channel.id,
                sender_id=sender.id,
                sender_name=sender.full_name,
                conversation_name=None,
                channel_name=channel.name,
                created_at=post.created_at,
                highlight=highlight,
            ).model_dump(mode="json"),
            float(rank or 0),
        )
        for post, sender, channel, highlight, rank in rows
    ]


async def _run_search(
    db: AsyncSession,
    user: User,
    query: str,
    conversation_id: uuid.UUID | None,
    sender_id: uuid.UUID | None,
    from_date: datetime | None,
    to_date: datetime | None,
    limit: int,
    offset: int,
    include_channels: bool,
) -> list[dict[str, Any]]:
    q = _validate_search(query, from_date, to_date)
    fetch_limit = limit + offset
    results = await _search_chat_messages(
        db, user, q, conversation_id, sender_id, from_date, to_date, fetch_limit
    )
    if include_channels and conversation_id is None:
        results.extend(
            await _search_channel_posts(db, user, q, sender_id, from_date, to_date, fetch_limit)
        )
    results.sort(
        key=lambda item: (
            item[1],
            item[0]["created_at"],
            item[0]["id"],
        ),
        reverse=True,
    )
    return [result for result, _ in results[offset : offset + limit]]


@router.get("/messages", response_model=list[SearchResultDTO])
@limiter.limit("30/minute")
async def search_messages(
    request: Request,
    q: str = Query(min_length=1, max_length=200),
    conversation_id: uuid.UUID | None = None,
    sender_id: uuid.UUID | None = None,
    from_date: datetime | None = Query(default=None, alias="from"),
    to_date: datetime | None = Query(default=None, alias="to"),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=1000),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _run_search(
        db, user, q, conversation_id, sender_id, from_date, to_date, limit, offset, False
    )


@router.get("/global", response_model=list[SearchResultDTO])
@limiter.limit("30/minute")
async def search_global(
    request: Request,
    q: str = Query(min_length=1, max_length=200),
    conversation_id: uuid.UUID | None = None,
    sender_id: uuid.UUID | None = None,
    from_date: datetime | None = Query(default=None, alias="from"),
    to_date: datetime | None = Query(default=None, alias="to"),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=1000),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _run_search(
        db, user, q, conversation_id, sender_id, from_date, to_date, limit, offset, True
    )
