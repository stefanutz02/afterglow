"""Procesarea unui proiect, în fundal. Un singur job rulează odată (CPU-ul e al tuturor), restul stau la coadă.

Progresul se scrie în tabelul `projects` (status, step, progress, message), rezultatele în `project.json`.
Pașii noi (F4 audio, F5 vision...) se adaugă în STEPS, în ordine.
"""

import json
import os
import subprocess
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import audio
import cover
import db
import media
import editor
import kit
import moments
import music
import recap
import reel
import sync
import vision

FPS = 30
SHORT_SIDE = 720
FRAME_EVERY = 2  # secunde între cadrele pentru analiza vizuală
WAV_RATE = 22050  # rata implicită din librosa
VISION_BUDGET = 36  # cadre trimise la Gemini pe proiect (free tier: ~6 cereri)
SYNC_MAX = 60  # clipuri comparate între ele pentru multi-cameră (perechile cresc cu n²)
budget: dict[str, int] = {}  # proiect → câte cadre merg la Gemini (evenimentele cu public au mai multe)
partition: dict[str, dict[str, list[str]]] = {}  # proiect → {categorie: [clipuri]}, pentru multi-cameră pe categorii

_executor = ThreadPoolExecutor(max_workers=1)
_early = ThreadPoolExecutor(max_workers=1)  # pregătirea clipurilor imediat după upload
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()
_queue: list[str] = []
_running: str | None = None


class StepError(Exception):
    """Eroare cu mesaj prietenos (în română) pentru UI."""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def project_dir(project_id: str) -> Path:
    return Path(os.getenv("DATA_DIR", "data")) / "projects" / project_id


# ---------- project.json ----------


def read_results(project_id: str) -> dict:
    path = project_dir(project_id) / "project.json"
    return json.loads(path.read_text()) if path.exists() else {}


def write_results(project_id: str, data: dict) -> None:
    path = project_dir(project_id) / "project.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    tmp.replace(path)  # atomic: polling-ul nu citește niciodată un fișier pe jumătate


# ---------- status ----------


class Progress:
    """Scrie progresul în baza de date, cel mult de 2 ori pe secundă."""

    def __init__(self, project_id: str, step: str):
        self.project_id, self.step, self.last = project_id, step, 0.0
        self.set(0, "", force=True)

    def set(self, value: float, message: str, force: bool = False) -> None:
        if not force and time.time() - self.last < 0.5:
            return
        self.last = time.time()
        with db.connect() as conn:
            conn.execute(
                "UPDATE projects SET step = ?, progress = ?, message = ?, updated_at = ? WHERE id = ?",
                (self.step, round(min(1.0, max(0.0, value)), 3), message, now(), self.project_id),
            )


def set_status(project_id: str, **fields) -> None:
    fields["updated_at"] = now()
    cols = ", ".join(f"{k} = ?" for k in fields)
    with db.connect() as conn:
        conn.execute(f"UPDATE projects SET {cols} WHERE id = ?", (*fields.values(), project_id))


def jobs() -> dict:
    return {"running": _running, "queued": len(_queue)}


def recover() -> None:
    """La pornire: joburile întrerupte de un restart nu mai rulează nicăieri."""
    with db.connect() as conn:
        conn.execute(
            "UPDATE projects SET status = 'error', error = 'Serverul a repornit în timpul procesării. Pornește din nou.' "
            "WHERE status IN ('queued', 'processing')"
        )


# ---------- F3: preprocesare ----------


def run_ffmpeg(args: list[str], duration: float, on_progress) -> None:
    """Rulează ffmpeg și raportează 0–1 după timpul procesat."""
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-nostats", "-progress", "pipe:1", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    assert proc.stdout
    for line in proc.stdout:
        if line.startswith("out_time_us=") and duration > 0:
            us = line.split("=", 1)[1].strip()
            if us.isdigit():
                on_progress(int(us) / 1e6 / duration)
    stderr = proc.stderr.read() if proc.stderr else ""
    if proc.wait(timeout=600) != 0:
        raise RuntimeError(stderr[-500:])


def _clip_lock(cid: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(cid, threading.Lock())


def prepare_clip(project_id: str, clip: dict, report=lambda f: None) -> dict:
    """F3 pentru un singur clip: 720p/30 fps + WAV + cadre. Rezultatul stă în work/<clip>.json, deci
    pregătirea pornită la upload nu se mai repetă la procesare. Un lock pe clip: nu se face de două ori deodată."""
    base = project_dir(project_id)
    work = base / "work"
    work.mkdir(parents=True, exist_ok=True)
    cid, d = clip["id"], clip["duration"]
    cache = work / f"{cid}.json"
    with _clip_lock(cid):
        if cache.exists():
            try:
                cached = json.loads(cache.read_text())
                if all((base / cached[k]).exists() for k in ("video", "audio")):
                    report(1.0)
                    return {**cached, "cached": True}
            except (ValueError, KeyError):
                pass
        started = time.time()
        video, audio, frames_dir = work / f"{cid}.mp4", work / f"{cid}.wav", work / "frames" / cid

        # 720 pe latura scurtă (vertical 720×1280, orizontal 1280×720), 30 fps, sunet AAC stereo.
        # Clipurile fără sunet primesc liniște, ca montajul de mai târziu să nu aibă cazuri speciale.
        scale = f"scale={SHORT_SIDE}:-2" if clip["height"] > clip["width"] else f"scale=-2:{SHORT_SIDE}"
        args = ["-i", str(base / "raw" / clip["file"])]
        if not clip["has_audio"]:
            args += ["-f", "lavfi", "-t", str(d), "-i", "anullsrc=r=48000:cl=stereo"]
        args += [
            "-map", "0:v:0", "-map", "0:a:0" if clip["has_audio"] else "1:a:0",
            "-vf", f"{scale},setsar=1,fps={FPS}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", "-shortest", str(video),
        ]
        run_ffmpeg(args, d, lambda f: report(0.85 * f))
        # WAV mono pentru librosa + un cadru la FRAME_EVERY secunde, dintr-o singură decodare
        frames_dir.mkdir(parents=True, exist_ok=True)
        for old in frames_dir.glob("*.jpg"):
            old.unlink()
        run_ffmpeg(
            ["-i", str(video), "-map", "0:a", "-ac", "1", "-ar", str(WAV_RATE), "-c:a", "pcm_s16le", str(audio),
             "-map", "0:v", "-vf", f"fps=1/{FRAME_EVERY},scale=480:-2", "-q:v", "4", str(frames_dir / "%03d.jpg")],
            d, lambda f: report(0.85 + 0.15 * f),
        )
        info = media.probe(video)
        rel = lambda p: str(p.relative_to(base))  # noqa: E731
        out = {
            "name": clip["name"],
            "video": rel(video),
            "audio": rel(audio),
            "audio_bytes": audio.stat().st_size,
            "frames": [rel(f) for f in sorted(frames_dir.glob("*.jpg"))],
            "frame_every": FRAME_EVERY,
            "width": info["width"],
            "height": info["height"],
            "fps": info["fps"],
            "duration": info["duration"],
            "seconds": round(time.time() - started, 2),
        }
        cache.write_text(json.dumps(out))
        return out


def prepare_early(project_id: str, clip_id: str) -> None:
    """Pornit imediat după upload, în fundal: când organizatorul apasă „Creează”, clipurile sunt deja pregătite."""
    def job() -> None:
        with db.connect() as conn:
            row = conn.execute("SELECT * FROM clips WHERE id = ? AND project_id = ?", (clip_id, project_id)).fetchone()
        if row is None:  # șters între timp
            return
        try:
            out = prepare_clip(project_id, dict(row))
            print(f"pregătit la upload {project_id}/{clip_id}: {out['seconds']} s", flush=True)
        except Exception as e:  # noqa: BLE001 — procesarea îl reface și raportează eroarea
            print(f"pregătire la upload {project_id}/{clip_id}: {type(e).__name__}: {e}", flush=True)

    _early.submit(job)


def is_prepared(project_id: str, clip_id: str) -> bool:
    return (project_dir(project_id) / "work" / f"{clip_id}.json").exists()


def preprocess(project_id: str, results: dict) -> None:
    with db.connect() as conn:
        clips = [dict(r) for r in conn.execute("SELECT * FROM clips WHERE project_id = ? AND hidden = 0 ORDER BY created_at, rowid", (project_id,))]
    progress = Progress(project_id, "preprocess")
    total = sum(c["duration"] for c in clips) or 1
    done_seconds = 0.0
    out: dict[str, dict] = {}

    for i, clip in enumerate(clips):
        d = clip["duration"]
        report = lambda f, i=i: progress.set((done_seconds + f * d) / total, f"{i}/{len(clips)}")  # noqa: E731
        try:
            out[clip["id"]] = prepare_clip(project_id, clip, report)
        except (RuntimeError, subprocess.TimeoutExpired, media.InvalidVideo) as e:
            print(f"preprocess {project_id}/{clip['id']}: {e}", flush=True)
            raise StepError(f"Nu am putut pregăti clipul {clip['name']}.") from e
        done_seconds += d
        progress.set(done_seconds / total, f"{i + 1}/{len(clips)}", force=True)

    early = sum(1 for c in out.values() if c.get("cached"))
    results["preprocess"] = {
        "clips": out, "seconds": round(sum(c["seconds"] for c in out.values()), 2), "footage_seconds": round(total, 2),
        "prepared_at_upload": early,
    }


def analyze_audio(project_id: str, results: dict) -> None:
    """F4: beat-uri, tempo și curba de energie, pe fiecare clip și pe tot proiectul (clipurile puse cap la cap)."""
    prepared = results["preprocess"]["clips"]
    progress = Progress(project_id, "audio")
    base = project_dir(project_id)
    started = time.time()
    clips: dict[str, dict] = {}
    for i, (cid, c) in enumerate(prepared.items()):
        progress.set(i / len(prepared), f"{i}/{len(prepared)}", force=True)
        try:
            clips[cid] = audio.analyze_clip(str(base / c["audio"]))
        except Exception as e:  # noqa: BLE001 — librosa aruncă tipuri diferite pentru fișiere stricate
            print(f"audio {project_id}/{cid}: {e!r}", flush=True)
            raise StepError(f"Nu am putut analiza sunetul din {c['name']}.") from e
        clips[cid]["name"] = c["name"]
    onsets = {cid: c.pop("_onset") for cid, c in clips.items()}
    audio.normalize(clips)
    # F17: clipurile filmate în același timp de pe telefoane diferite, puse pe un timeline comun.
    # La evenimentele cu public (sute de clipuri) se caută doar în interiorul fiecărei categorii (perechile cresc cu n²).
    durations = {cid: c["duration"] for cid, c in clips.items()}
    parts = partition.get(project_id) or {}
    if parts:
        synced = {"pairs": [], "groups": []}
        for ids in parts.values():
            ids = sorted((i for i in ids if i in onsets), key=lambda i: -durations[i])[:SYNC_MAX]
            if len(ids) > 1:
                g = sync.groups({i: onsets[i] for i in ids}, durations)
                synced["pairs"] += g["pairs"]
                synced["groups"] += g["groups"]
        results["partition"] = parts
    elif 1 < len(clips) <= SYNC_MAX:
        synced = sync.groups(onsets, durations)
    else:
        synced = {"pairs": [], "groups": []}

    anchor = audio.pick_anchor(clips)
    timeline: list[float] = []
    offsets: dict[str, int] = {}
    for cid, c in clips.items():
        offsets[cid] = len(timeline)
        timeline += c["energy"]
    tempos = [c["tempo"] for c in clips.values() if c["tempo"] > 0]

    results["audio"] = {
        "clips": clips,
        "anchor": anchor,
        "bpm": clips[anchor]["tempo"] or (round(float(sorted(tempos)[len(tempos) // 2]), 1) if tempos else 0),
        "beats": sum(len(c["beats"]) for c in clips.values()),
        "drops": sum(len(c["drops"]) for c in clips.values()),
        "timeline": {"energy": timeline, "offsets": offsets},
        "sync": synced,
        "seconds": round(time.time() - started, 2),
    }
    progress.set(1, f"{len(clips)}/{len(clips)}", force=True)


def analyze_frames(project_id: str, results: dict) -> None:
    """F5: scor 0–10, etichete și cadre proaste, doar pentru cadrele din secundele cu energie mare."""
    progress = Progress(project_id, "vision")
    base = project_dir(project_id)
    started = time.time()
    limit = budget.get(project_id, VISION_BUDGET)
    ctx = results.get("context") or {}
    kind = f"{ctx.get('kind_name', '')}: {ctx.get('summary', '')}" if ctx else ""
    picked = vision.pick_frames(results["preprocess"]["clips"], results["audio"]["clips"], limit)
    # la multe clipuri, pick_frames dă minim 2 cadre pe clip: doar cele mai energice `limit` merg la Gemini, restul scor local
    to_gemini = {f["frame"] for f in sorted(picked, key=lambda f: -f["energy"])[:limit]}
    # cache: un cadru deja văzut de Gemini nu se mai trimite (limita free tier)
    cache = {f["frame"]: f for f in results.get("vision", {}).get("frames", []) if f["source"] == "gemini"}
    use_gemini = vision.has_key()
    out: dict[str, dict] = {}
    todo = []
    for f in picked:
        if f["frame"] in cache:
            out[f["frame"]] = {**cache[f["frame"]], **f}
        else:
            todo.append(f)
    cached, requests, errors = len(out), 0, []
    progress.set(cached / len(picked), f"{cached}/{len(picked)}", force=True)

    todo = [f for f in todo if f["frame"] in to_gemini] + [f for f in todo if f["frame"] not in to_gemini]
    for i in range(0, len(todo), vision.BATCH):
        batch = todo[i : i + vision.BATCH]
        scores, source = None, "local"
        if use_gemini and all(f["frame"] in to_gemini for f in batch):
            try:
                scores, source = vision.gemini_batch([base / f["frame"] for f in batch], kind), "gemini"
                requests += 1
            except vision.VisionError as e:
                # cota sau rețeaua: restul cadrelor primesc scor local, procesarea nu se oprește
                print(f"vision {project_id}: {e}", flush=True)
                errors.append(str(e))
                use_gemini = False
        if scores is None:
            scores = [vision.local_score(base / f["frame"]) for f in batch]
        for f, score in zip(batch, scores):
            out[f["frame"]] = {**f, **score.model_dump(exclude={"frame"}), "source": source}
        done = cached + i + len(batch)
        progress.set(done / len(picked), f"{done}/{len(picked)}", force=True)

    frames = sorted(out.values(), key=lambda f: (f["clip"], f["t"]))
    gemini = sum(f["source"] == "gemini" for f in frames)
    results["vision"] = {
        "frames": frames,
        "model": vision.model_name() if gemini else "",
        "gemini": gemini,
        "local": len(frames) - gemini,
        "cached": cached,
        "requests": requests,
        "errors": errors,
        "seconds": round(time.time() - started, 2),
    }


def pick_moments(project_id: str, results: dict) -> None:
    """F6: hype score pe segmente, apoi 6–10 momente din clipuri diferite, aliniate la beat."""
    progress = Progress(project_id, "moments")
    started = time.time()
    picked = moments.pick(results["vision"]["frames"], results["audio"], results["preprocess"]["clips"])
    if not picked["items"]:
        raise StepError("Nu am găsit niciun moment bun în clipuri.")
    results["moments"] = {**picked, "seconds": round(time.time() - started, 2)}
    progress.set(1, f"{len(picked['items'])}/{picked['target']}", force=True)


CARD_LINE = {  # finalul de 2 s: o singură cerere (link-ul de bilete merge în caption, F9)
    "ro": "Trimite-i cuiva cu care mergi",
    "en": "Send this to who you're going with",
}


def check_length(info: dict, planned: float, what: str) -> None:
    """Imaginea trebuie să țină cât sunetul: un montaj rupt nu ajunge la organizator."""
    if abs(info["video_duration"] - planned) > 0.2:
        raise RuntimeError(f"{what}: video {info['video_duration']} s, planificat {planned} s")


def project_info(project_id: str, results: dict, research: bool = True) -> dict:
    """Datele proiectului pentru prompturi, cu rezumatul evenimentului (`context`). Dacă lipsește (proiect procesat
    înainte de v0.23) sau organizatorul a schimbat numele / descrierea / linkul, îl caută acum (câteva secunde)."""
    with db.connect() as conn:
        project = dict(conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone())
    key = [project["name"], project.get("about") or "", project.get("tickets") or ""]
    ctx = results.get("context") or {}
    if research and ctx.get("for") != key:
        ctx = research_context(project, results, key)
    project["context"] = ctx
    return project


def research_context(project: dict, results: dict, key: list[str]) -> dict:
    import context

    started = time.time()
    lang = "en" if project["language"] == "en" else "ro"
    ctx = {**context.research(project, lang), "for": key, "seconds": round(time.time() - started, 2)}
    results["context"] = ctx
    return ctx


def research(project_id: str, results: dict) -> None:
    """Pasul 1: ce fel de eveniment e (Gemini + Google Search). Intră în toate textele; nu oprește procesarea dacă pică."""
    progress = Progress(project_id, "context")
    progress.set(0.1, "web" if vision.has_key() else "local", force=True)
    results.pop("context", None)  # la reprocesare căutăm din nou
    ctx = project_info(project_id, results)["context"]
    progress.set(1, ctx["source"], force=True)


def make_edit(project_id: str, results: dict) -> None:
    """Editorul: presetul decide stilul, Gemini conținutul (ordinea, textele); fără Gemini, o ordine euristică."""
    progress = Progress(project_id, "edit")
    started = time.time()
    project = project_info(project_id, results)
    style = json.loads(project.get("edit_style") or "{}")
    lang = "en" if project["language"] == "en" else "ro"
    progress.set(0.1, "gemini" if vision.has_key() else "algoritm", force=True)
    plan = editor.make_edit(style, project, lang, results["moments"]["items"], results["audio"], results["preprocess"]["clips"], project_dir(project_id))
    plan["seconds"] = round(time.time() - started, 2)
    plan["version"] = results.get("edit", {}).get("version", 0) + 1  # crește la fiecare „Editează din nou”
    results["edit"] = plan
    results.pop("edit_auto", None)  # un montaj nou de la AI: modificările vechi din Studio nu mai au sens
    progress.set(1, plan["source"], force=True)


def render_reel(project_id: str, results: dict) -> None:
    """F7: execută planul editorului (cadre pe beat, tranziții, efecte, texte, look, font), cu eticheta AI dacă e pornită."""
    progress = Progress(project_id, "reel")
    started = time.time()
    base = project_dir(project_id)
    (base / "out").mkdir(parents=True, exist_ok=True)
    project = project_info(project_id, results)

    p = results["edit"]
    card_line = (p.get("card") or {}).get("line") or CARD_LINE["en" if project["language"] == "en" else "ro"]
    ass = base / "work" / "reel.ass"
    reel.write_ass(ass, p, card_line, project["name"], label=reel.ai_label(p.get("style")))
    out, poster = base / "out" / "reel.mp4", base / "out" / "reel.jpg"
    try:
        seg = track_segment(p, base / "work" / "reel-music.wav")
        run_ffmpeg(reel.ffmpeg_args(p, results["preprocess"]["clips"], base, ass, out, audio=seg), p["duration"], lambda f: progress.set(0.95 * f, f"{len(p['cuts'])}"))
        info = media.probe(out)
        check_length(info, p["duration"], "reel")
        media.thumbnail(out, poster, at=min(1.2, p["duration"] / 2))  # coperta: primul cadru, cu textul scris
    except (RuntimeError, subprocess.TimeoutExpired, media.InvalidVideo) as e:
        print(f"reel {project_id}: {e}", flush=True)
        raise StepError("Nu am putut monta hype reel-ul.") from e

    results["reel"] = {
        **p,
        "file": "out/reel.mp4",
        "poster": "out/reel.jpg",
        "width": info["width"],
        "height": info["height"],
        "fps": info["fps"],
        "has_audio": info["has_audio"],
        "real_duration": info["video_duration"],
        "bytes": out.stat().st_size,
        "seconds": round(time.time() - started, 2),
    }
    make_cover(project_id, results)
    progress.set(1, f"{len(p['cuts'])}", force=True)


def track_segment(p: dict, out: Path) -> Path | None:
    """Piesa aleasă în Studio în locul sunetului filmat: bucata ei, gata normalizată (None = sunetul clipului ancoră)."""
    t = music.find((p.get("music") or {}).get("track") or "")
    if not t:
        return None
    music.segment(t, p["audio_start"], p["duration"], out)
    return out


def music_source(p: dict, prepared: dict, base: Path) -> Path:
    t = music.find((p.get("music") or {}).get("track") or "")
    return music.local_file(t) if t else base / prepared[p["anchor"]]["video"]


def make_cover(project_id: str, results: dict, moment_id: str | None = None, title: str | None = None) -> dict:
    """F13: coperta (9:16 și 4:5) în fontul și look-ul editului. La refacerea reel-ului păstrează alegerea organizatorului.
    Nu oprește procesarea: fără copertă, reel-ul rămâne bun."""
    base = project_dir(project_id)
    project = project_info(project_id, results)
    old = results.get("cover") or {}
    if moment_id is None and title is None and not old.get("auto", True):
        moment_id, title = old.get("moment"), old.get("title")
    known = {m["id"] for m in results["moments"]["items"]}
    if moment_id is not None and moment_id not in known:
        moment_id = None
    started = time.time()
    try:
        out = cover.make(project, "en" if project["language"] == "en" else "ro", results["moments"]["items"], results["preprocess"]["clips"],
                         base, results["reel"], reel.ai_label(results["reel"].get("style")), moment_id, title)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError, KeyError) as e:
        print(f"cover {project_id}: {type(e).__name__}: {(getattr(e, 'stderr', b'') or b'')[-300:]!r}", flush=True)
        results["cover"] = {**old, "error": "Nu am putut face coperta."}
        return results["cover"]
    out["auto"] = out["auto"] and title is None
    out["version"] = old.get("version", 0) + 1  # pentru ?v= în UI: browserul nu ține coperta veche
    out["seconds"] = round(time.time() - started, 2)
    results["cover"] = out
    return out


def render_recap(project_id: str, results: dict) -> None:
    """F8: același montaj ca reel-ul + voice over (Gemini → TTS), muzica sub voce, subtitrări cuvânt cu cuvânt."""
    progress = Progress(project_id, "recap")
    started = time.time()
    base = project_dir(project_id)
    work = base / "work"
    project = project_info(project_id, results)
    lang = "en" if project["language"] == "en" else "ro"
    rp = {k: v for k, v in results["reel"].items() if k in ("anchor", "audio_start", "duration", "tempo", "beats", "cuts", "card", "grade", "font", "spec", "intro", "music", "sub_y")}
    prepared = results["preprocess"]["clips"]
    track = music.find((rp.get("music") or {}).get("track") or "")
    anchor = music.analysis(track) if track else results["audio"]["clips"][rp["anchor"]]
    drops = [d["t"] - rp["audio_start"] for d in anchor["drops"] if 0.5 < d["t"] - rp["audio_start"] < rp["duration"] - 2]
    drop = round(drops[0], 1) if drops else None

    progress.set(0.02, "script")
    old = results.get("recap") or {}
    if results["reel"].get("manual") and old.get("script") and old.get("duration") == rp["duration"]:
        script = old["script"]  # modificare din Studio: aceeași voce (fără credite TTS în plus), doar imaginea / muzica se schimbă
    else:
        script = recap.write_script(project, lang, rp, drop)
    lines = script["variants"][script["chosen"]]["lines"]

    progress.set(0.15, "voce")
    files, providers, voices, fallback = [], set(), set(), None
    for line in lines:
        try:
            f, provider, voice, why = recap.speak(line["text"], lang, work / "tts")
            fallback = fallback or why
        except recap.RecapError as e:
            print(f"tts {project_id}: {e}", flush=True)
            raise StepError("Serviciul de voce nu răspunde acum. Hype reel-ul e gata; apasă „Încearcă din nou” pentru recap.") from e
        files.append(f)
        providers.add(provider)
        voices.add(voice)
    lengths = [recap.audio_len(f) for f in files]
    starts, speed = recap.place(lines, lengths, rp["duration"])
    voice_wav, mix_wav = work / "voice.wav", work / "recap-mix.wav"
    try:
        recap.voice_track(files, starts, speed, rp["duration"], voice_wav)
        progress.set(0.3, "mix")
        recap.mix(music_source(rp, prepared, base), rp["audio_start"], rp["duration"], voice_wav, mix_wav)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
        print(f"recap audio {project_id}: {(e.stderr or b'')[-400:] or e}", flush=True)
        raise StepError("Nu am putut mixa vocea cu muzica.") from e

    progress.set(0.35, "subtitrări")
    lens = [x / speed for x in lengths]
    try:
        heard = recap.transcribe(voice_wav, lang)
        words, words_source = recap.align(lines, starts, lens, heard)
    except Exception as e:  # noqa: BLE001 — fără whisper, subtitrările se estimează din durata replicilor
        print(f"whisper {project_id}: {type(e).__name__}: {e}", flush=True)
        heard = []
        words, words_source = recap.align(lines, starts, lens, [])

    # atribuirea ElevenLabs doar dacă toată vocea e de la ei (la o rezervă parțială, vocile s-ar amesteca)
    eleven = providers == {"elevenlabs"}
    label = reel.ai_label(results["reel"].get("style"))
    if label and eleven:
        label += " · voce elevenlabs.io"
    ass = work / "recap.ass"
    card_line = (rp.get("card") or {}).get("line") or CARD_LINE[lang]
    # subtitrările în fontul editului; textele editorului rămân doar în reel (aici vorbește vocea)
    accent = editor.accent_of({**(rp.get("spec") or {}), "grade": rp.get("grade")})
    sub_style = (results["reel"].get("style") or {}).get("subtitles") or "pop"
    styles, events = recap.subtitle_events(words, reel._ts, reel.W, reel.H, rp.get("font") or "bricolage", accent, sub_style, rp.get("sub_y"))
    reel.write_ass(ass, rp, card_line, project["name"], label=label, extra=(styles, events), with_texts=False)
    out, poster = base / "out" / "recap.mp4", base / "out" / "recap.jpg"
    try:
        run_ffmpeg(reel.ffmpeg_args(rp, prepared, base, ass, out, audio=mix_wav), rp["duration"], lambda f: progress.set(0.4 + 0.58 * f, "randare"))
        info = media.probe(out)
        check_length(info, rp["duration"], "recap")
        media.thumbnail(out, poster, at=min(1.5, rp["duration"] / 2))
    except (RuntimeError, subprocess.TimeoutExpired, media.InvalidVideo) as e:
        print(f"recap {project_id}: {e}", flush=True)
        raise StepError("Nu am putut monta recap-ul cu voce.") from e

    results["recap"] = {
        "file": "out/recap.mp4",
        "poster": "out/recap.jpg",
        "duration": rp["duration"],
        "script": script,
        "lines": [{**line, "start": s, "end": round(s + ln, 3)} for line, s, ln in zip(lines, starts, lens)],
        "words": words,
        "words_source": words_source,
        "subtitles": sub_style,
        "heard": " ".join(w["text"] for w in heard),
        "tts": {"provider": "elevenlabs" if eleven else "edge", "voices": sorted(voices), "speed": round(speed, 3), "model": recap.eleven_model() if eleven else None, "fallback": fallback},
        "whisper": recap.whisper_model_name(),
        "width": info["width"],
        "height": info["height"],
        "fps": info["fps"],
        "has_audio": info["has_audio"],
        "real_duration": info["video_duration"],
        "bytes": out.stat().st_size,
        "seconds": round(time.time() - started, 2),
    }
    progress.set(1, f"{len(words)}", force=True)


PREVIEW_SECONDS = 6.0
_preview_lock = threading.Lock()


def quick_preview(project_id: str, style: dict) -> dict:
    """„Previzualizare rapidă”: primele 6 s, 360p, cu stilul cerut. Refolosește conținutul ales de Gemini la ultimul edit
    (ordinea, textele) dacă descrierea nu s-a schimbat, ca să iasă în câteva secunde; altfel îl întreabă din nou."""
    started = time.time()
    results = read_results(project_id)
    if "moments" not in results:
        raise StepError("Proiectul nu e analizat încă.")
    base = project_dir(project_id)
    project = project_info(project_id, results, research=False)  # nu salvăm results aici: fără căutare pe web la fiecare previzualizare
    lang = "en" if project["language"] == "en" else "ro"
    last = results.get("edit") or {}
    content = None
    if last.get("content") and (last.get("style") or {}).get("brief", "") == (style.get("brief") or ""):
        content = editor.Content(**last["content"])
    plan = editor.make_edit(style, project, lang, results["moments"]["items"], results["audio"], results["preprocess"]["clips"], base, content=content)
    p = editor.trim(plan, PREVIEW_SECONDS)
    out = base / "out" / "preview.mp4"
    out.parent.mkdir(parents=True, exist_ok=True)
    ass = base / "work" / "preview.ass"
    with _preview_lock:
        reel.write_ass(ass, p, "", project["name"], label=reel.ai_label(style))
        try:
            subprocess.run(["ffmpeg", "-v", "error", "-y", *reel.ffmpeg_args(p, results["preprocess"]["clips"], base, ass, out, draft=True)],
                           check=True, capture_output=True, timeout=120)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            print(f"preview {project_id}: {(getattr(e, 'stderr', b'') or b'')[-600:]!r}", flush=True)
            raise StepError("Nu am putut face previzualizarea.") from e
    return {
        "file": "out/preview.mp4", "seconds": round(time.time() - started, 2), "reused_content": content is not None,
        "preset": plan["preset"], "preset_name": plan["preset_name"], "concept": plan["concept"], "source": plan["source"],
        "texts": [t["text"] for t in plan["texts"]], "end_line": (plan.get("card") or {}).get("line", ""),
        "cuts": len(p["cuts"]), "spec": plan["spec"],
    }


def studio_preview(project_id: str, plan: dict, at: float) -> dict:
    """Studio: câteva secunde din planul modificat, de la `at`, la 360p (ca la previzualizarea rapidă)."""
    import studio

    started = time.time()
    results = read_results(project_id)
    base = project_dir(project_id)
    with db.connect() as conn:
        name = conn.execute("SELECT name FROM projects WHERE id = ?", (project_id,)).fetchone()[0]
    p = studio.window(plan, at)
    out = base / "out" / "studio-preview.mp4"
    out.parent.mkdir(parents=True, exist_ok=True)
    ass = base / "work" / "studio-preview.ass"
    with _preview_lock:
        reel.write_ass(ass, p, "", name, label=reel.ai_label(plan.get("style")))
        try:
            seg = track_segment(p, base / "work" / "studio-music.wav")
            subprocess.run(["ffmpeg", "-v", "error", "-y", *reel.ffmpeg_args(p, results["preprocess"]["clips"], base, ass, out, audio=seg, draft=True)],
                           check=True, capture_output=True, timeout=120)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
            print(f"studio preview {project_id}: {(getattr(e, 'stderr', b'') or b'')[-600:]!r}", flush=True)
            raise StepError("Nu am putut face previzualizarea.") from e
    start = max(0.0, min(at, plan["duration"] - min(studio.PREVIEW_SECONDS, plan["duration"])))
    return {"file": "out/studio-preview.mp4", "start": round(start, 3), "duration": p["duration"], "seconds": round(time.time() - started, 2)}


def write_texts(project_id: str, results: dict, tone: str | None = None) -> None:
    """F9: textele pentru rețele și calendarul pe 7 zile (structura din cod, textele de la Gemini)."""
    progress = Progress(project_id, "texts")
    started = time.time()
    project = project_info(project_id, results)
    lang = "en" if project["language"] == "en" else "ro"
    progress.set(0.1, "gemini" if vision.has_key() else "local", force=True)
    out = kit.write(project, lang, results["moments"]["items"], "recap" in results, tone or _tone.pop(project_id, None))
    results["kit"] = {**out, "seconds": round(time.time() - started, 2)}
    progress.set(1, out["source"], force=True)


def set_subtitles(project_id: str, mode: str) -> None:
    """F15: doar stilul subtitrărilor se schimbă; editul rămâne același, recap-ul se reface cu noul stil."""
    results = read_results(project_id)
    for key in ("edit", "reel"):
        if isinstance(results.get(key), dict):
            results[key]["style"] = {**(results[key].get("style") or {}), "subtitles": mode}
    write_results(project_id, results)


def make_week(project_id: str, results: dict) -> None:
    """F21: planul de postare pe 7 zile (video-uri, caruseluri, story-uri, texte). Doar la cerere, nu la procesare."""
    import week

    progress = Progress(project_id, "week")
    started = time.time()
    project = project_info(project_id, results)
    lang = "en" if project["language"] == "en" else "ro"
    params = results.get("week_request") or {}
    try:
        out = week.make(project, lang, results, project_dir(project_id), params, lambda f, m: progress.set(f, m))
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
        print(f"week {project_id}: {e}", flush=True)
        raise StepError("Nu am putut face kitul pe 7 zile.") from e
    results["week"] = {**out, "seconds": round(time.time() - started, 2)}
    progress.set(1, out["source"], force=True)


_tone: dict[str, str] = {}  # „Rescrie cu alt ton” (F14): tonul cerut, doar pentru rularea următoare

STEPS = [("context", research), ("preprocess", preprocess), ("audio", analyze_audio), ("vision", analyze_frames), ("moments", pick_moments), ("edit", make_edit), ("reel", render_reel), ("recap", render_recap), ("texts", write_texts), ("week", make_week)]
ON_DEMAND = {"week"}  # pași care rulează doar când îi cere organizatorul
REEDIT = {"edit", "reel", "recap"}  # „Editează din nou”: fără să reanalizăm clipurile (textele rămân)
TEXTS = {"texts"}


# cât durează un pas, fără istoric: (secunde fixe, secunde pe secundă de material)
DEFAULT_COST = {"context": (6, 0), "preprocess": (4, 0.3), "audio": (2, 0.05), "vision": (8, 0.02), "moments": (1, 0), "edit": (12, 0),
                "reel": (14, 0), "recap": (30, 0), "texts": (6, 0), "week": (120, 0)}
SCALES = {"preprocess", "audio", "vision"}  # pașii care cresc cu cantitatea de material
_cost_cache: dict = {"at": 0.0, "data": None}
_step_started: dict[str, float] = {}


def step_costs() -> dict[str, tuple[float, float]]:
    """Medianele din ultimele 12 procesări complete (timings sunt cumulative de la pornirea jobului). Cache 5 min."""
    if _cost_cache["data"] and time.time() - _cost_cache["at"] < 300:
        return _cost_cache["data"]
    samples: dict[str, list[float]] = {s: [] for s, _ in STEPS}
    root = Path(os.getenv("DATA_DIR", "data")) / "projects"
    files = sorted(root.glob("*/project.json"), key=lambda f: f.stat().st_mtime, reverse=True)[:40] if root.exists() else []
    used = 0
    for f in files:
        try:
            r = json.loads(f.read_text())
        except (OSError, ValueError):
            continue
        tm, footage = r.get("timings") or {}, (r.get("preprocess") or {}).get("footage_seconds") or 0
        if "preprocess" not in tm or not footage:
            continue  # doar procesări complete (o reeditare începe cu edit)
        prev = 0.0
        for s, _ in STEPS:
            if s in tm:
                d = max(0.0, tm[s] - prev)
                samples[s].append(d / footage if s in SCALES else d)
                prev = tm[s]
        used += 1
        if used >= 12:
            break
    med = lambda xs: sorted(xs)[len(xs) // 2]  # noqa: E731
    data = {s: ((0, med(xs)) if s in SCALES else (med(xs), 0)) if len(xs) >= 2 else DEFAULT_COST[s] for s, xs in samples.items()}
    _cost_cache.update(at=time.time(), data=data)
    return data


def eta(project_id: str, step: str, progress: float, steps: list[str], footage: float) -> float | None:
    """Secundele rămase: pasul curent (după viteza lui de până acum, dacă a avansat destul) + pașii care urmează."""
    if step not in steps:
        return None
    costs = step_costs()
    cost = lambda s: costs[s][0] + costs[s][1] * footage  # noqa: E731
    i = steps.index(step)
    left = cost(step) * (1 - progress)
    started = _step_started.get(project_id)
    if started and progress > 0.15:
        spent = time.time() - started
        left = 0.5 * left + 0.5 * spent * (1 - progress) / progress
    return round(left + sum(cost(s) for s in steps[i + 1 :]), 1)


def _run(project_id: str, only: set[str] | None = None) -> None:
    global _running
    _queue.remove(project_id)
    _running = project_id
    started = time.time()
    step = ""
    try:
        set_status(project_id, status="processing", error="", job_started=now(), job_finished="")
        results = read_results(project_id)
        for step, fn in STEPS:
            if (only and step not in only) or (not only and step in ON_DEMAND):
                continue
            _step_started[project_id] = time.time()
            fn(project_id, results)
            results.setdefault("timings", {})[step] = round(time.time() - started, 2)
            write_results(project_id, results)
        set_status(project_id, status="done", progress=1, job_finished=now())
    except StepError as e:
        set_status(project_id, status="error", step=step, error=str(e), job_finished=now())
    except Exception:  # noqa: BLE001 — orice altceva: logăm și arătăm un mesaj generic
        traceback.print_exc()
        set_status(project_id, status="error", step=step, error="Ceva nu a mers pe server. Încearcă din nou.", job_finished=now())
    finally:
        _running = None
        _step_started.pop(project_id, None)
        print(f"job {project_id}: {time.time() - started:.1f} s", flush=True)


_plan: dict[str, list[str]] = {}  # pașii pe care îi va face jobul (pentru estimare)


_backfilling: set[str] = set()


def backfill_context(project_id: str) -> None:
    """Proiect procesat înainte de v0.23: rezumatul evenimentului se caută în coada joburilor (nu în cererea GET,
    care ar bloca pagina de rezultat câteva secunde), deci nu se suprapune cu o procesare."""
    if project_id in _backfilling:
        return
    _backfilling.add(project_id)

    def job():
        try:
            results = read_results(project_id)
            if "context" not in results:
                project_info(project_id, results)
                write_results(project_id, results)
        except Exception:  # noqa: BLE001 — e doar un bonus; rămâne fără card
            traceback.print_exc()
        finally:
            _backfilling.discard(project_id)

    _executor.submit(job)


def submit(fn, *args) -> None:
    """Alt job (randările evenimentelor) în aceeași coadă: serverul randează câte unul."""
    _executor.submit(fn, *args)


def planned(project_id: str) -> list[str]:
    return _plan.get(project_id) or [s for s, _ in STEPS if s not in ON_DEMAND]


def start(project_id: str, only: set[str] | None = None, tone: str | None = None) -> None:
    _plan[project_id] = [s for s, _ in STEPS if (s in only if only else s not in ON_DEMAND)]
    if tone:
        _tone[project_id] = tone
    set_status(project_id, status="queued", step="", progress=0, message="", error="")
    _queue.append(project_id)
    _executor.submit(_run, project_id, only)
