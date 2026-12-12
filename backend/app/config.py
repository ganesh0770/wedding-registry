from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Vow & Vessel Registry API"
    ENVIRONMENT: str = "development"
    DATABASE_URL: str = (
        "postgresql+asyncpg://registry_user:registry_password"
        "@localhost:5432/wedding_registry"
    )
    JWT_SECRET_KEY: str = (
        "85e4082f138a37bbe986d017a0bb140f067316f23ee6cd1dcdac91f2"
        "e071d0dd9d7107a2942003db10ce443903bf5eacda01ff0c2b569eef"
        "c72f79b39d73b57d"
    )
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    COOKIE_DOMAIN: str | None = None

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
