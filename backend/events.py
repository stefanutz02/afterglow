"""Evenimente cu public: organizatorul creează evenimentul și categoriile (artiști, zone), încarcă lista de bilete
(CSV sau API), participanții intră cu codul de bare + emailul de pe bilet și urcă cel mult 10 clipuri, fiecare într-o
categorie. După închidere, Afterglow analizează tot și generează la cerere reel-uri 9:16 (pe categorie, în mai multe
variante) și aftermovie-ul 16:9 pe capitole, toate păstrate în biblioteca evenimentului.

Acces fără conturi (cum cere scope-ul hackathonului): organizatorul are o cheie secretă (link), participantul o sesiune
primită la validarea biletului. Codul de bare și emailul se păstrează doar ca HMAC (cu cheia serverului), nu în clar.
"""

import csv
import hashlib
import hmac
import io
import json
import os
import random
import re
import secrets
import shutil
import subprocess
import threading
import time
import traceback
from collections import defaultdict
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

import db
import editor
import main
import media
import moments
import music
import pipeline
import presets
import reel

router = APIRouter(prefix="/api/events")

MAX_ATTENDEES = 100_000
MAX_CATEGORIES = 24
MAX_EVENT_CLIPS = 2000
ANALYSIS = {"preprocess", "audio", "vision", "moments"}
REEL_PRESETS = ["mainstage", "velocity", "warehouse", "sunset", "pov", "cinematic"]
AFTERMOVIE_LENGTHS = (60, 90, 120, 180)
XFADE = 0.6  # trecerea dintre capitolele aftermovie-ului


# ---------- chei și hash-uri ----------


def _secret() -> bytes:
    """Cheia HMAC: din .env (EVENT_SECRET) sau generată o dată lângă baza de date."""
    env = os.getenv("EVENT_SECRET")
    if env:
        return env.encode()
    path = main.data_dir() / ".event_secret"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(32))
        path.chmod(0o600)
    return path.read_text().strip().encode()


def norm_ticket(code: str) -> str:
    return re.sub(r"[\s\-]", "", str(code or "")).upper()


def norm_email(email: str) -> str:
    return str(email or "").strip().lower()


def mac(event_id: str, kind: str, value: str) -> str:
    return hmac.new(_secret(), f"{event_id}:{kind}:{value}".encode(), hashlib.sha256).hexdigest()


def sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def mask(code: str) -> str:
    code = norm_ticket(code)
    return "•••• " + code[-4:] if len(code) > 4 else "••••"


def bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Lipsește cheia de acces.")
    return authorization[7:].strip()


# ---------- încărcare din baza de date ----------


def load_event(conn, event_id: str) -> dict:
    row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Evenimentul nu există.")
    return dict(row)


def admin_event(conn, event_id: str, authorization: str | None) -> dict:
    ev = load_event(conn, event_id)
    if not hmac.compare_digest(ev["admin_hash"], sha(bearer(authorization))):
        raise HTTPException(403, "Cheia de organizator nu e bună.")
    return ev


def attendee_of(conn, event_id: str, authorization: str | None) -> dict:
    row = conn.execute("SELECT * FROM attendees WHERE event_id = ? AND session_hash = ?", (event_id, sha(bearer(authorization)))).fetchone()
    if row is None:
        raise HTTPException(401, "Sesiunea a expirat. Introdu din nou biletul.")
    return dict(row)


def categories(conn, event_id: str) -> list[dict]:
    rows = conn.execute("SELECT * FROM event_categories WHERE event_id = ? ORDER BY position, rowid", (event_id,)).fetchall()
    return [dict(r) for r in rows]


def clip_out(event_id: str, r) -> dict:
    r = dict(r)
    return {
        "id": r["id"], "name": r["name"], "duration": r["duration"], "width": r["width"], "height": r["height"],
        "size": r["size"], "created_at": r["created_at"], "category": r["category_id"], "hidden": bool(r["hidden"]),
        "orientation": "vertical" if r["height"] > r["width"] else "horizontal",
        "thumb_url": f"/api/events/{event_id}/clips/{r['id']}/thumb",
    }


def custom_tracks(project_id: str) -> list[dict]:
    path = main.project_dir(project_id) / "music.json"
    return json.loads(path.read_text()) if path.exists() else []


# ---------- modele ----------


class CategoryIn(BaseModel):
    id: str = ""
    name: str = Field(min_length=1, max_length=60)
    kind: Literal["artist", "zona", "altele"] = "artist"
    vibe: str = "auto"  # auto | trap | house | techno | groove | chill | original (sunetul filmat)
    track: str = ""  # o piesă anume din bibliotecă


class EventIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    date: str = ""
    city: str = ""
    description: str = Field("", max_length=600)
    language: Literal["ro", "en"] = "ro"
    max_clips: int = Field(10, ge=1, le=10)
    categories: list[CategoryIn] = []


class EventPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    date: str | None = None
    city: str | None = None
    description: str | None = Field(None, max_length=600)
    language: Literal["ro", "en"] | None = None
    max_clips: int | None = Field(None, ge=1, le=10)
    categories: list[CategoryIn] | None = None


class AttendeeIn(BaseModel):  # rândurile invalide nu opresc importul: se numără la „ignorate”
    ticket: str = Field("", max_length=128)
    email: str = Field("", max_length=254)


class AttendeesIn(BaseModel):
    attendees: list[AttendeeIn] = Field(max_length=MAX_ATTENDEES)
    replace: bool = False


class LoginIn(BaseModel):
    ticket: str = Field(min_length=1, max_length=128)
    email: str = Field(min_length=1, max_length=254)


class ClipPatch(BaseModel):
    category: str | None = None
    hidden: bool | None = None


class RenderIn(BaseModel):
    kind: Literal["reel", "aftermovie"] = "reel"
    category: str = ""  # reel: o categorie sau "" = tot evenimentul
    variants: int = Field(3, ge=1, le=6)
    preset: str = "auto"
    length: int = 0  # reel: 0 = automat (~18 s), 15–60; aftermovie: 60–180
    music: str = "auto"  # auto | original | vibe:<stil> | id-ul unei piese


# ---------- organizatorul: evenimentul ----------


def save_categories(conn, event_id: str, items: list[CategoryIn]) -> None:
    if len(items) > MAX_CATEGORIES:
        raise HTTPException(422, f"Cel mult {MAX_CATEGORIES} de categorii.")
    old = {c["id"] for c in categories(conn, event_id)}
    keep = set()
    for pos, c in enumerate(items):
        cid = c.id if c.id in old else secrets.token_hex(4)
        keep.add(cid)
        vibe = c.vibe if c.vibe in (*music.VIBES, "auto", "original") else "auto"
        conn.execute(
            "INSERT INTO event_categories (id, event_id, name, kind, vibe, track, position) VALUES (?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, vibe = excluded.vibe, track = excluded.track, position = excluded.position",
            (cid, event_id, c.name.strip(), c.kind, vibe, c.track, pos),
        )
    for cid in old - keep:
        used = conn.execute("SELECT COUNT(*) FROM clips c JOIN events e ON e.project_id = c.project_id WHERE e.id = ? AND c.category_id = ?",
                            (event_id, cid)).fetchone()[0]
        if used:
            raise HTTPException(409, "O categorie are deja clipuri: mută-le înainte s-o ștergi.")
        conn.execute("DELETE FROM event_categories WHERE id = ?", (cid,))


@router.post("", status_code=201)
def create_event(data: EventIn) -> dict:
    event_id, project_id, key = secrets.token_hex(5), secrets.token_hex(6), secrets.token_urlsafe(24)
    t = main.now()
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO projects (id, name, artist, date, city, tickets, language, tone, theme, edit_style, status, created_at, updated_at) "
            "VALUES (?, ?, '', ?, ?, '', ?, 'energic', 'atmosfera', '{}', 'created', ?, ?)",
            (project_id, data.name, data.date, data.city, data.language, t, t),
        )
        conn.execute(
            "INSERT INTO events (id, project_id, name, date, city, description, language, max_clips, status, admin_hash, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)",
            (event_id, project_id, data.name, data.date, data.city, data.description, data.language, data.max_clips, sha(key), t, t),
        )
        save_categories(conn, event_id, data.categories)
    (main.project_dir(project_id) / "raw").mkdir(parents=True, exist_ok=True)
    return {**admin_view(event_id), "admin_key": key}


@router.get("/{event_id}")
def public_view(event_id: str) -> dict:
    """Ce vede participantul înainte să intre: numele, categoriile, dacă se mai poate urca."""
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        cats = categories(conn, event_id)
        n = conn.execute("SELECT COUNT(*), COUNT(DISTINCT attendee_id) FROM clips WHERE project_id = ? AND hidden = 0", (ev["project_id"],)).fetchone()
    return {
        "id": ev["id"], "name": ev["name"], "date": ev["date"], "city": ev["city"], "description": ev["description"],
        "language": ev["language"], "status": ev["status"], "max_clips": ev["max_clips"],
        "categories": [{"id": c["id"], "name": c["name"], "kind": c["kind"]} for c in cats],
        "clips": n[0], "contributors": n[1],
    }


def admin_view(event_id: str) -> dict:
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        cats = categories(conn, event_id)
        clips = conn.execute("SELECT * FROM clips WHERE project_id = ? ORDER BY created_at, rowid", (ev["project_id"],)).fetchall()
        att = conn.execute("SELECT COUNT(*), SUM(last_login != '') FROM attendees WHERE event_id = ?", (event_id,)).fetchone()
        labels = dict(conn.execute("SELECT id, label FROM attendees WHERE event_id = ?", (event_id,)).fetchall())
        status = conn.execute("SELECT status, step, progress, error FROM projects WHERE id = ?", (ev["project_id"],)).fetchone()
    results = pipeline.read_results(ev["project_id"])
    counts = defaultdict(int)
    for c in clips:
        if not c["hidden"]:
            counts[c["category_id"]] += 1
    analysis = None
    if results.get("moments"):
        analysis = {
            "clips": len(results["preprocess"]["clips"]), "moments": len(results["moments"]["items"]),
            "frames": len(results.get("vision", {}).get("frames", [])), "footage": results["preprocess"].get("footage_seconds", 0),
            "multicam": len((results["audio"].get("sync") or {}).get("groups", [])),
        }
    return {
        "id": ev["id"], "name": ev["name"], "date": ev["date"], "city": ev["city"], "description": ev["description"],
        "language": ev["language"], "status": ev["status"], "max_clips": ev["max_clips"], "created_at": ev["created_at"],
        "categories": [{**{k: c[k] for k in ("id", "name", "kind", "vibe", "track")}, "clips": counts[c["id"]]} for c in cats],
        "attendees": att[0] or 0, "logged_in": att[1] or 0,
        "contributors": len({c["attendee_id"] for c in clips if not c["hidden"] and c["attendee_id"]}),
        "clips": [{**clip_out(event_id, c), "by": labels.get(c["attendee_id"], "organizator")} for c in clips],
        "job": dict(status) if status else None, "analysis": analysis, "stale": bool(analysis) and stale(ev, clips, results),
        "music": custom_tracks(ev["project_id"]),
    }


def stale(ev: dict, clips, results: dict) -> bool:
    """Clipurile s-au schimbat după analiză (ascunse, mutate, adăugate): randările noi cer o analiză nouă."""
    visible = {c["id"] for c in clips if not c["hidden"]}
    return visible != set(results.get("preprocess", {}).get("clips", {})) or results.get("partition") != partition_of(ev, clips)


@router.get("/{event_id}/admin")
def get_admin(event_id: str, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
    return admin_view(event_id)


@router.patch("/{event_id}")
def patch_event(event_id: str, data: EventPatch, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        fields = data.model_dump(exclude_none=True, exclude={"categories"})
        if fields:
            cols = ", ".join(f"{k} = ?" for k in fields)
            conn.execute(f"UPDATE events SET {cols}, updated_at = ? WHERE id = ?", (*fields.values(), main.now(), event_id))
            proj = {k: v for k, v in fields.items() if k in ("name", "date", "city", "language")}
            if proj:
                conn.execute(f"UPDATE projects SET {', '.join(f'{k} = ?' for k in proj)} WHERE id = ?", (*proj.values(), ev["project_id"]))
        if data.categories is not None:
            save_categories(conn, event_id, data.categories)
    return admin_view(event_id)


@router.delete("/{event_id}", status_code=204)
def delete_event(event_id: str, authorization: str | None = Header(None)):
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        main.ensure_idle(conn, ev["project_id"])
        if conn.execute("SELECT 1 FROM renders WHERE event_id = ? AND status IN ('queued', 'processing')", (event_id,)).fetchone():
            raise HTTPException(409, "Se randează încă. Așteaptă să termine.")
        conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
        conn.execute("DELETE FROM projects WHERE id = ?", (ev["project_id"],))
    shutil.rmtree(main.project_dir(ev["project_id"]), ignore_errors=True)


# ---------- organizatorul: biletele ----------


def import_attendees(event_id: str, rows: list[tuple[str, str]], replace: bool) -> dict:
    t = main.now()
    added = updated = skipped = 0
    with db.connect() as conn:
        if replace:
            conn.execute("DELETE FROM attendees WHERE event_id = ?", (event_id,))
        total = conn.execute("SELECT COUNT(*) FROM attendees WHERE event_id = ?", (event_id,)).fetchone()[0]
        for ticket, email in rows:
            ticket, email = norm_ticket(ticket), norm_email(email)
            if len(ticket) < 3 or "@" not in email:
                skipped += 1
                continue
            th, eh = mac(event_id, "ticket", ticket), mac(event_id, "email", email)
            old = conn.execute("SELECT id, email_hash FROM attendees WHERE event_id = ? AND ticket_hash = ?", (event_id, th)).fetchone()
            if old:
                if old["email_hash"] != eh:  # biletul a fost transferat: sesiunea veche nu mai e valabilă
                    conn.execute("UPDATE attendees SET email_hash = ?, session_hash = '' WHERE id = ?", (eh, old["id"]))
                    updated += 1
                continue
            if total >= MAX_ATTENDEES:
                skipped += 1
                continue
            conn.execute("INSERT INTO attendees (id, event_id, ticket_hash, email_hash, label, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                         (secrets.token_hex(6), event_id, th, eh, mask(ticket), t))
            added += 1
            total += 1
    return {"added": added, "updated": updated, "skipped": skipped, "total": total}


TICKET_COLS = ("barcode", "bar_code", "ticket", "ticket_code", "ticket_id", "code", "cod", "cod_bare", "cod_bilet", "bilet", "qr", "ean")
EMAIL_COLS = ("email", "e-mail", "mail", "email_address", "adresa_email")


def parse_csv(text: str) -> list[tuple[str, str]]:
    """CSV de la casa de bilete: separatorul și coloanele se ghicesc (cod de bare / bilet + email)."""
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows:
        return []
    head = [re.sub(r"\s+", "_", h.strip().lower()) for h in rows[0]]
    ti = next((i for i, h in enumerate(head) if h in TICKET_COLS), None)
    ei = next((i for i, h in enumerate(head) if h in EMAIL_COLS), None)
    if ti is None:
        ti = next((i for i, h in enumerate(head) if any(k in h for k in ("barcode", "ticket", "bilet", "cod"))), None)
    if ei is None:
        ei = next((i for i, h in enumerate(head) if "mail" in h), None)
    body = rows[1:]
    if ti is None or ei is None:  # fără antet: coloana cu @ e emailul, prima alta e biletul
        body = rows
        first = rows[0]
        ei = next((i for i, v in enumerate(first) if "@" in v), None)
        ti = next((i for i in range(len(first)) if i != ei), None)
        if ei is None or ti is None:
            raise HTTPException(422, "Nu găsesc coloanele: am nevoie de codul biletului și de email.")
    return [(r[ti], r[ei]) for r in body if len(r) > max(ti, ei)]


@router.post("/{event_id}/attendees")
def add_attendees(event_id: str, data: AttendeesIn, authorization: str | None = Header(None)) -> dict:
    """Importul prin API (casa de bilete trimite lista direct): [{ticket, email}]."""
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
    return import_attendees(event_id, [(a.ticket, a.email) for a in data.attendees], data.replace)


@router.post("/{event_id}/attendees/csv")
async def upload_attendees(event_id: str, file: UploadFile, replace: bool = False, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
    raw = await file.read(30 * 1024 * 1024 + 1)
    if len(raw) > 30 * 1024 * 1024:
        raise HTTPException(413, "Fișierul e prea mare (max. 30 MB).")
    text = raw.decode("utf-8-sig", errors="replace")
    return import_attendees(event_id, parse_csv(text), replace)


@router.delete("/{event_id}/attendees", status_code=204)
def clear_attendees(event_id: str, authorization: str | None = Header(None)):
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
        conn.execute("DELETE FROM attendees WHERE event_id = ?", (event_id,))


# ---------- participantul ----------

_fails: dict[str, list[float]] = defaultdict(list)
_fails_lock = threading.Lock()


def throttle(key: str) -> None:
    """Cel mult 8 încercări greșite în 10 minute, pe eveniment și IP: codurile de bare nu se ghicesc prin încercări."""
    with _fails_lock:
        recent = [t for t in _fails[key] if time.time() - t < 600]
        _fails[key] = recent
        if len(recent) >= 8:
            raise HTTPException(429, "Prea multe încercări. Mai încearcă în câteva minute.")


@router.post("/{event_id}/login")
def login(event_id: str, data: LoginIn, request: Request) -> dict:
    # IP-ul vine de la uvicorn (--proxy-headers îl ia din nginx); antetul X-Forwarded-For trimis de client se poate falsifica
    key = f"{event_id}:{request.client.host if request.client else ''}"
    throttle(key)
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        row = conn.execute("SELECT * FROM attendees WHERE event_id = ? AND ticket_hash = ?",
                           (event_id, mac(event_id, "ticket", norm_ticket(data.ticket)))).fetchone()
        if row is None or not hmac.compare_digest(row["email_hash"], mac(event_id, "email", norm_email(data.email))):
            with _fails_lock:
                _fails[key].append(time.time())
            raise HTTPException(403, "Biletul sau emailul nu se potrivesc.")
        token = secrets.token_urlsafe(24)
        conn.execute("UPDATE attendees SET session_hash = ?, last_login = ? WHERE id = ?", (sha(token), main.now(), row["id"]))
    return {"token": token, **me_view(ev, dict(row))}


def me_view(ev: dict, att: dict) -> dict:
    with db.connect() as conn:
        clips = conn.execute("SELECT * FROM clips WHERE project_id = ? AND attendee_id = ? ORDER BY created_at, rowid", (ev["project_id"], att["id"])).fetchall()
    return {"label": att["label"], "max_clips": ev["max_clips"], "status": ev["status"], "clips": [clip_out(ev["id"], c) for c in clips]}


@router.get("/{event_id}/me")
def me(event_id: str, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        att = attendee_of(conn, event_id, authorization)
    return me_view(ev, att)


@router.post("/{event_id}/clips", status_code=201)
def upload(event_id: str, file: UploadFile, category: str, authorization: str | None = Header(None)) -> dict:
    """Participantul (sesiunea lui) sau organizatorul (cheia lui) urcă un clip într-o categorie."""
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        try:
            att = attendee_of(conn, event_id, authorization)
        except HTTPException:
            admin_event(conn, event_id, authorization)
            att = None
        if att and ev["status"] != "open":
            raise HTTPException(409, "Organizatorul a închis încărcările.")
        if category not in {c["id"] for c in categories(conn, event_id)}:
            raise HTTPException(422, "Alege o categorie.")
        if att:
            used = conn.execute("SELECT COUNT(*) FROM clips WHERE project_id = ? AND attendee_id = ?", (ev["project_id"], att["id"])).fetchone()[0]
            if used >= ev["max_clips"]:
                raise HTTPException(409, f"Ai urcat deja {ev['max_clips']} clipuri.")
    clip = main.store_clip(ev["project_id"], file, limit=MAX_EVENT_CLIPS, extra={"attendee_id": att["id"] if att else "", "category_id": category})
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip.id,)).fetchone()
    return clip_out(event_id, row)


def find_event_clip(conn, ev: dict, clip_id: str):
    row = conn.execute("SELECT * FROM clips WHERE id = ? AND project_id = ?", (clip_id, ev["project_id"])).fetchone()
    if row is None:
        raise HTTPException(404, "Clipul nu există.")
    return row


@router.delete("/{event_id}/clips/{clip_id}", status_code=204)
def remove_clip(event_id: str, clip_id: str, authorization: str | None = Header(None)):
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        row = find_event_clip(conn, ev, clip_id)
        try:
            att = attendee_of(conn, event_id, authorization)
            if row["attendee_id"] != att["id"]:
                raise HTTPException(403, "Poți șterge doar clipurile tale.")
            if ev["status"] != "open":
                raise HTTPException(409, "Organizatorul a închis încărcările.")
        except HTTPException as e:
            if e.status_code != 401:
                raise
            admin_event(conn, event_id, authorization)
    _delete(ev, clip_id)


def _delete(ev: dict, clip_id: str) -> None:
    with db.connect() as conn:
        row = find_event_clip(conn, ev, clip_id)
        main.ensure_idle(conn, ev["project_id"])
        conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))
    base = main.project_dir(ev["project_id"])
    (base / "raw" / row["file"]).unlink(missing_ok=True)
    (base / "thumbs" / f"{clip_id}.jpg").unlink(missing_ok=True)
    for f in (base / "work").glob(f"{clip_id}.*"):
        f.unlink(missing_ok=True)


@router.patch("/{event_id}/clips/{clip_id}")
def patch_clip(event_id: str, clip_id: str, data: ClipPatch, authorization: str | None = Header(None)) -> dict:
    """Organizatorul ascunde un clip (nu intră în montaje) sau îl mută în altă categorie."""
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        find_event_clip(conn, ev, clip_id)
        if data.category is not None:
            if data.category not in {c["id"] for c in categories(conn, event_id)}:
                raise HTTPException(422, "Categoria nu există.")
            conn.execute("UPDATE clips SET category_id = ? WHERE id = ?", (data.category, clip_id))
        if data.hidden is not None:
            conn.execute("UPDATE clips SET hidden = ? WHERE id = ?", (int(data.hidden), clip_id))
        row = find_event_clip(conn, ev, clip_id)
    return clip_out(event_id, row)


@router.get("/{event_id}/clips/{clip_id}/thumb")
def clip_thumb(event_id: str, clip_id: str):
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        find_event_clip(conn, ev, clip_id)
    path = main.project_dir(ev["project_id"]) / "thumbs" / f"{clip_id}.jpg"
    if not path.exists():
        raise HTTPException(404, "Clipul nu are thumbnail.")
    return FileResponse(path, media_type="image/jpeg")


# ---------- închiderea și analiza ----------


def partition_of(ev: dict, clips) -> dict[str, list[str]]:
    out: dict[str, list[str]] = defaultdict(list)
    for c in clips:
        if not c["hidden"]:
            out[c["category_id"] or "_"].append(c["id"])
    return {k: sorted(v) for k, v in sorted(out.items())}


def start_analysis(ev: dict) -> None:
    with db.connect() as conn:
        main.ensure_idle(conn, ev["project_id"])
        clips = conn.execute("SELECT * FROM clips WHERE project_id = ?", (ev["project_id"],)).fetchall()
    n = sum(1 for c in clips if not c["hidden"])
    if n == 0:
        raise HTTPException(409, "Nu există niciun clip de analizat.")
    pid = ev["project_id"]
    pipeline.budget[pid] = max(pipeline.VISION_BUDGET, min(150, 2 * n))  # mai multe cadre la Gemini, dar plafonat (free tier)
    pipeline.partition[pid] = partition_of(ev, clips)
    pipeline.start(pid, only=ANALYSIS)


@router.post("/{event_id}/close", status_code=202)
def close(event_id: str, authorization: str | None = Header(None)) -> dict:
    """Gata evenimentul: nu se mai urcă nimic, pornește analiza (sunet, cadre, momente) pe tot ce s-a strâns."""
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        conn.execute("UPDATE events SET status = 'closed', updated_at = ? WHERE id = ?", (main.now(), event_id))
    start_analysis(ev)
    return admin_view(event_id)


@router.post("/{event_id}/reopen")
def reopen(event_id: str, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
        conn.execute("UPDATE events SET status = 'open', updated_at = ? WHERE id = ?", (main.now(), event_id))
    return admin_view(event_id)


@router.post("/{event_id}/analyze", status_code=202)
def analyze(event_id: str, authorization: str | None = Header(None)) -> dict:
    """Din nou, după ce organizatorul a ascuns / mutat clipuri (clipurile deja pregătite nu se mai pregătesc)."""
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
    start_analysis(ev)
    return admin_view(event_id)


@router.get("/{event_id}/status")
def status(event_id: str, authorization: str | None = Header(None)) -> dict:
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        renders = conn.execute("SELECT id, status, progress FROM renders WHERE event_id = ? AND status IN ('queued', 'processing')", (event_id,)).fetchall()
    return {"job": main.project_status(ev["project_id"]).model_dump(), "renders": [dict(r) for r in renders]}


# ---------- muzica ----------


@router.post("/{event_id}/music", status_code=201)
async def upload_track(event_id: str, file: UploadFile, title: str = "", vibe: str = "house", authorization: str | None = Header(None)) -> dict:
    """O piesă a organizatorului (cu drepturi de folosire), pe lângă biblioteca fără copyright."""
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"):
        raise HTTPException(415, "Trimite un fișier audio (MP3, WAV, M4A).")
    folder = main.project_dir(ev["project_id"]) / "music"
    folder.mkdir(parents=True, exist_ok=True)
    tid = "own" + secrets.token_hex(4)
    path = folder / f"{tid}{ext}"
    with path.open("wb") as f:
        shutil.copyfileobj(file.file, f, 1024 * 1024)
    if path.stat().st_size > 60 * 1024 * 1024:
        path.unlink()
        raise HTTPException(413, "Fișierul e prea mare (max. 60 MB).")
    t = {"id": tid, "title": (title or Path(file.filename or "piesa").stem)[:80], "artist": "organizator", "genre": "", "vibe": vibe if vibe in music.VIBES else "house",
         "path": str(path), "source": "organizator", "license": "drepturile organizatorului", "license_url": "", "url": ""}
    try:
        a = music.analysis(t)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
        path.unlink(missing_ok=True)
        raise HTTPException(422, "Nu pot citi fișierul audio.") from e
    t.update(bpm=round(a["tempo"], 1), key="", duration=round(a["duration"], 1))
    if a["duration"] < 20:
        path.unlink(missing_ok=True)
        raise HTTPException(422, "Piesa e prea scurtă (minim 20 s).")
    tracks = [*custom_tracks(ev["project_id"]), t]
    (main.project_dir(ev["project_id"]) / "music.json").write_text(json.dumps(tracks, ensure_ascii=False))
    return {k: v for k, v in t.items() if k != "path"}


# ---------- randările (biblioteca evenimentului) ----------


def render_out(r) -> dict:
    r = dict(r)
    return {**{k: r[k] for k in ("id", "kind", "variant", "status", "progress", "error", "created_at", "finished_at")},
            "category": r["category_id"], "params": json.loads(r["params"]), **json.loads(r["info"] or "{}")}


@router.post("/{event_id}/renders", status_code=202)
def create_renders(event_id: str, data: RenderIn, authorization: str | None = Header(None)) -> list[dict]:
    """O cerere = un lot de variante (reel-uri) sau un aftermovie. Toate rămân în bibliotecă până le șterge organizatorul."""
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        cats = {c["id"]: c for c in categories(conn, event_id)}
        st = conn.execute("SELECT status FROM projects WHERE id = ?", (ev["project_id"],)).fetchone()[0]
    if st in main.BUSY:
        raise HTTPException(409, "Analiza rulează încă. Așteaptă să termine.")
    results = pipeline.read_results(ev["project_id"])
    if not results.get("moments"):
        raise HTTPException(409, "Închide încărcările ca să analizăm clipurile, apoi generează.")
    if data.category and data.category not in cats:
        raise HTTPException(422, "Categoria nu există.")
    if data.music not in ("auto", "original") and not data.music.startswith("vibe:") and not music.find(data.music, custom_tracks(ev["project_id"])):
        raise HTTPException(422, "Piesa nu există.")
    n = 1 if data.kind == "aftermovie" else data.variants
    batch = secrets.token_hex(3)
    params = data.model_dump() | {"batch": batch, "seed": random.randrange(1 << 30)}
    if data.kind == "aftermovie":
        params["length"] = min(AFTERMOVIE_LENGTHS, key=lambda x: abs(x - (data.length or 90)))
        params["category"] = ""
    created = []
    with db.connect() as conn:
        for v in range(1, n + 1):
            rid = secrets.token_hex(6)
            conn.execute("INSERT INTO renders (id, event_id, kind, category_id, variant, params, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                         (rid, event_id, data.kind, params["category"], v, json.dumps(params), main.now()))
            created.append(rid)
    for rid in created:
        pipeline.submit(run_render, rid)
    with db.connect() as conn:
        rows = conn.execute(f"SELECT * FROM renders WHERE id IN ({','.join('?' * len(created))})", created).fetchall()
    return [render_out(r) for r in rows]


@router.get("/{event_id}/renders")
def list_renders(event_id: str, authorization: str | None = Header(None)) -> list[dict]:
    with db.connect() as conn:
        admin_event(conn, event_id, authorization)
        # cel mai nou lot primul, variantele unui lot în ordine
        rows = conn.execute(
            "SELECT r.* FROM renders r WHERE r.event_id = ? ORDER BY (SELECT MIN(b.rowid) FROM renders b WHERE b.event_id = r.event_id "
            "AND json_extract(b.params, '$.batch') = json_extract(r.params, '$.batch')) DESC, r.variant", (event_id,)).fetchall()
    return [render_out(r) for r in rows]


@router.delete("/{event_id}/renders/{render_id}", status_code=204)
def delete_render(event_id: str, render_id: str, authorization: str | None = Header(None)):
    with db.connect() as conn:
        ev = admin_event(conn, event_id, authorization)
        row = conn.execute("SELECT * FROM renders WHERE id = ? AND event_id = ?", (render_id, event_id)).fetchone()
        if row is None:
            raise HTTPException(404, "Randarea nu există.")
        if row["status"] == "processing":
            raise HTTPException(409, "Se randează acum. Așteaptă să termine.")
        conn.execute("DELETE FROM renders WHERE id = ?", (render_id,))
    for f in (main.project_dir(ev["project_id"]) / "out" / "renders").glob(f"{render_id}.*"):
        f.unlink(missing_ok=True)


@router.api_route("/{event_id}/files/{name}", methods=["GET", "HEAD"])
def render_file(event_id: str, name: str, download: bool = False):
    """Video-urile și posterele din bibliotecă. Id-urile randărilor nu se pot ghici (48 de biți)."""
    if not re.fullmatch(r"[0-9a-f]{12}\.(mp4|jpg)", name):
        raise HTTPException(404, "Fișierul nu există.")
    with db.connect() as conn:
        ev = load_event(conn, event_id)
        if not conn.execute("SELECT 1 FROM renders WHERE id = ? AND event_id = ?", (name[:12], event_id)).fetchone():
            raise HTTPException(404, "Fișierul nu există.")
    path = main.project_dir(ev["project_id"]) / "out" / "renders" / name
    if not path.is_file():
        raise HTTPException(404, "Fișierul nu există.")
    if download:
        return FileResponse(path, filename=f"{re.sub(r'[^a-z0-9]+', '-', ev['name'].lower()).strip('-')}-{name}")
    return FileResponse(path)


def recover() -> None:
    with db.connect() as conn:
        conn.execute("UPDATE renders SET status = 'error', error = 'Serverul a repornit în timpul randării. Generează din nou.' "
                     "WHERE status IN ('queued', 'processing')")


# ---------- jobul de randare ----------


class RenderError(Exception):
    pass


def set_render(rid: str, **fields) -> None:
    cols = ", ".join(f"{k} = ?" for k in fields)
    with db.connect() as conn:
        conn.execute(f"UPDATE renders SET {cols} WHERE id = ?", (*fields.values(), rid))


class Ticker:
    def __init__(self, rid: str):
        self.rid, self.last = rid, 0.0

    def __call__(self, value: float) -> None:
        if time.time() - self.last >= 0.7:
            self.last = time.time()
            set_render(self.rid, progress=round(min(0.99, max(0.0, value)), 3))


def subset(results: dict, clip_ids: set[str]) -> tuple[dict, dict, list[dict]]:
    """Analiza proiectului restrânsă la o categorie: clipurile pregătite, sunetul (cu timeline-ul lor) și cadrele."""
    prepared = {c: v for c, v in results["preprocess"]["clips"].items() if c in clip_ids}
    a = results["audio"]
    offsets, t = {}, 0
    for c in prepared:
        offsets[c] = t
        t += len(a["clips"][c]["energy"])
    groups = [g for g in (a.get("sync") or {}).get("groups", []) if set(g["offsets"]) <= clip_ids]
    audio = {**a, "clips": {c: a["clips"][c] for c in prepared}, "timeline": {"offsets": offsets, "energy": []},
             "sync": {"pairs": [], "groups": groups}}
    audio["anchor"] = a["anchor"] if a["anchor"] in prepared else max(prepared, key=lambda c: a["clips"][c].get("mean", 0) * min(1, prepared[c]["duration"] / 15))
    frames = [f for f in results["vision"]["frames"] if f["clip"] in clip_ids]
    return prepared, audio, frames


def jitter(frames: list[dict], seed: int, amount: float) -> list[dict]:
    """Variantele: scorurile vizuale ușor amestecate, ca fiecare variantă să prindă și alte momente."""
    if not amount:
        return frames
    rng = random.Random(seed)
    return [{**f, "score": max(0.0, min(10.0, f["score"] + rng.uniform(-amount, amount)))} for f in frames]


def pick_track(choice: str, cat: dict | None, cat_audio: list[dict], seed: int, variant: int, extra: list[dict],
               after: dict | None = None, exclude: set[str] | None = None) -> dict | None:
    """None = sunetul filmat (ancora). Altfel o piesă: aleasă explicit, din stilul cerut sau ghicit din clipuri."""
    if choice == "original" or (choice == "auto" and cat and cat["vibe"] == "original"):
        return None
    if choice not in ("auto",) and not choice.startswith("vibe:"):
        return music.find(choice, extra)
    if choice == "auto" and cat and cat.get("track"):
        t = music.find(cat["track"], extra)
        if t and variant == 1:
            return t
    vibe = choice[5:] if choice.startswith("vibe:") else (cat["vibe"] if cat and cat["vibe"] in music.VIBES else music.guess_vibe(cat_audio, cat["kind"] if cat else "artist"))
    options = music.choose(vibe, max(variant, 6), seed=seed, after=after, exclude=exclude, extra=extra)
    return options[(variant - 1) % len(options)]


def edit_with(track: dict | None, style: dict, project: dict, lang: str, picked: list[dict], audio: dict, prepared: dict,
              base: Path, content=None) -> tuple[dict, dict, dict | None]:
    """Planul editorului pe beat-urile piesei (sau ale sunetului filmat). Întoarce planul, clipurile pentru randare
    și analiza piesei."""
    if track is None:
        return editor.make_edit(style, project, lang, picked, audio, prepared, base, content), prepared, None
    an = music.analysis(track)
    m_audio = {"anchor": "music", "clips": {"music": an}}
    m_prepared = {**prepared, "music": {"duration": an["duration"], "video": "", "name": track["title"], "width": 0, "height": 0}}
    plan = editor.make_edit(style, project, lang, picked, m_audio, m_prepared, base, content)
    return plan, m_prepared, an


def track_info(t: dict | None) -> dict | None:
    if t is None:
        return None
    return {k: t.get(k, "") for k in ("id", "title", "artist", "source", "license", "license_url", "bpm", "vibe")}


def render_piece(rid: str, tag: str, plan: dict, prepared: dict, track: dict | None, base: Path, title: str, card_line: str,
                 tick, share: tuple[float, float]) -> Path:
    """Un montaj (un reel sau un capitol): ASS + bucata de piesă + FFmpeg."""
    work = base / "work" / "renders"
    work.mkdir(parents=True, exist_ok=True)
    ass = work / f"{rid}{tag}.ass"
    reel.write_ass(ass, plan, card_line, title, label=reel.ai_label(plan.get("style")))
    seg = None
    if track is not None:
        seg = work / f"{rid}{tag}.wav"
        music.segment(track, plan["audio_start"], plan["duration"], seg)
    out = work / f"{rid}{tag}.mp4"
    a, b = share
    pipeline.run_ffmpeg(reel.ffmpeg_args(plan, prepared, base, ass, out, audio=seg), plan["duration"], lambda f: tick(a + (b - a) * f))
    if seg is not None:
        seg.unlink(missing_ok=True)
    info = media.probe(out)
    pipeline.check_length(info, plan["duration"], "piesă")
    return out


def run_render(rid: str) -> None:
    started = time.time()
    try:
        with db.connect() as conn:
            r = dict(conn.execute("SELECT * FROM renders WHERE id = ?", (rid,)).fetchone() or {})
            if not r:
                return
            ev = load_event(conn, r["event_id"])
            cats = categories(conn, ev["id"])
            clips = conn.execute("SELECT id, category_id, attendee_id FROM clips WHERE project_id = ? AND hidden = 0", (ev["project_id"],)).fetchall()
        set_render(rid, status="processing", progress=0.01)
        params = json.loads(r["params"])
        results = pipeline.read_results(ev["project_id"])
        tick = Ticker(rid)
        info = (render_reel_job if r["kind"] == "reel" else render_aftermovie)(rid, r, params, ev, cats, clips, results, tick)
        info["seconds"] = round(time.time() - started, 1)
        set_render(rid, status="done", progress=1, info=json.dumps(info, ensure_ascii=False), finished_at=main.now())
    except RenderError as e:
        set_render(rid, status="error", error=str(e), finished_at=main.now())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        set_render(rid, status="error", error="Ceva nu a mers la randare. Încearcă din nou.", finished_at=main.now())
    finally:
        print(f"render {rid}: {time.time() - started:.1f} s", flush=True)


def project_for(ev: dict, cat: dict | None) -> dict:
    return {"name": ev["name"], "artist": cat["name"] if cat and cat["kind"] == "artist" else "", "date": ev["date"], "city": ev["city"],
            "tickets": "", "language": ev["language"], "theme": "atmosfera"}


def finish(rid: str, src: Path, base: Path, kind: str) -> dict:
    out_dir = base / "out" / "renders"
    out_dir.mkdir(parents=True, exist_ok=True)
    out, poster = out_dir / f"{rid}.mp4", out_dir / f"{rid}.jpg"
    src.replace(out)
    info = media.probe(out)
    media.thumbnail(out, poster, at=min(1.2 if kind == "reel" else 2.5, info["video_duration"] / 2))
    return {"file": f"{rid}.mp4", "poster": f"{rid}.jpg", "duration": info["video_duration"], "width": info["width"],
            "height": info["height"], "bytes": out.stat().st_size}


def render_reel_job(rid: str, r: dict, params: dict, ev: dict, cats: list[dict], clips, results: dict, tick) -> dict:
    cat = next((c for c in cats if c["id"] == r["category_id"]), None)
    ids = {c["id"] for c in clips if not cat or c["category_id"] == cat["id"]} & set(results["preprocess"]["clips"])
    if not ids:
        raise RenderError("Categoria nu are clipuri analizate. Rulează din nou analiza.")
    prepared, audio, frames = subset(results, ids)
    seed = params["seed"] + 7919 * r["variant"]
    picked = moments.pick(jitter(frames, seed, 0 if r["variant"] == 1 else 1.6), audio, prepared)["items"]
    if not picked:
        raise RenderError("Nu am găsit momente bune în clipurile categoriei.")
    tick(0.08)
    extra = custom_tracks(ev["project_id"])
    track = pick_track(params["music"], cat, [audio["clips"][c] for c in prepared], params["seed"], r["variant"], extra)
    preset = params["preset"]
    if preset not in presets.PRESETS:  # „AI alege” la prima variantă, apoi alte stiluri, ca variantele să difere
        preset = "auto" if r["variant"] == 1 else REEL_PRESETS[(params["seed"] + r["variant"]) % len(REEL_PRESETS)]
    footage = sum(c["duration"] for c in prepared.values())
    length = params["length"] or (0 if footage >= 24 else max(10, int(footage)))  # puțin material: un reel mai scurt, nu cadre repetate
    # pe primul cadru: artistul / zona (ca reel-urile unui festival să se deosebească), apoi textele presetului
    style = {"preset": preset, "length": length, "ai_label": True, "brief": f"Categoria: {cat['name']}" if cat else "",
             "overrides": {"texts": [cat["name"]]} if cat else {}}
    lang = "en" if ev["language"] == "en" else "ro"
    plan, m_prepared, _ = edit_with(track, style, project_for(ev, cat), lang, picked, audio, prepared, main.project_dir(ev["project_id"]))
    tick(0.18)
    base = main.project_dir(ev["project_id"])
    title = cat["name"] if cat else ev["name"]
    line = (" · ".join(x for x in (ev["name"], ev["city"]) if x)) if cat else pipeline.CARD_LINE[lang]
    out = render_piece(rid, "", plan, m_prepared, track, base, title, line, tick, (0.18, 0.97))
    by = {c["id"]: c["attendee_id"] for c in clips}
    used = {c["clip"] for c in plan["cuts"] if c.get("clip") in by}
    return {**finish(rid, out, base, "reel"), "title": title, "preset": plan["spec"].get("id") if plan.get("spec") else preset,
            "preset_name": (plan.get("spec") or {}).get("name", ""), "why": plan.get("concept", ""), "track": track_info(track),
            "clips": len(used), "contributors": len({by[c] for c in used if by[c]}), "cuts": len(plan["cuts"]), "source": plan.get("source", "")}


def chapters(cats: list[dict], clips, analyzed: set[str], total: float) -> list[dict]:
    """Un capitol pe categorie (în ordinea organizatorului), lungimea după câte clipuri are, între 12 și 40 s."""
    groups = []
    for c in cats:
        ids = {x["id"] for x in clips if x["category_id"] == c["id"]} & analyzed
        if ids:
            groups.append({"cat": c, "ids": ids})
    loose = {x["id"] for x in clips if not x["category_id"]} & analyzed
    if loose:
        groups.append({"cat": None, "ids": loose})
    if not groups:
        return []
    while len(groups) > 1 and total / len(groups) < 12:  # prea multe capitole: le păstrăm pe cele mai bogate
        groups.remove(min(groups, key=lambda g: len(g["ids"])))
    weight = sum(len(g["ids"]) ** 0.5 for g in groups)
    for g in groups:
        g["length"] = max(12.0, min(40.0, total * len(g["ids"]) ** 0.5 / weight))
    scale = total / sum(g["length"] for g in groups)
    for g in groups:
        g["length"] = round(max(10.0, g["length"] * scale), 1)
    return groups


def render_aftermovie(rid: str, r: dict, params: dict, ev: dict, cats: list[dict], clips, results: dict, tick) -> dict:
    """16:9, un capitol pe categorie cu piesa lui (piesele se leagă: tempo apropiat, tonalitate vecină), titlul
    categoriei pe primul cadru, crossfade între capitole, finalul cu numărul celor care au filmat."""
    analyzed = set(results["preprocess"]["clips"])
    groups = chapters(cats, clips, analyzed, float(params["length"]))
    if not groups:
        raise RenderError("Nu există clipuri analizate. Rulează din nou analiza.")
    base = main.project_dir(ev["project_id"])
    lang = "en" if ev["language"] == "en" else "ro"
    extra = custom_tracks(ev["project_id"])
    by = {c["id"]: c["attendee_id"] for c in clips}
    people = len({by[c] for c in analyzed if by.get(c)})
    credit = (f"Filmed by {people} fans" if lang == "en" else f"Filmat de {people} oameni din public") if people else (ev["city"] or ev["date"])
    preset = params["preset"] if params["preset"] in presets.PRESETS else "mainstage"
    pieces, used_tracks, prev, tracks, used_clips = [], set(), None, [], set()
    n = len(groups)
    for i, g in enumerate(groups):
        cat = g["cat"]
        prepared, audio, frames = subset(results, g["ids"])
        g["length"] = min(g["length"], max(10.0, sum(c["duration"] for c in prepared.values())))
        target = max(6, min(30, round(g["length"] / 1.5)))
        picked = moments.pick(jitter(frames, params["seed"] + i, 0.8), audio, prepared, target=target)["items"]
        if not picked:
            continue
        track = pick_track(params["music"], cat, [audio["clips"][c] for c in prepared], params["seed"] + i, 1, extra,
                           after=prev, exclude=used_tracks)
        if track is not None:
            used_tracks.add(track["id"])
            prev = track
        last = i == n - 1
        title = ev["name"] if i == 0 else (cat["name"] if cat else ev["name"])
        overrides = {"texts": [title], "card": last}
        style = {"preset": preset, "overrides": overrides, "length": int(round(g["length"])), "ai_label": True}
        content = editor.default_content(picked, project_for(ev, cat), lang, presets.resolve(preset, overrides))
        with reel.frame(1280, 720):
            plan, m_prepared, _ = edit_with(track, style, project_for(ev, cat), lang, picked, audio, prepared, base, content)
            a, b = 0.05 + 0.85 * i / n, 0.05 + 0.85 * (i + 1) / n
            line = credit  # finalul: câți oameni au filmat
            pieces.append((render_piece(rid, f".ch{i:02d}", plan, m_prepared, track, base, ev["name"], line, tick, (a, b)), plan["duration"]))
        tracks.append({"chapter": title if i else (cat["name"] if cat else ev["name"]), **(track_info(track) or {"title": "sunetul filmat"})})
        used_clips |= {c["clip"] for c in plan["cuts"] if c.get("clip") in by}
    if not pieces:
        raise RenderError("Nu am găsit momente bune pentru aftermovie.")
    out = base / "work" / "renders" / f"{rid}.mp4"
    join(pieces, out, tick)
    for p, _ in pieces:
        p.unlink(missing_ok=True)
    return {**finish(rid, out, base, "aftermovie"), "title": ev["name"], "preset": preset, "preset_name": presets.PRESETS[preset].name,
            "chapters": tracks, "track": tracks[0] if tracks else None, "clips": len(used_clips),
            "contributors": len({by[c] for c in used_clips if by[c]}), "source": "algoritm"}


def join(pieces: list[tuple[Path, float]], out: Path, tick) -> None:
    """Capitolele, legate cu crossfade (imagine și sunet)."""
    if len(pieces) == 1:
        shutil.copyfile(pieces[0][0], out)
        return
    args: list[str] = []
    for p, _ in pieces:
        args += ["-i", str(p)]
    f, v, a, at = [], "[0:v]", "[0:a]", pieces[0][1]
    for i in range(1, len(pieces)):
        off = at - XFADE
        f.append(f"{v}[{i}:v]xfade=transition=fade:duration={XFADE}:offset={off:.3f}[v{i}]")
        f.append(f"{a}[{i}:a]acrossfade=d={XFADE}:c1=tri:c2=tri[a{i}]")
        v, a = f"[v{i}]", f"[a{i}]"
        at = off + pieces[i][1]
    args += ["-filter_complex", ";".join(f), "-map", v, "-map", a, "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
             "-pix_fmt", "yuv420p", "-r", str(reel.FPS), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out)]
    pipeline.run_ffmpeg(args, at, lambda x: tick(0.9 + 0.09 * x))
