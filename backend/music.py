"""Muzica pentru evenimentele cu public: o bibliotecă fără copyright (music.json, Mixkit Stock Music Free License)
plus piesele urcate de organizator. Montajul se taie pe beat-urile piesei, nu pe sunetul filmat.

- piesele se descarcă la prima folosire în DATA_DIR/music (nu stau în repo) și se analizează o dată (beat-uri, energie);
- „se îmbină bine”: la aftermovie-ul pe capitole, piesa următoare are tempo apropiat (sau dublu / jumătate)
  și tonalitate vecină pe roata Camelot, iar trecerea e un crossfade pe beat;
- „auto” pe o categorie: stilul se deduce din sunetul clipurilor ei (tempo, energie).
"""

import json
import os
import random
import subprocess
import threading
import urllib.request
from pathlib import Path

import audio

LIBRARY = Path(__file__).parent / "music.json"
VIBES = {
    "trap": "Hip-hop / trap",
    "house": "House / EDM",
    "techno": "Techno",
    "groove": "Funk / party",
    "chill": "Chill / plimbare",
}
_lock = threading.Lock()

# roata Camelot: (număr, literă). Vecinii: același număr (major ↔ minor) sau ±1 pe aceeași literă.
_MAJ = ["C", "G", "D", "A", "E", "B", "F#", "C#", "G#", "D#", "A#", "F"]
_MIN = ["A", "E", "B", "F#", "C#", "G#", "D#", "A#", "F", "C", "G", "D"]


def camelot(key: str) -> tuple[int, str] | None:
    try:
        note, mode = key.split()
    except ValueError:
        return None
    wheel, letter = (_MAJ, "B") if mode == "maj" else (_MIN, "A")
    if note not in wheel:
        return None
    return (wheel.index(note) + 7) % 12 + 1, letter  # C major = 8B, A minor = 8A


def keys_fit(a: str, b: str) -> bool:
    ca, cb = camelot(a), camelot(b)
    if not ca or not cb:
        return True
    if ca == cb or ca[0] == cb[0]:
        return True
    return ca[1] == cb[1] and (abs(ca[0] - cb[0]) in (1, 11))


def tempo_gap(a: float, b: float) -> float:
    """Diferența relativă de tempo, cu dublu / jumătate (trap la 76 = 152)."""
    if not a or not b:
        return 1.0
    return min(abs(a * k - b) / b for k in (0.5, 1, 2))


def data_dir() -> Path:
    d = Path(os.getenv("DATA_DIR", "data")) / "music"
    d.mkdir(parents=True, exist_ok=True)
    return d


def library() -> list[dict]:
    return json.loads(LIBRARY.read_text())["tracks"]


def catalog(extra: list[dict] | None = None) -> list[dict]:
    """Pentru UI: piesele, cu link-ul de ascultare al sursei (nu servim noi fișierele)."""
    keep = ("id", "title", "artist", "genre", "vibe", "bpm", "key", "duration", "url", "source", "license", "license_url")
    return [{k: t.get(k) for k in keep} for t in [*library(), *(extra or [])]]


def find(track_id: str, extra: list[dict] | None = None) -> dict | None:
    return next((t for t in [*library(), *(extra or [])] if t["id"] == track_id), None)


def local_file(t: dict) -> Path:
    """Fișierul piesei: cele urcate de organizator au `path`; cele din bibliotecă se descarcă o dată."""
    if t.get("path"):
        return Path(t["path"])
    out = data_dir() / f"{t['id']}.mp3"
    with _lock:
        if not out.exists() or out.stat().st_size < 10_000:
            tmp = out.with_suffix(".part")
            req = urllib.request.Request(t["url"], headers={"User-Agent": "Mozilla/5.0 (Afterglow)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                tmp.write_bytes(r.read())
            tmp.replace(out)
    return out


def analysis(t: dict) -> dict:
    """Beat-urile, tempo-ul, curba de energie și drop-urile piesei (aceeași analiză ca pe clipuri). Cache pe disc."""
    src = local_file(t)
    cache = src.with_name(src.stem + ".analysis.json")
    if cache.exists() and cache.stat().st_mtime >= src.stat().st_mtime:
        return json.loads(cache.read_text())
    wav = src.with_name(src.stem + ".22k.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-ac", "1", "-ar", "22050", str(wav)], check=True, capture_output=True, timeout=120)
    c = audio.analyze_clip(str(wav))
    c.pop("_onset", None)
    audio.normalize({"t": c})
    wav.unlink(missing_ok=True)
    out = {k: c[k] for k in ("duration", "tempo", "beats", "energy", "drops", "mean", "peak")}
    out["name"] = t.get("title", t["id"])
    cache.write_text(json.dumps(out))
    return out


def guess_vibe(audio_clips: list[dict], kind: str = "artist") -> str:
    """Stilul unei categorii, din sunetul filmat: tempo-ul median și energia medie."""
    if not audio_clips:
        return "house"
    tempos = sorted(c["tempo"] for c in audio_clips if c.get("tempo"))
    tempo = tempos[len(tempos) // 2] if tempos else 0
    energy = sum(c.get("mean", 0.5) for c in audio_clips) / len(audio_clips)
    if kind == "zona" and energy < 0.5:
        return "chill"
    if energy < 0.35:
        return "chill"
    if tempo and (tempo < 95 or 138 <= tempo <= 175):
        return "trap"
    if tempo and 131 <= tempo < 138:
        return "techno"
    if tempo and 115 <= tempo < 131:
        return "house"
    return "groove"


def choose(vibe: str, n: int, seed: int = 0, after: dict | None = None, exclude: set[str] | None = None,
           extra: list[dict] | None = None) -> list[dict]:
    """`n` piese pentru un stil, ordinea variind cu `seed` (variantele nu sună la fel). Cu `after` (piesa capitolului
    dinainte), întâi cele care se îmbină: tempo apropiat și tonalitate vecină."""
    pool = [t for t in [*library(), *(extra or [])] if t.get("vibe") == vibe and t["id"] not in (exclude or set())]
    pool = pool or [t for t in library() if t["id"] not in (exclude or set())] or library()
    rng = random.Random(seed)
    rng.shuffle(pool)
    if after:
        pool.sort(key=lambda t: (tempo_gap(t["bpm"], after["bpm"]) > 0.06, not keys_fit(t["key"], after["key"])))
    return pool[:n]


def segment(t: dict, start: float, length: float, out: Path) -> None:
    """Bucata din piesă folosită în montaj: 48 kHz stereo, -14 LUFS, intră scurt și se stinge în ultimele 0,8 s."""
    fade = max(0.0, length - 0.8)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{length + 0.2:.3f}", "-i", str(local_file(t)),
         "-af", f"afade=t=in:d=0.03,afade=t=out:st={fade:.3f}:d=0.8,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000",
         "-ac", "2", "-t", f"{length:.3f}", str(out)],
        check=True, capture_output=True, timeout=180,
    )
