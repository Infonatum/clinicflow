import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    database_url: str
    token_secret: str
    model: str
    max_tool_calls: int = 6
    max_tokens: int = 16000


def load_settings() -> Settings:
    return Settings(
        database_url=os.environ.get("DATABASE_URL_READONLY", ""),
        token_secret=os.environ.get("ASSISTANT_TOKEN_SECRET", ""),
        model=os.environ.get("ASSISTANT_MODEL", "claude-opus-5-5"),
    )
