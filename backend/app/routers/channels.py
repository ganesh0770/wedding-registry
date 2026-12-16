import asyncio
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.models import Channel, ChannelMember, ChannelPost, ChannelRead, User
from app.push_notifications import send_push_notification
from app.schemas import (
    ChannelCreateRequest,
    ChannelDTO,
    ChannelMemberDTO,
    ChannelPostCreateRequest,
    ChannelPostDTO,
)

router = APIRouter(prefix="/channels", tags=["channels"])
logger = logging.getLogger(__name__)
_push_fanout_limit = asyncio.Semaphore(20)


def is_admin(user: User, channel: Channel, membership: ChannelMember | None) -> bool:
    return user.id == channel.owner_id or bool(
        membership and not membership.is_banned and membership.role in ("owner", "admin")
    )


def can_post(user: User, channel: Channel, membership: ChannelMember | None) -> bool:
    return is_admin(user, channel, membership)


async def _membership(db: AsyncSession, channel_id: uuid.UUID, user_id: uuid.UUID) -> ChannelMember | None:
    result = await db.execute(
        select(ChannelMember).where(
            ChannelMember.channel_id == channel_id,
            ChannelMember.user_id == user_id,
        )
    )
    return result.scalar_one_or_none()


async def _require_member(db: AsyncSession, channel_id: uuid.UUID, user_id: uuid.UUID) -> ChannelMember:
    membership = await _membership(db, channel_id, user_id)
    if membership is None or membership.is_banned:
        raise AppError(403, "NOT_A_CHANNEL_MEMBER", "Subscribe to this channel to view its posts.")
    return membership


async def _require_channel(db: AsyncSession, channel_id: uuid.UUID) -> Channel:
    channel = await db.get(Channel, channel_id)
    if channel is None:
        raise AppError(404, "CHANNEL_NOT_FOUND", "This channel does not exist.")
    return channel


def _post_dto(post: ChannelPost, sender: User) -> ChannelPostDTO:
    return ChannelPostDTO(
        id=post.id,
        channel_id=post.channel_id,
        sender_id=post.sender_id,
        sender_name=sender.full_name,
        content=post.content,
        media_key=post.media_key,
        parent_post_id=post.parent_post_id,
        created_at=post.created_at,
        deleted_at=post.deleted_at,
    )


async def _channel_dtos(db: AsyncSession, user: User, rows: list[tuple[Channel, int, str | None]]) -> list[ChannelDTO]:
    channel_ids = [channel.id for channel, _, _ in rows]
    memberships = (
        await db.execute(
            select(ChannelMember).where(
                ChannelMember.channel_id.in_(channel_ids),
                ChannelMember.user_id == user.id,
            )
        )
    ).scalars()
    membership_by_channel = {membership.channel_id: membership for membership in memberships}
    unread_rows = await db.execute(
        select(ChannelPost.channel_id, func.count(ChannelPost.id))
        .join(
            ChannelMember,
            and_(
                ChannelMember.channel_id == ChannelPost.channel_id,
                ChannelMember.user_id == user.id,
                ChannelMember.is_banned.is_(False),
            ),
        )
        .outerjoin(
            ChannelRead,
            and_(
                ChannelRead.channel_id == ChannelMember.channel_id,
                ChannelRead.user_id == ChannelMember.user_id,
            ),
        )
        .where(
            ChannelPost.channel_id.in_(channel_ids),
            ChannelPost.deleted_at.is_(None),
            ChannelPost.created_at > func.coalesce(ChannelRead.last_read_at, ChannelMember.joined_at),
        )
        .group_by(ChannelPost.channel_id)
    )
    unread_by_channel = dict(unread_rows.all())
    return [
        ChannelDTO(
            id=channel.id,
            name=channel.name,
            slug=channel.slug,
            description=channel.description,
            is_public=channel.is_public,
            owner_id=channel.owner_id,
            icon_url=channel.icon_url,
            created_at=channel.created_at,
            last_post_at=channel.last_post_at,
            subscriber_count=subscriber_count,
            last_post_preview=preview[:180] if preview else None,
            is_member=bool(membership_by_channel.get(channel.id) and not membership_by_channel[channel.id].is_banned),
            is_admin=is_admin(user, channel, membership_by_channel.get(channel.id)),
            unread_count=unread_by_channel.get(channel.id, 0),
        )
        for channel, subscriber_count, preview in rows
    ]


async def _slug_for_name(db: AsyncSession, name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:120] or "channel"
    candidate = slug
    while (
        await db.execute(select(Channel.id).where(Channel.slug == candidate).limit(1))
    ).scalar_one_or_none():
        candidate = f"{slug[:120]}-{uuid.uuid4().hex[:8]}"
    return candidate


async def _fanout_channel_post(channel_id: uuid.UUID, post_id: uuid.UUID) -> None:
    try:
        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(
                    select(ChannelPost, User, Channel)
                    .join(User, User.id == ChannelPost.sender_id)
                    .join(Channel, Channel.id == ChannelPost.channel_id)
                    .where(ChannelPost.id == post_id, ChannelPost.channel_id == channel_id)
                )
            ).one_or_none()
            if row is None:
                return
            post, sender, channel = row
            dto = _post_dto(post, sender).model_dump(mode="json")
            recipients = list(
                (
                    await db.execute(
                        select(ChannelMember.user_id).where(
                            ChannelMember.channel_id == channel_id,
                            ChannelMember.user_id != sender.id,
                            ChannelMember.is_banned.is_(False),
                        )
                    )
                ).scalars()
            )
            title = f"New post in {channel.name[:100]}"
            notification_url = f"/channels/{channel.id}"

        payload = {
            "type": "channel_post",
            "channel_id": str(channel_id),
            "post": dto,
        }

        async def deliver(user_id: uuid.UUID) -> None:
            try:
                if connection_manager.is_online(user_id):
                    await connection_manager.send_to_user(user_id, payload)
                    return
                if not settings.VAPID_PUBLIC_KEY or not settings.VAPID_PRIVATE_KEY:
                    return
                now = datetime.now(UTC)
                async with _push_fanout_limit:
                    async with AsyncSessionLocal() as push_db:
                        eligible = await push_db.execute(
                            update(ChannelMember)
                            .where(
                                ChannelMember.channel_id == channel_id,
                                ChannelMember.user_id == user_id,
                                ChannelMember.is_banned.is_(False),
                                or_(
                                    ChannelMember.last_push_at.is_(None),
                                    ChannelMember.last_push_at <= now - timedelta(minutes=5),
                                ),
                            )
                            .values(last_push_at=now)
                            .returning(ChannelMember.user_id)
                        )
                        if eligible.scalar_one_or_none() is None:
                            return
                        await push_db.commit()
                        await send_push_notification(
                            push_db,
                            user_id,
                            title=title,
                            body="Open EverGift to read the latest update.",
                            url=notification_url,
                        )
            except Exception:
                logger.exception("Could not send channel notification to user %s.", user_id)

        for start in range(0, len(recipients), 100):
            await asyncio.gather(*(deliver(user_id) for user_id in recipients[start : start + 100]))
    except Exception:
        logger.exception("Could not fan out channel post %s.", post_id)


async def _broadcast_channel_event(channel_id: uuid.UUID, event: dict) -> None:
    async with AsyncSessionLocal() as db:
        recipients = (
            await db.execute(
                select(ChannelMember.user_id).where(
                    ChannelMember.channel_id == channel_id,
                    ChannelMember.is_banned.is_(False),
                )
            )
        ).scalars()
        recipient_ids = list(recipients)
    await asyncio.gather(*(connection_manager.send_to_user(user_id, event) for user_id in recipient_ids))


@router.get("", response_model=list[ChannelDTO])
async def list_channels(
    query: str = Query(default="", max_length=80),
    sort: str = Query(default="recent", pattern="^(recent|popular)$"),
    mine: bool = False,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    subscriber_count = (
        select(func.count(ChannelMember.user_id))
        .where(ChannelMember.channel_id == Channel.id, ChannelMember.is_banned.is_(False))
        .correlate(Channel)
        .scalar_subquery()
    )
    latest_preview = (
        select(ChannelPost.content)
        .where(ChannelPost.channel_id == Channel.id, ChannelPost.deleted_at.is_(None))
        .order_by(ChannelPost.created_at.desc(), ChannelPost.id.desc())
        .limit(1)
        .correlate(Channel)
        .scalar_subquery()
    )
    statement = select(Channel, subscriber_count, latest_preview)
    if mine:
        statement = statement.join(
            ChannelMember,
            and_(
                ChannelMember.channel_id == Channel.id,
                ChannelMember.user_id == user.id,
                ChannelMember.is_banned.is_(False),
            ),
        )
    else:
        statement = statement.where(Channel.is_public.is_(True))
    cleaned_query = query.strip()
    if cleaned_query:
        pattern = f"%{cleaned_query}%"
        statement = statement.where(
            or_(Channel.name.ilike(pattern), Channel.slug.ilike(pattern), Channel.description.ilike(pattern))
        )
    if sort == "popular":
        statement = statement.order_by(subscriber_count.desc(), Channel.created_at.desc())
    else:
        statement = statement.order_by(Channel.last_post_at.desc().nullslast(), Channel.created_at.desc())
    rows = (await db.execute(statement.limit(limit).offset(offset))).all()
    return await _channel_dtos(db, user, rows)


@router.post("", response_model=ChannelDTO, status_code=201)
async def create_channel(
    payload: ChannelCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    owner_id = user.id
    for attempt in range(3):
        channel = Channel(
            name=payload.name.strip(),
            slug=await _slug_for_name(db, payload.name),
            description=payload.description.strip() if payload.description else None,
            is_public=payload.is_public,
            owner_id=owner_id,
            icon_url=payload.icon_url,
            created_at=now,
        )
        db.add(channel)
        try:
            await db.flush()
            break
        except IntegrityError as error:
            await db.rollback()
            if getattr(error.orig, "constraint_name", None) != "uq_channels_slug":
                raise
            await db.refresh(user)
            if attempt == 2:
                raise AppError(
                    409,
                    "CHANNEL_SLUG_CONFLICT",
                    "Could not reserve a unique channel slug. Please retry.",
                ) from error
    db.add(ChannelMember(channel_id=channel.id, user_id=owner_id, role="owner", joined_at=now))
    db.add(ChannelRead(channel_id=channel.id, user_id=owner_id, last_read_at=now))
    await db.commit()
    await db.refresh(channel)
    return (await _channel_dtos(db, user, [(channel, 1, None)]))[0]


@router.get("/{channel_id}", response_model=ChannelDTO)
async def get_channel(
    channel_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    count = await db.execute(
        select(func.count(ChannelMember.user_id)).where(
            ChannelMember.channel_id == channel.id,
            ChannelMember.is_banned.is_(False),
        )
    )
    preview = await db.execute(
        select(ChannelPost.content)
        .where(ChannelPost.channel_id == channel.id, ChannelPost.deleted_at.is_(None))
        .order_by(ChannelPost.created_at.desc(), ChannelPost.id.desc())
        .limit(1)
    )
    return (
        await _channel_dtos(
            db,
            user,
            [(channel, count.scalar_one(), preview.scalar_one_or_none())],
        )
    )[0]


@router.post("/{channel_id}/subscribe")
async def subscribe_to_channel(
    channel_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_channel(db, channel_id)
    membership = await _membership(db, channel_id, user.id)
    if membership and membership.is_banned:
        raise AppError(403, "CHANNEL_BANNED", "You cannot subscribe to this channel.")
    if membership:
        return {"subscribed": True}

    now = datetime.now(UTC)
    await db.execute(
        insert(ChannelMember)
        .values(channel_id=channel_id, user_id=user.id, role="member", joined_at=now)
        .on_conflict_do_nothing(index_elements=["channel_id", "user_id"])
    )
    await db.execute(
        insert(ChannelRead)
        .values(channel_id=channel_id, user_id=user.id, last_read_at=now)
        .on_conflict_do_nothing(index_elements=["channel_id", "user_id"])
    )
    await db.commit()
    return {"subscribed": True}


@router.post("/{channel_id}/unsubscribe")
async def unsubscribe_from_channel(
    channel_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    if channel.owner_id == user.id:
        raise AppError(409, "CHANNEL_OWNER_CANNOT_LEAVE", "Transfer ownership before leaving this channel.")
    membership = await _membership(db, channel_id, user.id)
    if membership and membership.is_banned:
        raise AppError(403, "CHANNEL_BANNED", "You cannot unsubscribe from a banned channel membership.")
    await db.execute(
        delete(ChannelMember).where(
            ChannelMember.channel_id == channel_id,
            ChannelMember.user_id == user.id,
        )
    )
    await db.commit()
    asyncio.create_task(
        _broadcast_channel_event(
            channel_id,
            {
                "type": "channel_update",
                "channel_id": str(channel_id),
                "action": "member_removed",
                "user_id": str(user.id),
            },
        )
    )
    return {"subscribed": False}


@router.get("/{channel_id}/posts", response_model=list[ChannelPostDTO])
async def list_channel_posts(
    channel_id: uuid.UUID,
    before: datetime | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_channel(db, channel_id)
    await _require_member(db, channel_id, user.id)
    statement = (
        select(ChannelPost, User)
        .join(User, User.id == ChannelPost.sender_id)
        .where(ChannelPost.channel_id == channel_id, ChannelPost.deleted_at.is_(None))
    )
    if before:
        statement = statement.where(ChannelPost.created_at < before)
    rows = (
        await db.execute(statement.order_by(ChannelPost.created_at.desc(), ChannelPost.id.desc()).limit(limit))
    ).all()
    return [_post_dto(post, sender) for post, sender in reversed(rows)]


@router.get("/{channel_id}/posts/{post_id}", response_model=ChannelPostDTO)
async def get_channel_post(
    channel_id: uuid.UUID,
    post_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_channel(db, channel_id)
    await _require_member(db, channel_id, user.id)
    row = (
        await db.execute(
            select(ChannelPost, User)
            .join(User, User.id == ChannelPost.sender_id)
            .where(
                ChannelPost.id == post_id,
                ChannelPost.channel_id == channel_id,
                ChannelPost.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        raise AppError(404, "CHANNEL_POST_NOT_FOUND", "This channel post is unavailable.")
    return _post_dto(*row)


@router.post("/{channel_id}/posts", response_model=ChannelPostDTO, status_code=201)
async def create_channel_post(
    channel_id: uuid.UUID,
    payload: ChannelPostCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    membership = await _require_member(db, channel_id, user.id)
    if not can_post(user, channel, membership):
        raise AppError(403, "CHANNEL_ADMIN_REQUIRED", "Only channel admins can publish posts.")
    if payload.media_key and (
        not payload.media_key.startswith(f"chat/{user.id}/") or ".." in payload.media_key
    ):
        raise AppError(403, "INVALID_MEDIA_KEY", "You can only attach files uploaded to your own chat storage.")
    if payload.parent_post_id:
        parent = await db.get(ChannelPost, payload.parent_post_id)
        if parent is None or parent.channel_id != channel_id or parent.deleted_at is not None:
            raise AppError(404, "PARENT_POST_NOT_FOUND", "The post being replied to is unavailable.")

    now = datetime.now(UTC)
    post = ChannelPost(
        channel_id=channel_id,
        sender_id=user.id,
        content=payload.content,
        media_key=payload.media_key,
        parent_post_id=payload.parent_post_id,
        created_at=now,
    )
    channel.last_post_at = now
    db.add(post)
    await db.commit()
    await db.refresh(post)
    asyncio.create_task(_fanout_channel_post(channel_id, post.id))
    return _post_dto(post, user)


@router.delete("/{channel_id}/posts/{post_id}")
async def delete_channel_post(
    channel_id: uuid.UUID,
    post_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    membership = await _require_member(db, channel_id, user.id)
    if not is_admin(user, channel, membership):
        raise AppError(403, "CHANNEL_ADMIN_REQUIRED", "Only channel admins can delete posts.")
    post = await db.get(ChannelPost, post_id)
    if post is None or post.channel_id != channel_id or post.deleted_at is not None:
        raise AppError(404, "CHANNEL_POST_NOT_FOUND", "This post does not exist.")
    post.deleted_at = datetime.now(UTC)
    if channel.last_post_at == post.created_at:
        latest_post = await db.execute(
            select(ChannelPost.created_at)
            .where(
                ChannelPost.channel_id == channel_id,
                ChannelPost.deleted_at.is_(None),
                ChannelPost.id != post_id,
            )
            .order_by(ChannelPost.created_at.desc(), ChannelPost.id.desc())
            .limit(1)
        )
        channel.last_post_at = latest_post.scalar_one_or_none()
    await db.commit()
    asyncio.create_task(
        _broadcast_channel_event(
            channel_id,
            {"type": "channel_post_deleted", "channel_id": str(channel_id), "post_id": str(post_id)},
        )
    )
    return {"deleted": True}


@router.post("/{channel_id}/read")
async def mark_channel_read(
    channel_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_channel(db, channel_id)
    await _require_member(db, channel_id, user.id)
    read_at = datetime.now(UTC)
    await db.execute(
        insert(ChannelRead)
        .values(channel_id=channel_id, user_id=user.id, last_read_at=read_at)
        .on_conflict_do_update(
            index_elements=["channel_id", "user_id"],
            set_={"last_read_at": read_at},
        )
    )
    await db.commit()
    return {"channel_id": channel_id, "last_read_at": read_at}


@router.get("/{channel_id}/members", response_model=list[ChannelMemberDTO])
async def list_channel_members(
    channel_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    membership = await _membership(db, channel_id, user.id)
    if not is_admin(user, channel, membership):
        raise AppError(403, "CHANNEL_ADMIN_REQUIRED", "Only channel admins can manage members.")
    rows = await db.execute(
        select(ChannelMember, User)
        .join(User, User.id == ChannelMember.user_id)
        .where(ChannelMember.channel_id == channel_id)
        .order_by(ChannelMember.joined_at)
    )
    return [
        ChannelMemberDTO(
            user_id=member.user_id,
            full_name=member_user.full_name,
            role=member.role,
            is_banned=member.is_banned,
            joined_at=member.joined_at,
        )
        for member, member_user in rows
    ]


@router.delete("/{channel_id}/members/{member_id}")
async def remove_channel_member(
    channel_id: uuid.UUID,
    member_id: uuid.UUID,
    ban: bool = False,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    membership = await _membership(db, channel_id, user.id)
    if not is_admin(user, channel, membership):
        raise AppError(403, "CHANNEL_ADMIN_REQUIRED", "Only channel admins can manage members.")
    target = await _membership(db, channel_id, member_id)
    if target is None:
        return {"removed": False, "banned": False}
    if target.role == "owner":
        raise AppError(409, "CANNOT_REMOVE_OWNER", "Channel ownership cannot be removed.")
    if ban:
        target.is_banned = True
    else:
        await db.delete(target)
    await db.commit()
    asyncio.create_task(
        _broadcast_channel_event(
            channel_id,
            {
                "type": "channel_update",
                "channel_id": str(channel_id),
                "action": "member_removed",
                "user_id": str(member_id),
            },
        )
    )
    return {"removed": True, "banned": ban}


@router.post("/{channel_id}/members/{member_id}/admin")
async def grant_channel_admin(
    channel_id: uuid.UUID,
    member_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    channel = await _require_channel(db, channel_id)
    if channel.owner_id != user.id:
        raise AppError(403, "CHANNEL_OWNER_REQUIRED", "Only the channel owner can grant admin access.")
    target = await _membership(db, channel_id, member_id)
    if target is None or target.is_banned:
        raise AppError(404, "CHANNEL_MEMBER_NOT_FOUND", "This active channel member does not exist.")
    target.role = "admin"
    await db.commit()
    return {"user_id": member_id, "role": "admin"}
