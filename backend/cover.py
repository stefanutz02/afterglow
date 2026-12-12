"""F13: coperta. Cel mai bun cadru din momente (luminos, spectaculos, clar) + titlul mare al evenimentului,
în fontul și culorile editului. 9:16 pentru TikTok / Reels / Shorts și 4:5 pentru postarea din feed (caruselul).

Cadrul îl alege codul: scorul vizual Gemini, bonus pentru artificii / lumini / mulțime, fără cadre proaste,
fără cadre prea întunecate sau arse. Organizatorul poate alege alt moment și alt titlu (POST /cover).
"""

import re
import subprocess
from pathlib import Path

import editor
import reel

SIZES = {"story": (720, 1280), "feed": (1080, 1350)}
SPECTACLE = {"fireworks", "confetti", "lights", "hands_up", "crowd"}


def frame_time(m: dict) -> float:
    """Secunda din clip a cadrului analizat (work/frames/<clip>/003.jpg = secunda 4), altfel începutul momentului."""
    found = re.search(r"/(\d+)\.jpg$", m.get("frame") or "")
    return (int(found.group(1)) - 1) * 2.0 if found else float(m.get("start", 0))


def ranked(moments: list[dict]) -> list[dict]:
    good = [m for m in moments if not m.get("bad")] or list(moments)
    return sorted(good, key=lambda m: -(m["visual"] * 10 + 1.5 * len(SPECTACLE & set(m["tags"])) + 0.3 * m["hype"]))


def pick(moments: list[dict], prepared: dict, base: Path) -> tuple[dict, float]:
    """Primul dintre cele mai bune 5 cadre care nu e nici întunecat, nici ars (YAVG între 40 și 215)."""
    top = ranked(moments)[:5]
    for m in top:
        t = frame_time(m)
        y = editor.luma(base / prepared[m["clip"]]["video"], t)
        if y is None or 40 <= y <= 215:
            return m, t
    return top[0], frame_time(top[0])


def _win_metrics(path: Path) -> float:
    """(usWinAscent + usWinDescent) / unitsPerEm din tabelele OS/2 și head: așa transformă libass „mărimea” în em."""
    import struct

    data = path.read_bytes()
    tables = {data[12 + 16 * i : 16 + 16 * i]: struct.unpack(">I", data[20 + 16 * i : 24 + 16 * i])[0]
              for i in range(struct.unpack(">H", data[4:6])[0])}
    upem = struct.unpack(">H", data[tables[b"head"] + 18 : tables[b"head"] + 20])[0]
    asc, desc = struct.unpack(">HH", data[tables[b"OS/2"] + 74 : tables[b"OS/2"] + 78])
    return (asc + desc) / upem


def measure(font_key: str, lines: list[str]) -> tuple[float, float, float, list[float]]:
    """La „mărimea” 100 în libass: em-ul real în px, înălțimea majusculelor, descent-ul și lățimea fiecărui rând."""
    from PIL import ImageFont

    path = editor.font_file(font_key)
    em = 100 / _win_metrics(path)
    f = ImageFont.truetype(str(path), round(em))
    box = f.getbbox("H")
    return em, float(box[3] - box[1]), float(f.getmetrics()[1]), [f.getlength(x) or 1.0 for x in lines]


def _ass_escape(text: str) -> str:
    return reel._clean(text)


def _lines(text: str, per_line: int) -> list[str]:
    """Titlul pe cel mult 3 rânduri, rupt la cuvinte, cât mai egale."""
    words = text.split()
    if len(text) <= per_line or len(words) < 2:
        return [text]
    lines: list[str] = []
    for w in words:
        if lines and len(lines[-1]) + 1 + len(w) <= per_line:
            lines[-1] += " " + w
        else:
            lines.append(w)
    if len(lines) > 3:
        return reel._two_lines(text)
    return lines


def write_ass(path: Path, size: tuple[int, int], title: str, kicker: str, meta: str, spec: dict, font_key: str, label: str) -> None:
    W, H = size
    k = W / 720  # totul e gândit pe 720 de lățime
    accent = editor.accent_of(spec)
    upper = spec.get("uppercase", True)
    title = title.upper() if upper else title
    lines = _lines(_ass_escape(title), 11 if upper else 13)
    # mărimea reală, măsurată cu fontul (libass scalează fontul după ascent + descent, nu după em)
    _, cap, desc, widths = measure(font_key, lines)  # totul la mărimea 100
    tsize = round(min(100 * (W - 2 * 56 * k) / max(widths), 100 * 118 * k / cap))
    cap_px, desc_px = cap * tsize / 100, desc * tsize / 100
    _, _, family, bold, italic = editor.FONTS.get(font_key, editor.FONTS["bricolage"])
    x = round(56 * k)
    meta_y = round(H - 96 * k)
    title_bottom = meta_y - round((52 if meta else 0) * k)
    lead = round(cap_px * (1.28 if upper else 1.75))  # rânduri strânse, ca pe un afiș (ASS nu are interlinie)
    title_top = title_bottom - lead * (len(lines) - 1) - round(desc_px + cap_px)  # \\an1 așază rândul după marginea de jos a cutiei
    styles = [
        f"Style: Title,{family},{tsize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,{bold},{italic},0,0,100,100,0,0,1,0,{round(3 * k)},1,0,0,0,1",
        f"Style: Kicker,{editor.font_style('inter')},{round(28 * k)},{accent},&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,{round(5 * k)},0,1,0,{round(2 * k)},1,0,0,0,1",
        f"Style: Meta,{editor.font_style('inter')},{round(30 * k)},&H1AFFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,{round(1 * k)},0,1,0,{round(2 * k)},1,0,0,0,1",
        f"Style: AI,{reel.font()[1]},{round(24 * k)},&H26FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,{round(8 * k)},0,9,{round(40 * k)},{round(40 * k)},{round(60 * k)},1",
    ]
    events = [f"Dialogue: 1,0:00:00.00,0:00:05.00,Title,,0,0,0,,{{\\an1\\pos({x},{title_bottom - (len(lines) - 1 - i) * lead})\\q2}}{line}"
              for i, line in enumerate(lines)]
    if kicker:
        events.append(f"Dialogue: 1,0:00:00.00,0:00:05.00,Kicker,,0,0,0,,{{\\an1\\pos({x},{title_top - round(26 * k)})}}{_ass_escape(kicker.upper())}")
    if meta:
        events.append(f"Dialogue: 1,0:00:00.00,0:00:05.00,Meta,,0,0,0,,{{\\an1\\pos({x},{meta_y})}}{_ass_escape(meta)}")
    if label:
        events.append(f"Dialogue: 2,0:00:00.00,0:00:05.00,AI,,0,0,0,,{label}")
    path.write_text("\n".join([
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 2", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        *styles, "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", *events,
    ]) + "\n", encoding="utf-8")


def render(video: Path, t: float, out: Path, ass: Path, size: tuple[int, int], spec: dict) -> None:
    """Un singur cadru, umplut (crop, nu bare), cu look-ul editului și un gradient jos pentru lizibilitatea titlului."""
    W, H = size
    grade = editor.grade_chain({**spec, "grain": 0})  # grain-ul arată a zgomot pe o imagine statică
    shade = (f"color=c=black:s={W}x{H},format=rgba,"
             f"geq=r=0:g=0:b=0:a='255*(0.92*pow(clip((Y-H*0.38)/(H*0.62),0,1),1.25)+0.35*pow(clip(1-Y/(H*0.16),0,1),2))'[shade]")
    graph = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,{grade}[img];{shade};"
             f"[img][shade]overlay=format=auto,ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}'[v]")
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0.0, t):.3f}", "-i", str(video), "-filter_complex", graph,
                    "-map", "[v]", "-frames:v", "1", "-q:v", "2", str(out)], check=True, capture_output=True, timeout=60)


def make(project: dict, lang: str, moments: list[dict], prepared: dict, base: Path, plan: dict, label: str,
         moment_id: str | None = None, title: str | None = None) -> dict:
    """Ambele coperte. `moment_id` / `title`: alegerea organizatorului; altfel cel mai bun cadru și numele evenimentului."""
    m = next((x for x in moments if x["id"] == moment_id), None) if moment_id else None
    t = frame_time(m) if m else 0.0
    if m is None:
        m, t = pick(moments, prepared, base)
    spec = {**(plan.get("spec") or {}), "grade": plan.get("grade") or (plan.get("spec") or {}).get("grade") or "natural"}
    font_key = plan.get("font") or spec.get("font") or "bricolage"
    title = (title or "").strip()[:60] or project["name"]
    kicker = project.get("artist") or "Aftermovie"
    meta = " · ".join(x for x in (project.get("city"), project.get("date")) if x)
    files = {}
    for kind, size in SIZES.items():
        ass, out = base / "work" / f"cover-{kind}.ass", base / "out" / f"cover-{kind}.jpg"
        write_ass(ass, size, title, kicker, meta, spec, font_key, label)
        render(base / prepared[m["clip"]]["video"], t, out, ass, size, spec)
        files[kind] = f"out/cover-{kind}.jpg"
    return {"files": files, "moment": m["id"], "clip": m["clip"], "t": round(t, 2), "title": title, "kicker": kicker, "meta": meta,
            "frame": m["frame"], "reason": m.get("reason", ""), "auto": moment_id is None,
            "choices": [x["id"] for x in ranked(moments)[:8]]}
