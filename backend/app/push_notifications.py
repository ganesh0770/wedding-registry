import asyncio
import json
import logging
import uuid

from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import PushSubscription

logger = logging.getLogger(__name__)


async def send_push_notification(
    db: AsyncSession,
    user_id: uuid.UUID,
    title: str,
    body: str,
    url: str,
) -> None:
    if not all((settings.VAPID_PUBLIC_KEY, settings.VAPID_PRIVATE_KEY)):
        return

    try:
        subscriptions = (
            await db.execute(select(PushSubscription).where(PushSubscription.user_id == user_id))
        ).scalars().all()
        expired_endpoints = []
        for subscription in subscriptions:
            subscription_info = {
                "endpoint": subscription.endpoint,
                "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
            }
            try:
                await asyncio.to_thread(
                    webpush,
                    subscription_info=subscription_info,
                    data=json.dumps(
                        {
                            "title": title[:120],
                            "body": body[:180],
                            "url": url,
                        }
                    ),
                    vapid_private_key=settings.VAPID_PRIVATE_KEY,
                    vapid_claims={"sub": settings.VAPID_SUBJECT},
                    timeout=5,
                    ttl=60,
                )
            except WebPushException as error:
                response = getattr(error, "response", None)
                status_code = getattr(response, "status_code", None)
                if status_code in (404, 410):
                    expired_endpoints.append(subscription.endpoint)
                else:
                    logger.warning("Web Push delivery failed for user %s (HTTP %s).", user_id, status_code)
            except Exception:
                logger.exception("Unexpected Web Push delivery failure for user %s.", user_id)

        if expired_endpoints:
            await db.execute(
                delete(PushSubscription).where(
                    PushSubscription.user_id == user_id,
                    PushSubscription.endpoint.in_(expired_endpoints),
                )
            )
            await db.commit()
    except Exception:
        logger.exception("Could not process Web Push notifications for user %s.", user_id)


async def send_push_to_user(db: AsyncSession, user_id: uuid.UUID, sender_name: str, url: str = "/chat") -> None:
    await send_push_notification(
        db,
        user_id,
        title=f"Message from {sender_name}",
        body="Open EverGift to view your new message.",
        url=url,
    )
