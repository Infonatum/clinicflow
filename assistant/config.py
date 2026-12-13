import os
from dataclasses import dataclass
from urllib.parse import quote, urlsplit, urlunsplit

from .router import COMPLEX, DEFAULT_SIMPLE_MODEL, SIMPLE


@dataclass(frozen=True)
class Settings:
    database_url: str
    token_secret: str
    model: str
    max_tool_calls: int = 6
    max_tokens: int = 16000  # per model call (thinking counts against it)
    # Cost cap for one question: no new model call starts once the question has used this many output tokens.
    max_output_tokens_per_question: int = 24000
    # No ANTHROPIC_API_KEY: answer with the scripted model in mock_model.py (ASSISTANT_MOCK=false turns it off).
    mock: bool = False
    available: bool = True
    # Model routing (assistant/router.py): single-lookup questions go to simple_model, the rest to `model`.
    routing: bool = True
    simple_model: str = DEFAULT_SIMPLE_MODEL

    @property
    def routes(self) -> dict[str, str]:
        """The routing table: route name -> model."""
        return {SIMPLE: self.simple_model, COMPLEX: self.model}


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


def model_mode(env: dict[str, str]) -> str:
    """ "anthropic" with a key (a real key always wins), else "mock", or "off" when ASSISTANT_MOCK=false."""
    if env.get("ANTHROPIC_API_KEY"):
        return "anthropic"
    return "off" if env.get("ASSISTANT_MOCK", "").lower() == "false" else "mock"


def load_settings() -> Settings:
    mode = model_mode(dict(os.environ))
    return Settings(
        database_url=readonly_database_url(dict(os.environ)),
        token_secret=os.environ.get("ASSISTANT_TOKEN_SECRET", ""),
        model=os.environ.get("ASSISTANT_MODEL", "claude-opus-5-5"),
        mock=mode == "mock",
        available=mode != "off",
        routing=os.environ.get("ASSISTANT_ROUTING", "on").lower() not in ("off", "false", "0"),
        simple_model=os.environ.get("ASSISTANT_MODEL_SIMPLE", DEFAULT_SIMPLE_MODEL),
    )
