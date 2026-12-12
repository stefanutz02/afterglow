"""F6: hype score pe segmente de ~2 s și alegerea momentelor pentru reel și recap.

hype = 60% energia sunetului + 40% scorul vizual (Gemini), plus un mic bonus pe drop-uri.
Selecția: întâi cel mai bun moment din fiecare clip, apoi restul după scor, cu limită pe clip și pauză între momente.
F17: clipurile sincronizate după sunet (sync.py) sunt unghiuri ale aceluiași moment: rămâne doar cel mai bun unghi.
"""

import math

import sync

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


def select(cands: list[dict], clips: list[str], target: int, where: dict[str, tuple[int, float]] | None = None) -> list[dict]:
    """`where`: clip → (grupul multi-cameră, decalajul lui). Două candidate din același grup, la sub MIN_GAP s
    una de alta pe timeline-ul grupului, sunt același moment văzut din unghiuri diferite: intră doar una."""
    where = where or {}
    good = sorted([c for c in cands if not c["bad"]], key=lambda c: c["hype"], reverse=True)
    pool = good if len(good) >= MIN_MOMENTS else good + sorted([c for c in cands if c["bad"]], key=lambda c: c["hype"], reverse=True)
    per_clip = max(2, math.ceil(target / max(1, len(clips))) + 1)
    chosen: list[dict] = []

    def same_moment(a: dict, b: dict) -> bool:
        if a["clip"] == b["clip"] or a["clip"] not in where or b["clip"] not in where:
            return False
        (ga, oa), (gb, ob) = where[a["clip"]], where[b["clip"]]
        return ga == gb and abs((oa + a["t"]) - (ob + b["t"])) < MIN_GAP

    def fits(c: dict) -> bool:
        same = [m for m in chosen if m["clip"] == c["clip"]]
        return (len(same) < per_clip and all(abs(m["t"] - c["t"]) >= MIN_GAP for m in same) and c not in chosen
                and not any(same_moment(m, c) for m in chosen))

    def worse_angle(c: dict) -> bool:  # alt telefon a filmat același moment mai bine
        return any(x["hype"] > c["hype"] and same_moment(x, c) for x in pool)

    # fiecare clip își trimite cel mai bun moment (dacă nu l-a prins altcineva mai bine), întâi clipurile cele mai bune
    best_of = {cid: next((c for c in pool if c["clip"] == cid), None) for cid in clips}
    for cid in sorted(clips, key=lambda x: -(best_of[x]["hype"] if best_of[x] else -1)):
        best = next((c for c in pool if c["clip"] == cid and fits(c) and not worse_angle(c)), None)
        if best and len(chosen) < target:
            chosen.append(best)
    for c in pool:
        if len(chosen) >= target:
            break
        if fits(c):
            chosen.append(c)
    return chosen


def angles(c: dict, cands: list[dict], where: dict[str, tuple[int, float]], prepared: dict) -> list[dict]:
    """Celelalte unghiuri care au filmat același moment (F17), cu scorul lor, ca UI-ul să arate de ce l-am ales pe ăsta."""
    if c["clip"] not in where:
        return []
    g, off = where[c["clip"]]
    at = off + c["t"]
    out = []
    for cid, (g2, off2) in where.items():
        if cid == c["clip"] or g2 != g or not (off2 <= at <= off2 + prepared[cid]["duration"]):
            continue
        near = [x for x in cands if x["clip"] == cid and abs(off2 + x["t"] - at) < MIN_GAP]
        best = max(near, key=lambda x: x["hype"], default=None)
        out.append({"clip": cid, "name": prepared[cid]["name"], "t": round(at - off2, 2), "hype": best["hype"] if best else None,
                    "frame": best["frame"] if best else None})
    return out


def pick(vision_frames: list[dict], audio: dict, prepared: dict, target: int | None = None) -> dict:
    """`target`: câte momente (implicit 4 pe clip, între 6 și 16); aftermovie-ul lung cere mai multe."""
    cands = candidates(vision_frames, audio["clips"])
    clips = list(prepared)
    target = target or max(MIN_MOMENTS, min(MAX_MOMENTS, 4 * len(clips)))
    where = sync.lookup(audio.get("sync"))
    chosen = select(cands, clips, target, where)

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
            "angles": angles(c, cands, where, prepared),
        })
    items.sort(key=lambda m: m["t"])
    for i, m in enumerate(items, 1):
        m["id"] = f"{i:02d}"
    return {
        "items": items,
        "candidates": len(cands),
        "target": target,
        "weights": {"audio": AUDIO_WEIGHT, "visual": VISUAL_WEIGHT, "drop_bonus": DROP_BONUS},
        "multicam": len(where) > 0,
    }
