"""F7: hype reel vertical 720×1280, după rețeta din clipurile de festival care merg:

- 15–20 s, 12–15 tăieturi pe beat (cam una la 1–1,5 s);
- prima secundă: cel mai spectaculos cadru, cu textul deja pe ecran (o idee, mare, max. 2 rânduri, scris literă cu literă);
- 1–6 s cadre largi, apoi oameni în prim-plan, apoi cel mai puternic cadru; la final 2 s cu evenimentul și o singură cerere
  („Trimite-i cuiva cu care mergi”), muzica până la capăt; textul stă departe de marginile de sus și jos (UI-ul aplicațiilor);
- montaj „hype”, tot pe beat: zoom care pulsează pe fiecare beat, punch-in la început, whip-uri (tranziții rapide)
  care se termină fix pe beat, pe drop-uri flash + RGB split + shake, grading cald cu contrast și vignetă;
- text cu pop + glow, care pulsează pe beat.

O singură pistă audio: a clipului ancoră.
"""

from pathlib import Path

W, H, FPS = 720, 1280, 30
TARGET_SECONDS = 18.0
END_CARD = 2.0  # „contul, scurt”: 2 s, nu 4
CUT_SECONDS = 1.25
HOOK_SECONDS = 2.8

# tranziția spre fiecare tăietură (în cadre); toate se termină fix pe beat. „hard” = tăietură seacă
TRANSITIONS = {"hard": ("fade", 1), "smoothleft": ("smoothleft", 7), "smoothright": ("smoothright", 7),
               "smoothup": ("smoothup", 7), "smoothdown": ("smoothdown", 7), "zoomin": ("zoomin", 8)}
PATTERN = ["hard", "smoothleft", "hard", "hard", "zoomin", "hard", "smoothup", "hard",
           "hard", "smoothright", "hard", "zoomin", "hard", "smoothdown", "hard", "hard"]
CARD_TRANSITION = ("fadeblack", 9)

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
    if r == "wide":
        return m["hype"] + 2 * len(tags & WIDE_TAGS)
    # rețeta: oameni în prim-plan (reacții, dans, râsete), nu doar cadre din dronă
    return m["hype"] + 2 * len(tags & PEOPLE_TAGS) + 3 * ("people" in tags) - 2 * ("wide" in tags)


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
        cuts[-1]["transition"] = "none" if i == 0 else "hard" if cuts[-1]["flash"] else PATTERN[i % len(PATTERN)]

    card = None
    if card_frame is not None:
        best = max(moments, key=lambda m: fit(m, "opener"))
        card = {"at": round(card_frame / FPS, 3), "duration": round(length - card_frame / FPS, 3), "clip": best["clip"], "src": best["start"]}
    beats = [round(b - start, 3) for b in a["beats"] if start - 0.01 <= b <= start + length]
    return {"anchor": anchor, "audio_start": start, "duration": length, "tempo": a["tempo"], "beats": beats, "cuts": cuts, "card": card}


# ---------- text (ASS, randat de libass) ----------


def _clean(text: str) -> str:
    return text.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ").strip()


def _ts(seconds: float) -> str:
    cs = round(seconds * 100)
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def _two_lines(text: str) -> list[str]:
    """Textul pe maximum 2 rânduri, cât mai egale."""
    words = text.split()
    if len(text) <= 10 or len(words) < 2:
        return [text]
    cut = min(range(1, len(words)), key=lambda i: abs(len(" ".join(words[:i])) - len(" ".join(words[i:]))))
    return [" ".join(words[:cut]), " ".join(words[cut:])]


def _pop(start_ms: int, beats_ms: list[int], big: int = 165, alpha: str = "00", blur: int = 0) -> str:
    """Intră mare și blurat, se așază în 160 ms, apoi pulsează scurt pe fiecare beat."""
    tags = f"\\fscx{big}\\fscy{big}\\blur12\\alpha&HFF&\\t({start_ms},{start_ms + 160},0.6,\\fscx100\\fscy100\\blur{blur}\\alpha&H{alpha}&)"
    for b in beats_ms:
        tags += f"\\t({b},{b + 40},\\fscx109\\fscy109)\\t({b + 40},{b + 190},\\fscx100\\fscy100)"
    return tags


POS_Y = {"top": 0.25, "center": 0.45, "lower": 0.64}
SIZES = {"xl": 108, "l": 86, "m": 64}
# lățimea medie a unei litere, în em: fonturile condensate încap mai mari
WIDTH = {"anton": 0.47, "bebas": 0.42, "playfair": 0.58, "caveat": 0.5, "space": 0.62, "montserrat": 0.72, "archivo": 0.72, "bricolage": 0.66}


def _fit(lines: list[str], base: int, font_key: str) -> int:
    longest = max((len(x) for x in lines), default=1) or 1
    return max(40, min(base, int((W - 100) / (longest * WIDTH.get(font_key, 0.65)))))


def _accented(lines: list[str], accent_word: str, accent: str) -> str:
    if accent_word:
        out = []
        for line in lines:
            out.append(" ".join(f"{{\\c{accent}}}{w}{{\\c&H00FFFFFF&}}" if w.strip(".,!?…").lower() == accent_word.lower() else w for w in line.split()))
        return "\\N".join(out)
    return "\\N".join([lines[0]] + [f"{{\\c{accent}}}{x}" for x in lines[1:]])  # al doilea rând în accent


def _anim(kind: str, text: str, dur_ms: int, beats_ms: list[int], x: int, y: int) -> tuple[str, str]:
    """Tag-urile de intrare/ieșire pentru o animație și textul (unele animații lucrează pe litere sau cuvinte)."""
    out = f"\\t({max(0, dur_ms - 160)},{dur_ms},\\alpha&HFF&)"
    if kind == "pop":
        return f"\\pos({x},{y}){_pop(0, beats_ms)}{out}", text
    if kind == "typewriter":
        step = max(18, int(min(1100, dur_ms * 0.4) / max(1, len(text))))
        typed, i = "", 0
        for part in text.split("\\N"):
            typed += ("\\N" if typed else "") + "".join(f"{{\\alpha&HFF&\\t({(i := i + 1) * step},{i * step + 1},\\alpha&H00&)}}{ch}" for ch in part)
        return f"\\pos({x},{y}){out}", typed
    if kind == "slide_up":
        return f"\\move({x},{y + 90},{x},{y},0,260)\\blur8\\t(0,260,\\blur0)\\fad(120,0){out}", text
    if kind == "fade":
        return f"\\pos({x},{y})\\fad(320,0){out}", text
    if kind == "word_by_word":
        words = text.replace("\\N", " \\N ").split(" ")
        real = [w for w in words if w and w != "\\N"]
        times = [b for b in beats_ms if b < dur_ms * 0.75]
        if len(times) < len(real):
            times = [int(i * dur_ms * 0.6 / max(1, len(real))) for i in range(len(real))]
        built, k = [], 0
        for w in words:
            if w == "\\N" or not w:
                built.append(w)
                continue
            t = times[k] if k else 0
            built.append(f"{{\\alpha&HFF&\\t({t},{t + 1},\\alpha&H00&)}}{w}")
            k += 1
        return f"\\pos({x},{y}){out}", " ".join(built).replace(" \\N ", "\\N")
    if kind == "zoom_out":
        return f"\\pos({x},{y})\\fscx150\\fscy150\\t(0,{dur_ms},0.5,\\fscx100\\fscy100)\\fad(140,0){out}", text
    # glitch: intră tremurând; straturile roșu / cyan le adaugă text_events
    return f"\\pos({x},{y})\\fad(60,0){out}", text


def text_events(texts: list[dict], beats: list[float], font_key: str, accent: str) -> tuple[list[str], list[str]]:
    import editor

    styles, events = [], []
    a = accent.rstrip("&")
    for i, tx in enumerate(texts):
        lines = _two_lines(_clean(tx["text"]))
        size = _fit(lines, SIZES.get(tx["size"], 86), font_key)
        styles += [editor.ass_style(f"T{i}", font_key, size, "&H00FFFFFF", "&H00101010", 3), editor.ass_style(f"G{i}", font_key, size, a, a, 10)]
        x, y = W // 2, round(H * POS_Y.get(tx["position"], 0.45))
        start, end = tx["start"], tx["end"]
        dur_ms = round((end - start) * 1000)
        beats_ms = [round((b - start) * 1000) for b in beats if start + 0.2 < b < end - 0.15]
        kind = tx["animation"]
        tags, body = _anim(kind, _accented(lines, tx.get("accent", ""), accent), dur_ms, beats_ms, x, y)
        plain = "\\N".join(lines)
        if kind != "typewriter" and kind != "word_by_word":  # glow: același text dedesubt, blurat, în culoarea de accent
            glow_tags = tags.replace(_pop(0, beats_ms), _pop(0, beats_ms, alpha="80", blur=14)) if kind == "pop" else tags + "\\alpha&H80&\\blur14"
            events.append(f"Dialogue: 0,{_ts(start)},{_ts(end)},G{i},,0,0,0,,{{{glow_tags}}}{plain}")
        if kind == "glitch":
            for dx, col in ((-8, "&H003030FF&"), (8, "&H00FFFF30&")):
                for a0, a1 in ((0, 0.26), (max(0.3, end - start - 0.22), end - start)):
                    events.append(f"Dialogue: 1,{_ts(start + a0)},{_ts(start + a1)},T{i},,0,0,0,,{{\\pos({x + dx},{y + dx // 3})\\c{col}\\alpha&H60&}}{plain}")
        events.append(f"Dialogue: 2,{_ts(start)},{_ts(end)},T{i},,0,0,0,,{{{tags}}}{body}")
    return styles, events


def write_ass(path: Path, p: dict, card_line: str, card_title: str, label: str = "Made with AI",
              extra: tuple[list[str], list[str]] = ([], []), with_texts: bool = True) -> None:
    """Tot textul arș în video: textele editorului, finalul, „Made with AI”, plus `extra` (subtitrările recap-ului)."""
    import editor

    font_key = p.get("font") or "bricolage"
    accent = editor.GRADES.get(p.get("grade") or "afterglow", editor.GRADES["afterglow"])[1]
    a = accent.rstrip("&")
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
        f"Dialogue: 4,{_ts(0)},{_ts(p['duration'])},AI,,0,0,0,,{label}",  # regula hackathonului: tot timpul
    ]
    if p.get("card"):
        at = p["card"]["at"]
        title_lines = _two_lines(_clean(card_title).upper())
        size = _fit(title_lines, 76, font_key)
        card_beats = [round((b - at) * 1000) for b in p["beats"] if at + 0.25 < b < p["duration"] - 0.1]
        title = "\\N".join(title_lines)
        start, end = _ts(at), _ts(p["duration"])
        y = H // 2 - 40
        lines[lines.index("[Events]") - 1: lines.index("[Events]") - 1] = [
            editor.ass_style("Card", font_key, size, "&H00FFFFFF", "&H00101010", 3),
            editor.ass_style("CardGlow", font_key, size, a, a, 10),
            editor.ass_style("Line", font_key, 42, a, "&H00101010", 3),
        ]
        lines += [
            f"Dialogue: 0,{start},{end},CardGlow,,0,0,0,,{{\\pos({W // 2},{y}){_pop(0, card_beats, alpha='80', blur=14)}}}{title}",
            f"Dialogue: 1,{start},{end},Card,,0,0,0,,{{\\pos({W // 2},{y}){_pop(0, card_beats)}}}{title}",
            f"Dialogue: 1,{start},{end},Line,,0,0,0,,{{\\pos({W // 2},{y + 40 + size * len(title_lines) // 2 + 20})\\alpha&HFF&\\t(220,420,\\alpha&H00&)}}{_clean(card_line)}",
        ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# ---------- randare ----------


def _fill(clip: dict) -> str:
    """Bucata umple 720×1280: verticalele direct, orizontalele întregi peste o copie blurată."""
    if clip["height"] >= clip["width"]:
        return f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}"
    return (
        f"split[f][b];[b]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=28,eq=brightness=-0.1[bg];"
        f"[f]scale={W}:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2"
    )


def _motion(motion: str, lead: float, total: float, period: float, shake: bool) -> str:
    """Mișcarea camerei, pe beat: zoom care pulsează, push-in / pull-out lent, punch-in; shake pe drop."""
    t = "(on/30)"
    u = f"max(0,{t}-{lead:.3f})"
    pulse = f"if(gte({t},{lead:.3f}),exp(-9*mod({u},{period:.4f})),0)"
    z = {
        "static": "1",
        "zoom_pulse": f"1.05+0.06*{pulse}",
        "push_in": f"1.02+0.13*{t}/{total:.3f}+0.015*{pulse}",
        "pull_out": f"1.16-0.13*{t}/{total:.3f}+0.015*{pulse}",
        "punch_in": f"1+0.22*exp(-7*{u})+0.03*{pulse}",
    }.get(motion, "1")
    if shake:
        z = f"0.07+{z}"
        sx = f"16*sin({t}*71)*exp(-5*{u})*gte({t},{lead:.3f})"
        sy = f"11*cos({t}*59)*exp(-5*{u})*gte({t},{lead:.3f})"
    else:
        sx = sy = "0"
    if z == "1" and not shake:
        return "null"
    return f"zoompan=z='{z}':x='iw/2-iw/zoom/2+{sx}':y='ih/2-ih/zoom/2+{sy}':d=1:s={W}x{H}:fps={FPS}"


def _hits(fx: list[str], lead: float) -> str:
    """Efectele scurte, exact pe beat-ul cadrului."""
    out = ""
    if "flash" in fx:
        out += f",eq=brightness='if(gte(t,{lead:.3f}),0.55*exp(-13*(t-{lead:.3f})),0)':eval=frame"
    if "rgb_split" in fx:
        out += f",rgbashift=rh=-12:bh=12:enable='between(t,{lead:.3f},{lead + 0.17:.3f})'"
    if "glitch" in fx:
        out += (f",rgbashift=rh=-22:gv=8:bh=22:enable='between(t,{lead:.3f},{lead + 0.1:.3f})+between(t,{lead + 0.17:.3f},{lead + 0.24:.3f})'"
                f",noise=alls=45:allf=t:enable='between(t,{lead:.3f},{lead + 0.24:.3f})'"
                f",hue=h=70:s=1.6:enable='between(t,{lead + 0.05:.3f},{lead + 0.12:.3f})'")
    return out


def ffmpeg_args(p: dict, prepared: dict, base: Path, ass: Path, out: Path, audio: Path | None = None) -> list[str]:
    """Execută planul (AI sau algoritmic). Fără `audio`: sunetul ancorei, normalizat; cu `audio`: un fișier gata mixat."""
    import editor

    args: list[str] = []
    filters: list[str] = []
    period = 60 / p["tempo"] if 60 <= p.get("tempo", 0) <= 200 else 0.5
    pieces = []  # (clip, src, cadre, lead în cadre, tranziția xfade, viteza, lanț de efecte)
    for c in p["cuts"]:
        name, lead_f = ("fade", 0) if c["transition"] == "none" else editor.TRANSITIONS.get(c["transition"], ("fade", 1))
        frames = round(c["duration"] * FPS)
        lead = lead_f / FPS
        total = (frames + lead_f) / FPS
        fx = c.get("fx", [])
        chain = _motion(c.get("motion", "static"), lead, total, period, "shake" in fx) + _hits(fx, lead)
        speed = c.get("speed", 1.0)
        pieces.append((c["clip"], c["src"] - lead * speed, frames + lead_f, lead_f, name, speed, chain))
    if p.get("card"):  # finalul: cel mai frumos cadru, întunecat și blurat, sub text, cu push lent
        c = p["card"]
        lead_f = 9
        chain = f"zoompan=z='1.05+0.06*(on/30)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={W}x{H}:fps={FPS},gblur=sigma=10,eq=brightness=-0.3:saturation=0.85"
        pieces.append((c["clip"], c["src"] - lead_f / FPS, round(c["duration"] * FPS) + lead_f, lead_f, "fadeblack", 1.0, chain))

    for i, (cid, src, frames, _, _, speed, chain) in enumerate(pieces):
        clip = prepared[cid]
        need = frames / FPS * speed
        src = max(0.0, min(src, clip["duration"] - need))
        args += ["-ss", f"{src:.3f}", "-t", f"{need + 0.5:.3f}", "-i", str(base / clip["video"])]
        fill = _fill(clip).replace("[f]", f"[f{i}]").replace("[b]", f"[b{i}]").replace("[bg]", f"[bg{i}]").replace("[fg]", f"[fg{i}]")
        # slow-motion: cadre amestecate (framerate), nu doar dublate; accelerat: setpts mai scurt
        tempo = "" if speed == 1.0 else f"setpts={1 / speed:.4f}*PTS,framerate=fps={FPS}," if speed < 1 else f"setpts={1 / speed:.4f}*PTS,fps={FPS},"
        filters.append(
            f"[{i}:v]setsar=1,fps={FPS},{tempo}{fill},tpad=stop_mode=clone:stop_duration=3,trim=end_frame={frames},setpts=PTS-STARTPTS,"
            f"{chain},trim=end_frame={frames},setpts=PTS-STARTPTS,format=yuv420p,settb=1/{FPS}[v{i}]"
        )

    # tranzițiile: fiecare se termină fix pe beat-ul tăieturii
    cur, at_f = "v0", pieces[0][2]
    for i in range(1, len(pieces)):
        _, _, frames, lead_f, name, _, _ = pieces[i]
        offset = (at_f - lead_f) / FPS
        filters.append(f"[{cur}][v{i}]xfade=transition={name}:duration={max(lead_f, 1) / FPS:.4f}:offset={offset:.4f}[x{i}]")
        cur, at_f = f"x{i}", at_f + frames - lead_f

    n = len(pieces)
    if audio:
        args += ["-i", str(audio)]
    else:
        args += ["-ss", f"{p['audio_start']:.3f}", "-t", f"{p['duration']:.3f}", "-i", str(base / prepared[p["anchor"]]["video"])]
    grade = editor.GRADES.get(p.get("grade") or "afterglow", editor.GRADES["afterglow"])[0]
    filters.append(f"[{cur}]{grade},ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}',format=yuv420p[v]")
    fade_out = max(0.0, p["duration"] - 0.6)  # muzica merge până la capăt, doar se stinge în ultimele 0,6 s
    if audio:
        filters.append(f"[{n}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,aresample=48000[a]")
    else:
        filters.append(
            f"[{n}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st={fade_out:.3f}:d=0.6,"
            "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]"
        )
    return args + [
        "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{p['duration']:.3f}", str(out),
    ]
