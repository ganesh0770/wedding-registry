import uuid
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import Request
from pydantic import ValidationError

from app.dependencies import get_current_user
from app.exceptions import AppError
from app.routers import workspace as workspace_router
from app.routers.workspace import TodoCreateRequest, VendorCreateRequest, WorkspaceMemberRequest


def make_request(path: str, method: str = "GET") -> Request:
    return Request(
        {
            "type": "http",
            "method": method,
            "path": path,
            "headers": [],
            "scheme": "http",
            "server": ("test", 80),
            "client": ("test", 1234),
        }
    )


def test_workspace_payloads_validate_required_text_and_timezone() -> None:
    with pytest.raises(ValidationError, match="required"):
        VendorCreateRequest(workspace_id=uuid.uuid4(), name="   ", category="Catering")

    with pytest.raises(ValidationError, match="include a timezone"):
        TodoCreateRequest(
            workspace_id=uuid.uuid4(),
            title="Schedule tasting",
            due_date=datetime(2030, 1, 1),
        )

    vendor = VendorCreateRequest(workspace_id=uuid.uuid4(), name="  Florist  ", category="  Flowers ")
    assert vendor.name == "Florist"
    assert vendor.category == "Flowers"


@pytest.mark.asyncio
async def test_vendor_guest_can_access_only_assigned_chat_and_logout() -> None:
    conversation_id = uuid.uuid4()
    guest = SimpleNamespace(
        id=uuid.uuid4(),
        is_workspace_guest=True,
        suspended_at=None,
        suspension_reason=None,
    )
    db = AsyncMock()
    db.get.return_value = SimpleNamespace(conversation_id=conversation_id)

    request = make_request(f"/api/v1/chat/conversations/{conversation_id}/messages", "POST")
    assert await get_current_user(request, user=guest, db=db) is guest
    request = make_request(f"/api/v1/chat/conversations/{conversation_id}/messages/{uuid.uuid4()}/transcribe", "POST")
    assert await get_current_user(request, user=guest, db=db) is guest

    request = make_request(f"/api/v1/chat/conversations/{uuid.uuid4()}/messages", "GET")
    with pytest.raises(AppError, match="assigned chat"):
        await get_current_user(request, user=guest, db=db)

    db.get.return_value = None
    request = make_request("/api/v1/auth/logout", "POST")
    assert await get_current_user(request, user=guest, db=db) is guest


@pytest.mark.asyncio
async def test_workspace_owner_cannot_demote_themselves(monkeypatch: pytest.MonkeyPatch) -> None:
    user_id = uuid.uuid4()
    user = SimpleNamespace(id=user_id)
    workspace = SimpleNamespace(id=uuid.uuid4())
    owner_member = SimpleNamespace(role="owner")
    wedding = SimpleNamespace(id=uuid.uuid4())
    monkeypatch.setattr(
        workspace_router,
        "_workspace_for_wedding",
        AsyncMock(return_value=(workspace, owner_member, wedding)),
    )
    db = AsyncMock()

    with pytest.raises(AppError, match="cannot change their own workspace role"):
        await workspace_router.add_workspace_member(
            WorkspaceMemberRequest(wedding_id=wedding.id, user_id=user_id, role="planner"),
            user=user,
            db=db,
        )

    db.get.assert_not_awaited()
