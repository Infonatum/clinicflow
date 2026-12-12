import os
from dataclasses import dataclass
from urllib.parse import quote, urlsplit, urlunsplit


@dataclass(frozen=True)
class Settings:
    database_url: str
    token_secret: str
    model: str
    max_tool_calls: int = 6
    max_tokens: int = 16000  # per model call (thinking counts against it)
    # Cost cap for one question: no new model call starts once the question has used this many output tokens.
    max_output_tokens_per_question: int = 24000


def readonly_database_url(env: dict[str, str]) -> str:
    """DATABASE_URL_READONLY, or the main DATABASE_URL with the read-only role's credentials swapped in."""
    if env.get("DATABASE_URL_READONLY"):
        return env["DATABASE_URL_READONLY"]
    base, role, password = (
        env.get("DATABASE_URL", ""),
        env.get("READONLY_ROLE", ""),
        env.get("READONLY_ROLE_PASSWORD", ""),
    )
    if not (base and role and password):
        return ""
    parts = urlsplit(base)
    host = parts.netloc.rsplit("@", 1)[-1]
    netloc = f"{quote(role, safe='')}:{quote(password, safe='')}@{host}"
    return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))


def load_settings() -> Settings:
    return Settings(
        database_url=readonly_database_url(dict(os.environ)),
        token_secret=os.environ.get("ASSISTANT_TOKEN_SECRET", ""),
        model=os.environ.get("ASSISTANT_MODEL", "claude-opus-5-5"),
    )
