import asyncio
import hashlib
import json
import logging
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import and_, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat_manager import connection_manager
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.limiter import limiter
from app.models import (
    BudgetCategory,
    BudgetItem,
    GiftItem,
    TodoReminder,
    User,
    VendorQuote,
    WeddingEvent,
    WeddingWorkspace,
    WorkspaceGuestAccess,
    WorkspaceInvite,
    WorkspaceMember,
    WorkspaceTodo,
    WorkspaceVendor,
)
from app.push_notifications import send_push_notification
from app.routers.chat import _ensure_direct_conversation, _openai_content_stream, _presigned_media_url
from app.schemas import StrictBase
from app.security import hash_password

router = APIRouter(prefix="/workspace", tags=["workspace"])
logger = logging.getLogger(__name__)


class TodoCreateRequest(StrictBase):
    workspace_id: uuid.UUID
    title: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=5000)
    assigned_to: uuid.UUID | None = None
    due_date: datetime | None = None
    status: Literal["open", "in_progress", "done"] = "open"

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A task title is required.")
        return value

    @field_validator("due_date")
    @classmethod
    def normalize_due_date(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Due dates must include a timezone.")
            return value.astimezone(UTC)
        return value


class TodoUpdateRequest(StrictBase):
    title: str | None = Field(default=None, min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=5000)
    assigned_to: uuid.UUID | None = None
    due_date: datetime | None = None
    status: Literal["open", "in_progress", "done"] | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("A task title is required.")
        return value

    @field_validator("due_date")
    @classmethod
    def normalize_due_date(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Due dates must include a timezone.")
            return value.astimezone(UTC)
        return value


class WorkspaceMemberRequest(StrictBase):
    wedding_id: uuid.UUID
    user_id: uuid.UUID
    role: Literal["partner", "planner"]


class BudgetCategoryCreateRequest(StrictBase):
    workspace_id: uuid.UUID
    name: str = Field(min_length=1, max_length=100)
    budget_limit_cents: int = Field(default=0, ge=0, le=2_000_000_000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A category name is required.")
        return value


class BudgetCategoryUpdateRequest(StrictBase):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    budget_limit_cents: int | None = Field(default=None, ge=0, le=2_000_000_000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("A category name is required.")
        return value


class BudgetItemCreateRequest(StrictBase):
    category_id: uuid.UUID
    label: str = Field(min_length=1, max_length=180)
    amount_cents: int = Field(ge=0, le=2_000_000_000)
    paid_at: datetime | None = None
    vendor_id: uuid.UUID | None = None
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A budget item label is required.")
        return value

    @field_validator("paid_at")
    @classmethod
    def normalize_paid_at(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Payment dates must include a timezone.")
            return value.astimezone(UTC)
        return value


class BudgetItemUpdateRequest(StrictBase):
    category_id: uuid.UUID | None = None
    label: str | None = Field(default=None, min_length=1, max_length=180)
    amount_cents: int | None = Field(default=None, ge=0, le=2_000_000_000)
    paid_at: datetime | None = None
    vendor_id: uuid.UUID | None = None
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("paid_at")
    @classmethod
    def normalize_paid_at(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Payment dates must include a timezone.")
            return value.astimezone(UTC)
        return value


class VendorCreateRequest(StrictBase):
    workspace_id: uuid.UUID
    name: str = Field(min_length=1, max_length=160)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(default=None, max_length=40)
    category: str = Field(min_length=1, max_length=80)
    website: str | None = Field(default=None, max_length=512)
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("name", "category")
    @classmethod
    def clean_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field is required.")
        return value


class VendorUpdateRequest(StrictBase):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(default=None, max_length=40)
    category: str | None = Field(default=None, min_length=1, max_length=80)
    website: str | None = Field(default=None, max_length=512)
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("name", "category")
    @classmethod
    def clean_required_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be empty.")
        return value


class VendorQuoteCreateRequest(StrictBase):
    amount_cents: int = Field(ge=0, le=2_000_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    status: Literal["pending", "accepted", "declined"] = "pending"
    pdf_media_key: str | None = Field(default=None, max_length=1024)

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.upper()


class VendorQuoteUpdateRequest(StrictBase):
    amount_cents: int | None = Field(default=None, ge=0, le=2_000_000_000)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    status: Literal["pending", "accepted", "declined"] | None = None
    pdf_media_key: str | None = Field(default=None, max_length=1024)

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        return value.upper() if value else value


class InviteAcceptRequest(StrictBase):
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=8, max_length=128)


class WorkspacePlanRequest(StrictBase):
    workspace_id: uuid.UUID
    question: str = Field(min_length=1, max_length=2000)

    @field_validator("question")
    @classmethod
    def clean_question(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Ask a planning question.")
        return value


async def _workspace_for_wedding(
    db: AsyncSession,
    wedding_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    manage: bool = True,
) -> tuple[WeddingWorkspace, WorkspaceMember, WeddingEvent]:
    wedding = await db.get(WeddingEvent, wedding_id)
    if wedding is None:
        raise AppError(404, "WEDDING_NOT_FOUND", "This wedding registry does not exist.")

    if wedding.owner_id == user_id:
        await db.execute(
            insert(WeddingWorkspace)
            .values(id=uuid.uuid4(), wedding_id=wedding.id)
            .on_conflict_do_nothing(index_elements=[WeddingWorkspace.wedding_id])
        )
        workspace_result = await db.execute(
            select(WeddingWorkspace).where(WeddingWorkspace.wedding_id == wedding.id)
        )
        workspace = workspace_result.scalar_one()
        await db.execute(
            insert(WorkspaceMember)
            .values(workspace_id=workspace.id, user_id=user_id, role="owner")
            .on_conflict_do_nothing(
                index_elements=[WorkspaceMember.workspace_id, WorkspaceMember.user_id]
            )
        )
        await db.commit()
    else:
        result = await db.execute(
            select(WeddingWorkspace, WorkspaceMember)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == WeddingWorkspace.id)
            .where(
                WeddingWorkspace.wedding_id == wedding.id,
                WorkspaceMember.user_id == user_id,
            )
        )
        row = result.one_or_none()
        if row is None:
            raise AppError(403, "NOT_A_WORKSPACE_MEMBER", "You do not have access to this planning workspace.")
        workspace, member = row
        if manage and member.role == "vendor":
            raise AppError(403, "VENDOR_CHAT_ONLY", "Vendor guest access is limited to the assigned chat.")
        return workspace, member, wedding

    member = await db.get(WorkspaceMember, (workspace.id, user_id))
    if member is None:
        raise AppError(403, "NOT_A_WORKSPACE_MEMBER", "You do not have access to this planning workspace.")
    if manage and member.role == "vendor":
        raise AppError(403, "VENDOR_CHAT_ONLY", "Vendor guest access is limited to the assigned chat.")
    return workspace, member, wedding


async def _workspace_by_id(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    manage: bool = True,
) -> tuple[WeddingWorkspace, WorkspaceMember, WeddingEvent]:
    workspace = await db.get(WeddingWorkspace, workspace_id)
    if workspace is None:
        raise AppError(404, "WORKSPACE_NOT_FOUND", "This planning workspace does not exist.")
    return await _workspace_for_wedding(db, workspace.wedding_id, user_id, manage=manage)


async def _send_workspace_update(workspace_id: uuid.UUID, entity: str, entity_id: uuid.UUID) -> None:
    async with AsyncSessionLocal() as db:
        member_ids = (
            await db.execute(
                select(WorkspaceMember.user_id).where(
                    WorkspaceMember.workspace_id == workspace_id,
                    WorkspaceMember.role != "vendor",
                )
            )
        ).scalars().all()
    event = {
        "type": "workspace_update",
        "workspace_id": str(workspace_id),
        "entity": entity,
        "entity_id": str(entity_id),
    }
    await asyncio.gather(*(connection_manager.send_to_user(member_id, event) for member_id in member_ids))


async def _validate_assignee(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    assigned_to: uuid.UUID | None,
) -> None:
    if assigned_to is None:
        return
    member = await db.get(WorkspaceMember, (workspace_id, assigned_to))
    user = await db.get(User, assigned_to)
    if member is None or member.role == "vendor" or user is None or user.is_workspace_guest:
        raise AppError(422, "INVALID_TODO_ASSIGNEE", "Tasks can only be assigned to planning workspace members.")


async def _todo_response(db: AsyncSession, todo: WorkspaceTodo) -> dict:
    assignee = await db.get(User, todo.assigned_to) if todo.assigned_to else None
    return {
        "id": todo.id,
        "workspace_id": todo.workspace_id,
        "title": todo.title,
        "description": todo.description,
        "assigned_to": todo.assigned_to,
        "assigned_to_name": assignee.full_name if assignee else None,
        "due_date": todo.due_date,
        "status": todo.status,
        "created_at": todo.created_at,
    }


async def _require_vendor(
    db: AsyncSession,
    vendor_id: uuid.UUID,
    user_id: uuid.UUID,
) -> tuple[WorkspaceVendor, WeddingWorkspace]:
    vendor = await db.get(WorkspaceVendor, vendor_id)
    if vendor is None:
        raise AppError(404, "VENDOR_NOT_FOUND", "This vendor does not exist.")
    workspace, _, _ = await _workspace_by_id(db, vendor.workspace_id, user_id)
    return vendor, workspace


def _quote_response(quote: VendorQuote) -> dict:
    media_url = None
    if quote.pdf_media_key and settings.R2_ACCOUNT_ID and settings.R2_ACCESS_KEY_ID and settings.R2_SECRET_ACCESS_KEY and settings.R2_BUCKET_NAME:
        media_url = _presigned_media_url(quote.pdf_media_key)
    return {
        "id": quote.id,
        "vendor_id": quote.vendor_id,
        "amount_cents": quote.amount_cents,
        "currency": quote.currency,
        "status": quote.status,
        "pdf_media_key": quote.pdf_media_key,
        "pdf_url": media_url,
        "created_at": quote.created_at,
    }


@router.get("/weddings")
async def list_workspaces(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    owned = list((await db.execute(select(WeddingEvent).where(WeddingEvent.owner_id == user.id))).scalars())
    workspaces: dict[uuid.UUID, dict] = {}
    for wedding in owned:
        workspace, member, _ = await _workspace_for_wedding(db, wedding.id, user.id, manage=False)
        workspaces[workspace.id] = {
            "workspace_id": workspace.id,
            "wedding_id": wedding.id,
            "couple_names": wedding.couple_names,
            "wedding_date": wedding.wedding_date,
            "role": member.role,
        }
    memberships = (
        await db.execute(
            select(WeddingWorkspace, WorkspaceMember, WeddingEvent)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == WeddingWorkspace.id)
            .join(WeddingEvent, WeddingEvent.id == WeddingWorkspace.wedding_id)
            .where(WorkspaceMember.user_id == user.id, WorkspaceMember.role != "vendor")
        )
    ).all()
    for workspace, member, wedding in memberships:
        workspaces[workspace.id] = {
            "workspace_id": workspace.id,
            "wedding_id": wedding.id,
            "couple_names": wedding.couple_names,
            "wedding_date": wedding.wedding_date,
            "role": member.role,
        }
    return sorted(workspaces.values(), key=lambda row: row["wedding_date"] or datetime.max.date())


@router.post("/members")
async def add_workspace_member(
    payload: WorkspaceMemberRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, member, _ = await _workspace_for_wedding(db, payload.wedding_id, user.id)
    if member.role != "owner":
        raise AppError(403, "OWNER_REQUIRED", "Only the wedding owner can add a planning partner or planner.")
    if payload.user_id == user.id:
        raise AppError(422, "INVALID_WORKSPACE_MEMBER", "The wedding owner cannot change their own workspace role.")
    new_user = await db.get(User, payload.user_id)
    if new_user is None or new_user.is_ai or new_user.is_workspace_guest:
        raise AppError(404, "MEMBER_NOT_FOUND", "This user cannot be added to the planning workspace.")
    await db.execute(
        insert(WorkspaceMember)
        .values(workspace_id=workspace.id, user_id=new_user.id, role=payload.role)
        .on_conflict_do_update(
            index_elements=[WorkspaceMember.workspace_id, WorkspaceMember.user_id],
            set_={"role": payload.role},
        )
    )
    await db.commit()
    await _send_workspace_update(workspace.id, "member", new_user.id)
    return {"workspace_id": workspace.id, "user_id": new_user.id, "role": payload.role}


@router.get("/members")
async def list_workspace_members(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, workspace_id, user.id, manage=False)
    rows = await db.execute(
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(
            WorkspaceMember.workspace_id == workspace.id,
            WorkspaceMember.role != "vendor",
            User.is_workspace_guest.is_(False),
        )
        .order_by(WorkspaceMember.role, User.full_name)
    )
    return [
        {"user_id": member.user_id, "full_name": member_user.full_name, "role": member.role}
        for member, member_user in rows
    ]


@router.get("/guest-chat")
async def get_guest_chat(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not user.is_workspace_guest:
        raise AppError(403, "GUEST_ONLY", "This route is only available to vendor guest accounts.")
    access = await db.get(WorkspaceGuestAccess, user.id)
    if access is None:
        raise AppError(403, "GUEST_ACCESS_REVOKED", "This vendor chat invitation is no longer active.")
    return {"conversation_id": access.conversation_id}


@router.get("/summary")
async def get_workspace_summary(
    wedding_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, wedding = await _workspace_for_wedding(db, wedding_id, user.id)
    task_counts = await db.execute(
        select(
            func.count(WorkspaceTodo.id).filter(WorkspaceTodo.status != "done"),
            func.count(WorkspaceTodo.id).filter(WorkspaceTodo.status == "done"),
            func.count(WorkspaceTodo.id).filter(
                and_(
                    WorkspaceTodo.status != "done",
                    WorkspaceTodo.due_date.is_not(None),
                    WorkspaceTodo.due_date <= datetime.now(UTC) + timedelta(days=7),
                )
            ),
        ).where(WorkspaceTodo.workspace_id == workspace.id)
    )
    open_tasks, completed_tasks, due_soon = task_counts.one()
    category_rows = await db.execute(
        select(
            BudgetCategory.id,
            BudgetCategory.name,
            BudgetCategory.budget_limit_cents,
            func.coalesce(func.sum(BudgetItem.amount_cents), 0),
            func.coalesce(func.sum(BudgetItem.amount_cents).filter(BudgetItem.paid_at.is_not(None)), 0),
        )
        .outerjoin(BudgetItem, BudgetItem.category_id == BudgetCategory.id)
        .where(BudgetCategory.workspace_id == workspace.id)
        .group_by(BudgetCategory.id)
        .order_by(BudgetCategory.name)
    )
    categories = [
        {
            "id": category_id,
            "name": name,
            "budget_limit_cents": budget_limit,
            "committed_cents": int(committed),
            "spent_cents": int(spent),
            "remaining_cents": max(0, budget_limit - int(spent)),
        }
        for category_id, name, budget_limit, committed, spent in category_rows
    ]
    vendors = await db.scalar(
        select(func.count(WorkspaceVendor.id)).where(WorkspaceVendor.workspace_id == workspace.id)
    )
    return {
        "workspace_id": workspace.id,
        "wedding_id": wedding.id,
        "couple_names": wedding.couple_names,
        "wedding_date": wedding.wedding_date,
        "open_tasks": open_tasks or 0,
        "completed_tasks": completed_tasks or 0,
        "due_soon": due_soon or 0,
        "vendor_count": vendors or 0,
        "budget_limit_cents": sum(item["budget_limit_cents"] for item in categories),
        "committed_cents": sum(item["committed_cents"] for item in categories),
        "spent_cents": sum(item["spent_cents"] for item in categories),
        "remaining_cents": sum(item["remaining_cents"] for item in categories),
        "categories": categories,
    }


@router.get("/todos")
async def list_todos(
    workspace_id: uuid.UUID,
    status: Literal["open", "in_progress", "done"] | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, workspace_id, user.id)
    statement = (
        select(WorkspaceTodo, User)
        .outerjoin(User, User.id == WorkspaceTodo.assigned_to)
        .where(WorkspaceTodo.workspace_id == workspace.id)
    )
    if status:
        statement = statement.where(WorkspaceTodo.status == status)
    rows = (await db.execute(statement.order_by(WorkspaceTodo.due_date.nulls_last(), WorkspaceTodo.created_at))).all()
    return [
        {
            "id": todo.id,
            "workspace_id": todo.workspace_id,
            "title": todo.title,
            "description": todo.description,
            "assigned_to": todo.assigned_to,
            "assigned_to_name": assignee.full_name if assignee else None,
            "due_date": todo.due_date,
            "status": todo.status,
            "created_at": todo.created_at,
        }
        for todo, assignee in rows
    ]


@router.post("/todos")
async def create_todo(
    payload: TodoCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, payload.workspace_id, user.id)
    await _validate_assignee(db, workspace.id, payload.assigned_to)
    todo = WorkspaceTodo(
        workspace_id=workspace.id,
        title=payload.title,
        description=payload.description,
        assigned_to=payload.assigned_to,
        due_date=payload.due_date,
        status=payload.status,
    )
    db.add(todo)
    await db.commit()
    response = await _todo_response(db, todo)
    await _send_workspace_update(workspace.id, "todo", todo.id)
    return response


@router.patch("/todos/{todo_id}")
async def update_todo(
    todo_id: uuid.UUID,
    payload: TodoUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    todo = await db.get(WorkspaceTodo, todo_id)
    if todo is None:
        raise AppError(404, "TODO_NOT_FOUND", "This task does not exist.")
    workspace, _, _ = await _workspace_by_id(db, todo.workspace_id, user.id)
    changes = payload.model_dump(exclude_unset=True)
    if "assigned_to" in changes:
        await _validate_assignee(db, workspace.id, changes["assigned_to"])
    for field, value in changes.items():
        setattr(todo, field, value)
    await db.commit()
    response = await _todo_response(db, todo)
    await _send_workspace_update(workspace.id, "todo", todo.id)
    return response


@router.delete("/todos/{todo_id}")
async def delete_todo(
    todo_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    todo = await db.get(WorkspaceTodo, todo_id)
    if todo is None:
        raise AppError(404, "TODO_NOT_FOUND", "This task does not exist.")
    workspace, _, _ = await _workspace_by_id(db, todo.workspace_id, user.id)
    await db.delete(todo)
    await db.commit()
    await _send_workspace_update(workspace.id, "todo", todo_id)
    return {"id": todo_id, "deleted": True}


@router.get("/budget/categories")
async def list_budget_categories(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, workspace_id, user.id)
    rows = await db.execute(
        select(
            BudgetCategory,
            func.coalesce(func.sum(BudgetItem.amount_cents), 0).label("committed_cents"),
            func.coalesce(func.sum(BudgetItem.amount_cents).filter(BudgetItem.paid_at.is_not(None)), 0).label("spent_cents"),
        )
        .outerjoin(BudgetItem, BudgetItem.category_id == BudgetCategory.id)
        .where(BudgetCategory.workspace_id == workspace.id)
        .group_by(BudgetCategory.id)
        .order_by(BudgetCategory.name)
    )
    return [
        {
            "id": category.id,
            "workspace_id": category.workspace_id,
            "name": category.name,
            "budget_limit_cents": category.budget_limit_cents,
            "committed_cents": int(committed),
            "spent_cents": int(spent),
            "remaining_cents": max(0, category.budget_limit_cents - int(spent)),
        }
        for category, committed, spent in rows
    ]


@router.post("/budget/categories")
async def create_budget_category(
    payload: BudgetCategoryCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, payload.workspace_id, user.id)
    category = BudgetCategory(
        workspace_id=workspace.id,
        name=payload.name.strip(),
        budget_limit_cents=payload.budget_limit_cents,
    )
    db.add(category)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_category", category.id)
    return {
        "id": category.id,
        "workspace_id": category.workspace_id,
        "name": category.name,
        "budget_limit_cents": category.budget_limit_cents,
    }


@router.patch("/budget/categories/{category_id}")
async def update_budget_category(
    category_id: uuid.UUID,
    payload: BudgetCategoryUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    category = await db.get(BudgetCategory, category_id)
    if category is None:
        raise AppError(404, "BUDGET_CATEGORY_NOT_FOUND", "This budget category does not exist.")
    workspace, _, _ = await _workspace_by_id(db, category.workspace_id, user.id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(category, field, value.strip() if field == "name" and value else value)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_category", category.id)
    return {"id": category.id, "name": category.name, "budget_limit_cents": category.budget_limit_cents}


@router.delete("/budget/categories/{category_id}")
async def delete_budget_category(
    category_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    category = await db.get(BudgetCategory, category_id)
    if category is None:
        raise AppError(404, "BUDGET_CATEGORY_NOT_FOUND", "This budget category does not exist.")
    workspace, _, _ = await _workspace_by_id(db, category.workspace_id, user.id)
    await db.delete(category)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_category", category_id)
    return {"id": category_id, "deleted": True}


async def _category_for_workspace(
    db: AsyncSession, category_id: uuid.UUID, user_id: uuid.UUID
) -> tuple[BudgetCategory, WeddingWorkspace]:
    category = await db.get(BudgetCategory, category_id)
    if category is None:
        raise AppError(404, "BUDGET_CATEGORY_NOT_FOUND", "This budget category does not exist.")
    workspace, _, _ = await _workspace_by_id(db, category.workspace_id, user_id)
    return category, workspace


@router.get("/budget/items")
async def list_budget_items(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, workspace_id, user.id)
    rows = await db.execute(
        select(BudgetItem, BudgetCategory, WorkspaceVendor)
        .join(BudgetCategory, BudgetCategory.id == BudgetItem.category_id)
        .outerjoin(WorkspaceVendor, WorkspaceVendor.id == BudgetItem.vendor_id)
        .where(BudgetCategory.workspace_id == workspace.id)
        .order_by(BudgetCategory.name, BudgetItem.label)
    )
    return [
        {
            "id": item.id,
            "category_id": category.id,
            "category_name": category.name,
            "label": item.label,
            "amount_cents": item.amount_cents,
            "paid_at": item.paid_at,
            "vendor_id": item.vendor_id,
            "vendor_name": vendor.name if vendor else None,
            "notes": item.notes,
        }
        for item, category, vendor in rows
    ]


@router.post("/budget/items")
async def create_budget_item(
    payload: BudgetItemCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    category, workspace = await _category_for_workspace(db, payload.category_id, user.id)
    if payload.vendor_id:
        vendor = await db.get(WorkspaceVendor, payload.vendor_id)
        if vendor is None or vendor.workspace_id != workspace.id:
            raise AppError(422, "INVALID_VENDOR", "Select a vendor from this workspace.")
    item = BudgetItem(
        category_id=category.id,
        label=payload.label,
        amount_cents=payload.amount_cents,
        paid_at=payload.paid_at,
        vendor_id=payload.vendor_id,
        notes=payload.notes,
    )
    db.add(item)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_item", item.id)
    return {"id": item.id, "category_id": item.category_id, "label": item.label, "amount_cents": item.amount_cents}


@router.patch("/budget/items/{item_id}")
async def update_budget_item(
    item_id: uuid.UUID,
    payload: BudgetItemUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(BudgetItem, item_id)
    if item is None:
        raise AppError(404, "BUDGET_ITEM_NOT_FOUND", "This budget item does not exist.")
    current_category, workspace = await _category_for_workspace(db, item.category_id, user.id)
    changes = payload.model_dump(exclude_unset=True)
    if "category_id" in changes and changes["category_id"] is None:
        raise AppError(422, "INVALID_BUDGET_CATEGORY", "A budget item must belong to a category.")
    category_id = changes.get("category_id", current_category.id)
    if category_id:
        new_category, new_workspace = await _category_for_workspace(db, category_id, user.id)
        if new_workspace.id != workspace.id:
            raise AppError(422, "INVALID_BUDGET_CATEGORY", "Budget items must stay in the same workspace.")
        changes["category_id"] = new_category.id
    if "vendor_id" in changes and changes["vendor_id"] is not None:
        vendor = await db.get(WorkspaceVendor, changes["vendor_id"])
        if vendor is None or vendor.workspace_id != workspace.id:
            raise AppError(422, "INVALID_VENDOR", "Select a vendor from this workspace.")
    for field, value in changes.items():
        setattr(item, field, value)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_item", item.id)
    return {"id": item.id, "category_id": item.category_id, "label": item.label, "amount_cents": item.amount_cents}


@router.delete("/budget/items/{item_id}")
async def delete_budget_item(
    item_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.get(BudgetItem, item_id)
    if item is None:
        raise AppError(404, "BUDGET_ITEM_NOT_FOUND", "This budget item does not exist.")
    category = await db.get(BudgetCategory, item.category_id)
    if category is None:
        raise AppError(404, "BUDGET_CATEGORY_NOT_FOUND", "This budget category does not exist.")
    workspace, _, _ = await _workspace_by_id(db, category.workspace_id, user.id)
    await db.delete(item)
    await db.commit()
    await _send_workspace_update(workspace.id, "budget_item", item_id)
    return {"id": item_id, "deleted": True}


@router.get("/vendors")
async def list_vendors(
    workspace_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, workspace_id, user.id)
    vendors = list(
        (
            await db.execute(
                select(WorkspaceVendor)
                .where(WorkspaceVendor.workspace_id == workspace.id)
                .order_by(WorkspaceVendor.name)
            )
        ).scalars()
    )
    results = []
    for vendor in vendors:
        quotes = list(
            (
                await db.execute(
                    select(VendorQuote).where(VendorQuote.vendor_id == vendor.id).order_by(VendorQuote.created_at.desc())
                )
            ).scalars()
        )
        results.append(
            {
                "id": vendor.id,
                "workspace_id": vendor.workspace_id,
                "name": vendor.name,
                "contact_email": vendor.contact_email,
                "contact_phone": vendor.contact_phone,
                "category": vendor.category,
                "website": vendor.website,
                "notes": vendor.notes,
                "created_at": vendor.created_at,
                "quotes": [_quote_response(quote) for quote in quotes],
            }
        )
    return results


@router.post("/vendors")
async def create_vendor(
    payload: VendorCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    workspace, _, _ = await _workspace_by_id(db, payload.workspace_id, user.id)
    vendor = WorkspaceVendor(
        workspace_id=workspace.id,
        name=payload.name.strip(),
        contact_email=str(payload.contact_email).lower() if payload.contact_email else None,
        contact_phone=payload.contact_phone,
        category=payload.category.strip(),
        website=payload.website,
        notes=payload.notes,
    )
    db.add(vendor)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor", vendor.id)
    return {"id": vendor.id, "name": vendor.name, "category": vendor.category}


@router.patch("/vendors/{vendor_id}")
async def update_vendor(
    vendor_id: uuid.UUID,
    payload: VendorUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "contact_email" and value:
            value = str(value).lower()
        if field in {"name", "category"} and value:
            value = value.strip()
        setattr(vendor, field, value)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor", vendor.id)
    return {"id": vendor.id, "name": vendor.name, "category": vendor.category}


@router.delete("/vendors/{vendor_id}")
async def delete_vendor(
    vendor_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    guest_ids = (
        await db.execute(select(WorkspaceInvite.user_id).where(WorkspaceInvite.vendor_id == vendor.id))
    ).scalars().all()
    for guest_id in guest_ids:
        guest_access = await db.get(WorkspaceGuestAccess, guest_id)
        if guest_access is not None:
            await db.delete(guest_access)
        guest_member = await db.get(WorkspaceMember, (workspace.id, guest_id))
        if guest_member is not None:
            await db.delete(guest_member)
    await db.delete(vendor)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor", vendor_id)
    return {"id": vendor_id, "deleted": True}


@router.post("/vendors/{vendor_id}/quotes")
async def create_vendor_quote(
    vendor_id: uuid.UUID,
    payload: VendorQuoteCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    if payload.pdf_media_key and not payload.pdf_media_key.startswith(f"chat/{user.id}/"):
        raise AppError(403, "INVALID_MEDIA_KEY", "You can only attach files uploaded to your own chat storage.")
    quote = VendorQuote(
        vendor_id=vendor.id,
        amount_cents=payload.amount_cents,
        currency=payload.currency,
        status=payload.status,
        pdf_media_key=payload.pdf_media_key,
    )
    db.add(quote)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor_quote", quote.id)
    return _quote_response(quote)


@router.patch("/vendors/{vendor_id}/quotes/{quote_id}")
async def update_vendor_quote(
    vendor_id: uuid.UUID,
    quote_id: uuid.UUID,
    payload: VendorQuoteUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    quote = await db.get(VendorQuote, quote_id)
    if quote is None or quote.vendor_id != vendor.id:
        raise AppError(404, "VENDOR_QUOTE_NOT_FOUND", "This quote does not exist.")
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("pdf_media_key") and not changes["pdf_media_key"].startswith(f"chat/{user.id}/"):
        raise AppError(403, "INVALID_MEDIA_KEY", "You can only attach files uploaded to your own chat storage.")
    for field, value in changes.items():
        setattr(quote, field, value)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor_quote", quote.id)
    return _quote_response(quote)


@router.delete("/vendors/{vendor_id}/quotes/{quote_id}")
async def delete_vendor_quote(
    vendor_id: uuid.UUID,
    quote_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    quote = await db.get(VendorQuote, quote_id)
    if quote is None or quote.vendor_id != vendor.id:
        raise AppError(404, "VENDOR_QUOTE_NOT_FOUND", "This quote does not exist.")
    await db.delete(quote)
    await db.commit()
    await _send_workspace_update(workspace.id, "vendor_quote", quote_id)
    return {"id": quote_id, "deleted": True}


@router.post("/vendors/{vendor_id}/invite")
async def invite_vendor_to_chat(
    vendor_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    vendor, workspace = await _require_vendor(db, vendor_id, user.id)
    if not vendor.contact_email:
        raise AppError(422, "VENDOR_EMAIL_REQUIRED", "Add a contact email before inviting this vendor.")
    email = vendor.contact_email.lower().strip()
    existing = await db.execute(select(User).where(User.email == email))
    if existing.scalar_one_or_none():
        raise AppError(
            409,
            "VENDOR_EMAIL_IN_USE",
            "This email already has an account. Invite an unregistered vendor email instead.",
        )
    raw_token = secrets.token_urlsafe(32)
    try:
        raw_password = secrets.token_urlsafe(32)
        guest = User(
            email=email,
            password_hash=hash_password(raw_password),
            full_name=vendor.name,
            is_workspace_guest=True,
        )
        db.add(guest)
        await db.flush()
        db.add(WorkspaceMember(workspace_id=workspace.id, user_id=guest.id, role="vendor"))
        conversation_id, _ = await _ensure_direct_conversation(db, user.id, guest.id)
        db.add(
            WorkspaceGuestAccess(
                user_id=guest.id,
                workspace_id=workspace.id,
                conversation_id=conversation_id,
            )
        )
        invite = WorkspaceInvite(
            vendor_id=vendor.id,
            user_id=guest.id,
            invited_by=user.id,
            token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
            expires_at=datetime.now(UTC) + timedelta(days=7),
        )
        db.add(invite)
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        if "users_email" not in str(getattr(error.orig, "constraint_name", "")):
            raise
        raise AppError(
            409,
            "VENDOR_EMAIL_IN_USE",
            "An account with this vendor email already exists.",
        ) from error
    invite_url = f"{settings.FRONTEND_ORIGIN.rstrip('/')}/workspace/invite?token={raw_token}"
    return {"vendor_id": vendor.id, "conversation_id": conversation_id, "invite_url": invite_url, "expires_in_days": 7}


@router.post("/invites/accept")
@limiter.limit("5/minute")
async def accept_vendor_invite(
    payload: InviteAcceptRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    invite = (
        await db.execute(
            select(WorkspaceInvite).where(WorkspaceInvite.token_hash == token_hash).with_for_update()
        )
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if invite is None or invite.accepted_at is not None or invite.expires_at <= now:
        raise AppError(400, "INVITE_INVALID", "This vendor invitation is invalid or expired.")
    guest = await db.get(User, invite.user_id)
    access = await db.get(WorkspaceGuestAccess, invite.user_id)
    if guest is None or access is None or not guest.is_workspace_guest:
        raise AppError(400, "INVITE_INVALID", "This vendor invitation is no longer active.")
    guest.password_hash = hash_password(payload.password)
    invite.accepted_at = now
    from app.routers.auth import _issue_session_tokens

    await _issue_session_tokens(db, guest, request, response)
    return {
        "id": guest.id,
        "email": guest.email,
        "full_name": guest.full_name,
        "is_workspace_guest": True,
        "conversation_id": access.conversation_id,
    }


@router.post("/ai/plan")
async def plan_with_ai(
    payload: WorkspacePlanRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if settings.E2EE_ENABLED:
        raise AppError(503, "AI_DISABLED_E2EE", "The workspace planner is unavailable while E2EE is enabled.")
    if not settings.OPENAI_API_KEY:
        raise AppError(503, "OPENAI_NOT_CONFIGURED", "The AI planner is unavailable until an OpenAI API key is configured.")
    workspace, _, wedding = await _workspace_by_id(db, payload.workspace_id, user.id)
    todos = list(
        (
            await db.execute(
                select(WorkspaceTodo)
                .where(WorkspaceTodo.workspace_id == workspace.id)
                .order_by(WorkspaceTodo.due_date.nulls_last())
                .limit(80)
            )
        ).scalars()
    )
    categories = (
        await db.execute(
            select(
                BudgetCategory,
                func.coalesce(func.sum(BudgetItem.amount_cents), 0),
                func.coalesce(
                    func.sum(BudgetItem.amount_cents).filter(BudgetItem.paid_at.is_not(None)),
                    0,
                ),
            )
            .outerjoin(BudgetItem, BudgetItem.category_id == BudgetCategory.id)
            .where(BudgetCategory.workspace_id == workspace.id)
            .group_by(BudgetCategory.id)
            .order_by(BudgetCategory.name)
        )
    ).all()
    vendors = list(
        (
            await db.execute(
                select(WorkspaceVendor).where(WorkspaceVendor.workspace_id == workspace.id).order_by(WorkspaceVendor.name)
            )
        ).scalars()
    )
    gifts = list(
        (
            await db.execute(
                select(GiftItem).where(GiftItem.wedding_id == wedding.id).order_by(GiftItem.sort_order).limit(80)
            )
        ).scalars()
    )
    sources = []
    for todo in todos:
        sources.append(
            {
                "id": f"todo:{todo.id}",
                "type": "task",
                "label": todo.title,
                "detail": f"status={todo.status}; due={todo.due_date.isoformat() if todo.due_date else 'not set'}",
            }
        )
    for category, committed_cents, spent_cents in categories:
        sources.append(
            {
                "id": f"budget:{category.id}",
                "type": "budget",
                "label": category.name,
                "detail": (
                    f"budget_limit_cents={category.budget_limit_cents}; "
                    f"committed_cents={int(committed_cents)}; spent_cents={int(spent_cents)}"
                ),
            }
        )
    for vendor in vendors:
        sources.append(
            {
                "id": f"vendor:{vendor.id}",
                "type": "vendor",
                "label": vendor.name,
                "detail": f"category={vendor.category}",
            }
        )
    for gift in gifts:
        sources.append(
            {
                "id": f"registry:{gift.id}",
                "type": "registry",
                "label": gift.title,
                "detail": f"category={gift.category}; claimed={gift.is_claimed}",
            }
        )
    prompt = (
        "You are a wedding planning assistant. Answer using only the supplied workspace data and general "
        "planning advice. Return only valid JSON with exactly two keys: answer (string) and citations "
        "(array of source IDs). Cite every workspace-specific fact by including its source ID. Never invent "
        "workspace data. If a fact is missing, say it is not in the workspace.\n\n"
        f"Workspace data:\n{json.dumps(sources, ensure_ascii=True)}"
    )
    raw = ""
    try:
        async for chunk in _openai_content_stream(
            [{"role": "system", "content": prompt}, {"role": "user", "content": payload.question}]
        ):
            raw += chunk
        result = json.loads(raw)
    except (RuntimeError, json.JSONDecodeError) as error:
        logger.exception("Workspace AI planner could not complete a response.")
        raise AppError(502, "AI_PLANNER_FAILED", "The AI planner could not produce a grounded answer. Please retry.") from error
    answer = result.get("answer") if isinstance(result, dict) else None
    citations = result.get("citations") if isinstance(result, dict) else None
    source_by_id = {source["id"]: source for source in sources}
    if (
        not isinstance(answer, str)
        or not answer.strip()
        or not isinstance(citations, list)
        or any(not isinstance(item, str) or item not in source_by_id for item in citations)
    ):
        raise AppError(502, "AI_PLANNER_UNGROUNDED", "The AI planner returned citations that could not be verified.")
    return {
        "answer": answer,
        "citations": [source_by_id[source_id] for source_id in dict.fromkeys(citations)],
    }


async def send_due_todo_reminders() -> None:
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as db:
        due = (
            await db.execute(
                select(WorkspaceTodo, WeddingWorkspace)
                .join(WeddingWorkspace, WeddingWorkspace.id == WorkspaceTodo.workspace_id)
                .outerjoin(TodoReminder, TodoReminder.todo_id == WorkspaceTodo.id)
                .where(
                    WorkspaceTodo.status != "done",
                    WorkspaceTodo.assigned_to.is_not(None),
                    WorkspaceTodo.due_date >= now,
                    WorkspaceTodo.due_date <= now + timedelta(hours=24),
                    TodoReminder.todo_id.is_(None),
                )
                .order_by(WorkspaceTodo.due_date)
                .limit(500)
            )
        ).all()
        for todo, workspace in due:
            inserted = await db.execute(
                insert(TodoReminder)
                .values(todo_id=todo.id, sent_at=now)
                .on_conflict_do_nothing(index_elements=[TodoReminder.todo_id])
                .returning(TodoReminder.todo_id)
            )
            if inserted.scalar_one_or_none() is None:
                continue
            event = {
                "type": "todo_reminder",
                "workspace_id": str(workspace.id),
                "todo_id": str(todo.id),
                "title": todo.title,
                "due_date": todo.due_date.isoformat() if todo.due_date else None,
            }
            await connection_manager.send_to_user(todo.assigned_to, event)
            await send_push_notification(
                db,
                todo.assigned_to,
                title="Wedding planning reminder",
                body=f"{todo.title} is due within 24 hours.",
                url=f"/workspace/todos?workspace_id={workspace.id}",
            )
        if due:
            await db.commit()


async def todo_reminder_loop() -> None:
    while True:
        try:
            await send_due_todo_reminders()
        except Exception:
            logger.exception("Workspace todo reminder pass failed.")
        await asyncio.sleep(60 * 60)
