"""Preseturile de stil: codul decide ritmul, tranzițiile, mișcarea, efectele, look-ul și textul; Gemini doar conținutul.

Un proiect salvează `{preset, overrides}`. `resolve()` le combină într-un StyleSpec validat, din care editor.build()
face planul pe beat. Numele sunt generice (fără nume de festivaluri); inspirația e doar în comentarii.
"""

from typing import Literal

from pydantic import BaseModel, Field, ValidationError

Transition = Literal["whip", "flash", "strobe", "zoom_punch"]
Effect = Literal["rgb_split", "shake", "glitch", "freeze"]
Grade = Literal["golden", "cold_mono", "pastel", "punchy", "teal_orange", "natural"]
FontKey = Literal["bricolage", "anton", "bebas", "montserrat", "archivo", "space", "playfair", "caveat", "inter"]
TextAnimation = Literal["fade", "cut", "slide_up", "typewriter", "word_by_word", "pop"]
TextMode = Literal["title", "stamp", "pov", "words", "plates", "caption"]


class StyleSpec(BaseModel):
    id: str = "custom"
    name: str = "Presetul meu"
    desc: str = ""
    tags: list[str] = []

    # ritm: câte beat-uri ține un cadru (min, max); energia mare scurtează cadrul
    beats_intro: tuple[int, int] = (2, 4)  # până la primul drop
    beats_main: tuple[int, int] = (2, 3)  # după
    burst: int = 0  # beat-uri de rafală după fiecare drop (cadre de `burst_beats`)
    burst_beats: int = 1
    pace: float = Field(0.0, ge=-1, le=1)  # slider-ul lent ↔ rapid
    faster_on_drop: bool = True

    # tranziții: cel puțin 75% tăieturi seci; speciale doar în puncte de structură
    transitions: list[Transition] = []
    transition_rate: Literal["rare", "normal", "often"] = "normal"
    intro: Literal["none", "fade_white", "fade_black"] = "none"
    chapters: bool = False  # carton negru cu text înainte de drop

    # mișcare și viteză
    motion: Literal["static", "push_in", "slow_push"] = "static"
    slow_intro: float = Field(1.0, ge=0.5, le=1.0)  # slow-motion pe cadrele largi din intro
    speed_ramp: bool = False  # cadrul dinaintea drop-ului lent, drop-ul la viteză normală
    punch_on_drop: bool = False

    # efecte: doar pe drop-uri, cel mult 1 din 5 cadre, primul cadru curat
    fx: list[Effect] = []
    fx_intensity: float = Field(1.0, ge=0.2, le=1.5)
    fx_drop_only: bool = True  # nu: și pe câte o tăietură la 8 beat-uri după drop (tot max. 1 din 5 cadre)

    # culoare
    grade: Grade = "natural"
    grade_intensity: float = Field(1.0, ge=0, le=1)
    grain: float = Field(0.0, ge=0, le=1)
    vignette: bool = False
    bloom: bool = False

    # text
    font: FontKey = "bricolage"
    text_size: Literal["s", "m", "l", "xl"] = "l"
    uppercase: bool = False
    text_position: Literal["top", "center", "lower", "lower_left"] = "top"
    text_animation: TextAnimation = "fade"
    text_mode: TextMode = "title"
    max_texts: int = Field(1, ge=0, le=2)
    accent: str = ""  # #RRGGBB; gol = culoarea look-ului
    texts: list[str] = []  # textele scrise de organizator (au prioritate față de Gemini)

    # final
    card: bool = True
    end_line: str = ""


PRESETS: dict[str, StyleSpec] = {
    # aftermovie-uri de festivaluri mari EDM: intro lent și larg, apoi drop cu flash, tăieturi rapide
    "mainstage": StyleSpec(
        id="mainstage", name="Mainstage", desc="Intro larg în slow-motion, apoi drop-ul lovește și tăieturile se întețesc.",
        tags=["lent → drop", "cald", "titlu mare"],
        beats_intro=(4, 8), beats_main=(1, 2), burst=4, burst_beats=1,
        transitions=["whip", "flash"], transition_rate="rare",
        motion="push_in", slow_intro=0.5, speed_ramp=True,
        grade="golden", bloom=True, vignette=True,
        font="anton", text_size="xl", uppercase=True, text_position="top", text_animation="fade", text_mode="title", max_texts=1,
    ),
    # techno, rave-uri în club, filmări din mulțime
    "warehouse": StyleSpec(
        id="warehouse", name="Warehouse", desc="4/4 constant, tăieturi seci, strobe pe drop. Alb-negru, cu grain.",
        tags=["4/4 sec", "alb-negru", "text mic"],
        beats_intro=(2, 2), beats_main=(2, 2), burst=4, burst_beats=1,
        transitions=["strobe"], transition_rate="normal",
        motion="static", fx=["freeze"],
        grade="cold_mono", grain=0.6,
        font="space", text_size="s", uppercase=True, text_position="lower_left", text_animation="cut", text_mode="stamp", max_texts=2,
    ),
    # festivaluri de vară, plajă, vlog
    "sunset": StyleSpec(
        id="sunset", name="Sunset", desc="Relaxat, cald, ca un film de vară. Fără efecte de șoc.",
        tags=["relaxat", "pastel", "POV"],
        beats_intro=(3, 4), beats_main=(2, 4), burst=0,
        transitions=[], intro="fade_white",
        motion="slow_push", slow_intro=0.75,
        grade="pastel", grain=0.25,
        font="caveat", text_size="l", uppercase=False, text_position="top", text_animation="fade", text_mode="pov", max_texts=1,
    ),
    # edit-uri de fani pe TikTok
    "velocity": StyleSpec(
        id="velocity", name="Velocity", desc="Rapid, cu speed ramp și punch-in pe drop. Textul vine cuvânt cu cuvânt.",
        tags=["rapid", "speed ramp", "text gros"],
        beats_intro=(2, 2), beats_main=(1, 2), burst=4, burst_beats=1,
        transitions=["zoom_punch"], transition_rate="normal",
        motion="static", speed_ramp=True, punch_on_drop=True, fx=["rgb_split", "shake"],
        grade="punchy",
        font="montserrat", text_size="l", uppercase=True, text_position="center", text_animation="word_by_word", text_mode="words", max_texts=2,
    ),
    # trailer, documentar
    "cinematic": StyleSpec(
        id="cinematic", name="Cinematic", desc="Cadre lungi în slow-motion, carton negru cu text înainte de drop.",
        tags=["lent", "teal & orange", "serif"],
        beats_intro=(4, 8), beats_main=(4, 6), burst=0, faster_on_drop=False,
        transitions=[], intro="fade_black", chapters=True,
        motion="slow_push", slow_intro=0.5,
        grade="teal_orange", vignette=True,
        font="playfair", text_size="m", uppercase=False, text_position="center", text_animation="fade", text_mode="plates", max_texts=1,
    ),
    # conținut nativ, „ca filmat de un fan”
    "pov": StyleSpec(
        id="pov", name="POV", desc="Ca filmat de un fan: tăieturi simple, culori naturale, caption sus tot clipul.",
        tags=["nativ", "natural", "caption"],
        beats_intro=(2, 2), beats_main=(2, 2), burst=0, faster_on_drop=False,
        transitions=[],
        motion="static",
        grade="natural",
        font="inter", text_size="s", uppercase=False, text_position="top", text_animation="cut", text_mode="caption", max_texts=1,
    ),
}

# vechile valori din „Stilul editului” (v0.13) → presetul cel mai apropiat
LEGACY_GRADES = {"afterglow": "golden", "neon": "punchy", "cinematic": "teal_orange", "film": "pastel", "mono": "cold_mono", "clean": "natural"}

EDITABLE = set(StyleSpec.model_fields) - {"id", "name", "desc", "tags"}


def resolve(preset_id: str, overrides: dict | None) -> StyleSpec:
    """Presetul + ce a schimbat organizatorul. Câmpurile invalide se ignoră, nu strică randarea."""
    base = PRESETS.get(preset_id, PRESETS["mainstage"]).model_dump()
    clean = {k: v for k, v in (overrides or {}).items() if k in EDITABLE and v is not None}
    try:
        return StyleSpec(**{**base, **clean})
    except ValidationError:
        good = {}
        for k, v in clean.items():
            try:
                StyleSpec(**{**base, k: v})
                good[k] = v
            except ValidationError:
                pass
        return StyleSpec(**{**base, **good})


def from_legacy(style: dict) -> dict:
    """„Stilul editului” din v0.13 (grade, font, fx, text…) → overrides peste preset."""
    out: dict = {}
    if style.get("grade") in LEGACY_GRADES:
        out["grade"] = LEGACY_GRADES[style["grade"]]
    if style.get("font") and style["font"] != "auto":
        out["font"] = style["font"]
    anims = [a for a in style.get("text") or [] if a in TextAnimation.__args__]  # type: ignore[attr-defined]
    if anims:
        out["text_animation"] = anims[0]
    return out


def catalog() -> list[dict]:
    return [{"id": p.id, "name": p.name, "desc": p.desc, "tags": p.tags, "spec": p.model_dump()} for p in PRESETS.values()]
