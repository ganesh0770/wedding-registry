# import asyncio
# from datetime import UTC, date, datetime

# from sqlalchemy import select

# from app.database import AsyncSessionLocal
# from app.models import GiftItem, User, WeddingEvent
# from app.security import hash_password


# async def seed() -> None:
#     async with AsyncSessionLocal() as db:
#         existing = await db.execute(select(WeddingEvent).where(WeddingEvent.slug == "claire-and-julian"))
#         if existing.scalar_one_or_none():
#             print("Seed data already exists — skipping.")
#             return

#         couple = User(
#             email="couple@example.com",
#             password_hash=hash_password("Wedding2026!"),
#             full_name="Claire & Julian Vance",
#             bio="Building a warm home filled with good coffee, music, and Sunday dinners.",
#         )
#         guest = User(
#             email="guest@example.com",
#             password_hash=hash_password("Guest2026!"),
#             full_name="Maya Lin",
#             bio="Wishing you a lifetime of laughter!",
#         )
#         db.add_all([couple, guest])
#         await db.flush()

#         wedding = WeddingEvent(
#             owner_id=couple.id,
#             slug="claire-and-julian",
#             couple_names="Claire & Julian",
#             wedding_date=date(2026, 10, 17),
#             venue_note="Botanical Conservatory, Napa Valley",
#             welcome_message=(
#                 "Your presence at our wedding is the greatest gift we could ask for. "
#                 "For friends and family who have inquired, we've curated a small collection "
#                 "of pieces to help us build our first home together."
#             ),
#             theme_preset="champagne",
#         )
#         db.add(wedding)
#         await db.flush()

#         now = datetime.now(UTC)
#         gifts = [
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Breville Barista Express Espresso Machine",
#                 description="Brushed stainless steel espresso maker with integrated conical burr grinder for slow Sunday mornings.",
#                 category="Kitchen & Coffee",
#                 image_url="https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?w=800&q=80",
#                 external_url="https://www.breville.com",
#                 price_hint="$699",
#                 is_claimed=True,
#                 claimed_by_user_id=guest.id,
#                 claimed_by_name="Maya Lin",
#                 claimed_by_email="guest@example.com",
#                 claimed_message="Can't wait for my first latte in your new kitchen! Love you both!",
#                 claimed_at=now,
#                 sort_order=1,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Le Creuset Enameled Cast Iron Dutch Oven (5.5 Qt)",
#                 description="Artichaut green Dutch oven for stews, sourdough loaves, and family gatherings.",
#                 category="Kitchen & Coffee",
#                 image_url="https://images.unsplash.com/photo-1584990347449-a2d4c2c044c9?w=800&q=80",
#                 external_url="https://www.lecreuset.com",
#                 price_hint="$420",
#                 is_claimed=False,
#                 sort_order=2,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Honeymoon Kyoto Ryokan Stay",
#                 description="Contribute toward two nights at a traditional hot-spring ryokan in Kyoto during our autumn honeymoon.",
#                 category="Honeymoon Fund",
#                 image_url="https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=800&q=80",
#                 price_hint="$350",
#                 allow_group_contribution=True,
#                 is_claimed=False,
#                 sort_order=3,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Belgian Flax Linen Duvet Cover Set (Queen)",
#                 description="Warm oatmeal washed linen bedding for effortless year-round comfort.",
#                 category="Bedroom & Bath",
#                 image_url="https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=800&q=80",
#                 price_hint="$260",
#                 is_claimed=True,
#                 claimed_by_name="Uncle Robert & Aunt Elena",
#                 claimed_by_email="robert.vance@example.com",
#                 claimed_message="Sweet dreams in your new chapter together.",
#                 claimed_at=now,
#                 sort_order=4,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Handcrafted Stoneware Dinnerware Set (8-Piece)",
#                 description="Matte ivory speckled ceramic dinner plates, salad plates, and pasta bowls.",
#                 category="Dining & Entertaining",
#                 image_url="https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800&q=80",
#                 price_hint="$290",
#                 is_claimed=False,
#                 sort_order=5,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Riedel Veritas Cabernet Wine Glasses (Set of 4)",
#                 description="Ultra-fine crystal stemware for celebrating anniversaries for decades to come.",
#                 category="Dining & Entertaining",
#                 image_url="https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?w=800&q=80",
#                 price_hint="$155",
#                 is_claimed=False,
#                 sort_order=6,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Sonos Era 300 Wireless Spatial Speaker",
#                 description="Rich room-filling sound for dinner parties and weekend vinyl/streaming sessions.",
#                 category="Living Room",
#                 image_url="https://images.unsplash.com/photo-1545454675-3531b543be5d?w=800&q=80",
#                 price_hint="$449",
#                 is_claimed=False,
#                 sort_order=7,
#             ),
#             GiftItem(
#                 wedding_id=wedding.id,
#                 title="Japanese Damascus Chef's Knife (8-Inch)",
#                 description="Hand-forged VG-10 steel blade with walnut handle.",
#                 category="Kitchen & Coffee",
#                 image_url="https://images.unsplash.com/photo-1593618998160-e34014e67546?w=800&q=80",
#                 price_hint="$195",
#                 is_claimed=False,
#                 sort_order=8,
#             ),
#         ]
#         db.add_all(gifts)
#         await db.commit()
#         print("Seeded demo users and registry /w/claire-and-julian")


# if __name__ == "__main__":
#     asyncio.run(seed())

import asyncio
<<<<<<< HEAD
import secrets
from datetime import UTC, date, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
=======
from datetime import UTC, date, datetime

from sqlalchemy import select
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d

from app.database import AsyncSessionLocal
from app.models import GiftItem, User, WeddingEvent
from app.security import hash_password


<<<<<<< HEAD
async def _ensure_ai_user(db: AsyncSession) -> User:
    result = await db.execute(select(User).where(User.email == "ai@evergift.internal"))
    ai_user = result.scalar_one_or_none()
    if ai_user is None:
        ai_user = User(
            email="ai@evergift.internal",
            password_hash=hash_password(secrets.token_urlsafe(32)),
            full_name="EverGift Assistant",
            is_ai=True,
        )
        db.add(ai_user)
        await db.flush()
    elif not ai_user.is_ai:
        ai_user.is_ai = True
    return ai_user


async def seed() -> None:
    async with AsyncSessionLocal() as db:
        await _ensure_ai_user(db)
        existing = await db.execute(select(WeddingEvent).where(WeddingEvent.slug == "claire-and-julian"))
        if existing.scalar_one_or_none():
            await db.commit()
=======
async def seed() -> None:
    async with AsyncSessionLocal() as db:
        existing = await db.execute(select(WeddingEvent).where(WeddingEvent.slug == "claire-and-julian"))
        if existing.scalar_one_or_none():
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
            print("Seed data already exists — skipping.")
            return

        couple = User(
            email="couple@example.com",
            password_hash=hash_password("Wedding2026!"),
            full_name="Claire & Julian Vance",
            bio=("Building a warm home filled with good coffee, music, and Sunday dinners."),
        )
        guest = User(
            email="guest@example.com",
            password_hash=hash_password("Guest2026!"),
            full_name="Maya Lin",
            bio="Wishing you a lifetime of laughter!",
        )
        db.add_all([couple, guest])
        await db.flush()

        wedding = WeddingEvent(
            owner_id=couple.id,
            slug="claire-and-julian",
            couple_names="Claire & Julian",
            wedding_date=date(2026, 10, 17),
            venue_note="Botanical Conservatory, Napa Valley",
            welcome_message=(
                "Your presence at our wedding is the greatest gift we could "
                "ask for. For friends and family who have inquired, we've "
                "curated a small collection of pieces to help us build our "
                "first home together."
            ),
            theme_preset="champagne",
        )
        db.add(wedding)
        await db.flush()

        now = datetime.now(UTC)
        gifts = [
            GiftItem(
                wedding_id=wedding.id,
                title="Breville Barista Express Espresso Machine",
                description=("Brushed stainless steel espresso maker with integrated " "conical burr grinder for slow Sunday mornings."),
                category="Kitchen & Coffee",
                image_url=("https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?w=800&q=80"),
                external_url="https://www.breville.com",
                price_hint="$699",
                is_claimed=True,
                claimed_by_user_id=guest.id,
                claimed_by_name="Maya Lin",
                claimed_by_email="guest@example.com",
                claimed_message=("Can't wait for my first latte in your new kitchen! Love you both!"),
                claimed_at=now,
                sort_order=1,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Le Creuset Enameled Cast Iron Dutch Oven (5.5 Qt)",
                description=("Artichaut green Dutch oven for stews, sourdough loaves, and family gatherings."),
                category="Kitchen & Coffee",
                image_url=("https://images.unsplash.com/photo-1584990347449-a2d4c2c044c9?w=800&q=80"),
                external_url="https://www.lecreuset.com",
                price_hint="$420",
                is_claimed=False,
                sort_order=2,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Honeymoon Kyoto Ryokan Stay",
                description=("Contribute toward two nights at a traditional hot-spring " "ryokan in Kyoto during our autumn honeymoon."),
                category="Honeymoon Fund",
                image_url=("https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=800&q=80"),
                price_hint="$350",
                allow_group_contribution=True,
                is_claimed=False,
                sort_order=3,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Belgian Flax Linen Duvet Cover Set (Queen)",
                description=("Warm oatmeal washed linen bedding for effortless year-round comfort."),
                category="Bedroom & Bath",
                image_url=("https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=800&q=80"),
                price_hint="$260",
                is_claimed=True,
                claimed_by_name="Uncle Robert & Aunt Elena",
                claimed_by_email="robert.vance@example.com",
                claimed_message=("Sweet dreams in your new chapter together."),
                claimed_at=now,
                sort_order=4,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Handcrafted Stoneware Dinnerware Set (8-Piece)",
                description=("Matte ivory speckled ceramic dinner plates, salad plates, and pasta bowls."),
                category="Dining & Entertaining",
                image_url=("https://images.unsplash.com/photo-1610701596007-11502861dcfa?w=800&q=80"),
                price_hint="$290",
                is_claimed=False,
                sort_order=5,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Riedel Veritas Cabernet Wine Glasses (Set of 4)",
                description=("Ultra-fine crystal stemware for celebrating anniversaries for decades to come."),
                category="Dining & Entertaining",
                image_url=("https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?w=800&q=80"),
                price_hint="$155",
                is_claimed=False,
                sort_order=6,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Sonos Era 300 Wireless Spatial Speaker",
                description=("Rich room-filling sound for dinner parties and weekend vinyl/streaming sessions."),
                category="Living Room",
                image_url=("https://images.unsplash.com/photo-1545454675-3531b543be5d?w=800&q=80"),
                price_hint="$449",
                is_claimed=False,
                sort_order=7,
            ),
            GiftItem(
                wedding_id=wedding.id,
                title="Japanese Damascus Chef's Knife (8-Inch)",
                description=("Hand-forged VG-10 steel blade with walnut handle."),
                category="Kitchen & Coffee",
                image_url=("https://images.unsplash.com/photo-1593618998160-e34014e67546?w=800&q=80"),
                price_hint="$195",
                is_claimed=False,
                sort_order=8,
            ),
        ]
        db.add_all(gifts)
        await db.commit()
        print("Seeded demo users and registry /w/claire-and-julian")


if __name__ == "__main__":
    asyncio.run(seed())
