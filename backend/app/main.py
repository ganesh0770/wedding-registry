<<<<<<< HEAD
import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.middleware import SlowAPIMiddleware
from sqlalchemy import delete

from app.config import settings
from app.database import AsyncSessionLocal
from app.exceptions import register_exception_handlers
from app.limiter import limiter
from app.models import Status
from app.routers import (
    admin,
    auth,
    broadcasts,
    calls,
    channels,
    chat,
    gifts,
    profile,
    push,
    search,
    status,
    stripe_webhook,
    weddings,
    workspace,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with AsyncSessionLocal() as db:
        await db.execute(delete(Status).where(Status.expires_at <= datetime.now(UTC)))
        await db.commit()
    await calls.recover_interrupted_call_jobs()
    await broadcasts.catch_up_scheduled_broadcasts()
    await workspace.send_due_todo_reminders()
    retention_task = asyncio.create_task(calls.recording_retention_loop())
    message_retention_task = asyncio.create_task(chat.message_deletion_retention_loop())
    broadcast_task = asyncio.create_task(broadcasts.scheduled_broadcast_loop())
    reminder_task = asyncio.create_task(workspace.todo_reminder_loop())
    try:
        yield
    finally:
        retention_task.cancel()
        message_retention_task.cancel()
        broadcast_task.cancel()
        reminder_task.cancel()
        await asyncio.gather(
            retention_task,
            message_retention_task,
            broadcast_task,
            reminder_task,
            return_exceptions=True,
        )
=======
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.middleware import SlowAPIMiddleware

from app.config import settings
from app.exceptions import register_exception_handlers
from app.limiter import limiter
from app.routers import auth, gifts, profile, weddings
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d

app = FastAPI(
    title=settings.APP_NAME,
    # version="1.0.0",
    version="1.0.1",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
<<<<<<< HEAD
    lifespan=lifespan,
=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
)


@app.get("/health")
@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok running"}


@app.get("/")
async def root():
    return {
        "status": "ok running",
        "service": settings.APP_NAME,
        "api_prefix": "/api/v1",
    }


app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)

# # app.add_middleware(
# #     CORSMiddleware,
# #     allow_origins=[settings.FRONTEND_ORIGIN],
# #     allow_credentials=True,
# #     allow_methods=["*"],
# #     allow_headers=["*"],
# # )

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],  # primary, exact
    allow_origin_regex=r"https://wedding-registry-.*\.vercel\.app",  # all deployments/previews
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


register_exception_handlers(app)

app.include_router(auth.router, prefix="/api/v1")
<<<<<<< HEAD
app.include_router(admin.router, prefix="/api/v1")
app.include_router(admin.support_router, prefix="/api/v1")
app.include_router(admin.reports_router, prefix="/api/v1")
app.include_router(broadcasts.router, prefix="/api/v1")
app.include_router(calls.router, prefix="/api/v1")
app.include_router(profile.router, prefix="/api/v1")
app.include_router(weddings.router, prefix="/api/v1")
app.include_router(gifts.router, prefix="/api/v1")
app.include_router(chat.router, prefix="/api/v1")
app.include_router(chat.websocket_router, prefix="/api/v1")
app.include_router(stripe_webhook.router, prefix="/api/v1")
app.include_router(status.router, prefix="/api/v1")
app.include_router(push.router, prefix="/api/v1")
app.include_router(channels.router, prefix="/api/v1")
app.include_router(search.router, prefix="/api/v1")
app.include_router(workspace.router, prefix="/api/v1")
=======
app.include_router(profile.router, prefix="/api/v1")
app.include_router(weddings.router, prefix="/api/v1")
app.include_router(gifts.router, prefix="/api/v1")
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
