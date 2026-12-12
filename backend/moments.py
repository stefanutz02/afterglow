"""F6: hype score pe segmente de ~2 s și alegerea momentelor pentru reel și recap.

hype = 60% energia sunetului + 40% scorul vizual (Gemini), plus un mic bonus pe drop-uri.
Selecția: întâi cel mai bun moment din fiecare clip, apoi restul după scor, cu limită pe clip și pauză între momente.
"""

import math

AUDIO_WEIGHT = 0.6
VISUAL_WEIGHT = 0.4
DROP_BONUS = 0.05  # pe scara 0–1
DROP_WINDOW = 4  # secunde după un drop în care segmentul primește bonusul
MIN_MOMENTS, MAX_MOMENTS = 6, 16  # fiecare moment apare o singură dată în reel: ritmurile rapide au nevoie de mai multe
MIN_GAP = 4  # secunde între două momente din același clip
BEATS_PER_MOMENT = 4


def candidates(vision_frames: list[dict], audio_clips: dict) -> list[dict]:
    """Un candidat pentru fiecare cadru analizat: segmentul de 2 s care începe la cadru."""
    out = []
    for f in vision_frames:
        a = audio_clips[f["clip"]]
        seconds = a["energy"][f["t"] : f["t"] + 2] or [0]
        audio = sum(seconds) / len(seconds)
        drop = any(d["t"] <= f["t"] < d["t"] + DROP_WINDOW for d in a["drops"])
        visual = f["score"] / 10
        hype = min(1.0, AUDIO_WEIGHT * audio + VISUAL_WEIGHT * visual + (DROP_BONUS if drop else 0))
        out.append({**f, "audio": round(audio, 3), "visual": round(visual, 3), "drop": drop, "hype": round(hype * 10, 1)})
    return out


def snap(t: float, beats: list[float], tempo: float, clip_duration: float) -> tuple[float, float]:
    """Începutul pe cel mai apropiat beat (±0,6 s), durata = 4 beat-uri (sau 2 s fără tempo).
    La finalul clipului momentul se scurtează (rămâne pe beat); se mută doar dacă ar avea sub 1 s."""
    near = [b for b in beats if abs(b - t) <= 0.6]
    start = min(near, key=lambda b: abs(b - t)) if near else float(t)
    length = BEATS_PER_MOMENT * 60 / tempo if 60 <= tempo <= 200 else 2.0
    if clip_duration - start < 1.0:
        fit = [b for b in beats if clip_duration - length <= b <= clip_duration - 1.0]
        start = fit[-1] if fit else max(0.0, clip_duration - length)
    return round(start, 3), round(min(clip_duration, start + length), 3)


def select(cands: list[dict], clips: list[str], target: int) -> list[dict]:
    good = sorted([c for c in cands if not c["bad"]], key=lambda c: c["hype"], reverse=True)
    pool = good if len(good) >= MIN_MOMENTS else good + sorted([c for c in cands if c["bad"]], key=lambda c: c["hype"], reverse=True)
    per_clip = max(2, math.ceil(target / max(1, len(clips))) + 1)
    chosen: list[dict] = []

    def fits(c: dict) -> bool:
        same = [m for m in chosen if m["clip"] == c["clip"]]
        return len(same) < per_clip and all(abs(m["t"] - c["t"]) >= MIN_GAP for m in same) and c not in chosen

    for cid in clips:  # fiecare clip își trimite cel mai bun moment
        best = next((c for c in pool if c["clip"] == cid), None)
        if best and len(chosen) < target:
            chosen.append(best)
    for c in pool:
        if len(chosen) >= target:
            break
        if fits(c):
            chosen.append(c)
    return chosen


def pick(vision_frames: list[dict], audio: dict, prepared: dict) -> dict:
    cands = candidates(vision_frames, audio["clips"])
    clips = list(prepared)
    target = max(MIN_MOMENTS, min(MAX_MOMENTS, 4 * len(clips)))
    chosen = select(cands, clips, target)

    items = []
    for c in chosen:
        a = audio["clips"][c["clip"]]
        start, end = snap(c["t"], a["beats"], a["tempo"], prepared[c["clip"]]["duration"])
        items.append({
            "clip": c["clip"],
            "name": prepared[c["clip"]]["name"],
            "start": start,
            "end": end,
            "t": round(audio["timeline"]["offsets"][c["clip"]] + start, 2),  # poziția pe curba proiectului
            "hype": c["hype"],
            "audio": c["audio"],
            "visual": c["visual"],
            "drop": c["drop"],
            "tags": c["tags"],
            "reason": c["reason"],
            "frame": c["frame"],
            "bad": c["bad"],
            "source": c["source"],
        })
    items.sort(key=lambda m: m["t"])
    for i, m in enumerate(items, 1):
        m["id"] = f"{i:02d}"
    return {
        "items": items,
        "candidates": len(cands),
        "target": target,
        "weights": {"audio": AUDIO_WEIGHT, "visual": VISUAL_WEIGHT, "drop_bonus": DROP_BONUS},
    }
