import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.database import get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.models import Status, StatusView, User
from app.routers.chat import _presigned_media_url, _storage_is_configured
from app.schemas import StatusAuthorGroupDTO, StatusCreateRequest, StatusDTO, StatusViewerDTO

router = APIRouter(prefix="/status", tags=["status"])


def _status_dto(
    status_item: Status,
    author: User,
    viewers: list[StatusViewerDTO] | None = None,
    media_url: str | None = None,
) -> StatusDTO:
    if status_item.media_key and media_url is None and _storage_is_configured():
        media_url = _presigned_media_url(status_item.media_key)
    viewers = viewers or []
    return StatusDTO(
        id=status_item.id,
        user_id=status_item.user_id,
        author_name=author.full_name,
        author_avatar_url=author.avatar_url,
        content_type=status_item.content_type,
        content=status_item.content,
        media_filename=status_item.media_filename,
        media_content_type=status_item.media_content_type,
        media_size=status_item.media_size,
        media_url=media_url,
        background_color=status_item.background_color,
        expires_at=status_item.expires_at,
        created_at=status_item.created_at,
        view_count=len(viewers),
        viewers=viewers,
    )


@router.get("", response_model=list[StatusAuthorGroupDTO])
async def list_statuses(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    result = await db.execute(
        select(Status, User)
        .join(User, User.id == Status.user_id)
        .where(Status.user_id != user.id, Status.expires_at > now)
        .order_by(Status.created_at)
    )
    rows = result.all()
    if not rows:
        return []

    status_ids = [status_item.id for status_item, _ in rows]
    viewed_ids = set(
        (
            await db.execute(
                select(StatusView.status_id).where(
                    StatusView.viewer_id == user.id,
                    StatusView.status_id.in_(status_ids),
                )
            )
        ).scalars()
    )
    grouped_rows: dict[uuid.UUID, list[tuple[Status, User]]] = defaultdict(list)
    for row in rows:
        grouped_rows[row[1].id].append(row)

    groups = []
    for author_id, author_rows in grouped_rows.items():
        author = author_rows[0][1]
        statuses = [_status_dto(status_item, author) for status_item, _ in author_rows]
        has_unseen = any(status_item.id not in viewed_ids for status_item, _ in author_rows)
        groups.append(
            StatusAuthorGroupDTO(
                user_id=author_id,
                full_name=author.full_name,
                avatar_url=author.avatar_url,
                statuses=statuses,
                has_unseen=has_unseen,
            )
        )
    groups.sort(
        key=lambda group: (
            group.has_unseen,
            max(status.created_at.timestamp() for status in group.statuses),
        ),
        reverse=True,
    )
    return groups


@router.get("/me", response_model=list[StatusDTO])
async def list_my_statuses(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    result = await db.execute(
        select(Status)
        .where(Status.user_id == user.id, Status.expires_at > now)
        .order_by(Status.created_at)
    )
    statuses = result.scalars().all()
    if not statuses:
        return []

    viewer_rows = await db.execute(
        select(StatusView, User)
        .join(User, User.id == StatusView.viewer_id)
        .where(StatusView.status_id.in_([item.id for item in statuses]))
        .order_by(StatusView.viewed_at)
    )
    viewers_by_status: dict[uuid.UUID, list[StatusViewerDTO]] = defaultdict(list)
    for view, viewer in viewer_rows:
        viewers_by_status[view.status_id].append(
            StatusViewerDTO(
                id=viewer.id,
                full_name=viewer.full_name,
                avatar_url=viewer.avatar_url,
                viewed_at=view.viewed_at,
            )
        )
    return [
        _status_dto(status_item, user, viewers_by_status.get(status_item.id, []))
        for status_item in statuses
    ]


@router.post("", response_model=StatusDTO, status_code=status.HTTP_201_CREATED)
async def create_status(
    payload: StatusCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    content = payload.content.strip() if payload.content else None
    if payload.content_type == "image":
        if not _storage_is_configured():
            raise AppError(503, "STORAGE_NOT_CONFIGURED", "Status image storage is not configured.")
        if not (payload.media_key or "").startswith(f"chat/{user.id}/") or ".." in (payload.media_key or ""):
            raise AppError(403, "INVALID_MEDIA_KEY", "You can only use images uploaded to your own storage.")
        media_url = _presigned_media_url(payload.media_key or "")
    else:
        media_url = None
    now = datetime.now(UTC)
    status_item = Status(
        user_id=user.id,
        content_type=payload.content_type,
        content=content,
        media_key=payload.media_key,
        media_filename=payload.media_filename,
        media_content_type=payload.media_content_type,
        media_size=payload.media_size,
        background_color=payload.background_color,
        expires_at=now + timedelta(hours=24),
        created_at=now,
    )
    db.add(status_item)
    await db.commit()
    await db.refresh(status_item)
    await connection_manager.broadcast(
        {"type": "status_update", "user_id": str(user.id)},
        exclude_user_id=user.id,
    )
    return _status_dto(status_item, user, media_url=media_url)


@router.post("/{status_id}/view")
async def view_status(
    status_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(UTC)
    result = await db.execute(select(Status).where(Status.id == status_id, Status.expires_at > now))
    status_item = result.scalar_one_or_none()
    if status_item is None:
        raise AppError(404, "STATUS_NOT_FOUND", "This status has expired or does not exist.")
    if status_item.user_id == user.id:
        return {"status_id": status_id, "viewed": False}

    statement = insert(StatusView).values(status_id=status_id, viewer_id=user.id, viewed_at=now)
    statement = statement.on_conflict_do_update(
        index_elements=[StatusView.status_id, StatusView.viewer_id],
        set_={"viewed_at": now},
    )
    await db.execute(statement)
    await db.commit()
    return {"status_id": status_id, "viewed": True, "viewed_at": now}


@router.delete("/{status_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_status(
    status_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Status).where(Status.id == status_id))
    status_item = result.scalar_one_or_none()
    if status_item is None or status_item.expires_at <= datetime.now(UTC):
        raise AppError(404, "STATUS_NOT_FOUND", "This status has expired or does not exist.")
    if status_item.user_id != user.id:
        raise AppError(403, "FORBIDDEN", "You can only delete your own statuses.")
    await db.delete(status_item)
    await db.commit()
    await connection_manager.broadcast(
        {"type": "status_update", "user_id": str(user.id)},
        exclude_user_id=user.id,
    )
