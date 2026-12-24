from functools import lru_cache
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from app.database_url import normalize_database_url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+psycopg2://bvg:bvg_password@db:5432/brand_voice_guardian"

    @field_validator("database_url")
    @classmethod
    def normalize_url(cls, value: str) -> str:
        return normalize_database_url(value)
    redis_url: str = ""
    gemini_api_key: str = ""
    embedding_model: str = "gemini-embedding-001"
    embedding_dim: int = Field(default=768, ge=768, le=768)
    @property
    def embedding_dimension(self) -> int:
        return self.embedding_dim
    llm_model: str = "gemini-3.5-flash-lite"
    llm_model_fallback: str = "gemini-3.8-flash"
    llm_provider: str = "gemini"
    assistant_ai_review: str = "on"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.1"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"
    log_level: str = "INFO"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_starttls: bool = True
    public_app_url: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


