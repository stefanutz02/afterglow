"""Editorul AI: Gemini decide montajul (ce cadru, câte beat-uri, tranziție, mișcare, efecte, texte, look, font),
după descrierea organizatorului și după imaginile momentelor. Codul doar îl pune pe beat, la cadru, și îl verifică.

Planul rezultat are aceeași formă ca planul algoritmic din reel.plan(), care rămâne plasa de siguranță.
"""

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

import reel
import vision

FPS = reel.FPS
FONTS_DIR = Path(__file__).parent / "fonts"

# ---------- vocabularul editorului (același în prompt, în UI și în randare) ----------

# token → (tranziția xfade, cadre); toate se termină fix pe beat
TRANSITIONS = {
    "cut": ("fade", 1), "whip_left": ("smoothleft", 7), "whip_right": ("smoothright", 7), "whip_up": ("smoothup", 7),
    "whip_down": ("smoothdown", 7), "zoom": ("zoomin", 8), "flash": ("fadewhite", 6), "fade_black": ("fadeblack", 9),
    "blur": ("hblur", 8), "slide": ("slideleft", 8), "circle": ("circleopen", 9), "pixelize": ("pixelize", 8), "dissolve": ("dissolve", 10),
}
MOTIONS = ["static", "zoom_pulse", "push_in", "pull_out", "punch_in"]
FX = ["flash", "shake", "rgb_split", "glitch"]
SPEEDS = {"normal": 1.0, "slow": 0.5, "fast": 1.5}
TEXT_ANIMATIONS = ["pop", "typewriter", "slide_up", "fade", "word_by_word", "zoom_out", "glitch"]

# look-ul: filtrul FFmpeg pus peste tot montajul + culoarea de accent pentru text (ASS: &HBBGGRR&)
GRADES = {
    "afterglow": ("eq=contrast=1.08:saturation=1.3,colorbalance=rm=0.04:gm=0.01:bm=-0.05,vignette=angle=PI/5", "&H0047B5FF&", "cald, amber, vignetă"),
    "neon": ("eq=contrast=1.16:saturation=1.6:brightness=0.01,colorbalance=rs=0.1:bs=0.16:rh=0.06:bh=0.12,vignette=angle=PI/4.5", "&H00CB3DFF&", "neon, roz și albastru, saturat"),
    "cinematic": ("eq=contrast=1.12:saturation=1.08,colorbalance=rs=-0.06:gs=-0.01:bs=0.08:rh=0.08:bh=-0.08,vignette=angle=PI/5,"
                  "drawbox=x=0:y=0:w=iw:h=118:color=black:t=fill,drawbox=x=0:y=ih-118:w=iw:h=118:color=black:t=fill", "&H00C8E6FF&", "teal & orange, benzi negre"),
    "film": ("curves=preset=vintage,eq=saturation=0.92:contrast=1.05,noise=alls=10:allf=t,vignette=angle=PI/4.5", "&H0096D8F5&", "film vechi, cald, cu grain"),
    "mono": ("hue=s=0,eq=contrast=1.3:brightness=0.02,noise=alls=6:allf=t,vignette=angle=PI/5", "&H00FFFFFF&", "alb-negru, contrast mare"),
    "clean": ("eq=contrast=1.04:saturation=1.12", "&H0047B5FF&", "natural, curat"),
}
# token → (fișier, descriere pentru editor, familia din tabelul „name” ID 1 — așa caută libass —, bold, italic)
FONTS = {
    "bricolage": ("bricolage-extrabold.ttf", "grotesc lat, modern (fontul Afterglow)", "Bricolage Grotesque ExtraBold", 0, 0),
    "anton": ("anton.ttf", "condensat, înalt, de afiș", "Anton", 0, 0),
    "bebas": ("bebas-neue.ttf", "condensat, doar majuscule, curat", "Bebas Neue", 0, 0),
    "montserrat": ("montserrat-black.ttf", "geometric, foarte gros", "Montserrat Black", 0, 0),
    "archivo": ("archivo-black.ttf", "gros, lat, apăsat", "Archivo Black", 0, 0),
    "space": ("space-grotesk-bold.ttf", "tehnic, techno", "Space Grotesk", 1, 0),
    "playfair": ("playfair-italic.ttf", "serif italic, elegant, cinematic", "Playfair Display ExtraBold", 0, 1),
    "caveat": ("caveat-brush.ttf", "scris de mână cu pensula, relaxat", "Caveat Brush", 0, 0),
}
DEFAULT_STYLE = {"brief": "", "grade": "auto", "font": "auto", "transitions": [], "motions": [], "fx": [], "speeds": [], "text": []}


def font_file(token: str) -> Path:
    return FONTS_DIR / FONTS.get(token, FONTS["bricolage"])[0]


def font_style(token: str) -> str:
    """Începutul unui stil ASS: „familie” + bold/italic se pun cu ass_style()."""
    return FONTS.get(token, FONTS["bricolage"])[2]


def ass_style(name: str, token: str, size: int, primary: str, outline: str, border: int, align: int = 5, margin_v: int = 0) -> str:
    _, _, family, bold, italic = FONTS.get(token, FONTS["bricolage"])
    return (f"Style: {name},{family},{size},{primary},&H00FFFFFF,{outline},&H00000000,{bold},{italic},0,0,100,100,1,0,1,{border},0,"
            f"{align},40,40,{margin_v},1")


def allowed(style: dict) -> dict:
    """Ce poate folosi editorul. Listă goală în stil = tot. „cut”, „static”, „normal” sunt mereu permise."""
    def pick(key: str, every: list[str], always: str | None) -> list[str]:
        chosen = [x for x in style.get(key) or [] if x in every]
        if key == "transitions":  # în UI „whip” acoperă toate direcțiile
            chosen = [x for x in every if x in chosen or (x.startswith("whip_") and "whip" in (style.get(key) or []))]
        out = chosen or list(every)
        return ([always] if always and always not in out else []) + out

    return {
        "transitions": pick("transitions", list(TRANSITIONS), "cut"),
        "motions": pick("motions", MOTIONS, "static"),
        "fx": [x for x in (style.get("fx") or FX) if x in FX],
        "speeds": pick("speeds", list(SPEEDS), "normal"),
        "text": pick("text", TEXT_ANIMATIONS, None),
    }


# ---------- ce răspunde Gemini ----------


# fără limite de lungime în schemă (Gemini refuză schemele cu prea multe stări); le aplică compile_edit
class Shot(BaseModel):
    moment: str = Field(description="id-ul momentului, ex. „03”")
    beats: int = Field(description="durata cadrului în beat-uri: de obicei 2 (sau 3); 1 pe drop și în rafale; 4–8 doar dacă se cere lent")
    transition: Literal[tuple(TRANSITIONS)] = "cut"  # type: ignore[valid-type]
    motion: Literal[tuple(MOTIONS)] = "static"  # type: ignore[valid-type]
    fx: list[Literal[tuple(FX)]] = []  # type: ignore[valid-type]
    speed: Literal[tuple(SPEEDS)] = "normal"  # type: ignore[valid-type]


class TextOverlay(BaseModel):
    text: str
    start_beat: int
    beats: int
    position: Literal["top", "center", "lower"] = "center"
    animation: Literal[tuple(TEXT_ANIMATIONS)] = "pop"  # type: ignore[valid-type]
    size: Literal["xl", "l", "m"] = "l"
    accent: str = Field(default="", description="un cuvânt din text, colorat în accent; gol dacă nu")


class Edit(BaseModel):
    concept: str
    grade: Literal[tuple(GRADES)] = "afterglow"  # type: ignore[valid-type]
    font: Literal[tuple(FONTS)] = "bricolage"  # type: ignore[valid-type]
    shots: list[Shot]
    texts: list[TextOverlay] = []
    end_line: str = ""


# ---------- grila de beat-uri a reel-ului ----------


def grid(audio: dict, prepared: dict) -> dict:
    """Fereastra de sunet (din ancoră) și beat-urile ei: aici se așază orice montaj, AI sau algoritmic."""
    anchor = audio["anchor"]
    a = audio["clips"][anchor]
    start, length = reel.audio_window(a["energy"], a["beats"], prepared[anchor]["duration"])
    rel = [b - start for b in a["beats"] if start - 0.01 <= b < start + length - 0.05]
    period = 60 / a["tempo"] if 60 <= a["tempo"] <= 200 else 0.5
    if len(rel) < 4:  # fără beat clar: o grilă regulată
        rel = [i * period for i in range(int(length / period))]
    with_card = length >= 10
    video_end = length - reel.END_CARD if with_card else length
    near = [b for b in rel if abs(b - video_end) <= 0.6]
    if with_card and near:
        video_end = min(near, key=lambda b: abs(b - video_end))
    beats = [b for b in rel if b < video_end - 0.2]
    if not beats or beats[0] > 0.05:
        beats = [0.0] + beats
    energy = a["energy"]
    level = [min(9, round(9 * (energy[min(len(energy) - 1, int(start + b))] if energy else 0.5))) for b in beats]
    drops = [i for i, b in enumerate(beats) if any(abs(start + b - d["t"]) < period * 0.6 for d in a["drops"])]
    return {
        "anchor": anchor, "audio_start": start, "duration": length, "tempo": a["tempo"], "period": period,
        "beats": beats, "video_end": video_end, "with_card": with_card, "level": level, "drops": drops,
        "all_beats": [round(b, 3) for b in rel],
    }


# ---------- 1. Gemini editează ----------


def describe(moments: list[dict], prepared: dict) -> str:
    out = []
    for m in moments:
        clip = prepared[m["clip"]]
        avail = clip["duration"] - m["start"]
        shape = "vertical" if clip["height"] >= clip["width"] else "orizontal"
        tags = ", ".join(m["tags"]) or "fără etichete"
        out.append(f"- Moment {m['id']}: hype {m['hype']}/10, {tags}{', drop' if m['drop'] else ''}, {avail:.0f} s de material, clip {shape}. {m.get('reason', '')}")
    return "\n".join(out)


def ask_gemini(style: dict, project: dict, lang: str, g: dict, moments: list[dict], prepared: dict, base: Path) -> Edit:
    from google.genai import types

    ok = allowed(style)
    grades = [style["grade"]] if style.get("grade") in GRADES else list(GRADES)
    fonts = [style["font"]] if style.get("font") in FONTS else list(FONTS)
    values = {
        "seconds": round(g["duration"]), "event": project["name"], "bpm": round(g["tempo"]), "beats_total": len(g["beats"]),
        "beat_seconds": f"{g['period']:.2f}", "shots_hint": f"{max(4, round(g['video_end'] / 1.6))}–{max(6, round(g['video_end'] / 1.0))}",
        "brief": (style.get("brief") or "").strip() or "Hype maxim, pe beat, ca un aftermovie de festival.",
        "theme": {"atmosfera": "atmosferă", "nostalgie": "nostalgie", "anunt": "anunț artist"}.get(project.get("theme") or "", "atmosferă"),
        "language": "engleză" if lang == "en" else "română",
        "transitions": ", ".join(ok["transitions"]), "motions": ", ".join(ok["motions"]), "fx": ", ".join(ok["fx"]) or "niciunul",
        "speeds": ", ".join(ok["speeds"]), "text_animations": ", ".join(ok["text"]),
        "grades": "; ".join(f"{k} ({GRADES[k][2]})" for k in grades), "fonts": "; ".join(f"{k} ({FONTS[k][1]})" for k in fonts),
        "energy": " ".join(str(x) for x in g["level"]), "drops": ", ".join(str(i) for i in g["drops"]) or "niciunul clar",
        "moments": describe(moments, prepared),
    }
    from recap import fill  # aceeași înlocuire sigură a câmpurilor

    contents: list = [fill((vision.PROMPTS / "editor.md").read_text(), values)]
    for m in moments:
        frame = base / m["frame"] if m.get("frame") else None
        if frame and frame.exists():
            contents += [f"Moment {m['id']}:", types.Part.from_bytes(data=frame.read_bytes(), mime_type="image/jpeg")]
    return vision.generate_json(contents, Edit, temperature=0.7)


# ---------- 2. planul pe beat, verificat ----------


def compile_edit(e: Edit, style: dict, g: dict, moments: list[dict], prepared: dict, source: str) -> dict:
    ok = allowed(style)
    by_id = {m["id"]: m for m in moments}
    ranked = sorted(moments, key=lambda m: m["hype"], reverse=True)
    beats, n = g["beats"], len(g["beats"])
    t_at = lambda i: beats[i] if i < n else g["video_end"]  # noqa: E731
    shots = [Shot(**{**x.model_dump(), "beats": max(1, min(8, x.beats)), "fx": x.fx[:2]}) for x in e.shots[:40]]
    if not shots:
        raise vision.VisionError("Gemini nu a pus niciun cadru")

    # suma beat-urilor trebuie să fie exact cât grila; completăm cu cele mai bune momente nefolosite, tăiate sec
    total = sum(s.beats for s in shots)
    used = {s.moment for s in shots}
    while total < n:
        m = next((m for m in ranked if m["id"] not in used), ranked[len(shots) % len(ranked)])
        used.add(m["id"])
        add = min(3, n - total)
        shots.append(Shot(moment=m["id"], beats=add))
        total += add

    cuts, uses, b0 = [], {}, 0
    for i, s in enumerate(shots):
        if b0 >= n:
            break
        b1 = min(b0 + s.beats, n)
        f0, f1 = round(t_at(b0) * FPS), round(t_at(b1) * FPS)
        if f1 - f0 < 6:  # sub 0,2 s nu se vede nimic: lipim de cadrul anterior
            if cuts:
                cuts[-1]["duration"] = round(f1 / FPS - cuts[-1]["at"], 3)
            b0 = b1
            continue
        m = by_id.get(s.moment) or next((x for x in ranked if not cuts or x["clip"] != cuts[-1]["clip"]), ranked[0])
        speed = SPEEDS[s.speed if s.speed in ok["speeds"] else "normal"]
        dur = (f1 - f0) / FPS
        k = uses.get(m["id"], 0)
        uses[m["id"]] = k + 1
        clip_len = prepared[m["clip"]]["duration"]
        src = max(0.0, min(m["start"] + k * dur * speed, clip_len - dur * speed))
        fx = [x for x in s.fx if x in ok["fx"]]
        cuts.append({
            "at": round(f0 / FPS, 3), "duration": round(dur, 3), "moment": m["id"], "clip": m["clip"], "name": m["name"],
            "src": round(src, 3), "hype": m["hype"], "tags": m["tags"],
            "transition": "none" if not cuts else (s.transition if s.transition in ok["transitions"] else "cut"),
            "motion": s.motion if s.motion in ok["motions"] else "static",
            "fx": fx, "speed": speed, "flash": "flash" in fx, "role": "opener" if not cuts else "shot",
            "drop": any(b0 <= d < b1 for d in g["drops"]),
        })
        b0 = b1
    if cuts:
        cuts[0]["fx"] = [x for x in cuts[0]["fx"] if x == "shake"]  # primul cadru rămâne curat și luminos (regula 1)
        with_fx = [c for c in cuts[1:] if c["fx"]]
        keep = max(2, len(cuts) // 2)
        if len(with_fx) > keep:  # efectele sunt condimente: păstrăm drop-urile și finalul, restul le scoatem
            ranked_fx = sorted(with_fx, key=lambda c: (not c["drop"], c is not cuts[-1], -c["hype"]))
            for c in ranked_fx[keep:]:
                c["fx"] = []
        for c in cuts:
            c["flash"] = "flash" in c["fx"]
        cuts[-1]["role"] = "closer" if len(cuts) > 1 else "opener"
        cuts[-1]["duration"] = round(g["video_end"] - cuts[-1]["at"], 3)

    texts = []
    for x in e.texts[:4]:
        x.text = " ".join(x.text.split()[:8])[:60]
        if x.start_beat < 0 or x.start_beat >= n or not x.text.strip():
            continue
        start = t_at(x.start_beat)
        end = min(t_at(min(x.start_beat + max(1, min(16, x.beats)), n)), g["video_end"])
        if end - start < 0.4:
            continue
        texts.append({
            "text": x.text.strip(), "start": round(start, 3), "end": round(end, 3), "position": x.position,
            "animation": x.animation if x.animation in ok["text"] else ok["text"][0], "size": x.size, "accent": x.accent.strip(),
        })

    grade = style["grade"] if style.get("grade") in GRADES else e.grade
    font = style["font"] if style.get("font") in FONTS else e.font
    card = None
    if g["with_card"]:
        best = max(moments, key=lambda m: m["visual"] * 10 + m["hype"])
        card = {"at": round(round(g["video_end"] * FPS) / FPS, 3), "duration": round(g["duration"] - round(g["video_end"] * FPS) / FPS, 3),
                "clip": best["clip"], "src": best["start"], "line": e.end_line.strip()[:60]}
    return {
        "source": source, "concept": e.concept.strip(), "style": style, "grade": grade, "font": font,
        "anchor": g["anchor"], "audio_start": g["audio_start"], "duration": g["duration"], "tempo": g["tempo"],
        "beats": [b for b in g["all_beats"]], "cuts": cuts, "texts": texts, "card": card,
    }


# ---------- 3. plasa de siguranță: montajul algoritmic, în aceeași formă ----------

_ALGO_TRANSITIONS = {"hard": "cut", "smoothleft": "whip_left", "smoothright": "whip_right", "smoothup": "whip_up", "smoothdown": "whip_down", "zoomin": "zoom"}
_ALGO_MOTION = {"opener": "punch_in", "wide": "push_in", "people": "zoom_pulse", "closer": "push_in"}


def algorithmic(style: dict, project: dict, g: dict, moments: list[dict], audio: dict, prepared: dict, error: str) -> dict:
    p = reel.plan(moments, audio, prepared)
    ok = allowed(style)
    for c in p["cuts"]:
        t = _ALGO_TRANSITIONS.get(c["transition"], "cut")
        c["transition"] = "none" if c["transition"] == "none" else (t if t in ok["transitions"] else "cut")
        motion = _ALGO_MOTION.get(c["role"], "zoom_pulse")
        c["motion"] = motion if motion in ok["motions"] else "static"
        c["fx"] = [x for x in (["flash", "rgb_split", "shake"] if c["flash"] else []) if x in ok["fx"]]
        c["flash"] = "flash" in c["fx"]
        c["speed"] = 1.0
    hook_end = min((b for b in p["beats"] if b >= reel.HOOK_SECONDS - 0.4), default=reel.HOOK_SECONDS, key=lambda b: abs(b - reel.HOOK_SECONDS))
    texts = [{"text": project["name"], "start": 0.0, "end": round(hook_end, 3), "position": "top", "animation": "pop" if "pop" in ok["text"] else ok["text"][0], "size": "xl", "accent": ""}]
    if p["card"]:
        p["card"]["line"] = ""
    return {
        **p, "source": "algoritm", "error": error, "concept": "Montaj automat pe energie (Gemini nu a răspuns).", "style": style,
        "grade": style["grade"] if style.get("grade") in GRADES else "afterglow",
        "font": style["font"] if style.get("font") in FONTS else "bricolage", "texts": texts,
    }


def make_edit(style: dict, project: dict, lang: str, moments: list[dict], audio: dict, prepared: dict, base: Path) -> dict:
    style = {**DEFAULT_STYLE, **(style or {})}
    g = grid(audio, prepared)
    if not vision.has_key():
        return algorithmic(style, project, g, moments, audio, prepared, "fără cheie Gemini")
    try:
        e = ask_gemini(style, project, lang, g, moments, prepared, base)
        return compile_edit(e, style, g, moments, prepared, "gemini")
    except vision.VisionError as err:
        print(f"editor: {err}", flush=True)
        return algorithmic(style, project, g, moments, audio, prepared, str(err))
