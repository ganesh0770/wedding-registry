from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent  # backend/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )
    APP_NAME: str = "Vow & Vessel Registry API"
    ENVIRONMENT: str = "development"
    DATABASE_URL: str  # ← required, no default
    JWT_SECRET_KEY: str  # ← required, no default
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    COOKIE_DOMAIN: str | None = None
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_REGION: str = "us-east-005"
    R2_BUCKET_NAME: str = ""
    R2_PUBLIC_URL: str = ""
    LOCAL_MEDIA_BASE_URL: str = "http://localhost:8000/media"
    LOCAL_CHAT_MEDIA_BASE_URL: str = "http://localhost:8000/api/v1/chat/media"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"
    WHISPER_MODEL: str = "whisper-1"
    RECORDING_RETENTION_DAYS: int = Field(default=30, ge=1, le=3650)
    E2EE_ENABLED: bool = False
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_CURRENCY: str = "usd"
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:admin@evergift.internal"


settings = Settings()
