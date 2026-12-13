"""Reel-uri cu motion graphics pentru planul de postare: tipografie animată pe beat-urile piesei, peste filmările
evenimentului întunecate, cu curba de energie desenată la final (semnătura Afterglow).

Totul e cod (ASS + FFmpeg), nu imagini generate de AI: textele sunt fapte din analiză (câte clipuri, câte momente, BPM)
sau replicile scrise de Gemini pentru plan. Două tipuri:
- `stats`: „seara în cifre”: titlul cuvânt cu cuvânt, apoi 3 cifre care se numără pe beat, apoi curba și numele;
- `next`: anunțul de final: replicile una câte una pe beat, apoi biletele (sau mulțumirea) cu data și orașul.
"""

import subprocess
from pathlib import Path

import editor
import music
import reel

W, H, FPS = 720, 1280, 30
DURATION = 12.0
_ts, _clean = reel._ts, reel._clean


def _style(name: str, family: str, size: int, colour: str, bold: int = 0, spacing: float = 0, align: int = 5) -> str:
    return (f"Style: {name},{family},{size},{colour},&H00FFFFFF,&H00000000,&H64000000,{bold},0,0,0,100,100,{spacing},0,1,0,0,"
            f"{align},0,0,0,1")


def _header(styles: list[str]) -> list[str]:
    return [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        *styles, "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]


def _ev(layer: int, a: float, b: float, style: str, text: str) -> str:
    return f"Dialogue: {layer},{_ts(max(0.0, a))},{_ts(max(a + 0.05, b))},{style},,0,0,0,,{text}"


def _beats_from(beats: list[float], every: int, start: float = 0.25) -> list[float]:
    """Granițele scenelor: din `every` în `every` beat-uri, prima după `start`."""
    usable = [b for b in beats if b >= start]
    return usable[::every] if usable else []


def _title_size(font_key: str, lines: list[str], room: float, cap: float) -> int:
    """Mărimea la care cel mai lung rând umple `room` px, dar nu trece de `cap`."""
    import cover

    _, _, _, widths = cover.measure(font_key, lines)
    return int(min(cap, 100 * room / max(widths)))


def _curve(energy: list[float], x0: int, y0: int, w: int, h: int, points: int = 64) -> str:
    """Aria de sub curba de energie, ca desen ASS (închis jos), netezită pe `points` puncte."""
    if not energy:
        energy = [0.3, 0.5, 0.4, 0.8, 0.6, 1.0, 0.7]
    n = len(energy)
    vals = []
    for i in range(points):
        a, b = int(i * n / points), max(int((i + 1) * n / points), int(i * n / points) + 1)
        chunk = energy[a:b]
        vals.append(sum(chunk) / len(chunk))
    vals = [(vals[max(0, i - 1)] + 2 * v + vals[min(len(vals) - 1, i + 1)]) / 4 for i, v in enumerate(vals)]  # netezit
    lo, hi = min(vals), max(vals)
    span = (hi - lo) or 1
    path = [f"m {x0} {y0 + h}"]
    for i, v in enumerate(vals):
        path.append(f"l {x0 + round(i * w / (points - 1))} {y0 + h - round(h * (0.06 + 0.94 * (v - lo) / span))}")
    path.append(f"l {x0 + w} {y0 + h}")
    return " ".join(path)


def stats_events(facts: dict, title: str, beats: list[float], font_key: str, accent: str, energy: list[float],
                 markers: list[float], label: str) -> list[str]:
    """`facts`: {event, meta, numbers: [(valoare, „eticheta”), ...]} (cel mult 3)."""
    family = editor.font_style(font_key)
    body = editor.font_style("inter")
    styles = [
        _style("Kicker", body, 30, accent, 1, 6),
        _style("Title", family, 150, "&H00FFFFFF", 0, 0),
        _style("Num", family, 260, "&H00FFFFFF", 0, -2),
        _style("Label", body, 40, "&H1AFFFFFF", 1, 1),
        _style("Meta", body, 30, "&H33FFFFFF", 1, 2),
        _style("AI", body, 22, "&H33FFFFFF", 1, 0, 9),
    ]
    scenes = _beats_from(beats, 4)
    nums = facts["numbers"][:3]
    while len(scenes) < len(nums) + 2:  # piesă fără beat clar: scene la 2 s
        scenes.append((scenes[-1] if scenes else 0.0) + 2.0)
    end = DURATION
    ev: list[str] = []

    # scena 0: numele evenimentului + titlul, câte un cuvânt pe beat
    s0, s1 = 0.0, scenes[1]
    words = reel._two_lines(_clean((title or "Seara în cifre").upper()), 8)
    size = _title_size(font_key, words, W - 120, 160)
    top = round(H * 0.45 - len(words) * size * 0.95 / 2)
    ev.append(_ev(2, 0.1, s1 - 0.08, "Kicker", f"{{\\an5\\pos({W // 2},{top - 40})\\fad(250,120)}}{_clean(facts['event'].upper())}"))
    word_beats = [b for b in beats if s0 + 0.2 <= b < s1 - 0.3][: len(words)]
    while len(word_beats) < len(words):
        word_beats.append((word_beats[-1] if word_beats else 0.3) + 0.35)
    for i, (w, at) in enumerate(zip(words, word_beats)):
        y = round(top + size * 0.95 * (i + 0.5))
        ev.append(_ev(3, at, s1 - 0.08, "Title",
                      f"{{\\an5\\pos({W // 2},{y})\\fs{size}\\fscx118\\fscy118\\alpha&HFF&\\t(0,140,\\alpha&H00&)\\t(0,220,0.6,\\fscx100\\fscy100)\\fad(0,100)}}{w}"))

    # scenele 1..n: cifrele se numără, eticheta dedesubt, o linie de accent care crește
    for k, (value, text) in enumerate(nums):
        a, b = scenes[k + 1], scenes[k + 2] if k + 2 < len(scenes) else min(end - 3.2, scenes[k + 1] + 2.2)
        steps, count = 14, 0.75
        for i in range(steps + 1):
            t0 = a + count * i / steps
            t1 = a + count * (i + 1) / steps if i < steps else b - 0.06
            v = round(value * (1 - (1 - i / steps) ** 3))
            move = f"\\move({W // 2},{round(H * 0.46) + 40},{W // 2},{round(H * 0.46)},0,{round(count * 1000)})" if i == 0 else f"\\pos({W // 2},{round(H * 0.46)})"
            ev.append(_ev(3, t0, t1, "Num", f"{{\\an5{move}\\fad({120 if i == 0 else 0},{90 if i == steps else 0})}}{v}"))
        ev.append(_ev(3, a + 0.25, b - 0.06, "Label", f"{{\\an5\\pos({W // 2},{round(H * 0.585)})\\fad(200,90)}}{_clean(text.upper())}"))
        bar = f"m 0 0 l 220 0 l 220 8 l 0 8"
        ev.append(_ev(2, a + 0.1, b - 0.06, "Label",
                      f"{{\\an7\\pos({W // 2 - 110},{round(H * 0.625)})\\c{accent}\\fscx0\\t(0,{round(count * 1000)},0.5,\\fscx100)\\fad(0,90)\\p1}}{bar}{{\\p0}}"))
        ev.append(_ev(4, a, a + 0.09, "Label", f"{{\\an7\\pos(0,0)\\c&HFFFFFF&\\1a&HD8&\\p1}}m 0 0 l {W} 0 l {W} {H} l 0 {H}{{\\p0}}"))  # puls pe tăietură

    # finalul: curba de energie se desenează de la stânga la dreapta, momentele se aprind, apoi numele și locul
    f0 = scenes[len(nums) + 1] if len(scenes) > len(nums) + 1 else end - 3.4
    f0 = min(f0, end - 2.6)
    cx, cy, cw, ch = 60, round(H * 0.5), W - 120, 220
    draw_ms = 1300
    ev.append(_ev(2, f0, end, "Label", f"{{\\an7\\pos(0,0)\\c{accent}\\1a&H60&\\clip(0,0,{cx},{H})\\t(0,{draw_ms},0.7,\\clip(0,0,{cx + cw},{H}))\\p1}}{_curve(energy, cx, cy, cw, ch)}{{\\p0}}"))
    ev.append(_ev(3, f0, end, "Label", f"{{\\an7\\pos(0,0)\\c&HFFFFFF&\\1a&HC0&\\p1}}m {cx} {cy + ch} l {cx + cw} {cy + ch} l {cx + cw} {cy + ch + 2} l {cx} {cy + ch + 2}{{\\p0}}"))
    for i, m in enumerate(markers[:10]):
        x = cx + round(cw * m)
        at = f0 + draw_ms / 1000 * m
        dot = "m 0 -9 b 5 -9 9 -5 9 0 b 9 5 5 9 0 9 b -5 9 -9 5 -9 0 b -9 -5 -5 -9 0 -9"
        ev.append(_ev(4, at, end, "Label", f"{{\\an7\\pos({x},{cy + ch + 1})\\c{accent}\\fscx0\\fscy0\\t(0,180,\\fscx130\\fscy130)\\t(180,300,\\fscx100\\fscy100)\\p1}}{dot}{{\\p0}}"))
    name_lines = reel._two_lines(_clean(facts["event"].upper()), 12)
    nsize = _title_size(font_key, name_lines, W - 120, 120)
    for i, line in enumerate(name_lines):
        y = round(H * 0.33 + (i - (len(name_lines) - 1) / 2) * nsize * 0.95)
        ev.append(_ev(3, f0 + 0.5, end, "Title", f"{{\\an5\\pos({W // 2},{y})\\fs{nsize}\\alpha&HFF&\\t(0,260,\\alpha&H00&)\\fscy112\\t(0,300,0.6,\\fscy100)}}{line}"))
    if facts.get("meta"):
        ev.append(_ev(3, f0 + 0.9, end, "Meta", f"{{\\an5\\pos({W // 2},{round(H * 0.74)})\\fad(300,0)}}{_clean(facts['meta'].upper())}"))
    if label:
        ev.append(_ev(5, 0, end, "AI", f"{{\\an9\\pos({W - 36},{40})}}{_clean(label)}"))
    return _header(styles) + ev


def next_events(facts: dict, lines: list[str], beats: list[float], font_key: str, accent: str, label: str) -> list[str]:
    """Replicile una câte una pe beat (cea veche se stinge la 35%), apoi blocul final: biletele sau mulțumirea."""
    family = editor.font_style(font_key)
    body = editor.font_style("inter")
    styles = [
        _style("Kicker", body, 30, accent, 1, 6),
        _style("Big", family, 140, "&H00FFFFFF"),
        _style("Url", body, 36, accent, 1, 1),
        _style("Meta", body, 30, "&H33FFFFFF", 1, 2),
        _style("AI", body, 22, "&H33FFFFFF", 1, 0, 9),
    ]
    end = DURATION
    lines = [_clean(x.upper()) for x in lines if x.strip()][:4] or [_clean(facts["event"].upper())]
    size = _title_size(font_key, lines, W - 110, 150)
    on = _beats_from(beats, 2, 0.4)[: len(lines)]
    while len(on) < len(lines):
        on.append((on[-1] if on else 0.4) + 0.9)
    final = min(end - 3.6, (on[-1] if on else 2) + 1.6)
    block = size * 1.0 * len(lines)
    ev = [_ev(2, 0.1, final, "Kicker", f"{{\\an5\\pos({W // 2},{round(H * 0.47 - block / 2 - 36)})\\fad(250,150)}}{_clean(facts['event'].upper())}")]
    for i, (text, at) in enumerate(zip(lines, on)):
        y = round(H * 0.47 - block / 2 + size * (i + 0.5))
        nxt = on[i + 1] if i + 1 < len(on) else final
        ev.append(_ev(3, at, nxt, "Big", f"{{\\an5\\pos({W // 2},{y})\\fs{size}\\fscx125\\fscy125\\alpha&HFF&\\t(0,120,\\alpha&H00&)\\t(0,240,0.5,\\fscx100\\fscy100)}}{text}"))
        if nxt < final:  # rămâne pe ecran, mai stins
            ev.append(_ev(3, nxt, final, "Big", f"{{\\an5\\pos({W // 2},{y})\\fs{size}\\alpha&H00&\\t(0,200,\\alpha&HA0&)\\fad(0,150)}}{text}"))
        else:
            ev[-1] = ev[-1].replace("\\t(0,240,0.5,\\fscx100\\fscy100)}", "\\t(0,240,0.5,\\fscx100\\fscy100)\\fad(0,150)}")
        ev.append(_ev(4, at, at + 0.08, "Big", f"{{\\an7\\pos(0,0)\\c&HFFFFFF&\\1a&HDC&\\p1}}m 0 0 l {W} 0 l {W} {H} l 0 {H}{{\\p0}}"))

    # blocul final
    ev.append(_ev(4, final, final + 0.12, "Big", f"{{\\an7\\pos(0,0)\\c&HFFFFFF&\\1a&HB0&\\p1}}m 0 0 l {W} 0 l {W} {H} l 0 {H}{{\\p0}}"))
    head = facts.get("cta_head") or facts["event"]
    head_lines = reel._two_lines(_clean(head.upper()), 11)
    hsize = _title_size(font_key, head_lines, W - 110, 130)
    for i, line in enumerate(head_lines):
        y = round(H * 0.42 + (i - (len(head_lines) - 1) / 2) * hsize * 0.95)
        ev.append(_ev(3, final + 0.05, end, "Big", f"{{\\an5\\pos({W // 2},{y})\\fs{hsize}\\fscy115\\t(0,260,0.6,\\fscy100)\\fad(120,0)}}{line}"))
    bar = "m 0 0 l 160 0 l 160 8 l 0 8"
    ev.append(_ev(3, final + 0.2, end, "Url", f"{{\\an7\\pos({W // 2 - 80},{round(H * 0.42 + len(head_lines) * hsize * 0.5 + 34)})\\fscx0\\t(0,400,0.5,\\fscx100)\\p1}}{bar}{{\\p0}}"))
    if facts.get("url"):
        ev.append(_ev(3, final + 0.45, end, "Url", f"{{\\an5\\pos({W // 2},{round(H * 0.6)})\\fad(250,0)}}{_clean(facts['url'])}"))
    if facts.get("meta"):
        ev.append(_ev(3, final + 0.6, end, "Meta", f"{{\\an5\\pos({W // 2},{round(H * 0.66)})\\fad(250,0)}}{_clean(facts['meta'].upper())}"))
    if label:
        ev.append(_ev(5, 0, end, "AI", f"{{\\an9\\pos({W - 36},{40})}}{_clean(label)}"))
    return _header(styles) + ev


def render(kind: str, out: Path, work: Path, base: Path, prepared: dict, backgrounds: list[dict], track: dict,
           design: dict, facts: dict, texts: dict, energy: list[float], markers: list[float], label: str) -> dict:
    """Randarea: 3 bucăți de filmare (momente nefolosite) tăiate pe beat, întunecate și blurate ușor, cu tipografia peste
    și piesa (partea ei cea mai bună). Întoarce piesa folosită și durata."""
    an = music.analysis(track)
    start, length = reel.audio_window(an["energy"], an["beats"], an["duration"], [d["t"] for d in an["drops"]], target=DURATION)
    beats = [round(b - start, 3) for b in an["beats"] if start <= b < start + length]
    font_key = design.get("font") or "bricolage"
    accent = editor.accent_of({"accent": design.get("accent", ""), "grade": design.get("grade") or "natural"})
    if kind == "stats":
        lines = stats_events(facts, texts.get("title") or "Seara în cifre", beats, font_key, accent, energy, markers, label)
    else:
        lines = next_events(facts, texts.get("lines") or [], beats, font_key, accent, label)
    work.mkdir(parents=True, exist_ok=True)
    ass = work / f"{out.stem}.ass"
    ass.write_text("\n".join(lines) + "\n", encoding="utf-8")
    seg = work / f"{out.stem}.wav"
    music.segment(track, start, length, seg)

    # fundalul: bucățile se schimbă pe granițele scenelor (din 4 în 4 beat-uri)
    bg = backgrounds[:3] or backgrounds
    cuts = [0.0, *[b for b in _beats_from(beats, 8, 1.5)][: len(bg) - 1], length]
    args: list[str] = ["-y"]
    chains = []
    grade = editor.grade_chain({"grade": design.get("grade") or "natural", "grain": 0.15})
    for i, m in enumerate(bg):
        dur = max(0.4, cuts[i + 1] - cuts[i]) if i + 1 < len(cuts) else 0.4
        clip = prepared[m["clip"]]
        src = max(0.0, min(m["start"], clip["duration"] - 0.5))
        loop = ["-stream_loop", "-1"] if clip["duration"] - src < dur + 0.1 else []
        args += [*loop, "-ss", f"{src:.3f}", "-t", f"{dur + 0.05:.3f}", "-i", str(base / clip["video"])]
        chains.append(f"[{i}:v]fps={FPS},{reel._fill(clip)},setsar=1,trim=duration={dur:.3f},setpts=PTS-STARTPTS,{grade},"
                      f"eq=brightness=-0.2:saturation=0.7:contrast=1.05,gblur=sigma=2.2,"
                      f"scale=w='{W}*(1+0.04*t/{dur:.3f})':h=-2:eval=frame,crop={W}:{H}[b{i}]")
    n = len(bg)
    shade = f"color=c=black:s={W}x{H}:r={FPS},format=rgba,geq=r=0:g=0:b=0:a='255*(0.25+0.45*pow(abs(Y/H-0.5)*2,2))'[sh]"
    graph = ";".join(chains) + ";" + "".join(f"[b{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[bgv];{shade};" \
        f"[bgv][sh]overlay=shortest=1,vignette=angle=PI/5,ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}',format=yuv420p[v]"
    args += ["-i", str(seg), "-filter_complex", graph, "-map", "[v]", "-map", f"{n}:a", "-t", f"{length:.3f}",
             "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-r", str(FPS), "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(out)]
    subprocess.run(["ffmpeg", "-v", "error", *args], check=True, capture_output=True, timeout=300)
    seg.unlink(missing_ok=True)
    return {"track": {k: track.get(k, "") for k in ("id", "title", "artist", "license", "bpm", "vibe")}, "duration": round(length, 2)}
