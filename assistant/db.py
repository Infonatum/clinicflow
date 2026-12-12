"""Read-only database access. Connects with a role that only has SELECT on domain tables."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from psycopg.rows import dict_row


@contextmanager
def connect(url: str) -> Iterator[psycopg.Connection]:
    if not url:
        raise RuntimeError("DATABASE_URL_READONLY is not set")
    with psycopg.connect(url, row_factory=dict_row, autocommit=False, connect_timeout=10) as conn:
        # Defense in depth on top of the SELECT-only role.
        conn.execute("SET TRANSACTION READ ONLY")
        conn.execute("SET LOCAL statement_timeout = '5s'")
        yield conn
        conn.rollback()
