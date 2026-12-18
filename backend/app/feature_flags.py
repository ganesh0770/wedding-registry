import hashlib
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FeatureFlag


async def is_feature_enabled(
    db: AsyncSession,
    key: str,
    *,
    scope: str = "global",
    user_id: uuid.UUID | None = None,
) -> bool:
    flag = await db.get(FeatureFlag, (key, scope))
    if flag is None and scope != "global":
        flag = await db.get(FeatureFlag, (key, "global"))
    if flag is None or not flag.enabled or flag.rollout_percent <= 0:
        return False
    if flag.rollout_percent >= 100:
        return True
    if user_id is None:
        return False
    bucket = (
        int.from_bytes(
            hashlib.sha256(f"{key}:{flag.scope}:{user_id}".encode()).digest()[:4],
            "big",
        )
        % 100
    )
    return bucket < flag.rollout_percent
