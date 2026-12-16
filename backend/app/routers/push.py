from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.dependencies import get_current_user
from app.models import PushSubscription, User
from app.schemas import PushSubscriptionDeleteRequest, PushSubscriptionRequest

router = APIRouter(prefix="/push", tags=["push notifications"])


@router.get("/vapid-public-key")
async def get_vapid_public_key():
    return {"public_key": settings.VAPID_PUBLIC_KEY}


@router.post("/subscribe")
async def subscribe_to_push(
    payload: PushSubscriptionRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    statement = insert(PushSubscription).values(
        user_id=user.id,
        endpoint=payload.endpoint,
        p256dh=payload.p256dh,
        auth=payload.auth,
        user_agent=request.headers.get("user-agent", "")[:512],
    )
    statement = statement.on_conflict_do_update(
        constraint="uq_push_subscriptions_user_endpoint",
        set_={
            "p256dh": statement.excluded.p256dh,
            "auth": statement.excluded.auth,
            "user_agent": statement.excluded.user_agent,
        },
    )
    await db.execute(statement)
    await db.commit()
    return {"subscribed": True}


@router.delete("/subscribe")
async def unsubscribe_from_push(
    payload: PushSubscriptionDeleteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        delete(PushSubscription).where(
            PushSubscription.user_id == user.id,
            PushSubscription.endpoint == payload.endpoint,
        )
    )
    await db.commit()
    return {"unsubscribed": bool(result.rowcount)}
