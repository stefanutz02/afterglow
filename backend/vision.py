"""F5: scor vizual pentru cadre. Gemini vision dacă există cheie, altfel un scor local (luminozitate, contrast, claritate).

Gemini primește doar cadrele din secundele cu energie mare (limita free tier) și răspunde în JSON validat cu Pydantic.
"""

import os
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, TypeAdapter

PROMPTS = Path(__file__).parent / "prompts"
BATCH = 6  # cadre pe cerere
RETRIES = 3
TIMEOUT_MS = 60_000  # o cerere blocată nu ține procesarea în loc

Tag = Literal["fireworks", "confetti", "lights", "crowd", "hands_up", "artist", "wide", "people"]


class FrameScore(BaseModel):
    frame: int = Field(description="numărul cadrului, ca în „Cadrul N”")
    score: float = Field(ge=0, le=10)
    tags: list[Tag] = Field(default_factory=list, max_length=4)
    bad: bool = False
    reason: str = ""


class VisionError(Exception):
    pass


def model_name() -> str:
    return os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite"  # 2.5 nu mai e disponibil pentru chei noi; 3.8-flash e de ~7× mai lent


def has_key() -> bool:
    return bool(os.getenv("GEMINI_API_KEY"))


def generate_json(contents: list, schema, temperature: float = 0.2):
    """O cerere Gemini cu răspuns JSON validat după `schema`. Reîncearcă la 429/5xx, la JSON invalid și la erori de rețea."""
    from google import genai
    from google.genai import errors, types

    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"], http_options=types.HttpOptions(timeout=TIMEOUT_MS))
    config = types.GenerateContentConfig(response_mime_type="application/json", response_schema=schema, temperature=temperature)
    for attempt in range(RETRIES):
        try:
            response = client.models.generate_content(model=model_name(), contents=contents, config=config)
            return TypeAdapter(schema).validate_json(response.text or "null")
        except errors.APIError as e:
            if e.code in (429, 500, 503) and attempt < RETRIES - 1:
                time.sleep(8 * (attempt + 1))
                continue
            raise VisionError(f"Gemini {e.code}: {(e.message or '')[:160]}") from e
        except ValueError as e:  # JSON invalid sau în afara schemei
            if attempt < RETRIES - 1:
                continue
            raise VisionError(f"Răspuns invalid de la Gemini: {str(e)[:160]}") from e
        except Exception as e:  # noqa: BLE001 — rețea: conexiune închisă, timeout, DNS (vin din httpx, nu din API)
            if attempt < RETRIES - 1:
                time.sleep(4 * (attempt + 1))
                continue
            raise VisionError(f"Gemini nu răspunde (rețea): {type(e).__name__}: {str(e)[:120]}") from e
    raise VisionError("Gemini nu a răspuns")


def gemini_batch(paths: list[Path], kind: str = "") -> list[FrameScore]:
    """O cerere către Gemini pentru câteva cadre."""
    from google.genai import types

    contents: list = [(PROMPTS / "vision.md").read_text()]  # citit la fiecare rulare: Riki îl poate schimba fără restart
    if kind:
        contents.append(f"Evenimentul filmat (nu presupune că e concert dacă nu e): {kind}")
    for i, path in enumerate(paths, 1):
        contents += [f"Cadrul {i}:", types.Part.from_bytes(data=path.read_bytes(), mime_type="image/jpeg")]
    scores = generate_json(contents, list[FrameScore])
    by_frame = {s.frame: s for s in scores}
    missing = [i for i in range(1, len(paths) + 1) if i not in by_frame]
    if missing:
        raise VisionError(f"Gemini nu a răspuns pentru cadrele {missing}")
    return [by_frame[i] for i in range(1, len(paths) + 1)]


def local_score(path: Path) -> FrameScore:
    """Plasă de siguranță fără Gemini: un cadru luminos, colorat și clar primește scor mai mare."""
    from PIL import Image, ImageFilter, ImageStat

    img = Image.open(path).convert("RGB")
    img.thumbnail((240, 240))
    gray = img.convert("L")
    brightness = ImageStat.Stat(gray).mean[0] / 255
    contrast = ImageStat.Stat(gray).stddev[0] / 128
    saturation = ImageStat.Stat(img.convert("HSV")).mean[1] / 255
    sharpness = ImageStat.Stat(gray.filter(ImageFilter.FIND_EDGES)).stddev[0] / 64

    bad = brightness < 0.08 or sharpness < 0.12
    score = 10 * (0.3 * min(contrast, 1) + 0.25 * min(saturation * 1.5, 1) + 0.25 * min(sharpness, 1) + 0.2 * min(brightness * 2, 1))
    tags: list[Tag] = ["lights"] if saturation > 0.45 and contrast > 0.5 else []
    return FrameScore(frame=0, score=round(min(score, 6.5) if not bad else min(score, 2), 1), tags=tags, bad=bad, reason="Scor local (fără Gemini).")


def pick_frames(prepared: dict, audio_clips: dict, budget: int) -> list[dict]:
    """Cadrele din secundele cu cea mai mare energie, din fiecare clip proporțional cu lungimea lui (minim 2)."""
    total = sum(len(c["frames"]) for c in prepared.values()) or 1
    picked = []
    for cid, c in prepared.items():
        energy = audio_clips[cid]["energy"]
        frames = []
        for i, rel in enumerate(c["frames"]):
            t = i * c["frame_every"]
            window = energy[max(0, t - 1) : t + 2] or [0]
            frames.append({"clip": cid, "frame": rel, "t": t, "energy": round(sum(window) / len(window), 3)})
        quota = max(2, round(budget * len(c["frames"]) / total))
        picked += sorted(frames, key=lambda f: f["energy"], reverse=True)[:quota]
    return sorted(picked, key=lambda f: (f["clip"], f["t"]))
