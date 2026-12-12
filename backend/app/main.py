from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.middleware import SlowAPIMiddleware

from app.config import settings
from app.exceptions import register_exception_handlers
from app.limiter import limiter
from app.routers import auth, gifts, profile, weddings

app = FastAPI(
    title=settings.APP_NAME,
    # version="1.0.0",
    version="1.0.1",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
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

# app.add_middleware(
#     CORSMiddleware,
#     allow_origins=[settings.FRONTEND_ORIGIN],  # primary, exact
#     allow_origin_regex=r"https://wedding-registry-.*\.vercel\.app",  # all deployments/previews
#     allow_credentials=True,
#     allow_methods=["*"],
#     allow_headers=["*"],
# )
allowed_origins = [origin.strip().rstrip("/") for origin in settings.FRONTEND_ORIGIN.split(",") if origin.strip()]
#
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://wedding-registry(?:-[a-z0-9-]+)?\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(profile.router, prefix="/api/v1")
app.include_router(weddings.router, prefix="/api/v1")
app.include_router(gifts.router, prefix="/api/v1")
