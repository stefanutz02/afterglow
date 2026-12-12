"""F7: hype reel vertical 720×1280, după rețeta din clipurile de festival care merg:

- 15–20 s, 12–15 tăieturi pe beat (cam una la 1–1,5 s);
- prima secundă: cel mai spectaculos cadru, cu textul deja pe ecran (o idee, mare, max. 2 rânduri, scris literă cu literă);
- 1–6 s cadre largi, apoi oameni, apoi cel mai puternic cadru; la final 2 s cu evenimentul și biletele, muzica până la capăt;
- puține efecte: un flash alb doar pe drop-uri și pe cadrul de final.

O singură pistă audio: a clipului ancoră.
"""

from pathlib import Path

W, H, FPS = 720, 1280, 30
TARGET_SECONDS = 18.0
END_CARD = 2.0  # „contul, scurt”: 2 s, nu 4
CUT_SECONDS = 1.25
HOOK_SECONDS = 2.8
TYPE_SECONDS = 1.0  # textul de la început se scrie literă cu literă în ~1 s

OPENER_TAGS = {"fireworks", "confetti", "lights"}
WIDE_TAGS = {"wide", "artist", "lights", "fireworks"}
PEOPLE_TAGS = {"people", "crowd", "hands_up"}

FONTS = [  # (fișier, familia pentru libass)
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVu Sans"),  # serverul (Ubuntu)
    ("/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", "Noto Sans"),
    ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "Arial"),  # Mac, pentru teste locale
]


def font() -> tuple[str, str]:
    return next(((p, fam) for p, fam in FONTS if Path(p).exists()), ("", "Sans"))


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def audio_window(energy: list[float], beats: list[float], duration: float) -> tuple[float, float]:
    """15–20 s din ancoră, pornite pe un beat: cea mai mare energie, cu accent pe primele 2 s (fără intro lent)."""
    length = min(TARGET_SECONDS, duration)
    starts = [b for b in beats if b + length <= duration + 0.01] or [0.0]

    def score(s: float) -> float:
        return mean(energy[int(s) : int(s + length)]) + 0.5 * mean(energy[int(s) : int(s) + 2])

    start = max(starts, key=score)
    return round(start, 3), round(length, 3)


def beats_per_cut(tempo: float) -> int:
    """2, 3 sau 4 beat-uri: cât e mai aproape de 1,25 s la tempoul piesei."""
    if not 60 <= tempo <= 200:
        return 0
    return min((2, 3, 4), key=lambda k: abs(k * 60 / tempo - CUT_SECONDS))


def cut_grid(beats: list[float], tempo: float, start: float, length: float) -> tuple[list[tuple[int, int]], int | None]:
    """Bucățile video (în cadre) și cadrul la care începe finalul de 2 s (pe un beat), dacă reel-ul are ≥ 10 s."""
    rel = [b - start for b in beats if start - 0.01 <= b < start + length - 0.3]
    with_card = length >= 10
    video_end = length - END_CARD if with_card else length
    near = [b for b in rel if abs(b - video_end) <= 0.6]
    if with_card and near:
        video_end = min(near, key=lambda b: abs(b - video_end))

    per = beats_per_cut(tempo)
    marks = rel[::per] if per and len(rel) >= 4 else [i * CUT_SECONDS for i in range(int(video_end / CUT_SECONDS) + 1)]
    end = round(video_end * FPS)
    edges = sorted({round(t * FPS) for t in marks if t < video_end - 0.4} | {0}) + [end]
    return list(zip(edges, edges[1:])), (end if with_card else None)


def role(i: int, n: int, at: float, video_len: float) -> str:
    if i == 0:
        return "opener"
    if i == n - 1:
        return "closer"
    return "wide" if at < video_len * 6 / 16 else "people"


def fit(m: dict, r: str) -> float:
    tags = set(m["tags"])
    if r == "opener":  # spectaculos și luminos din prima clipă
        return m["visual"] * 10 + 2 * bool(tags & OPENER_TAGS)
    if r == "closer":
        return m["hype"] + (1 if m["drop"] else 0)
    return m["hype"] + 2 * len(tags & (WIDE_TAGS if r == "wide" else PEOPLE_TAGS))


def plan(moments: list[dict], audio: dict, prepared: dict) -> dict:
    anchor = audio["anchor"]
    a = audio["clips"][anchor]
    start, length = audio_window(a["energy"], a["beats"], prepared[anchor]["duration"])
    segments, card_frame = cut_grid(a["beats"], a["tempo"], start, length)
    video_len = (card_frame or round(length * FPS)) / FPS
    drops = [d["t"] - start for d in a["drops"]]

    uses: dict[str, int] = {}
    cuts: list[dict] = []
    for i, (f0, f1) in enumerate(segments):
        at, dur = f0 / FPS, (f1 - f0) / FPS
        r = role(i, len(segments), at, video_len)
        prev = cuts[-1]["clip"] if cuts else None
        # rolul contează cel mai mult; apoi variația: fără același clip de două ori la rând, fără reluări
        m = max(moments, key=lambda m: fit(m, r) - 2.5 * uses.get(m["id"], 0) - (4 if m["clip"] == prev else 0))
        k = uses.get(m["id"], 0)
        uses[m["id"]] = k + 1
        clip_len = prepared[m["clip"]]["duration"]
        src = max(0.0, min(m["start"] + k * dur, clip_len - dur))  # la reluare: următoarea bucată din clip
        cuts.append({
            "at": round(at, 3), "duration": round(dur, 3), "role": r, "moment": m["id"], "clip": m["clip"], "name": m["name"],
            "src": round(src, 3), "hype": m["hype"], "tags": m["tags"],
            "flash": i > 0 and (r == "closer" or any(abs(at - d) <= 0.35 for d in drops)),
        })

    card = None
    if card_frame is not None:
        best = max(moments, key=lambda m: fit(m, "opener"))
        card = {"at": round(card_frame / FPS, 3), "duration": round(length - card_frame / FPS, 3), "clip": best["clip"], "src": best["start"]}
    return {"anchor": anchor, "audio_start": start, "duration": length, "cuts": cuts, "card": card}


# ---------- text (ASS, randat de libass) ----------


def _clean(text: str) -> str:
    return text.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ").strip()


def _ts(seconds: float) -> str:
    cs = round(seconds * 100)
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def write_ass(path: Path, hook: str, card_title: str, card_line: str, p: dict) -> None:
    family = font()[1]
    hook = _clean(hook)
    size = 74 if len(hook) <= 16 else 62 if len(hook) <= 28 else 52  # max. 2 rânduri pe 720 px
    step = int(TYPE_SECONDS * 1000 / max(1, len(hook)))
    typed = "".join(f"{{\\alpha&HFF&\\t({i * step},{i * step + 1},\\alpha&H00&)}}{ch}" for i, ch in enumerate(hook))

    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Hook,{family},{size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,1,0,0,0,100,100,0,0,1,0,4,8,56,56,230,1",
        f"Style: Card,{family},58,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,1,0,0,0,100,100,0,0,1,0,3,5,60,60,0,1",
        f"Style: Line,{family},32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,0,0,1,0,2,5,60,60,0,1",
        f"Style: AI,{family},24,&H26FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,8,0,3,36,36,48,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        f"Dialogue: 0,{_ts(0)},{_ts(HOOK_SECONDS)},Hook,,0,0,0,,{typed}",
        f"Dialogue: 0,{_ts(0)},{_ts(p['duration'])},AI,,0,0,0,,Made with AI",  # regula hackathonului: tot timpul
    ]
    if p["card"]:
        at, end = _ts(p["card"]["at"]), _ts(p["duration"])
        lines += [
            f"Dialogue: 0,{at},{end},Card,,0,0,0,,{{\\fad(150,0)\\pos({W // 2},{H // 2 - 50})}}{_clean(card_title)}",
            f"Dialogue: 0,{at},{end},Line,,0,0,0,,{{\\fad(300,0)\\pos({W // 2},{H // 2 + 70})}}{_clean(card_line)}",
        ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# ---------- randare ----------


def _fill(i: int, clip: dict, frames: int, extra: str = "") -> str:
    """Bucata i umple 720×1280: verticalele direct, orizontalele întregi peste o copie blurată."""
    tail = f"setsar=1,fps={FPS},tpad=stop_mode=clone:stop_duration=2,trim=end_frame={frames},setpts=PTS-STARTPTS{extra}[v{i}]"
    if clip["height"] >= clip["width"]:
        return f"[{i}:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},{tail}"
    return (
        f"[{i}:v]split[f{i}][b{i}];[b{i}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=28,eq=brightness=-0.1[bg{i}];"
        f"[f{i}]scale={W}:-2[fg{i}];[bg{i}][fg{i}]overlay=(W-w)/2:(H-h)/2,{tail}"
    )


def ffmpeg_args(p: dict, prepared: dict, base: Path, ass: Path, out: Path) -> list[str]:
    args: list[str] = []
    filters: list[str] = []
    pieces = [(c["clip"], c["src"], c["duration"], ",fade=t=in:st=0:d=0.12:color=white" if c["flash"] else "") for c in p["cuts"]]
    if p["card"]:  # finalul: cel mai frumos cadru, întunecat și blurat, sub text
        c = p["card"]
        pieces.append((c["clip"], c["src"], c["duration"], ",gblur=sigma=12,eq=brightness=-0.28:saturation=0.8"))
    for i, (cid, src, dur, extra) in enumerate(pieces):
        clip = prepared[cid]
        src = max(0.0, min(src, clip["duration"] - dur))
        args += ["-ss", f"{src:.3f}", "-t", f"{dur + 0.5:.3f}", "-i", str(base / clip["video"])]
        filters.append(_fill(i, clip, round(dur * FPS), extra))

    n = len(pieces)
    args += ["-ss", f"{p['audio_start']:.3f}", "-t", f"{p['duration']:.3f}", "-i", str(base / prepared[p["anchor"]]["video"])]
    fontfile = font()[0]
    fontsdir = f":fontsdir='{Path(fontfile).parent}'" if fontfile else ""
    filters.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,ass=filename='{ass}'{fontsdir},format=yuv420p[v]")
    fade_out = max(0.0, p["duration"] - 0.6)  # muzica merge până la capăt, doar se stinge în ultimele 0,6 s
    filters.append(
        f"[{n}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st={fade_out:.3f}:d=0.6,"
        "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]"
    )
    return args + [
        "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{p['duration']:.3f}", str(out),
    ]
