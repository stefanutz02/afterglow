"""F7: randarea montajului (planul vine din editor.build, după preset), vertical 720×1280, 30 fps.

Reguli anti-slop în randare: doar tăieturi seci (fără xfade „PowerPoint”); whip-ul e o mișcare de cameră cu motion blur;
zoom-ul se face cu `perspective`, sub-pixel (fără jitter); efectele sunt lovituri scurte pe drop; expunerea fiecărei bucăți e corectată
spre o țintă comună înainte de look; textul intră și iese pe beat, fără puls și fără glow.
O singură pistă audio: a clipului ancoră.
"""

import threading
from contextlib import contextmanager
from pathlib import Path

W, H, FPS = 720, 1280, 30  # formatul implicit (9:16); aftermovie-ul schimbă doar pentru firul lui, cu frame()
_frame = threading.local()


def frame_size() -> tuple[int, int]:
    """Formatul montajului pe firul curent: previzualizările rulează în paralel cu randările 16:9."""
    return getattr(_frame, "wh", (W, H))


def positions(w: int) -> dict:
    return {"top": (w // 2, 0.23, 5), "center": (w // 2, 0.46, 5), "lower": (w // 2, 0.66, 5), "lower_left": (64, 0.73, 4)}
TARGET_SECONDS = 18.0
END_CARD = 2.0  # „contul, scurt”: 2 s, nu 4
DROP_AT = 5.0  # secunda la care vrem drop-ul în reel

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


LENGTHS = (15, 30, 45, 60)  # ce poate alege organizatorul; 0 = automat (TARGET_SECONDS)


def audio_window(energy: list[float], beats: list[float], duration: float, drops: list[float] | None = None,
                 drop_at: float = DROP_AT, target: float | None = None) -> tuple[float, float]:
    """`target` s (implicit 18) din ancoră, cel mult cât ține ancora (o singură pistă audio), pornite pe un beat: multă energie, un început care nu e liniște și, dacă se poate,
    un drop în jurul secundei `drop_at` (intro → drop → final: structura pe care o folosesc preseturile)."""
    length = min(target or TARGET_SECONDS, duration)
    starts = [b for b in beats if b + length <= duration + 0.01] or [0.0]

    def score(s: float) -> float:
        drop = any(abs(d - s - drop_at) <= 1.5 for d in drops or [])
        return mean(energy[int(s) : int(s + length)]) + 0.3 * mean(energy[int(s) : int(s) + 2]) + 0.4 * drop

    start = max(starts, key=score)
    return round(start, 3), round(length, 3)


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
    if r == "wide":
        return m["hype"] + 2 * len(tags & WIDE_TAGS)
    # rețeta: oameni în prim-plan (reacții, dans, râsete), nu doar cadre din dronă
    return m["hype"] + 2 * len(tags & PEOPLE_TAGS) + 3 * ("people" in tags) - 2 * ("wide" in tags)


# ---------- text (ASS, randat de libass): sobru, intră și iese pe beat ----------


def _clean(text: str) -> str:
    return text.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ").strip()


def _ts(seconds: float) -> str:
    cs = round(seconds * 100)
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def _two_lines(text: str, short: int = 10) -> list[str]:
    """Textul pe maximum 2 rânduri, cât mai egale."""
    words = text.split()
    if len(text) <= short or len(words) < 2:
        return [text]
    cut = min(range(1, len(words)), key=lambda i: abs(len(" ".join(words[:i])) - len(" ".join(words[i:]))))
    return [" ".join(words[:cut]), " ".join(words[cut:])]


# poziție: (x, y relativ, aliniere ASS); jos-stânga stă deasupra zonei de caption a aplicațiilor
POS = positions(W)
SIZES = {"s": 42, "m": 60, "l": 80, "xl": 104}
# lățimea medie a unei litere, în em: fonturile condensate încap mai mari
WIDTH = {"anton": 0.47, "bebas": 0.42, "playfair": 0.58, "caveat": 0.5, "space": 0.64, "montserrat": 0.74, "archivo": 0.74,
         "bricolage": 0.66, "inter": 0.6}


def _fit(lines: list[str], base: int, font_key: str, room: int | None = None) -> int:
    room = room or frame_size()[0] - 110
    longest = max((len(x) for x in lines), default=1) or 1
    return max(30, min(base, int(room / (longest * WIDTH.get(font_key, 0.65)))))


def _accented(lines: list[str], accent_word: str, accent: str) -> str:
    if not accent_word:
        return "\\N".join(lines)
    return "\\N".join(" ".join(f"{{\\c{accent}}}{w}{{\\c&H00FFFFFF&}}" if w.strip(".,?…").lower() == accent_word.lower() else w
                               for w in line.split()) for line in lines)


def _anim(kind: str, text: str, dur_ms: int, beats_ms: list[int], x: int, y: int) -> tuple[str, str]:
    """Intrare scurtă, fără puls; ieșirea se termină pe beat-ul de final."""
    out = f"\\t({max(0, dur_ms - 160)},{dur_ms},\\alpha&HFF&)"
    if kind == "cut":  # apare și dispare sec, pe beat
        return f"\\pos({x},{y})", text
    if kind == "slide_up":
        return f"\\move({x},{y + 26},{x},{y},0,220)\\fad(180,0){out}", text
    if kind == "pop":
        return f"\\pos({x},{y})\\fscx112\\fscy112\\t(0,170,0.7,\\fscx100\\fscy100)\\fad(90,0){out}", text
    if kind == "typewriter":
        plain = text.replace("\\N", "\n")
        step = max(18, min(45, int(min(900, dur_ms * 0.35) / max(1, len(plain)))))
        typed, i = "", 0
        for part in text.split("\\N"):
            typed += ("\\N" if typed else "") + "".join(f"{{\\alpha&HFF&\\t({(i := i + 1) * step},{i * step + 1},\\alpha&H00&)}}{ch}" for ch in part)
        return f"\\pos({x},{y}){out}", typed
    if kind == "word_by_word":
        words = text.replace("\\N", " \\N ").split(" ")
        real = [w for w in words if w and w != "\\N"]
        times = [b for b in beats_ms if b < dur_ms * 0.7]
        times = ([0] + times) if not times or times[0] > 40 else times
        if len(times) < len(real):
            times = [int(i * dur_ms * 0.55 / max(1, len(real))) for i in range(len(real))]
        built, k = [], 0
        for w in words:
            if w == "\\N" or not w:
                built.append(w)
                continue
            t = times[k]
            built.append(f"{{\\alpha&HFF&\\t({t},{t + 1},\\alpha&H00&)}}{w}")
            k += 1
        return f"\\pos({x},{y}){out}", " ".join(built).replace(" \\N ", "\\N")
    return f"\\pos({x},{y})\\fad(250,0){out}", text  # fade


def text_events(texts: list[dict], beats: list[float], font_key: str, accent: str) -> tuple[list[str], list[str]]:
    import editor

    W, H = frame_size()
    pos = positions(W)
    styles, events = [], []
    for i, tx in enumerate(texts):
        raw = _clean(tx["text"])
        raw = raw.upper() if tx.get("uppercase") else raw
        mode = tx.get("mode", "title")
        x, rel_y, align = pos.get(tx.get("position", "top"), pos["top"])
        if tx.get("y") is not None:  # mutat de mână în editor (0 = sus, 1 = jos)
            rel_y = max(0.06, min(0.94, float(tx["y"])))
        room = W - 110 if align == 5 else W - 2 * x
        lines = [raw] if mode == "stamp" else _two_lines(raw, short=14 if mode in ("caption", "pov") else 10)
        size = _fit(lines, SIZES.get(tx.get("size", "l"), 80), font_key, room)
        if mode == "caption":  # ca un caption de telefon: alb, contur negru, fără umbră
            styles.append(editor.ass_style(f"T{i}", font_key, size, "&H00FFFFFF", "&H00000000", 4, align))
        else:  # umbră discretă pentru lizibilitate, fără glow
            styles.append(editor.ass_style(f"T{i}", font_key, size, "&H00FFFFFF", "&H80000000", 0 if mode != "stamp" else 0, align, shadow=2, back="&H90000000"))
        start, end = tx["start"], tx["end"]
        dur_ms = round((end - start) * 1000)
        beats_ms = [round((b - start) * 1000) for b in beats if start + 0.1 < b < end - 0.15]
        y = round(H * rel_y)
        tags, body = _anim(tx.get("animation", "fade"), _accented(lines, tx.get("accent", ""), accent), dur_ms, beats_ms, x, y)
        if mode == "stamp":
            tags += "\\fsp3"
        events.append(f"Dialogue: 2,{_ts(start)},{_ts(end)},T{i},,0,0,0,,{{{tags}}}{body}")
    return styles, events


AI_LABEL = "Made with Afterglow AI"


def ai_label(style: dict | None) -> str:
    """Eticheta AI arsă în video: implicit pornită (regula Hackstage), organizatorul o poate opri din stil."""
    return AI_LABEL if (style or {}).get("ai_label", True) else ""


def write_ass(path: Path, p: dict, card_line: str, card_title: str, label: str = AI_LABEL,
              extra: tuple[list[str], list[str]] = ([], []), with_texts: bool = True) -> None:
    """Tot textul arș în video: textele presetului, finalul, „Made with AI”, plus `extra` (subtitrările recap-ului)."""
    import editor

    W, H = frame_size()
    spec = p.get("spec") or {}
    font_key = p.get("font") or "bricolage"
    accent = editor.accent_of({**spec, "grade": p.get("grade")})
    styles, events = text_events(p.get("texts", []) if with_texts else [], p["beats"], font_key, accent)

    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 2", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        *styles, *extra[0],
        f"Style: AI,{font()[1]},24,&H26FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,8,0,9,40,40,190,1",  # sus-dreapta: jos e caption-ul aplicației
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        *events, *extra[1],
    ]
    if label:  # tot timpul, sus-dreapta
        lines.append(f"Dialogue: 4,{_ts(0)},{_ts(p['duration'])},AI,,0,0,0,,{label}")
    if p.get("card"):
        at = p["card"]["at"]
        title_raw = _clean(card_title)
        title_lines = _two_lines(title_raw.upper() if spec.get("uppercase", True) else title_raw)
        size = _fit(title_lines, 76, font_key)
        title = "\\N".join(title_lines)
        start, end = _ts(at), _ts(p["duration"])
        y = H // 2 - 40
        lines[lines.index("[Events]") - 1: lines.index("[Events]") - 1] = [
            editor.ass_style("Card", font_key, size, "&H00FFFFFF", "&H80000000", 0, shadow=2, back="&H90000000"),
            editor.ass_style("Line", font_key, 40, accent, "&H80000000", 0, shadow=2, back="&H90000000"),
        ]
        line_y = y + size * len(title_lines) // 2 + 54
        lines += [
            f"Dialogue: 1,{start},{end},Card,,0,0,0,,{{\\pos({W // 2},{y})\\fad(300,0)}}{title}",
            f"Dialogue: 1,{start},{end},Line,,0,0,0,,{{\\pos({W // 2},{line_y})\\alpha&HFF&\\t(250,500,\\alpha&H00&)}}{_clean(card_line)}",
        ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# ---------- randare ----------

WHIP_FRAMES = 5


def _fill(clip: dict) -> str:
    """Bucata umple cadrul (720×1280 sau, la aftermovie, 1280×720): aceeași orientare direct, cealaltă întreagă peste
    o copie blurată (un clip vertical într-un aftermovie 16:9 nu se taie la jumătate)."""
    W, H = frame_size()
    if (clip["height"] >= clip["width"]) == (H >= W):
        return f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}"
    fit = f"scale={W}:-2" if H >= W else f"scale=-2:{H}"
    return (
        f"split[f][b];[b]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=28,eq=brightness=-0.1[bg];"
        f"[f]{fit}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2"
    )


@contextmanager
def frame(w: int, h: int):
    """Montajul în alt format (aftermovie 16:9), doar pe firul curent: previzualizările din alte fire rămân 9:16."""
    old = getattr(_frame, "wh", None)
    _frame.wh = (w, h)
    try:
        yield
    finally:
        if old is None:
            del _frame.wh
        else:
            _frame.wh = old


def _persp(z: str, dx: str = "0", dy: str = "0") -> str:
    """Zoom + deplasare cu filtrul perspective: interpolare sub-pixel, deci fără jitter.
    Măsurat pe o linie verticală, push-in 6%: zoompan abate până la 0,51 px de la mișcarea ideală, zoompan pe sursă 2× 0,28 px,
    perspective 0,04 px."""
    hw, hh = f"W/(2*{z})", f"H/(2*{z})"
    x0, x1 = f"W/2-{hw}+{dx}", f"W/2+{hw}+{dx}"
    y0, y1 = f"H/2-{hh}+{dy}", f"H/2+{hh}+{dy}"
    return (f",perspective=x0='{x0}':y0='{y0}':x1='{x1}':y1='{y0}':x2='{x0}':y2='{y1}':x3='{x1}':y3='{y1}'"
            f":interpolation=cubic:eval=frame")


def _camera(motion: str, frames: int, shake: float, whip_in: bool, whip_out: bool) -> str:
    """Mișcarea camerei. Whip = panoramare rapidă (5 cadre) cu motion blur, nu tranziție xfade."""
    W = frame_size()[0]
    n = "on"
    z = {
        "static": "1",
        "push_in": f"(1+0.06*{n}/{frames})",
        "slow_push": f"(1+0.035*{n}/{frames})",
        "punch_in": f"(1+0.13*exp(-6*{n}/30))",
        "pull_out": f"(1.07-0.06*{n}/{frames})",
    }.get(motion, "1")
    dx = "0"
    w = WHIP_FRAMES
    if whip_in:  # intră din dreapta, frânează pe beat
        z = f"if(lt({n},{w}),max({z},1.2),{z})"
        dx = f"if(lt({n},{w}),{W * 0.08:.0f}*pow(1-{n}/{w},2),0)"
    if whip_out:  # pleacă spre stânga în ultimele cadre
        z = f"if(gte({n},{frames - w}),max({z},1.2),{z})"
        dx = f"({dx})-if(gte({n},{frames - w}),{W * 0.08:.0f}*pow(({n}-{frames - w}+1)/{w},2),0)"
    dy = "0"
    if shake:
        z = f"max({z},1.05)"
        dx = f"({dx})+{14 * shake:.0f}*sin({n}*2.9)*exp(-{n}/5)"
        dy = f"{9 * shake:.0f}*cos({n}*2.3)*exp(-{n}/5)"
    if z == "1" and dx == "0" and dy == "0":
        return ""
    return _persp(z, dx, dy)


def _whip_blur(frames: int, whip_in: bool, whip_out: bool) -> str:
    parts = []
    if whip_in:
        parts.append(f"between(n,0,{WHIP_FRAMES - 2})")
    if whip_out:
        parts.append(f"between(n,{frames - WHIP_FRAMES + 1},{frames})")
    return f",avgblur=sizeX=26:sizeY=1:enable='{'+'.join(parts)}'" if parts else ""


def _hits(c: dict, k: float) -> str:
    """Loviturile scurte de pe drop: flash alb, strobe negru, RGB split, glitch. Toate pornesc din primul cadru al bucății."""
    out = ""
    if c.get("transition") == "flash":
        out += f",eq=brightness='{0.5 * k:.2f}*exp(-14*t)':eval=frame"
    if c.get("transition") == "strobe":
        out += ",drawbox=c=black:t=fill:enable='lt(t,0.066)+between(t,0.133,0.2)'"
    fx = c.get("fx", [])
    if "rgb_split" in fx:
        out += f",rgbashift=rh={-round(9 * k)}:bh={round(9 * k)}:enable='lt(t,0.17)'"
    if "glitch" in fx:
        out += f",rgbashift=rh={-round(16 * k)}:gv=6:bh={round(16 * k)}:enable='lt(t,0.1)',noise=alls=30:allf=t:enable='lt(t,0.13)'"
    return out


def ffmpeg_args(p: dict, prepared: dict, base: Path, ass: Path, out: Path, audio: Path | None = None, draft: bool = False) -> list[str]:
    """Execută planul. Fără `audio`: sunetul ancorei, normalizat; cu `audio`: un fișier gata mixat (recap).
    `draft`: previzualizarea rapidă, 360×640, codare ultrarapidă."""
    import editor

    W, H = frame_size()

    spec = p.get("spec") or {}
    k = float(spec.get("fx_intensity", 1.0))
    args: list[str] = []
    filters: list[str] = []
    cuts = p["cuts"]
    n_in = 0
    labels = []
    for i, c in enumerate(cuts):
        frames = round(c["duration"] * FPS)
        if c.get("kind") == "plate":  # carton negru (Cinematic): textul vine din ASS
            args += ["-f", "lavfi", "-t", f"{c['duration'] + 0.5:.3f}", "-i", f"color=c=black:s={W}x{H}:r={FPS}"]
            filters.append(f"[{n_in}:v]trim=end_frame={frames},setpts=PTS-STARTPTS,setsar=1,format=yuv420p,settb=1/{FPS}[v{i}]")
            labels.append(f"[v{i}]")
            n_in += 1
            continue
        clip = prepared[c["clip"]]
        speed = c.get("speed", 1.0)
        need = frames / FPS * speed
        src = max(0.0, min(c["src"], clip["duration"] - need))
        loop = ["-stream_loop", "-1"] if need > clip["duration"] - 0.1 else []  # clip prea scurt pentru bucată: se reia, nu se scurtează montajul
        args += [*loop, "-ss", f"{src:.3f}", "-t", f"{need + 0.5:.3f}", "-i", str(base / clip["video"])]
        fill = _fill(clip).replace("[f]", f"[f{i}]").replace("[b]", f"[b{i}]").replace("[bg]", f"[bg{i}]").replace("[fg]", f"[fg{i}]")
        # slow-motion: cadre amestecate (framerate), nu doar dublate; accelerat: setpts mai scurt
        tempo = "" if speed == 1.0 else f"setpts={1 / speed:.4f}*PTS,framerate=fps={FPS}," if speed < 1 else f"setpts={1 / speed:.4f}*PTS,fps={FPS},"
        gain = c.get("gain", 0.0)
        expo = f",eq=brightness={gain:.3f}" if abs(gain) >= 0.01 else ""
        freeze = ",loop=loop=5:size=1:start=0" if "freeze" in c.get("fx", []) else ""
        nxt = cuts[i + 1] if i + 1 < len(cuts) else None
        whip_in = c.get("transition") == "whip"
        whip_out = bool(nxt and nxt.get("transition") == "whip")
        shake = k if "shake" in c.get("fx", []) else 0.0
        cam = _camera(c.get("motion", "static"), frames, shake, whip_in, whip_out)
        intro = ""
        if i == 0 and p.get("intro") in ("fade_white", "fade_black"):
            intro = f",fade=t=in:st=0:d=0.45:color={'white' if p['intro'] == 'fade_white' else 'black'}"
        filters.append(
            f"[{n_in}:v]setsar=1,fps={FPS},{tempo}{fill}{expo}{freeze},tpad=stop_mode=clone:stop_duration=3,trim=end_frame={frames},"
            f"setpts=PTS-STARTPTS{cam}{_whip_blur(frames, whip_in, whip_out)}{_hits(c, k)}{intro},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS,setsar=1,format=yuv420p,settb=1/{FPS}[v{i}]"
        )
        labels.append(f"[v{i}]")
        n_in += 1
    if p.get("card"):  # finalul: cel mai frumos cadru, întunecat și blurat, sub text, cu push lent
        c = p["card"]
        clip = prepared[c["clip"]]
        frames = round(c["duration"] * FPS)
        src = max(0.0, min(c["src"], clip["duration"] - c["duration"]))
        args += ["-ss", f"{src:.3f}", "-t", f"{c['duration'] + 0.5:.3f}", "-i", str(base / clip["video"])]
        fill = _fill(clip).replace("[f]", "[fc]").replace("[b]", "[bc]").replace("[bg]", "[bgc]").replace("[fg]", "[fgc]")
        filters.append(
            f"[{n_in}:v]setsar=1,fps={FPS},{fill},tpad=stop_mode=clone:stop_duration=3,trim=end_frame={frames},setpts=PTS-STARTPTS,"
            f"{_persp(f'(1.02+0.04*on/{frames})')[1:]},"
            f"gblur=sigma=10,eq=brightness=-0.28:saturation=0.85,fade=t=in:st=0:d=0.25:color=black,"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS,setsar=1,format=yuv420p,settb=1/{FPS}[vc]"
        )
        labels.append("[vc]")
        n_in += 1

    filters.append(f"{''.join(labels)}concat=n={len(labels)}:v=1:a=0[cat]")
    if audio:
        args += ["-i", str(audio)]
    else:
        args += ["-ss", f"{p['audio_start']:.3f}", "-t", f"{p['duration']:.3f}", "-i", str(base / prepared[p["anchor"]]["video"])]
    grade = editor.grade_chain({**spec, "grade": p.get("grade") or spec.get("grade") or "natural"})
    small = f",scale={W // 2}:{H // 2}" if draft else ""
    filters.append(f"[cat]{grade},ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}'{small},format=yuv420p[v]")
    fade_out = max(0.0, p["duration"] - 0.6)  # muzica merge până la capăt, doar se stinge în ultimele 0,6 s
    if audio:
        filters.append(f"[{n_in}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,aresample=48000[a]")
    else:
        filters.append(
            f"[{n_in}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st={fade_out:.3f}:d=0.6,"
            "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]"
        )
    return args + [
        "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "ultrafast" if draft else "veryfast", "-crf", "26" if draft else "21", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "128k" if draft else "192k", "-movflags", "+faststart", "-t", f"{p['duration']:.3f}", str(out),
    ]
