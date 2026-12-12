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
    conn.execute("PRAGMA foreign_keys = ON")  # ștergerea unui proiect îi șterge și clipurile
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
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS clips (
                id         TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name       TEXT NOT NULL,
                file       TEXT NOT NULL,
                size       INTEGER NOT NULL,
                duration   REAL NOT NULL,
                width      INTEGER NOT NULL,
                height     INTEGER NOT NULL,
                fps        REAL NOT NULL,
                codec      TEXT NOT NULL,
                has_audio  INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS clips_project ON clips(project_id)")

        # coloane adăugate după prima versiune: ALTER TABLE doar dacă lipsesc
        have = {r["name"] for r in conn.execute("PRAGMA table_info(projects)")}
        for col, decl in {
            "step": "TEXT NOT NULL DEFAULT ''",
            "progress": "REAL NOT NULL DEFAULT 0",
            "message": "TEXT NOT NULL DEFAULT ''",
            "error": "TEXT NOT NULL DEFAULT ''",
            "job_started": "TEXT NOT NULL DEFAULT ''",
            "job_finished": "TEXT NOT NULL DEFAULT ''",
            "theme": "TEXT NOT NULL DEFAULT 'atmosfera'",
            "edit_style": "TEXT NOT NULL DEFAULT '{}'",  # JSON: descrierea editului, look, font, efectele permise
        }.items():
            if col not in have:
                conn.execute(f"ALTER TABLE projects ADD COLUMN {col} {decl}")
