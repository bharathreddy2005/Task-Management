from functools import lru_cache
from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    APP_NAME: str = "Iryax TMS API"
    APP_VERSION: str = "2.0.0"
    DEBUG: bool = False
    SEED_DEMO_DATA: bool = False
    AUTO_MIGRATE: bool = True
    SECURE_COOKIES: bool = False
    SECRET_KEY: str = "iryax-super-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours

    DATABASE_URL: str = "sqlite+aiosqlite:///iryax_chat.db"

    REDIS_URL: str = "redis://localhost:6379/0"
    REDIS_ENABLED: bool = True

    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_SIZE_MB: int = 25

    RATE_LIMIT_MESSAGES_PER_MINUTE: int = 60
    RATE_LIMIT_UPLOADS_PER_MINUTE: int = 10
    RATE_LIMIT_AI_PER_MINUTE: int = 20

    OPENAI_API_KEY: Optional[str] = None
    GEMINI_API_KEY: Optional[str] = None
    # "openai" | "mock" (mock = rule-based, no API key needed)
    AI_MODEL: str = "mock"
    OPENAI_CHAT_MODEL: str = "gpt-4o-mini"
    AI_RESPONSE_TIMEOUT_SECONDS: int = 30

    SCHEDULER_INTERVAL_SECONDS: int = 60
    SCHEDULER_ENABLED: bool = True
    FOLLOWUP_MAX_ATTEMPTS: int = 5

    model_config = {"env_file": ".env", "case_sensitive": False}


settings = Settings()


@lru_cache()
def get_settings() -> Settings:
    return settings
