"""Baza de date SQLite: un singur fișier, DATA_DIR/afterglow.db, pe server."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path


def db_path() -> Path:
    return Path(os.getenv("DATA_DIR", "data")) / "afterglow.db"


@contextmanager
def connect():
    """O conexiune pe cerere: commit la final (rollback la eroare), apoi se închide."""
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init() -> None:
    with connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id         TEXT PRIMARY KEY,
                name       TEXT NOT NULL,
                artist     TEXT NOT NULL DEFAULT '',
                date       TEXT NOT NULL DEFAULT '',
                city       TEXT NOT NULL DEFAULT '',
                tickets    TEXT NOT NULL DEFAULT '',
                language   TEXT NOT NULL,
                tone       TEXT NOT NULL,
                status     TEXT NOT NULL DEFAULT 'created',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
