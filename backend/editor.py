"""Editorul: **stilul îl decide codul, prin preset; Gemini decide doar conținutul.**

- presetul (presets.py) dă ritmul, tranzițiile, mișcarea, efectele și unde apar, viteza, look-ul și textul;
- Gemini vede 3 cadre din fiecare moment (început, mijloc, sfârșit) și alege ordinea (o poveste: larg → oameni →
  vârful pe drop → final), ce cadre să evite, momentul de pe drop și textele (doar dacă presetul le cere);
- build() pune totul pe beat, la cadru, cu regulile anti-slop: ≥75% tăieturi seci, efecte doar pe drop-uri și pe cel mult
  1 din 5 cadre, primul cadru curat, fiecare moment o singură dată, expunerea potrivită între tăieturi.
Fără Gemini, același build() rulează cu o ordine euristică și texte din datele evenimentului.
"""

import re
import statistics
import subprocess
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

import presets
import reel
import vision

FPS = reel.FPS
FONTS_DIR = Path(__file__).parent / "fonts"

# ---------- fonturi și look-uri (aceleași în UI, în reel și în subtitrările recap-ului) ----------

# token → (fișier, descriere, familia din tabelul „name” ID 1 — așa caută libass —, bold, italic)
FONTS = {
    "bricolage": ("bricolage-extrabold.ttf", "grotesc lat, modern (fontul Afterglow)", "Bricolage Grotesque ExtraBold", 0, 0),
    "anton": ("anton.ttf", "condensat, înalt, de afiș", "Anton", 0, 0),
    "bebas": ("bebas-neue.ttf", "condensat, doar majuscule, curat", "Bebas Neue", 0, 0),
    "montserrat": ("montserrat-black.ttf", "geometric, foarte gros", "Montserrat Black", 0, 0),
    "archivo": ("archivo-black.ttf", "gros, lat, apăsat", "Archivo Black", 0, 0),
    "space": ("space-grotesk-bold.ttf", "tehnic, mono, techno", "Space Grotesk", 1, 0),
    "playfair": ("playfair-italic.ttf", "serif italic, elegant, cinematic", "Playfair Display ExtraBold", 0, 1),
    "caveat": ("caveat-brush.ttf", "scris de mână cu pensula, relaxat", "Caveat Brush", 0, 0),
    "inter": ("inter-bold.ttf", "sans simplu, ca un caption de telefon", "Inter", 1, 0),
}

# look-uri temperate: saturația maximă 1.12; vigneta, grain-ul și bloom-ul doar din preset.
# token → (filtru FFmpeg, culoarea de accent pentru text în ASS &HBBGGRR&, descriere)
GRADES = {
    "golden": ("eq=contrast=1.06:saturation=1.08,colorbalance=rm=0.05:gm=0.015:bm=-0.05:rh=0.03:bh=-0.04", "&H0060C8FF&", "cald, auriu, contrast moderat"),
    "cold_mono": ("hue=s=0,eq=contrast=1.2:brightness=-0.01", "&H00FFFFFF&", "alb-negru, contrast mare"),
    "pastel": ("curves=all='0/0.05 0.5/0.53 1/0.96',eq=saturation=0.94,colorbalance=rm=0.04:bm=-0.03:rh=0.03:bh=-0.01", "&H00A8D8FF&", "cald, pastel, ca filmul"),
    "punchy": ("eq=contrast=1.14:saturation=1.1", "&H004070FF&", "contrast mare, saturat moderat"),
    "teal_orange": ("eq=contrast=1.06,colorbalance=rs=-0.04:gs=-0.01:bs=0.05:rh=0.05:gh=0.01:bh=-0.05", "&H00B4DCFF&", "teal & orange discret"),
    "natural": ("null", "&H00FFFFFF&", "natural, doar expunerea potrivită"),
}
for _old, _new in presets.LEGACY_GRADES.items():  # proiectele vechi (v0.13) își păstrează look-ul
    GRADES.setdefault(_old, GRADES[_new])


def font_file(token: str) -> Path:
    return FONTS_DIR / FONTS.get(token, FONTS["bricolage"])[0]


def font_style(token: str) -> str:
    return FONTS.get(token, FONTS["bricolage"])[2]


def ass_style(name: str, token: str, size: int, primary: str, outline: str, border: int, align: int = 5, margin_v: int = 0,
              shadow: int = 0, back: str = "&H00000000") -> str:
    _, _, family, bold, italic = FONTS.get(token, FONTS["bricolage"])
    return (f"Style: {name},{family},{size},{primary},&H00FFFFFF,{outline},{back},{bold},{italic},0,0,100,100,1,0,1,{border},{shadow},"
            f"{align},40,40,{margin_v},1")


def grade_chain(spec: dict) -> str:
    """Look-ul peste tot montajul: filtrul, amestecat cu originalul după intensitate, plus bloom / vignetă / grain din preset."""
    base = GRADES.get(spec.get("grade") or "natural", GRADES["natural"])[0]
    k = float(spec.get("grade_intensity", 1.0))
    parts = []
    if base != "null" and k > 0.02:
        parts.append(base if k >= 0.98 else f"split[g0][g1];[g1]{base}[g2];[g0][g2]blend=all_mode=normal:all_opacity={k:.2f}")
    if spec.get("bloom"):  # bloom ușor, doar pe luminanță (culorile rămân)
        parts.append("split[b0][b1];[b1]gblur=sigma=16[b2];[b0][b2]blend=c0_mode=screen:c0_opacity=0.2:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1")
    if spec.get("vignette"):
        parts.append("vignette=angle=PI/6")
    if float(spec.get("grain", 0)) > 0.02:
        parts.append(f"noise=alls={round(4 + 9 * float(spec['grain']))}:allf=t")
    return ",".join(parts) or "null"


def accent_of(spec: dict) -> str:
    """Culoarea de accent în ASS (&H00BBGGRR&): cea aleasă de organizator sau a look-ului."""
    hexa = (spec.get("accent") or "").lstrip("#")
    if re.fullmatch(r"[0-9a-fA-F]{6}", hexa):
        return f"&H00{hexa[4:6]}{hexa[2:4]}{hexa[0:2]}&".upper()
    return GRADES.get(spec.get("grade") or "natural", GRADES["natural"])[1]


# ---------- grila de beat-uri ----------


def grid(audio: dict, prepared: dict, with_card: bool = True, target: float | None = None) -> dict:
    """Fereastra de sunet (din ancoră) și beat-urile ei: aici se așază montajul."""
    anchor = audio["anchor"]
    if target and prepared[anchor]["duration"] < target - 0.5:
        # durata cerută nu încape în ancoră (o singură pistă audio): cel mai energic clip destul de lung, altfel cel mai lung
        energy_of = lambda c: sum(audio["clips"][c]["energy"]) / max(1, len(audio["clips"][c]["energy"]))  # noqa: E731
        long = [c for c in audio["clips"] if c in prepared and prepared[c]["duration"] >= target - 0.5]
        anchor = max(long, key=energy_of) if long else max((c for c in audio["clips"] if c in prepared), key=lambda c: prepared[c]["duration"])
    a = audio["clips"][anchor]
    start, length = reel.audio_window(a["energy"], a["beats"], prepared[anchor]["duration"], [d["t"] for d in a["drops"]], target=target)
    rel = [b - start for b in a["beats"] if start - 0.01 <= b < start + length - 0.05]
    period = 60 / a["tempo"] if 60 <= a["tempo"] <= 200 else 0.5
    if len(rel) < 4:  # fără beat clar: o grilă regulată
        rel = [i * period for i in range(int(length / period))]
    with_card = with_card and length >= 10
    video_end = length - reel.END_CARD if with_card else length
    near = [b for b in rel if abs(b - video_end) <= 0.6]
    if with_card and near:
        video_end = min(near, key=lambda b: abs(b - video_end))
    beats = [b for b in rel if b < video_end - 0.2]
    if not beats or beats[0] > 0.05:
        beats = [0.0] + beats
    energy = a["energy"]
    level = [min(9, round(9 * (energy[min(len(energy) - 1, int(start + b))] if energy else 0.5))) for b in beats]
    drops = sorted({i for i, b in enumerate(beats) if i > 1 and any(abs(start + b - d["t"]) < period * 0.6 for d in a["drops"])})
    return {
        "anchor": anchor, "audio_start": start, "duration": length, "tempo": a["tempo"], "period": period,
        "beats": beats, "video_end": video_end, "with_card": with_card, "level": level, "drops": drops,
        "all_beats": [round(b, 3) for b in rel],
    }


# ---------- 1. Gemini: doar conținutul ----------


class Content(BaseModel):
    preset: Literal[tuple(presets.PRESETS)] = "mainstage"  # type: ignore[valid-type]
    why: str = Field(description="o propoziție, în română: de ce această ordine (și acest preset, dacă l-ai ales tu)")
    order: list[str] = Field(description="id-urile momentelor bune, în ordinea poveștii")
    avoid: list[str] = Field(default=[], description="momente neclare, întunecate sau repetitive")
    peak: str = Field(description="momentul cel mai puternic, pus pe drop")
    hook: str = ""
    second: str = ""
    end_line: str = ""


TEXT_GUIDE = {
    "title": "un titlu de 1–4 cuvinte, mare, din fapte: numele evenimentului, orașul, anul. Ex.: «HACKSTAGE 2026».",
    "stamp": "o ștampilă mică, majuscule, format «DATĂ / LOC» sau «ZIUA 1 / LOC», doar din datele de mai sus. Ex.: «12.12 / HALO».",
    "pov": "un «POV: …» scurt, cu litere mici, cu un detaliu concret din datele de mai sus. Ex.: «pov: ești în primul rând la hackstage».",
    "words": "3–5 cuvinte tari care apar pe rând, din fapte. Ex.: «24 DE ORE ÎN BUCUREȘTI».",
    "plates": "o propoziție sobră de trailer, max. 6 cuvinte. Ex.: «24 de ore. O singură scenă.»",
    "caption": "un caption de 4–9 cuvinte, ca scris de un fan: «POV: …» sau o constatare concretă.",
}
SECOND_GUIDE = {
    "stamp": "a doua ștampilă, după drop: alt fapt scurt sau «BILETE ÎN BIO» dacă există link de bilete.",
    "words": "al doilea text, după drop: un îndemn concret, ex. «BILETE ÎN BIO» dacă există link de bilete.",
}

BANNED = [
    "energie pur", "magie", "magic", "de neuitat", "experiență unică", "experienta unica", "vibe", "momente epice", "moment epic",
    "noaptea perfect", "pure energy", "unforgettable", "epic moment", "once in a lifetime", "perfect night", "good vibes",
]
_EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿️‍]")


def clean_text(text: str, limit: int = 60) -> str:
    """Anti-clișeu și în cod, nu doar în prompt: fără emoji, fără „!!!”, fără expresiile interzise."""
    t = _EMOJI.sub("", text or "").replace("!", "").strip(" .-–—·")
    t = " ".join(t.split())[:limit].strip()
    low = t.lower()
    return "" if any(b in low for b in BANNED) else t


def moment_sheet(m: dict, prepared: dict, base: Path) -> Path | None:
    """3 cadre din moment (început, mijloc, sfârșit) într-o imagine: Gemini vede mișcarea, nu o poză."""
    clip = prepared[m["clip"]]
    out = base / "work" / "sheets" / f"{m['clip']}-{m['start']:.2f}.jpg"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    dur = max(0.6, min(m["end"], clip["duration"]) - m["start"])
    times = [m["start"] + 0.05, m["start"] + dur / 2, m["start"] + max(0.1, dur - 0.15)]
    args = ["ffmpeg", "-v", "error", "-y"]
    for t in times:
        args += ["-ss", f"{min(t, clip['duration'] - 0.1):.3f}", "-i", str(base / clip["video"])]
    args += ["-filter_complex", "[0:v]scale=-2:300[a];[1:v]scale=-2:300[b];[2:v]scale=-2:300[c];[a][b][c]hstack=3", "-frames:v", "1", "-q:v", "5", str(out)]
    try:
        subprocess.run(args, check=True, capture_output=True, timeout=30)
        return out
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return None


def _thumb(video: Path, t: float) -> bytes:
    try:
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, t):.3f}", "-i", str(video), "-frames:v", "1",
                            "-vf", "scale=64:112,gblur=sigma=6,scale=8:14:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                           capture_output=True, timeout=20)
        return r.stdout if len(r.stdout) == 8 * 14 * 3 else b""
    except subprocess.TimeoutExpired:
        return b""


def duplicates(moments: list[dict], prepared: dict, base: Path, limit: float = 24.0) -> set[str]:
    """Momentele care arată aproape la fel cu unul mai bun: diferența medie (0–255) sub `limit` pe o semnătură de culoare
    8×14, blurată (rezistentă la zoom și la mișcări mici). Pe clipurile de test: același cadru 8–25, clipuri diferite ≥ 38.
    Un reel în care același cadru revine de 4 ori arată a șablon, oricât de bine ar fi tăiat."""
    thumbs = {}
    for m in moments:
        clip = prepared[m["clip"]]
        thumbs[m["id"]] = _thumb(base / clip["video"], (m["start"] + min(m["end"], clip["duration"])) / 2)
    kept: list[str] = []
    dup: set[str] = set()
    for m in sorted(moments, key=lambda m: -m["hype"]):
        a = thumbs[m["id"]]
        if a and any(thumbs[k] and sum(abs(x - y) for x, y in zip(a, thumbs[k])) / len(a) < limit for k in kept):
            dup.add(m["id"])
        else:
            kept.append(m["id"])
    return dup


def describe(moments: list[dict], prepared: dict) -> str:
    out = []
    for m in moments:
        clip = prepared[m["clip"]]
        shape = "vertical" if clip["height"] >= clip["width"] else "orizontal"
        tags = ", ".join(m["tags"]) or "fără etichete"
        out.append(f"- Moment {m['id']}: clip {clip['name']}, {shape}, hype {m['hype']}/10, {tags}{', după drop' if m['drop'] else ''}. {m.get('reason', '')}")
    return "\n".join(out)


def link_line(project: dict) -> str:
    """Linkul organizatorului, fără să presupunem că duce la bilete (la un hackathon duce la înscrieri / site)."""
    if not project.get("tickets"):
        return "nu"
    label = (project.get("context") or {}).get("link_label") or "site"
    return f"da, duce la: {label} (pe TikTok / Instagram se spune «link în bio»; folosește-l doar dacă are sens)"


def context_block(project: dict) -> str:
    import context

    return context.block(project.get("context"))


def facts(project: dict, lang: str) -> dict:
    date = project.get("date") or ""
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", date)
    return {
        "event": project.get("name") or "evenimentul",
        "artist": project.get("artist") or "—",
        "date": f"{m.group(3)}.{m.group(2)}.{m.group(1)}" if m else (date or "—"),
        "date_short": f"{m.group(3)}.{m.group(2)}" if m else "",
        "city": project.get("city") or "—",
        "city_short": re.split(r"[·,|/-]", project.get("city") or "")[0].strip(),
        "tickets": link_line(project),
        "context": context_block(project),
        "language": "engleză" if lang == "en" else "română",
    }


def ask_gemini(choice: str, spec: presets.StyleSpec | None, brief: str, project: dict, lang: str, g: dict,
               moments: list[dict], prepared: dict, base: Path) -> Content:
    from google.genai import types

    from recap import fill  # aceeași înlocuire sigură a câmpurilor

    f = facts(project, lang)
    if spec is None:  # „AI alege”: Gemini alege și presetul
        preset_block = "Alege tu presetul potrivit cadrelor și descrierii (câmpul `preset`):\n" + "\n".join(
            f"- `{p.id}`: {p.desc} Text: {TEXT_GUIDE[p.text_mode]}" + (f" Al doilea text: {SECOND_GUIDE.get(p.text_mode, '')}" if p.max_texts > 1 else "")
            + (" Fără text." if p.max_texts == 0 else "") for p in presets.PRESETS.values())
        text_block = "Scrie `hook` (și `second`, doar dacă presetul ales are două texte) după regula presetului ales."
    else:
        preset_block = f"Presetul e ales deja: **{spec.name}** ({spec.desc}). Pune `preset` = `{spec.id}`."
        if spec.max_texts == 0 or spec.texts:
            text_block = "Nu scrie texte: lasă `hook` și `second` goale."
        else:
            text_block = f"`hook`: {TEXT_GUIDE[spec.text_mode]}"
            text_block += f"\n`second`: {SECOND_GUIDE.get(spec.text_mode, 'un al doilea text scurt, după drop.')}" if spec.max_texts > 1 else "\n`second`: gol."
    drop_s = f"{g['beats'][g['drops'][0]]:.1f}" if g["drops"] else "fără drop clar"
    values = {
        **f, "seconds": round(g["duration"]), "bpm": round(g["tempo"]), "drop": drop_s,
        "brief": brief.strip() or "(nimic special)",
        "theme": {"atmosfera": "atmosferă", "nostalgie": "nostalgie", "anunt": "anunț artist"}.get(project.get("theme") or "", "atmosferă"),
        "preset_block": preset_block, "text_block": text_block, "moments": describe(moments, prepared),
    }
    contents: list = [fill((vision.PROMPTS / "editor.md").read_text(), values)]
    for m in moments:
        sheet = moment_sheet(m, prepared, base)
        frame = sheet or (base / m["frame"] if m.get("frame") else None)
        if frame and frame.exists():
            contents += [f"Moment {m['id']} (început · mijloc · sfârșit):", types.Part.from_bytes(data=frame.read_bytes(), mime_type="image/jpeg")]
    return vision.generate_json(contents, Content, temperature=0.35)


def default_content(moments: list[dict], project: dict, lang: str, spec: presets.StyleSpec) -> Content:
    """Fără Gemini: o ordine-poveste din etichete și texte din datele evenimentului."""
    opener = max(moments, key=lambda m: reel.fit(m, "opener"))
    peak = max((m for m in moments if m is not opener), key=lambda m: m["hype"] + m["drop"], default=opener)
    rest = [m for m in moments if m is not opener and m is not peak]
    wide = sorted(rest, key=lambda m: -reel.fit(m, "wide"))
    order = [opener["id"]]
    for m in wide[: len(wide) // 2]:
        order.append(m["id"])
    for m in sorted(wide[len(wide) // 2:], key=lambda m: -reel.fit(m, "people")):
        order.append(m["id"])
    order.insert(min(len(order), max(1, len(order) * 2 // 3)), peak["id"])
    return Content(preset=spec.id, why=f"{spec.name}: {spec.desc}", order=order, peak=peak["id"])


def fallback_texts(mode: str, project: dict, lang: str) -> tuple[str, str]:
    f = facts(project, lang)
    name = f["event"]
    second = ("Tickets in bio" if lang == "en" else "Bilete în bio") if project.get("tickets") else (f["city_short"] or f["date_short"])
    first = {
        "title": name,
        "stamp": " / ".join(x for x in (f["date_short"], f["city_short"] or name) if x) or name,
        "pov": (f"POV: you're at {name}" if lang == "en" else f"POV: ești la {name}"),
        "caption": (f"POV: you're at {name}" if lang == "en" else f"POV: ești la {name}"),
        "words": name,
        "plates": name,
    }[mode]
    return first, second


# ---------- 2. planul pe beat, din preset ----------


def _segments(spec: presets.StyleSpec, g: dict) -> tuple[list[list], list[int]]:
    """[început, beat-uri, tip] pentru fiecare bucată; tăieturile cad fix pe drop-uri. Fără drop: vârful energiei, ca structură."""
    n = len(g["beats"])
    peaks = list(g["drops"])
    if not peaks and n > 8:
        lo = n // 4
        peaks = [max(range(lo, n - 2), key=lambda i: g["level"][i])]
    first = peaks[0] if peaks else n
    scale = 1 - 0.35 * spec.pace
    segs: list[list] = []
    b = 0
    while b < n:
        if spec.burst and spec.faster_on_drop and any(d <= b < d + spec.burst for d in g["drops"]):
            length = spec.burst_beats
        else:
            lo, hi = spec.beats_intro if b < first else spec.beats_main
            length = hi - round((hi - lo) * g["level"][b] / 9)
            length = max(1, round(length * scale))
        nxt = [d for d in peaks if b < d < b + length]
        if nxt:
            length = nxt[0] - b
        length = max(1, min(length, n - b))
        segs.append([b, length, "shot"])
        b += length
    if spec.chapters and peaks and peaks[0] >= 4:  # carton negru de 2 beat-uri care se termină fix pe drop
        p = peaks[0]
        out = []
        for s0, ln, kind in segs:
            if s0 + ln <= p - 2 or s0 >= p:
                out.append([s0, ln, kind])
            elif s0 < p - 2:
                out.append([s0, p - 2 - s0, kind])
        out.append([p - 2, 2, "plate"])
        segs = sorted(out)
    return segs, peaks


def _merge(segs: list[list], limit: int, peaks: list[int]) -> list[list]:
    """Prea puține momente pentru câte cadre cere ritmul: cadre mai lungi, nu reluări."""
    while sum(1 for s in segs if s[2] == "shot") > limit:
        pairs = [(segs[i][1] + segs[i + 1][1], i) for i in range(len(segs) - 1)
                 if segs[i][2] == segs[i + 1][2] == "shot" and segs[i + 1][0] not in peaks]
        if not pairs:
            pairs = [(segs[i][1] + segs[i + 1][1], i) for i in range(len(segs) - 1) if segs[i][2] == segs[i + 1][2] == "shot"]
        if not pairs:
            break
        _, i = min(pairs)
        segs[i][1] += segs[i + 1][1]
        del segs[i + 1]
    return segs


def _sequence(content: Content, moments: list[dict], k: int, peak_slot: int | None, dup: set[str]) -> list[dict]:
    by_id = {m["id"]: m for m in moments}
    ranked = sorted(moments, key=lambda m: -m["hype"])
    avoid = {x for x in content.avoid if x in by_id} | dup
    order = list(dict.fromkeys(x for x in content.order if x in by_id and x not in avoid))
    order += [m["id"] for m in ranked if m["id"] not in order and m["id"] not in avoid]
    order += [m["id"] for m in ranked if m["id"] not in order]  # evitate doar dacă altfel nu ajung
    peak = content.peak if content.peak in by_id and content.peak not in avoid else None
    chosen = order[:]
    while len(chosen) > k:  # scoatem cel mai slab moment, dar nu deschiderea și nici vârful
        weakest = min((x for x in chosen[1:] if x != peak), key=lambda x: by_id[x]["hype"], default=None)
        if weakest is None:
            break
        chosen.remove(weakest)
    chosen = chosen[:k]
    if peak and peak_slot is not None and peak in chosen and peak_slot < len(chosen) and chosen.index(peak) != 0:
        chosen.remove(peak)
        chosen.insert(peak_slot, peak)
    seq = [by_id[x] for x in chosen]
    for i in range(1, len(seq)):  # același clip de două ori la rând se simte ca o reluare
        if seq[i]["clip"] == seq[i - 1]["clip"]:
            for j in range(i + 1, len(seq)):
                if j != peak_slot and i != peak_slot and seq[j]["clip"] != seq[i - 1]["clip"] and (i + 1 >= len(seq) or seq[j]["clip"] != seq[i + 1]["clip"]):
                    seq[i], seq[j] = seq[j], seq[i]
                    break
    return seq


def luma(video: Path, t: float) -> float | None:
    """Luminozitatea medie (YAVG, 0–255) a unui cadru: potrivim expunerea între tăieturi."""
    try:
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, t):.3f}", "-i", str(video), "-frames:v", "1",
                            "-vf", "scale=72:128,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"],
                           capture_output=True, text=True, timeout=20)
        m = re.search(r"YAVG=([\d.]+)", r.stdout)
        return float(m.group(1)) if m else None
    except subprocess.TimeoutExpired:
        return None


def build(spec: presets.StyleSpec, content: Content, g: dict, moments: list[dict], prepared: dict, project: dict, lang: str,
          base: Path, source: str) -> dict:
    beats, n = g["beats"], len(g["beats"])
    t_at = lambda i: beats[i] if i < n else g["video_end"]  # noqa: E731
    segs, peaks = _segments(spec, g)
    dup = duplicates(moments, prepared, base)
    usable = [m for m in moments if m["id"] not in dup and m["id"] not in set(content.avoid)]
    # cadre mai lungi, nu reluări: cel mult câte momente bune și diferite avem (minim 4, ca să rămână un montaj)
    segs = _merge(segs, max(4, len(usable)), peaks)
    shots = [s for s in segs if s[2] == "shot"]
    first_peak = peaks[0] if peaks else n
    peak_slot = next((i for i, s in enumerate(shots) if s[0] == first_peak), None)
    seq = _sequence(content, moments, len(shots), peak_slot, dup)

    cuts: list[dict] = []
    it = iter(seq)
    for s0, ln, kind in segs:
        f0, f1 = round(t_at(s0) * FPS), round(t_at(s0 + ln) * FPS)
        at, dur = f0 / FPS, (f1 - f0) / FPS
        if kind == "plate":
            cuts.append({"kind": "plate", "at": round(at, 3), "duration": round(dur, 3), "moment": "", "clip": "", "name": "carton negru",
                         "src": 0.0, "hype": 0, "tags": [], "transition": "cut", "motion": "static", "fx": [], "speed": 1.0,
                         "flash": False, "role": "plate", "drop": False, "gain": 0.0, "beat": s0})
            continue
        m = next(it, None)
        if m is None:  # n-ar trebui: _merge a potrivit numărul de cadre
            cuts[-1]["duration"] = round(f1 / FPS - cuts[-1]["at"], 3)
            continue
        intro = s0 < first_peak
        before_drop = s0 + ln == first_peak
        speed = spec.slow_intro if intro and spec.slow_intro < 1 else 1.0
        if spec.speed_ramp and before_drop:
            speed = 0.5
        clip_len = prepared[m["clip"]]["duration"]
        need = dur * speed
        src = max(0.0, min(m["start"], clip_len - need - 0.05))
        cuts.append({
            "kind": "shot", "at": round(at, 3), "duration": round(dur, 3), "moment": m["id"], "clip": m["clip"], "name": m["name"],
            "src": round(src, 3), "hype": m["hype"], "tags": m["tags"], "transition": "none" if not cuts else "cut",
            "motion": spec.motion if ln >= 2 else "static", "fx": [], "speed": speed, "flash": False,
            "role": "opener" if not cuts else "shot", "drop": s0 in g["drops"], "peak": s0 in peaks, "gain": 0.0, "beat": s0,
        })

    shot_cuts = [c for c in cuts if c["kind"] == "shot"]
    if shot_cuts:
        shot_cuts[-1]["role"] = "closer" if len(shot_cuts) > 1 else "opener"

    # tranziții speciale doar în puncte de structură, max. 25% din tăieturi
    order = {"rare": 1, "normal": 2, "often": 99}[spec.transition_rate]
    drop_cuts = [c for c in cuts[1:] if c.get("peak") and c["kind"] == "shot"][:order]
    budget = (len(cuts) - 1) // 4  # strict: cel puțin 75% tăieturi seci
    used = 0
    on_drop = next((t for t in ("flash", "strobe", "zoom_punch") if t in spec.transitions), None)
    for c in drop_cuts:
        if on_drop and used < budget:
            c["transition"] = on_drop
            c["flash"] = on_drop == "flash"
            used += 1
        if spec.punch_on_drop or on_drop == "zoom_punch":
            c["motion"] = "punch_in"
    if "whip" in spec.transitions:
        for c in drop_cuts:
            i = cuts.index(c)
            prev = cuts[i - 1] if i > 1 else None
            if prev and prev["kind"] == "shot" and prev["transition"] == "cut" and used < budget:
                prev["transition"] = "whip"
                used += 1
        if spec.transition_rate == "often":
            last = -99
            for c in cuts[2:]:
                if c["kind"] == "shot" and c["transition"] == "cut" and not c.get("peak") and c["beat"] - last >= 8 and c["beat"] > first_peak and used < budget:
                    c["transition"] = "whip"
                    last = c["beat"]
                    used += 1

    # efecte doar pe drop-urile reale, max. 1 din 5 cadre, primul cadru curat
    fx_budget = max(1, len(shot_cuts) // 5)
    fx_cuts = [c for c in cuts[1:] if c.get("peak") and c["kind"] == "shot"]
    if not spec.fx_drop_only:  # și pe câte o tăietură la 8 beat-uri după drop
        last = first_peak
        for c in cuts[1:]:
            if c["kind"] == "shot" and not c.get("peak") and c["beat"] - last >= 8:
                fx_cuts.append(c)
                last = c["beat"]
    for c in fx_cuts[:fx_budget]:
        c["fx"] = [x for x in spec.fx if x != "freeze"][:2] + (["freeze"] if "freeze" in spec.fx else [])

    # expunerea: fiecare bucată spre luminozitatea mediană, înainte de look (ca tăieturile să nu „sară”)
    lum = {}
    for c in shot_cuts:
        clip = prepared[c["clip"]]
        y = luma(base / clip["video"], c["src"] + c["duration"] * c["speed"] / 2)
        if y is not None:
            lum[id(c)] = y
    if len(lum) >= 2:
        target = statistics.median(lum.values())
        for c in shot_cuts:
            if id(c) in lum:
                c["luma"] = round(lum[id(c)], 1)
                c["gain"] = round(max(-0.1, min(0.1, 0.7 * (target - lum[id(c)]) / 255)), 3)

    # textele: ale organizatorului, apoi ale lui Gemini (curățate), apoi din datele evenimentului
    fb1, fb2 = fallback_texts(spec.text_mode, project, lang)
    user = [clean_text(x) for x in spec.texts]
    t1 = (user[0] if user else "") or clean_text(content.hook) or fb1
    t2 = (user[1] if len(user) > 1 else "") or clean_text(content.second) or fb2
    texts = []

    def snap_end(t: float) -> float:
        return min((b for b in beats + [g["video_end"]] if b >= t - 0.25), default=g["video_end"])

    size = spec.text_size
    pos = spec.text_position
    if spec.max_texts >= 1 and t1:
        plate = next((c for c in cuts if c["kind"] == "plate"), None)
        if spec.text_mode == "plates" and plate:
            start, end, pos = plate["at"], plate["at"] + plate["duration"], "center"
        elif spec.text_mode == "caption":
            start, end = 0.0, g["video_end"]
        else:
            start, end = 0.0, snap_end(2.6)
        texts.append({"text": t1, "start": round(start, 3), "end": round(end, 3), "position": pos, "animation": spec.text_animation,
                      "size": size, "accent": "", "uppercase": spec.uppercase, "mode": spec.text_mode})
    if spec.max_texts >= 2 and t2 and spec.text_mode != "caption" and peaks:
        start = t_at(min(n - 1, peaks[0] + max(2, spec.burst)))
        end = min(snap_end(start + 2.2), g["video_end"] - 0.2)
        if end - start >= 0.8:
            texts.append({"text": t2, "start": round(start, 3), "end": round(end, 3), "position": spec.text_position, "animation": spec.text_animation,
                          "size": size, "accent": "", "uppercase": spec.uppercase, "mode": spec.text_mode})

    card = None
    if g["with_card"]:
        best = max(moments, key=lambda m: m["visual"] * 10 + m["hype"])
        at = round(round(g["video_end"] * FPS) / FPS, 3)
        line = clean_text(spec.end_line) or clean_text(content.end_line)
        card = {"at": at, "duration": round(g["duration"] - at, 3), "clip": best["clip"], "src": best["start"], "line": line[:60]}

    return {
        "source": source, "concept": clean_text(content.why, 200) or f"{spec.name}: {spec.desc}",
        "preset": spec.id, "preset_name": spec.name, "spec": spec.model_dump(),
        "grade": spec.grade, "font": spec.font, "intro": spec.intro,
        "anchor": g["anchor"], "audio_start": g["audio_start"], "duration": g["duration"], "tempo": g["tempo"],
        "beats": list(g["all_beats"]), "cuts": cuts, "texts": texts, "card": card,
        "content": content.model_dump(), "duplicates": sorted(dup),
    }


def make_edit(style: dict, project: dict, lang: str, moments: list[dict], audio: dict, prepared: dict, base: Path,
              content: Content | None = None) -> dict:
    """`style`: {preset: „auto” sau id, overrides: {...}, brief} (plus câmpurile vechi din v0.13, traduse în overrides).
    `content`: conținutul deja ales de Gemini (previzualizarea rapidă îl refolosește, fără un nou apel)."""
    style = style or {}
    choice = style.get("preset") or "auto"
    overrides = {**presets.from_legacy(style), **(style.get("overrides") or {})}
    brief = style.get("brief") or ""
    length = int(style.get("length") or 0)  # secunde; 0 = automat (~18 s)
    target = float(length) if length else None
    fixed = presets.resolve(choice, overrides) if choice in presets.PRESETS else None

    source, error = "gemini", ""
    if content is not None:
        if fixed is None:  # „AI alege”: presetul ales data trecută
            fixed = presets.resolve(content.preset, overrides)
    elif vision.has_key():
        g0 = grid(audio, prepared, True if fixed is None else fixed.card, target)
        try:
            content = ask_gemini(choice, fixed, brief, project, lang, g0, moments, prepared, base)
        except vision.VisionError as err:
            print(f"editor: {err}", flush=True)
            error = str(err)
    else:
        error = "fără cheie Gemini"
    spec = fixed or presets.resolve(content.preset if content else "mainstage", overrides)
    if content is None:
        content, source = default_content(moments, project, lang, spec), "algoritm"
    g = grid(audio, prepared, spec.card, target)
    plan = build(spec, content, g, moments, prepared, project, lang, base, source)
    plan["choice"] = choice
    plan["style"] = {"preset": choice, "overrides": overrides, "brief": brief, "length": length, "ai_label": style.get("ai_label", True) is not False,
                     "subtitles": style.get("subtitles") or "pop"}
    plan["requested"] = length
    if error:
        plan["error"] = error
    return plan


def trim(plan: dict, seconds: float) -> dict:
    """Primele `seconds` secunde din plan (previzualizarea rapidă): fără final, textele tăiate la fereastră."""
    p = {**plan, "duration": seconds, "card": None}
    cuts = []
    for c in plan["cuts"]:
        if c["at"] >= seconds - 0.05:
            break
        cuts.append({**c, "duration": round(min(c["duration"], seconds - c["at"]), 3)})
    p["cuts"] = cuts
    p["texts"] = [{**t, "end": min(t["end"], seconds)} for t in plan["texts"] if t["start"] < seconds - 0.3]
    return p
