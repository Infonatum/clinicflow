"""Vercel Python Function entrypoint (rewritten from /api/py/*)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from assistant.app import app  # noqa: E402

__all__ = ["app"]
