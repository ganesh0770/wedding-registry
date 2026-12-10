from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Vow & Vessel Registry API"
    ENVIRONMENT: str = "development"
    DATABASE_URL: str = "postgresql+asyncpg://registry_user:registry_password@localhost:5432/wedding_registry"
    JWT_SECRET_KEY: str = "dev-secret-key-change-in-production-minimum-32-bytes"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    COOKIE_DOMAIN: str | None = None

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
