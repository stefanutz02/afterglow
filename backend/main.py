"""Afterglow API, public la https://api-afterglow.erainnovations.ro. Toate rutele încep cu /api/."""

import json
import os
from importlib import metadata
import platform
import secrets
import shutil
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from dotenv import find_dotenv, load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

import db
import editor
import media
import pipeline
import presets
import recap
import sync

load_dotenv(find_dotenv())

def read_version() -> str:
    # o singură sursă: frontend/package.json (același repo și pe server)
    try:
        return json.loads((Path(__file__).resolve().parent.parent / "frontend" / "package.json").read_text())["version"]
    except (OSError, ValueError, KeyError):
        return "necunoscută"


VERSION = read_version()
STARTED = time.time()

MAX_CLIPS = 10
MAX_CLIP_SECONDS = 60
MAX_CLIP_BYTES = 500 * 1024 * 1024  # un minut 4K de pe telefon are ~400 MB
CLIP_EXTENSIONS = {".mp4", ".mov"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init()
    pipeline.recover()
    events.recover()
    yield


app = FastAPI(title="Afterglow API", version=VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan)

# Frontend-ul static stă pe alt domeniu (DirectAdmin), deci are nevoie de CORS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:3000").split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


def data_dir() -> Path:
    return Path(os.getenv("DATA_DIR", "data"))


def project_dir(project_id: str) -> Path:
    return data_dir() / "projects" / project_id


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "service": "afterglow-api",
        "version": VERSION,
        "uptime_s": round(time.time() - STARTED),
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "data_dir_writable": os.access(data_dir(), os.W_OK),
    }


# ---------- F1: proiectul evenimentului ----------


class EditStyle(BaseModel):
    """Stilul editului: un preset (sau „auto”: îl alege Gemini) + ce a schimbat organizatorul + descrierea liberă.
    Câmpurile vechi din v0.13 (grade, font, text…) se traduc în overrides; restul se ignoră."""

    model_config = {"str_strip_whitespace": True}

    preset: Literal[("auto", *presets.PRESETS)] = "auto"  # type: ignore[valid-type]
    overrides: dict = Field(default={})
    brief: str = Field(default="", max_length=600)
    length: int = Field(default=0, ge=0, le=60)  # durata reel/recap în secunde; 0 = automat (~18 s)
    ai_label: bool = True  # „Made with Afterglow AI” arsă în video
    subtitles: Literal["pop", "bold", "minimal", "karaoke"] = "pop"  # F15: stilul subtitrărilor din recap
    grade: str = Field(default="auto", max_length=20)
    font: str = Field(default="auto", max_length=20)
    transitions: list[str] = Field(default=[], max_length=20)
    motions: list[str] = Field(default=[], max_length=20)
    fx: list[str] = Field(default=[], max_length=20)
    speeds: list[str] = Field(default=[], max_length=20)
    text: list[str] = Field(default=[], max_length=20)

    @field_validator("overrides")
    @classmethod
    def known_fields(cls, v: dict) -> dict:
        # doar câmpurile unui StyleSpec, validate; textele organizatorului scurtate
        clean = {k: x for k, x in v.items() if k in presets.EDITABLE}
        if isinstance(clean.get("texts"), list):
            clean["texts"] = [str(t)[:80] for t in clean["texts"][:2]]
        if isinstance(clean.get("end_line"), str):
            clean["end_line"] = clean["end_line"][:80]
        presets.resolve("mainstage", clean)  # aruncă doar dacă tot e invalid; resolve ignoră câmpurile greșite
        return clean


class ProjectIn(BaseModel):
    model_config = {"str_strip_whitespace": True}

    name: str = Field(min_length=1, max_length=120)
    artist: str = Field(default="", max_length=120)
    date: str = Field(default="", max_length=40)
    city: str = Field(default="", max_length=120)
    tickets: str = Field(default="", max_length=300)
    about: str = Field(default="", max_length=600)  # „despre eveniment”: ajută AI-ul să știe ce fel de eveniment e
    language: Literal["ro", "en", "both"] = "ro"
    tone: Literal["energic", "elegant", "amuzant"] = "energic"
    theme: Literal["atmosfera", "nostalgie", "anunt"] = "atmosfera"  # o singură idee pe clip (rețeta)
    edit_style: EditStyle = EditStyle()


class Clip(BaseModel):
    id: str
    name: str
    size: int
    duration: float
    width: int
    height: int
    fps: float
    codec: str
    has_audio: bool
    orientation: Literal["vertical", "horizontal"]
    thumb_url: str
    created_at: str
    prepared: bool = False  # F3 deja făcut în fundal, imediat după upload


class Project(ProjectIn):
    id: str
    status: str
    created_at: str
    updated_at: str
    clips: list[Clip] = []


def clip_from_row(row) -> Clip:
    r = dict(row)
    return Clip(
        **{k: r[k] for k in ("id", "name", "size", "duration", "width", "height", "fps", "codec", "created_at")},
        has_audio=bool(r["has_audio"]),
        orientation="vertical" if r["height"] > r["width"] else "horizontal",
        thumb_url=f"/api/projects/{r['project_id']}/clips/{r['id']}/thumb",
        prepared=pipeline.is_prepared(r["project_id"], r["id"]),
    )


BUSY = ("queued", "processing")


def ensure_idle(conn, project_id: str) -> None:
    """Cât timp rulează procesarea, clipurile nu se schimbă."""
    status = conn.execute("SELECT status FROM projects WHERE id = ?", (project_id,)).fetchone()
    if status and status[0] in BUSY:
        raise HTTPException(409, "Proiectul se procesează acum. Așteaptă să termine.")


def load_project(conn, project_id: str, event_ok: bool = False) -> Project:
    row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    # proiectul intern al unui eveniment se folosește doar prin /api/events (cu cheia organizatorului)
    if row is None or (not event_ok and conn.execute("SELECT 1 FROM events WHERE project_id = ?", (project_id,)).fetchone()):
        raise HTTPException(404, "Proiectul nu există.")
    clips = conn.execute("SELECT * FROM clips WHERE project_id = ? ORDER BY created_at, rowid", (project_id,)).fetchall()
    data = dict(row)
    data["edit_style"] = json.loads(data.get("edit_style") or "{}")
    return Project(**data, clips=[clip_from_row(c) for c in clips])


@app.post("/api/projects", status_code=201)
def create_project(data: ProjectIn) -> Project:
    project = Project(**data.model_dump(), id=secrets.token_hex(6), status="created", created_at=now(), updated_at=now())
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO projects (id, name, artist, date, city, tickets, about, language, tone, theme, edit_style, status, created_at, updated_at) "
            "VALUES (:id, :name, :artist, :date, :city, :tickets, :about, :language, :tone, :theme, :edit_style, :status, :created_at, :updated_at)",
            {**project.model_dump(exclude={"clips"}), "edit_style": project.edit_style.model_dump_json()},
        )
    return project


@app.get("/api/projects/{project_id}")
def get_project(project_id: str) -> Project:
    with db.connect() as conn:
        return load_project(conn, project_id)


@app.delete("/api/projects/{project_id}", status_code=204)
def delete_project(project_id: str):
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    shutil.rmtree(project_dir(project_id), ignore_errors=True)


# ---------- F2: upload clipuri ----------


@app.post("/api/projects/{project_id}/clips", status_code=201)
def upload_clip(project_id: str, file: UploadFile) -> Clip:
    return store_clip(project_id, file)


def store_clip(project_id: str, file: UploadFile, limit: int = MAX_CLIPS, extra: dict | None = None) -> Clip:
    """Salvează, validează (ffprobe) și pornește pregătirea unui clip. `extra`: coloane în plus (participantul, categoria)."""
    started = time.time()
    with db.connect() as conn:
        load_project(conn, project_id, event_ok=extra is not None)
        ensure_idle(conn, project_id)
        count = conn.execute("SELECT COUNT(*) FROM clips WHERE project_id = ?", (project_id,)).fetchone()[0]
    if count >= limit:
        raise HTTPException(409, f"Proiectul are deja {limit} clipuri.")

    name = Path(file.filename or "clip").name
    ext = Path(name).suffix.lower()
    if ext not in CLIP_EXTENSIONS:
        raise HTTPException(415, "Doar fișiere MP4 sau MOV.")

    clip_id = secrets.token_hex(6)
    raw = project_dir(project_id) / "raw" / f"{clip_id}{ext}"
    raw.parent.mkdir(parents=True, exist_ok=True)

    size = 0
    with raw.open("wb") as out:
        while chunk := file.file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_CLIP_BYTES:
                out.close()
                raw.unlink(missing_ok=True)
                raise HTTPException(413, f"Clipul are peste {MAX_CLIP_BYTES // 1024 // 1024} MB.")
            out.write(chunk)

    try:
        info = media.probe(raw)
    except media.InvalidVideo:
        raw.unlink(missing_ok=True)
        raise HTTPException(422, "Fișierul nu e un video valid.")
    if info["duration"] > MAX_CLIP_SECONDS + 1:
        raw.unlink(missing_ok=True)
        raise HTTPException(422, f"Clipul are {info['duration']:.0f} s; maximul e {MAX_CLIP_SECONDS} s.")

    media.thumbnail(raw, project_dir(project_id) / "thumbs" / f"{clip_id}.jpg", at=min(1.0, info["duration"] / 3))

    row = {"id": clip_id, "project_id": project_id, "name": name, "file": raw.name, "size": size, "created_at": now(), **info,
           "attendee_id": "", "category_id": "", **(extra or {})}
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO clips (id, project_id, name, file, size, duration, width, height, fps, codec, has_audio, created_at, attendee_id, category_id) "
            "VALUES (:id, :project_id, :name, :file, :size, :duration, :width, :height, :fps, :codec, :has_audio, :created_at, :attendee_id, :category_id)",
            row,
        )
        conn.execute("UPDATE projects SET status = 'uploaded', updated_at = ? WHERE id = ?", (now(), project_id))
    pipeline.prepare_early(project_id, clip_id)  # F3 pornește acum, nu după ce au ajuns toate clipurile
    clip = clip_from_row(row)
    print(f"clip {project_id}/{clip_id}: {size / 1e6:.1f} MB, {info['duration']} s, {time.time() - started:.1f} s pe server", flush=True)
    return clip


def find_clip(conn, project_id: str, clip_id: str):
    row = conn.execute("SELECT * FROM clips WHERE id = ? AND project_id = ?", (clip_id, project_id)).fetchone()
    if row is None:
        raise HTTPException(404, "Clipul nu există.")
    return row


@app.get("/api/projects/{project_id}/clips/{clip_id}/thumb")
def clip_thumb(project_id: str, clip_id: str):
    with db.connect() as conn:
        find_clip(conn, project_id, clip_id)
    path = project_dir(project_id) / "thumbs" / f"{clip_id}.jpg"
    if not path.exists():
        raise HTTPException(404, "Clipul nu are thumbnail.")
    return FileResponse(path, media_type="image/jpeg")


@app.delete("/api/projects/{project_id}/clips/{clip_id}", status_code=204)
def delete_clip(project_id: str, clip_id: str):
    with db.connect() as conn:
        row = find_clip(conn, project_id, clip_id)
        ensure_idle(conn, project_id)
        conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))
    (project_dir(project_id) / "raw" / row["file"]).unlink(missing_ok=True)
    (project_dir(project_id) / "thumbs" / f"{clip_id}.jpg").unlink(missing_ok=True)
    for f in (project_dir(project_id) / "work").glob(f"{clip_id}.*"):  # pregătirea de la upload
        f.unlink(missing_ok=True)


# ---------- Procesare (F3 și pașii care vin) ----------


class Status(BaseModel):
    status: str
    step: str
    steps: list[str]
    progress: float
    message: str
    error: str
    elapsed_s: float
    queue: int
    eta_s: float | None = None  # secunde rămase, din procesările trecute (F11)
    planned: list[str] = []  # pașii pe care îi face jobul curent (o reeditare nu reanalizează)


@app.post("/api/projects/{project_id}/process", status_code=202)
def start_processing(project_id: str) -> Status:
    with db.connect() as conn:
        project = load_project(conn, project_id)
        ensure_idle(conn, project_id)
    if not project.clips:
        raise HTTPException(422, "Proiectul nu are clipuri.")
    pipeline.start(project_id)
    return project_status(project_id)


@app.post("/api/projects/{project_id}/edit", status_code=202)
def reedit(project_id: str, style: EditStyle) -> Status:
    """„Editează din nou”: salvează stilul și refac doar editul AI, reel-ul și recap-ul (analiza rămâne).
    Dacă s-a schimbat doar stilul subtitrărilor (F15), se reface doar recap-ul: montajul rămâne exact același."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
        results = pipeline.read_results(project_id)
        if "moments" not in results:
            raise HTTPException(422, "Proiectul nu e analizat încă. Procesează-l întâi.")
        conn.execute("UPDATE projects SET edit_style = ?, updated_at = ? WHERE id = ?", (style.model_dump_json(), now(), project_id))
    old = (results.get("edit") or {}).get("style") or {}
    new = style.model_dump()
    same_edit = all(old.get(k) == new.get(k) for k in ("preset", "overrides", "brief", "length", "ai_label"))
    if same_edit and "recap" in results and "reel" in results:
        pipeline.set_subtitles(project_id, style.subtitles)
        pipeline.start(project_id, {"recap"})
    else:
        pipeline.start(project_id, pipeline.REEDIT)
    return project_status(project_id)


class TextsIn(BaseModel):
    tone: Literal["energic", "elegant", "amuzant"] | None = None


@app.post("/api/projects/{project_id}/texts", status_code=202)
def rewrite_texts(project_id: str, body: TextsIn = TextsIn()) -> Status:
    """F9 / F14: (re)scrie textele de postare și calendarul, opțional cu alt ton. Fără să atingă video-urile."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
        if "moments" not in pipeline.read_results(project_id):
            raise HTTPException(422, "Proiectul nu e analizat încă. Procesează-l întâi.")
        if body.tone:
            conn.execute("UPDATE projects SET tone = ?, updated_at = ? WHERE id = ?", (body.tone, now(), project_id))
    pipeline.start(project_id, pipeline.TEXTS, body.tone)
    return project_status(project_id)


class CoverIn(BaseModel):
    model_config = {"str_strip_whitespace": True}

    moment: str | None = Field(default=None, max_length=8)  # id-ul momentului („03”); None = cel mai bun cadru, ales de cod
    title: str | None = Field(default=None, max_length=60)  # None / gol = numele evenimentului


@app.post("/api/projects/{project_id}/cover")
def make_cover(project_id: str, body: CoverIn = CoverIn()) -> dict:
    """F13: reface coperta (9:16 și 4:5) cu alt moment și / sau alt titlu. Durează ~1 s, deci răspunde direct."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
    results = pipeline.read_results(project_id)
    if "reel" not in results:
        raise HTTPException(422, "Coperta se face după montaj. Procesează proiectul întâi.")
    if body.moment and body.moment not in {m["id"] for m in results["moments"]["items"]}:
        raise HTTPException(422, "Momentul nu există.")
    out = pipeline.make_cover(project_id, results, body.moment or None, body.title or None)
    if out.get("error"):
        raise HTTPException(500, out["error"])
    pipeline.write_results(project_id, results)
    return out


@app.post("/api/projects/{project_id}/sync")
def sync_clips(project_id: str) -> dict:
    """F17: care clipuri au fost filmate în același timp (după sunet) și cu ce decalaj. Doar citește clipurile pregătite;
    procesarea face același lucru în pasul audio și folosește rezultatul la alegerea momentelor."""
    with db.connect() as conn:
        project = load_project(conn, project_id)
    base = project_dir(project_id)
    onsets, durations = {}, {}
    for c in project.clips:
        cache = base / "work" / f"{c.id}.json"
        if not cache.exists():
            raise HTTPException(409, f"Clipul {c.name} nu e pregătit încă.")
        prepared = json.loads(cache.read_text())
        onsets[c.id], durations[c.id] = sync.onset(str(base / prepared["audio"])), prepared["duration"]
    started = time.time()
    out = sync.groups(onsets, durations) if len(onsets) > 1 else {"pairs": [], "groups": []}
    return {**out, "clips": len(onsets), "seconds": round(time.time() - started, 2)}


# ---------- F21: planul de postare pe 7 zile ----------


class ContextIn(BaseModel):
    about: str = Field(default="", max_length=600)


@app.post("/api/projects/{project_id}/context")
def project_context(project_id: str, body: ContextIn) -> dict:
    """Corectura organizatorului: salvează „despre eveniment” și caută din nou (Gemini + Google Search, câteva secunde).
    Textele făcute de acum înainte (montaj, kit, Studio) folosesc rezumatul nou."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
        conn.execute("UPDATE projects SET about = ?, updated_at = ? WHERE id = ?", (body.about.strip(), now(), project_id))
    results = pipeline.read_results(project_id)
    results.pop("context", None)
    ctx = pipeline.project_info(project_id, results)["context"]
    pipeline.write_results(project_id, results)
    return ctx


class WeekIn(BaseModel):
    start: str = Field("", max_length=10)  # AAAA-LL-ZZ; gol = mâine
    platforms: list[str] = []
    tone: str = ""
    font: str = ""
    grade: str = ""
    accent: str = Field("", max_length=7)


@app.post("/api/projects/{project_id}/week", status_code=202)
def make_week(project_id: str, body: WeekIn) -> Status:
    """Pornește kitul pe 7 zile (randări noi, durează 1–3 minute); rezultatul ajunge în analiză, la `week`."""
    import week

    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
    results = pipeline.read_results(project_id)
    if not results.get("moments") or not (results.get("reel") or results.get("edit")):
        raise HTTPException(409, "Proiectul nu e procesat încă.")
    if not [p for p in body.platforms if p in week.PLATFORMS]:
        raise HTTPException(422, "Alege cel puțin o platformă.")
    results["week_request"] = body.model_dump()
    pipeline.write_results(project_id, results)
    pipeline.start(project_id, only={"week"})
    return project_status(project_id)


# ---------- Studio: editorul de după randare (manual + chat cu AI) ----------


class StudioIn(BaseModel):
    plan: dict
    at: float = 0.0


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=600)
    plan: dict | None = None
    history: list[dict] = []


def studio_context(project_id: str) -> tuple[dict, dict]:
    with db.connect() as conn:
        project = load_project(conn, project_id)
    results = pipeline.read_results(project_id)
    if not results.get("edit") or not results.get("moments"):
        raise HTTPException(409, "Montajul nu e gata încă.")
    return project.model_dump(), results


def studio_plan(draft: dict | None, results: dict) -> dict:
    import studio

    try:
        return studio.sanitize(draft or results["edit"], results["edit"], results["moments"]["items"], results["preprocess"]["clips"], results["audio"])
    except studio.StudioError as e:
        raise HTTPException(422, str(e)) from e


@app.post("/api/projects/{project_id}/studio/check")
def studio_check(project_id: str, body: StudioIn) -> dict:
    """Planul modificat, validat: granițele lipite de beat, duratele recalculate (UI-ul îl folosește după fiecare tragere)."""
    _, results = studio_context(project_id)
    return studio_plan(body.plan, results)


@app.post("/api/projects/{project_id}/studio/preview")
def studio_preview(project_id: str, body: StudioIn) -> dict:
    _, results = studio_context(project_id)
    plan = studio_plan(body.plan, results)
    try:
        out = pipeline.studio_preview(project_id, plan, body.at)
    except pipeline.StepError as e:
        raise HTTPException(500, str(e)) from e
    return {**out, "plan": plan, "version": int(time.time() * 1000)}


@app.post("/api/projects/{project_id}/studio/chat")
def studio_chat(project_id: str, body: ChatIn) -> dict:
    """Chatul cu AI: cererea organizatorului → operații pe plan (validate în cod) + un răspuns scurt."""
    import studio

    project, results = studio_context(project_id)
    plan = studio_plan(body.plan, results)
    lang = "en" if project["language"] == "en" else "ro"
    try:
        out = studio.ask(body.message, body.history, plan, results["moments"]["items"], lang, results.get("context"))
    except studio.StudioError as e:
        raise HTTPException(503, str(e)) from e
    changed, done = studio.apply(out.ops, plan, results["moments"]["items"])
    new = studio_plan(changed, results)
    return {"reply": out.reply, "done": done, "plan": new, "focus": max(0.0, min(out.focus, new["duration"] - 1))}


@app.post("/api/projects/{project_id}/studio/render", status_code=202)
def studio_render(project_id: str, body: StudioIn) -> Status:
    """Randează din nou reel-ul și recap-ul cu planul din Studio (fără reanaliză, aceeași voce dacă durata e aceeași)."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
    _, results = studio_context(project_id)
    plan = studio_plan(body.plan, results)
    if not results["edit"].get("manual"):
        results["edit_auto"] = results["edit"]  # montajul AI, ca organizatorul să poată reveni la el
    plan["version"] = results["edit"].get("version", 0) + 1
    results["edit"] = plan
    pipeline.write_results(project_id, results)
    pipeline.start(project_id, only={"reel", "recap"})
    return project_status(project_id)


@app.post("/api/projects/{project_id}/studio/reset", status_code=202)
def studio_reset(project_id: str) -> Status:
    """Înapoi la montajul făcut de AI (înainte de modificările din Studio)."""
    with db.connect() as conn:
        load_project(conn, project_id)
        ensure_idle(conn, project_id)
    _, results = studio_context(project_id)
    if not results.get("edit_auto"):
        raise HTTPException(409, "Montajul nu a fost modificat în Studio.")
    results["edit"] = {**results.pop("edit_auto"), "version": results["edit"].get("version", 0) + 1}
    pipeline.write_results(project_id, results)
    pipeline.start(project_id, only={"reel", "recap"})
    return project_status(project_id)


class Preview(BaseModel):
    file: str
    seconds: float
    reused_content: bool
    preset: str
    preset_name: str
    concept: str
    source: str
    texts: list[str]
    end_line: str
    cuts: int
    spec: dict


@app.post("/api/projects/{project_id}/preview")
def quick_preview(project_id: str, style: EditStyle) -> Preview:
    """„Previzualizare rapidă”: primele 6 s la 360p, cu stilul din formular, fără să schimbe proiectul."""
    with db.connect() as conn:
        load_project(conn, project_id)
    try:
        return Preview(**pipeline.quick_preview(project_id, style.model_dump()))
    except pipeline.StepError as e:
        raise HTTPException(422, str(e))


@app.get("/api/editor")
def editor_options() -> dict:
    """Preseturile și vocabularul lor, pentru galeria de stiluri și „Personalizează”."""
    return {
        "presets": presets.catalog(),
        "grades": {k: v[2] for k, v in editor.GRADES.items() if k not in presets.LEGACY_GRADES},
        "fonts": {k: v[1] for k, v in editor.FONTS.items()},
    }


@app.get("/api/projects/{project_id}/status")
def project_status(project_id: str) -> Status:
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Proiectul nu există.")
    elapsed = 0.0
    if row["job_started"]:
        end = datetime.fromisoformat(row["job_finished"]) if row["job_finished"] else datetime.now(timezone.utc)
        elapsed = (end - datetime.fromisoformat(row["job_started"])).total_seconds()
    planned = pipeline.planned(project_id)
    eta = None
    if row["status"] in ("queued", "processing"):
        with db.connect() as conn:
            footage = conn.execute("SELECT COALESCE(SUM(duration), 0) FROM clips WHERE project_id = ?", (project_id,)).fetchone()[0]
        step = row["step"] if row["status"] == "processing" and row["step"] in planned else planned[0]
        eta = pipeline.eta(project_id, step, row["progress"] if row["status"] == "processing" else 0, planned, footage)
    return Status(
        status=row["status"], step=row["step"], steps=[name for name, _ in pipeline.STEPS], progress=row["progress"],
        message=row["message"], error=row["error"], elapsed_s=round(elapsed, 1), queue=pipeline.jobs()["queued"],
        eta_s=eta, planned=planned,
    )


@app.get("/api/projects/{project_id}/analysis")
def project_analysis(project_id: str) -> dict:
    """Rezultatele pipeline-ului (project.json): fișiere preprocesate, timpi; mai târziu curba și momentele."""
    with db.connect() as conn:
        load_project(conn, project_id)
        busy = conn.execute("SELECT status FROM projects WHERE id = ?", (project_id,)).fetchone()[0] in BUSY
    results = pipeline.read_results(project_id)
    if "moments" in results and "context" not in results and not busy:  # proiect procesat înainte de v0.23: îl căutăm o dată
        pipeline.project_info(project_id, results)
        pipeline.write_results(project_id, results)
    return results


@app.api_route("/api/projects/{project_id}/files/{path:path}", methods=["GET", "HEAD"])
def project_file(project_id: str, path: str, download: bool = False):
    """Fișierele generate, doar din work/ și out/ (nu originalele din raw/). `?download=1` = descărcare, nu redare."""
    base = project_dir(project_id).resolve()
    target = (base / path).resolve()
    if not (target.is_relative_to(base / "work") or target.is_relative_to(base / "out")) or not target.is_file():
        raise HTTPException(404, "Fișierul nu există.")
    if download:
        return FileResponse(target, filename=f"afterglow-{target.name}")
    return FileResponse(target)


# ---------- Diagnostic: tot ce trebuie știut despre server, fără secrete ----------


def memory_mb() -> dict:
    try:
        info = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
        kb = lambda k: int(info[k].split()[0])  # noqa: E731
        return {"total": kb("MemTotal") // 1024, "available": kb("MemAvailable") // 1024}
    except (OSError, KeyError):
        return {}  # nu e Linux (ex. local, pe Mac)


def package_versions(*names: str) -> dict:
    out = {}
    for name in names:
        try:
            out[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            out[name] = ""
    return out


@app.get("/api/diagnostics")
def diagnostics():
    path = data_dir()
    disk = shutil.disk_usage(path if path.exists() else ".")
    with db.connect() as conn:
        totals = conn.execute(
            "SELECT (SELECT COUNT(*) FROM projects) AS projects, COUNT(*) AS clips, "
            "COALESCE(SUM(size), 0) AS bytes, COALESCE(SUM(duration), 0) AS seconds FROM clips"
        ).fetchone()
        recent = conn.execute(
            "SELECT p.id, p.name, p.status, p.created_at, COUNT(c.id) AS clips, COALESCE(SUM(c.duration), 0) AS seconds, "
            "COALESCE(SUM(c.size), 0) AS bytes FROM projects p LEFT JOIN clips c ON c.project_id = p.id "
            "GROUP BY p.id ORDER BY p.created_at DESC LIMIT 10"
        ).fetchall()
    return {
        "version": VERSION,
        "uptime_s": round(time.time() - STARTED),
        "server": {
            "python": platform.python_version(),
            "os": platform.platform(terse=True),
            "cpus": os.cpu_count(),
            "load": [round(x, 2) for x in os.getloadavg()],
            "memory_mb": memory_mb(),
            "disk_gb": {"total": round(disk.total / 1e9, 1), "free": round(disk.free / 1e9, 1)},
        },
        "tools": {"ffmpeg": media.tool_version("ffmpeg"), "ffprobe": media.tool_version("ffprobe"), **package_versions("librosa", "numpy", "google-genai", "faster-whisper", "edge-tts")},
        "steps": [name for name, _ in pipeline.STEPS],
        "storage": {
            "data_dir": str(path.resolve()),
            "data_dir_writable": os.access(path, os.W_OK),
            "db_mb": round(db.db_path().stat().st_size / 1e6, 2) if db.db_path().exists() else 0,
        },
        "totals": {
            "projects": totals["projects"],
            "clips": totals["clips"],
            "clips_gb": round(totals["bytes"] / 1e9, 2),
            "clips_minutes": round(totals["seconds"] / 60, 1),
        },
        "jobs": pipeline.jobs(),
        "limits": {"max_clips": MAX_CLIPS, "max_clip_seconds": MAX_CLIP_SECONDS, "max_clip_mb": MAX_CLIP_BYTES // 1024 // 1024, "extensions": sorted(CLIP_EXTENSIONS)},
        # doar dacă sunt setate, niciodată valorile
        "config": {
            "gemini_key": bool(os.getenv("GEMINI_API_KEY")),
            "gemini_model": os.getenv("GEMINI_MODEL", ""),
            "elevenlabs_key": bool(os.getenv("ELEVENLABS_API_KEY")),
            "tts_provider": os.getenv("TTS_PROVIDER", ""),
            "elevenlabs_voice_ro": bool(os.getenv("ELEVENLABS_VOICE_ID_RO")),
            "elevenlabs_voice_en": bool(os.getenv("ELEVENLABS_VOICE_ID_EN")),
            "whisper_model": os.getenv("WHISPER_MODEL", ""),
            "frontend_origins": os.getenv("FRONTEND_ORIGINS", ""),
        },
        "elevenlabs": recap.elevenlabs_status(),
        "recent_projects": [dict(r) for r in recent],
    }


# ---------- Evenimente cu public (participanții urcă, organizatorul generează) ----------

import events  # noqa: E402 — folosește funcțiile de mai sus

app.include_router(events.router)


@app.get("/api/music")
def music_library() -> dict:
    """Biblioteca de muzică fără copyright pentru evenimente, cu stilurile ei."""
    import music

    return {"vibes": music.VIBES, "tracks": music.catalog()}
