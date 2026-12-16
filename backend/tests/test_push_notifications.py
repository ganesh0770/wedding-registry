import uuid
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from pywebpush import WebPushException

from app import push_notifications
from app.config import settings
from app.models import PushSubscription
from app.push_notifications import send_push_to_user
from app.schemas import PushSubscriptionRequest


def test_push_subscription_requires_https_endpoint() -> None:
    with pytest.raises(ValidationError):
        PushSubscriptionRequest(endpoint="http://push.example.test/subscription", p256dh="key", auth="secret")
    with pytest.raises(ValidationError):
        PushSubscriptionRequest(endpoint="https://push.example.test/subscription", p256dh="key", auth="secret")

    payload = PushSubscriptionRequest(
        endpoint="https://fcm.googleapis.com/subscription",
        p256dh="key",
        auth="secret",
    )
    assert payload.endpoint.startswith("https://")


def test_push_subscription_model_has_unique_user_endpoint_constraint() -> None:
    constraint_names = {constraint.name for constraint in PushSubscription.__table__.constraints}
    assert "uq_push_subscriptions_user_endpoint" in constraint_names


@pytest.mark.asyncio
async def test_push_delivery_is_noop_without_vapid_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    class UnusedDatabase:
        async def execute(self, *_args, **_kwargs):
            raise AssertionError("Database should not be queried when VAPID is not configured.")

    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", "")
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", "")

    await send_push_to_user(UnusedDatabase(), uuid.uuid4(), "Test sender")  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_expired_push_subscriptions_are_removed(monkeypatch: pytest.MonkeyPatch) -> None:
    subscription = SimpleNamespace(
        endpoint="https://fcm.googleapis.com/subscription",
        p256dh="public-key",
        auth="auth-secret",
    )

    class QueryResult:
        def scalars(self):
            return self

        def all(self):
            return [subscription]

    class FakeDatabase:
        def __init__(self) -> None:
            self.statements = []
            self.committed = False

        async def execute(self, statement):
            self.statements.append(statement)
            return QueryResult()

        async def commit(self):
            self.committed = True

    async def run_in_thread(function, *args, **kwargs):
        return function(*args, **kwargs)

    def expired_webpush(**_kwargs):
        raise WebPushException("expired", response=SimpleNamespace(status_code=410))

    database = FakeDatabase()
    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", "public-vapid-key")
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", "private-vapid-key")
    monkeypatch.setattr(push_notifications, "webpush", expired_webpush)
    monkeypatch.setattr(push_notifications.asyncio, "to_thread", run_in_thread)

    await send_push_to_user(database, uuid.uuid4(), "Test sender")  # type: ignore[arg-type]

    assert len(database.statements) == 2
    assert database.committed
