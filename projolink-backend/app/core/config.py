from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "ProjoLink API"
    ENV: str = "dev"  # dev | prod
    APP_TIMEZONE: str = "Africa/Algiers"

    # --- Database (Supabase: use the *Session pooler* string, port 5432) ---
    DATABASE_URL: str  # postgresql+asyncpg://postgres.<ref>:<password>@<pooler-host>:5432/postgres
    DB_SCHEMA: str = "projolink"
    DB_SSL: bool = True
    DB_POOL_SIZE: int = 5
    DB_TRANSACTION_POOLER: bool = False  # set True only if you use port 6543

    # --- HTTP / CORS ---
    CORS_ORIGINS: list[str] = ["http://localhost:3000"]
    FRONTEND_URL: str = "http://localhost:3000"

    # --- Sessions & auth ---
    SESSION_COOKIE_NAME: str = "pl_session"
    SESSION_IDLE_MINUTES: int = 30
    SESSION_MAX_HOURS: int = 12
    COOKIE_SECURE: bool = False  # True in production (HTTPS)
    INVITE_TTL_HOURS: int = 48
    RESET_TTL_MINUTES: int = 30
    LOGIN_MAX_ATTEMPTS: int = 5
    LOGIN_LOCK_MINUTES: int = 15

    # --- MQTT ---
    MQTT_ENABLED: bool = True
    MQTT_HOST: str = "localhost"
    MQTT_PORT: int = 1883
    MQTT_TLS: bool = False
    MQTT_CA_FILE: str | None = None
    MQTT_USERNAME: str | None = None
    MQTT_PASSWORD: str | None = None
    MQTT_CLIENT_ID: str = "projolink-api"
    MQTT_TOPIC_PREFIX: str = "projolink"
    COMMAND_ACK_TIMEOUT_SEC: int = 15
    COMPAT_RUN_TIMEOUT_SEC: int = 30

    # --- Background jobs ---
    WATCHDOG_ENABLED: bool = True

    # --- E-mail ---
    SMTP_HOST: str = "localhost"
    SMTP_PORT: int = 1025
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_STARTTLS: bool = False
    SMTP_SSL: bool = False
    SMTP_FROM: str = "ProjoLink <noreply@projolink.local>"

    @property
    def is_dev(self) -> bool:
        return self.ENV == "dev"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
