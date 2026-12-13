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

        # Evenimente cu public: participanții cu bilet valid urcă clipuri, organizatorul generează aftermovie-ul și reel-urile.
        # Fiecare eveniment are un proiect intern (project_id), ca pipeline-ul să lucreze la fel ca pe un proiect obișnuit.
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                id          TEXT PRIMARY KEY,
                project_id  TEXT NOT NULL,
                name        TEXT NOT NULL,
                date        TEXT NOT NULL DEFAULT '',
                city        TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                language    TEXT NOT NULL DEFAULT 'ro',
                max_clips   INTEGER NOT NULL DEFAULT 10,
                status      TEXT NOT NULL DEFAULT 'open',
                admin_hash  TEXT NOT NULL,
                analyzed_at TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS event_categories (
                id       TEXT PRIMARY KEY,
                event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                name     TEXT NOT NULL,
                kind     TEXT NOT NULL DEFAULT 'artist',
                vibe     TEXT NOT NULL DEFAULT 'auto',
                track    TEXT NOT NULL DEFAULT '',
                position INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        # doar hash-uri (HMAC cu cheia serverului): codul de bare și emailul nu se păstrează în clar
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS attendees (
                id           TEXT PRIMARY KEY,
                event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                ticket_hash  TEXT NOT NULL,
                email_hash   TEXT NOT NULL,
                label        TEXT NOT NULL DEFAULT '',
                session_hash TEXT NOT NULL DEFAULT '',
                created_at   TEXT NOT NULL,
                last_login   TEXT NOT NULL DEFAULT '',
                UNIQUE (event_id, ticket_hash)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS renders (
                id          TEXT PRIMARY KEY,
                event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                kind        TEXT NOT NULL,
                category_id TEXT NOT NULL DEFAULT '',
                variant     INTEGER NOT NULL DEFAULT 1,
                status      TEXT NOT NULL DEFAULT 'queued',
                progress    REAL NOT NULL DEFAULT 0,
                error       TEXT NOT NULL DEFAULT '',
                params      TEXT NOT NULL DEFAULT '{}',
                info        TEXT NOT NULL DEFAULT '{}',
                created_at  TEXT NOT NULL,
                finished_at TEXT NOT NULL DEFAULT ''
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS attendees_event ON attendees(event_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS renders_event ON renders(event_id)")
        have_clips = {r["name"] for r in conn.execute("PRAGMA table_info(clips)")}
        for col, decl in {"attendee_id": "TEXT NOT NULL DEFAULT ''", "category_id": "TEXT NOT NULL DEFAULT ''", "hidden": "INTEGER NOT NULL DEFAULT 0"}.items():
            if col not in have_clips:
                conn.execute(f"ALTER TABLE clips ADD COLUMN {col} {decl}")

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
            "edit_style": "TEXT NOT NULL DEFAULT '{}'",
            "about": "TEXT NOT NULL DEFAULT ''",  # ce scrie organizatorul despre eveniment (are prioritate față de ce găsim pe web)  # JSON: descrierea editului, look, font, efectele permise
        }.items():
            if col not in have:
                conn.execute(f"ALTER TABLE projects ADD COLUMN {col} {decl}")
