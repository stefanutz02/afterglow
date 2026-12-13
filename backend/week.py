"""F21: planul de postare real pe 7 zile. Organizatorul alege platformele, ziua de start, tonul și (opțional) designul,
iar Afterglow face tot ce se postează în fiecare zi: video-uri diferite (hype reel, recap cu voce, variante cu alte
momente, alte piese și alt stil, reel-uri cu motion graphics), caruseluri, story-uri și textele pentru fiecare platformă.

Ca la editor și la F9: structura o decide codul (ce, unde, la ce oră, ce momente), Gemini doar textele
(prompts/week.md). Momentele deja folosite sunt penalizate la fiecare video nou, ca săptămâna să nu se repete.
"""

import random
import re
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path

from pydantic import BaseModel

import cover
import editor
import kit
import media
import moments as moments_mod
import motion
import music
import reel
import vision
from recap import LANGUAGE, TAG_WORDS, fill

PLATFORMS = {"tiktok": "TikTok", "instagram": "Instagram", "youtube": "YouTube Shorts", "facebook": "Facebook"}
VIDEO_NAMES = {"tiktok": "TikTok", "instagram": "Instagram Reels", "youtube": "YouTube Shorts", "facebook": "Facebook Reels"}
# orele cu cel mai mult public pentru conținut de evenimente (ora locală); weekend-ul mai devreme
TIMES = {
    "tiktok": ("19:00", "12:00"), "instagram": ("18:30", "11:00"), "youtube": ("20:00", "15:00"), "facebook": ("13:00", "12:00"),
    "carousel": ("12:30", "11:30"), "story": ("21:00", "20:00"),
}
HASHTAGS = {"tiktok": (3, 5), "instagram": (5, 8), "youtube": (2, 3), "facebook": (1, 3)}
LIMITS = {"tiktok": 2200, "instagram": 2200, "youtube": 5000, "facebook": 2000, "title": 100}
SPECTACLE = {"fireworks", "confetti", "lights"}
CROWD = {"crowd", "hands_up", "people"}

# săptămâna: o temă și un video diferit pe zi, caruselele în zilele 2 și 6, un story în fiecare zi
DAYS = [
    {"theme": "launch", "video": "reel", "carousel": None, "story": "clip"},
    {"theme": "moments", "video": "crowd", "carousel": "top", "story": "new_post"},
    {"theme": "story", "video": "recap", "carousel": None, "story": "poll"},
    {"theme": "numbers", "video": "stats", "carousel": None, "story": "tag"},
    {"theme": "drop", "video": "peak", "carousel": None, "story": "slider"},
    {"theme": "people", "video": "mood", "carousel": "crowd", "story": "repost"},
    {"theme": "next", "video": "next", "carousel": None, "story": "link"},
]
VIDEO_WHAT = {
    "reel": "hype reel-ul principal, pe beat, fără voce",
    "crowd": "reel nou doar cu publicul (mulțimea, mâini sus, oameni care cântă), altă piesă",
    "recap": "recap-ul cu voce și subtitrări",
    "stats": "motion graphics „seara în cifre” (cifre reale din analiză, curba de energie)",
    "peak": "reel nou rapid construit pe drop-uri și lumini / artificii, altă piesă",
    "mood": "reel nou lent, cinematic, cu atmosfera serii, piesă chill",
    "next": "motion graphics de final: anunțul (ce urmează: bilete, înscrieri, ediția următoare sau mulțumire, după tipul evenimentului)",
}
VARIANTS = {  # presetul preferat, stilul piesei și etichetele favorizate
    "crowd": (["pov", "velocity", "mainstage"], None, CROWD),
    "peak": (["velocity", "mainstage", "warehouse"], "techno", SPECTACLE | {"artist"}),
    "mood": (["cinematic", "sunset"], "chill", {"wide", "lights"}),
}
STORY_WHAT = {
    "clip": "story video de 7 s cu cel mai bun moment + întrebare",
    "new_post": "story care anunță caruselul nou din feed",
    "poll": "story cu sondaj (sticker de sondaj de pus în aplicație)",
    "tag": "story „găsește-te în mulțime” (cerere de tag)",
    "slider": "story cu sticker slider / emoji (cât de tare a fost)",
    "repost": "story care cere video-urile publicului pentru repost",
    "link": "story cu link sticker spre linkul organizatorului (sau mulțumire, fără link)",
}
STICKER = {
    "ro": {"poll": "Adaugă sticker-ul „Sondaj” în zona liberă de jos.", "slider": "Adaugă sticker-ul „Slider” cu 🔥 în zona liberă.",
           "tag": "Adaugă sticker-ul „Mențiune” sau cere tag în text.", "link": "Adaugă sticker-ul „Link” cu linkul evenimentului.",
           "repost": "Adaugă sticker-ul „Întrebare” ca oamenii să trimită clipuri.", "new_post": "Adaugă postarea din feed peste story (săgeata de share).",
           "clip": ""},
    "en": {"poll": "Add the “Poll” sticker in the empty space at the bottom.", "slider": "Add the “Slider” sticker with 🔥 in the empty space.",
           "tag": "Add a “Mention” sticker or ask for tags.", "link": "Add the “Link” sticker with the event link.",
           "repost": "Add the “Questions” sticker so people send their clips.", "new_post": "Share the feed post into your story (share arrow).",
           "clip": ""},
}
WEEKDAYS = kit.WEEKDAYS


# ---------- textele (Gemini) ----------


class Post(BaseModel):
    key: str
    caption: str
    hashtags: list[str] = []
    title: str = ""
    alt: str = ""


class Slide(BaseModel):
    title: str
    sub: str = ""


class Story(BaseModel):
    key: str
    text: str


class WeekText(BaseModel):
    posts: list[Post]
    stories: list[Story]
    hooks: list[Story]
    top_slides: list[Slide]
    crowd_slides: list[Slide]
    stats_title: str
    next_lines: list[str]
    cta_head: str


def tag_words(m: dict, lang: str) -> str:
    words = [TAG_WORDS.get(t, t) for t in m.get("tags", []) if t in TAG_WORDS][:2]
    if lang == "en":
        words = [t.replace("_", " ") for t in m.get("tags", [])][:2]
    return ", ".join(words) or ("mulțimea" if lang == "ro" else "the crowd")


NEUTRAL = {"ro": ["Din mulțime", "De aproape", "Toată lumea", "Aici erai?", "Seara asta", "Încă unul", "Până la final", "Noi, acolo"],
           "en": ["From the crowd", "Up close", "Everyone", "Were you here?", "This night", "One more", "Till the end", "Us, there"]}


def slide_title(m: dict, i: int, lang: str) -> str:
    """Fără Gemini: ce se vede (etichetele), altfel un titlu neutru, diferit pe fiecare cadru."""
    if m.get("tags") and lang == "ro":
        return tag_words(m, lang).split(",")[0].capitalize()
    return NEUTRAL[lang][i % len(NEUTRAL[lang])]


def norm_tag(x: str) -> str:
    x = editor.clean_text(x, 40)
    import unicodedata

    x = unicodedata.normalize("NFKD", x).encode("ascii", "ignore").decode()
    return re.sub(r"[^\w]", "", x.lstrip("#").lower())


def first_words(text: str, n: int = 4) -> str:
    return " ".join(re.sub(r"[^\w\s]", "", text.lower()).split()[:n])


def fallback(project: dict, lang: str, slots: list[dict], top: list[dict], crowd: list[dict]) -> WeekText:
    """Fără Gemini: texte simple, diferite în fiecare zi, doar din datele evenimentului."""
    name, city, tickets = project["name"], project.get("city") or "", project.get("tickets") or ""
    where = f" ({city.split(',')[0]})" if city else ""
    ro = lang != "en"
    by_theme = {
        "launch": ("A fost {name}{where}. Tu unde erai în momentul ăsta?", "Cele mai bune secunde din {name}"),
        "moments": ("Voi ați făcut seara asta. Dă-i tag cuiva care a fost în mulțime.", "Publicul de la {name}"),
        "story": ("{name}, povestit în mai puțin de un minut. Salvează-l pentru când îți e dor.", "{name} în mai puțin de un minut"),
        "numbers": ("Seara în cifre. Care număr te surprinde?", "{name} în cifre"),
        "drop": ("Secunda în care a sărit toată lumea. Dă volumul mai tare.", "Drop-ul de la {name}"),
        "people": ("Atmosfera de la {name}, fără grabă. Trimite-l cuiva cu care ai fost.", "Atmosfera de la {name}"),
        "next": ("Ne vedem la următoarea ediție. {cta}", "{name}: ne vedem data viitoare"),
    } if ro else {
        "launch": ("This was {name}{where}. Where were you at this moment?", "The best seconds of {name}"),
        "moments": ("You made this night. Tag someone who was in the crowd.", "The crowd at {name}"),
        "story": ("{name}, told in under a minute. Save it for when you miss it.", "{name} in under a minute"),
        "numbers": ("The night in numbers. Which one surprises you?", "{name} in numbers"),
        "drop": ("The second everyone jumped. Turn it up.", "The drop at {name}"),
        "people": ("The vibe at {name}, slowed down. Send it to who you went with.", "The vibe at {name}"),
        "next": ("See you at the next edition. {cta}", "{name}: see you next time"),
    }
    ctx = project.get("context") or {}
    cta = (ctx.get("cta") or (("Detalii: link în bio" if ro else "Details: link in bio") if tickets else ("Mulțumim că ați fost" if ro else "Thank you for coming"))).rstrip(".") + "."
    head = ctx.get("cta") or (("Mulțumim" if ro else "Thank you") if not tickets else ("Detalii în bio" if ro else "Details in bio"))
    tag = kit.kind_tag(project)
    posts = []
    for s in slots:
        if s["kind"] == "story":
            continue
        cap, title = by_theme[s["theme"]]
        cap = cap.format(name=name, where=where, cta=cta)
        if s["kind"] == "carousel":
            cap = ("Dă swipe: care cadru e al tău? " if ro else "Swipe: which shot is yours? ") + cap.split(". ", 1)[-1]
        for p in s["platforms"]:
            posts.append(Post(key=f"{s['key']}-{p}", caption=cap, hashtags=[tag], title=title.format(name=name)[:90],
                              alt=(f"Cadre de la {name}" if ro else f"Shots from {name}")))
    stories = {
        "clip": "Tu unde erai aici?" if ro else "Where were you here?", "new_post": "Postare nouă: top cadre" if ro else "New post: top shots",
        "poll": "Mai vii la anul?" if ro else "Coming next year?", "tag": "Găsește-te în mulțime" if ro else "Find yourself in the crowd",
        "slider": "Cât de tare a fost?" if ro else "How good was it?", "repost": "Trimite-ne clipul tău" if ro else "Send us your clip",
        "link": head,
    }
    hooks = {"crowd": "Voi ați făcut seara" if ro else "You made the night", "peak": "Secunda asta" if ro else "This second",
             "mood": "Atmosfera, fără grabă" if ro else "The vibe, slowed down", "reel": name}
    return WeekText(
        posts=posts,
        stories=[Story(key=s["key"], text=stories[s["asset"]]) for s in slots if s["kind"] == "story"],
        hooks=[Story(key=k, text=v) for k, v in hooks.items()],
        top_slides=[Slide(title=slide_title(m, i, lang)) for i, m in enumerate(top[1:])],
        crowd_slides=[Slide(title=slide_title(m, i + 3, lang)) for i, m in enumerate(crowd[1:])],
        stats_title="Seara în cifre" if ro else "The night in numbers",
        next_lines=(["Ne vedem", "la anul"] if ro else ["See you", "next year"]),
        cta_head=head,
    )


def write_texts(project: dict, lang: str, tone: str, slots: list[dict], top: list[dict], crowd: list[dict], facts: dict) -> tuple[WeekText, str, str]:
    fb = fallback(project, lang, slots, top, crowd)
    if not vision.has_key():
        return fb, "local", "fără cheie Gemini"
    city = (project.get("city") or "").split(",")[0].strip()
    plan_lines = []
    for s in slots:
        if s["kind"] == "story":
            plan_lines.append(f"- {s['key']} · ziua {s['day']} · story ({', '.join(PLATFORMS[p] for p in s['platforms'])}): {STORY_WHAT[s['asset']]}")
        else:
            for p in s["platforms"]:
                what = VIDEO_WHAT[s["asset"]] if s["kind"] == "video" else f"carusel de {len(top if s['asset'] == 'top' else crowd)} cadre ({'cele mai bune momente' if s['asset'] == 'top' else 'doar publicul'})"
                plan_lines.append(f"- {s['key']}-{p} · ziua {s['day']} ({s['weekday']}) {s['time'][p]} · {VIDEO_NAMES[p] if s['kind'] == 'video' else PLATFORMS[p]} · tema {s['theme']}: {what}")
    values = {
        "event": project["name"], "artist": project.get("artist") or "-", "city": project.get("city") or "-", "date": project.get("date") or "-",
        "tickets": editor.link_line(project), "context": editor.context_block(project),
        "language": LANGUAGE[lang], "tone": kit.TONES[tone][lang],
        "keywords": ", ".join(x for x in [project["name"], project.get("artist"), city and f"{(project.get('context') or {}).get('kind_name') or 'eveniment'} {city}", "aftermovie"] if x),
        "facts": "; ".join(f"{v} {k}" for v, k in facts["numbers"]),
        "plan": "\n".join(plan_lines),
        "top": "; ".join(f"{i + 1}. {tag_words(m, lang)}" for i, m in enumerate(top[1:])),
        "crowd": "; ".join(f"{i + 1}. {tag_words(m, lang)}" for i, m in enumerate(crowd[1:])),
        "n_top": str(max(0, len(top) - 1)), "n_crowd": str(max(0, len(crowd) - 1)),
    }
    try:
        g = vision.generate_json([fill((vision.PROMPTS / "week.md").read_text(), values)], WeekText, temperature=0.85)
    except vision.VisionError as e:
        return fb, "local", str(e)

    # ce lipsește sau încalcă regulile se ia din rezervă; hook-urile (primele cuvinte) nu se repetă în săptămână
    by_key = {p.key: p for p in g.posts}
    seen: dict[str, str] = {}  # primele cuvinte → slotul (ziua) care le-a folosit
    posts = []
    for p in fb.posts:
        slot = p.key.rsplit("-", 1)[0]
        cand = by_key.get(p.key)
        start = first_words(cand.caption) if cand else ""
        if cand and kit.clean(cand.caption, 2000) and seen.get(start, slot) == slot:
            posts.append(cand)
        else:
            posts.append(p)
        seen.setdefault(first_words(posts[-1].caption), slot)
    st = {s.key: s for s in g.stories}
    hooks = {s.key: s for s in g.hooks}
    out = WeekText(
        posts=posts,
        stories=[st[s.key] if s.key in st and editor.clean_text(st[s.key].text, 60) else s for s in fb.stories],
        hooks=[hooks[h.key] if h.key in hooks and editor.clean_text(hooks[h.key].text, 40) else h for h in fb.hooks],
        top_slides=[g.top_slides[i] if i < len(g.top_slides) and editor.clean_text(g.top_slides[i].title, 40) else s for i, s in enumerate(fb.top_slides)],
        crowd_slides=[g.crowd_slides[i] if i < len(g.crowd_slides) and editor.clean_text(g.crowd_slides[i].title, 40) else s for i, s in enumerate(fb.crowd_slides)],
        stats_title=editor.clean_text(g.stats_title, 30) or fb.stats_title,
        next_lines=[x for x in (editor.clean_text(x, 18) for x in g.next_lines) if x][:4] or fb.next_lines,
        cta_head=editor.clean_text(g.cta_head, 30) or fb.cta_head,
    )
    return out, "gemini", ""


def finish_post(p: Post, platform: str, project: dict, lang: str, base_tags: list[str], link_day: bool) -> dict:
    """Limitele platformei, hashtag-urile dozate pe rețea (ale evenimentului întâi), linkul unde funcționează."""
    lo, hi = HASHTAGS[platform]
    tags = []
    for x in [*base_tags[:2], *p.hashtags, *base_tags[2:], kit.kind_tag(project), "live"]:
        x = norm_tag(x)
        if x and x not in tags and len(x) <= 30:
            tags.append(x)
    tags = tags[:hi]
    if platform == "youtube" and "shorts" not in tags:
        tags = [*tags[: hi - 1], "shorts"]
    caption = kit.clean(p.caption, LIMITS[platform]) or kit.clean(p.caption.replace("!", "."), LIMITS[platform])
    tickets = project.get("tickets") or ""
    link = ""
    if tickets and link_day:
        # textul îl decide AI-ul (după tipul evenimentului); codul pune doar linkul, unde e clicabil
        if platform in ("youtube", "facebook"):
            if tickets not in caption:
                label = ((project.get("context") or {}).get("link_label") or "link").capitalize()
                caption = f"{caption}\n{label}: {tickets}"
        else:
            link = tickets  # TikTok / Instagram: de pus în bio (îl arătăm lângă postare)
    out = {"platform": platform, "caption": caption, "hashtags": tags, "alt": editor.clean_text(p.alt, 120)}
    if platform == "youtube":
        out["title"] = kit.clean(p.title, LIMITS["title"]) or project["name"][: LIMITS["title"]]
    if link:
        out["link"] = link
    return out


# ---------- momentele: fiecare video nou cu momente încă nefolosite ----------


class Pool:
    """Ce s-a folosit deja în săptămână (clip, interval): cadrele din zona lor primesc un scor mai mic."""

    def __init__(self):
        self.used: list[tuple[str, float, float]] = []

    def add(self, clip: str, a: float, b: float) -> None:
        self.used.append((clip, a - 1.0, b + 1.0))

    def add_plan(self, plan: dict) -> None:
        for c in plan.get("cuts", []):
            if c.get("clip") and c.get("kind") != "plate":
                self.add(c["clip"], c.get("src", 0), c.get("src", 0) + c["duration"] * c.get("speed", 1))

    def seen(self, clip: str, t: float) -> int:
        """De câte ori a fost folosită deja zona asta (0 = niciodată)."""
        return sum(1 for c, a, b in self.used if c == clip and a <= t <= b)

    def frames(self, frames: list[dict], want: set[str], seed: int) -> list[dict]:
        rng = random.Random(seed)
        out = []
        for f in frames:
            s = f["score"] + (2.0 if want & set(f.get("tags", [])) else 0) + rng.uniform(-0.8, 0.8)
            s *= 0.25 ** min(2, self.seen(f["clip"], f["t"]))
            out.append({**f, "score": max(0.0, min(10.0, s))})
        return out

    def fresh(self, moments: list[dict], n: int, want: set[str] | None = None) -> list[dict]:
        """`n` momente pentru o imagine statică: întâi cele folosite cel mai rar, cu etichetele dorite, din clipuri diferite."""
        def key(m):
            mid = (m["start"] + m["end"]) / 2
            return (self.seen(m["clip"], mid), not (want and want & set(m["tags"])), m.get("bad", False), -m["visual"] - 0.05 * m["hype"])
        ranked = sorted(moments, key=key)
        out: list[dict] = []
        for m in ranked:
            if all(o["clip"] != m["clip"] or abs(o["start"] - m["start"]) > 4 for o in out):
                out.append(m)
            if len(out) == n:
                break
        for m in out:
            self.add(m["clip"], m["start"] + 1.0, m["end"] - 1.0)
        return out


# ---------- imaginile: carusel 4:5 și story-uri 9:16 ----------


def _ass(size: tuple[int, int], styles: list[str], events: list[str]) -> str:
    W, H = size
    return "\n".join([
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 2", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        *styles, "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", *events,
    ]) + "\n"


def _st(name: str, family: str, size: int, colour: str, bold: int = 1, spacing: float = 0, align: int = 1, shadow: int = 2) -> str:
    return f"Style: {name},{family},{size},{colour},&H00FFFFFF,&H00000000,&H80000000,{bold},0,0,0,100,100,{spacing},0,1,0,{shadow},{align},0,0,0,1"


def _ev(text: str, style: str, layer: int = 1) -> str:
    return f"Dialogue: {layer},0:00:00.00,0:00:05.00,{style},,0,0,0,,{text}"


def slide_ass(path: Path, size: tuple[int, int], design: dict, n: int, total: int, title: str, sub: str, label: str) -> None:
    """Un cadru din carusel: numărul sus (02 / 07), titlul mare jos cu o linie de accent deasupra, rândul mic dedesubt."""
    W, H = size
    k = W / 1080
    font_key = design.get("font") or "bricolage"
    accent = editor.accent_of({"accent": design.get("accent", ""), "grade": design.get("grade") or "natural"})
    body = editor.font_style("inter")
    lines = reel._two_lines(reel._clean(title.upper()), 12)
    _, cap, desc, widths = cover.measure(font_key, lines)
    tsize = round(min(100 * (W - 2 * 80 * k) / max(widths), 100 * 120 * k / cap))
    lead = round(cap * tsize / 100 * 1.3)
    sub_y = round(H - 90 * k)
    bottom = sub_y - round((64 if sub else 0) * k)
    styles = [_st("T", editor.font_style(font_key), tsize, "&H00FFFFFF", 0), _st("N", body, round(34 * k), "&H00FFFFFF", 1, 3, 7),
              _st("S", body, round(34 * k), "&H26FFFFFF", 1, 1), _st("AI", body, round(24 * k), "&H33FFFFFF", 1, 0, 9)]
    events = [_ev(f"{{\\an7\\pos({round(80 * k)},{round(80 * k)})}}{n:02d} {{\\c{accent}}}/ {total:02d}", "N")]
    for i, line in enumerate(lines):
        events.append(_ev(f"{{\\an1\\pos({round(80 * k)},{bottom - (len(lines) - 1 - i) * lead})}}{line}", "T"))
    top = bottom - (len(lines) - 1) * lead - round((cap + desc) * tsize / 100)
    events.append(_ev(f"{{\\an7\\pos({round(80 * k)},{top - round(36 * k)})\\c{accent}\\p1}}m 0 0 l {round(120 * k)} 0 l {round(120 * k)} {round(8 * k)} l 0 {round(8 * k)}{{\\p0}}", "S"))
    if sub:
        events.append(_ev(f"{{\\an1\\pos({round(80 * k)},{sub_y})}}{reel._clean(sub)}", "S"))
    if label:
        events.append(_ev(f"{{\\an9\\pos({W - round(60 * k)},{round(80 * k)})}}{label}", "AI"))
    path.write_text(_ass(size, styles, events), encoding="utf-8")


def end_ass(path: Path, size: tuple[int, int], design: dict, head: str, sub: str, energy: list[float], label: str) -> None:
    """Ultimul cadru din carusel: cererea mare, curba de energie jos (semnătura Afterglow)."""
    W, H = size
    k = W / 1080
    font_key = design.get("font") or "bricolage"
    accent = editor.accent_of({"accent": design.get("accent", ""), "grade": design.get("grade") or "natural"})
    lines = reel._two_lines(reel._clean(head.upper()), 11)
    _, cap, _, widths = cover.measure(font_key, lines)
    tsize = round(min(100 * (W - 2 * 90 * k) / max(widths), 100 * 130 * k / cap))
    body = editor.font_style("inter")
    styles = [_st("T", editor.font_style(font_key), tsize, "&H00FFFFFF", 0, 0, 5), _st("S", body, round(36 * k), accent, 1, 2, 5),
              _st("AI", body, round(24 * k), "&H33FFFFFF", 1, 0, 9)]
    events = []
    for i, line in enumerate(lines):
        events.append(_ev(f"{{\\an5\\pos({W // 2},{round(H * 0.4 + (i - (len(lines) - 1) / 2) * cap * tsize / 100 * 1.35)})}}{line}", "T"))
    events.append(_ev(f"{{\\an5\\pos({W // 2},{round(H * 0.4 + len(lines) * cap * tsize / 100 * 0.9 + 50 * k)})}}{reel._clean(sub.upper())}", "S"))
    cw, ch = W - round(160 * k), round(150 * k)
    events.append(_ev(f"{{\\an7\\pos(0,0)\\c{accent}\\1a&H78&\\p1}}{motion._curve(energy, round(80 * k), round(H * 0.74), cw, ch)}{{\\p0}}", "S", 0))
    if label:
        events.append(_ev(f"{{\\an9\\pos({W - round(60 * k)},{round(80 * k)})}}{label}", "AI"))
    path.write_text(_ass(size, styles, events), encoding="utf-8")


def story_ass(path: Path, design: dict, event: str, text: str, label: str, room: bool) -> None:
    """Story 9:16: numele evenimentului mic, textul mare sus, jos loc liber pentru sticker (sondaj, link, slider)."""
    W, H = 720, 1280
    font_key = design.get("font") or "bricolage"
    accent = editor.accent_of({"accent": design.get("accent", ""), "grade": design.get("grade") or "natural"})
    lines = reel._two_lines(reel._clean(text.upper()), 11)
    _, cap, _, widths = cover.measure(font_key, lines)
    tsize = round(min(100 * (W - 120) / max(widths), 100 * 92 / cap))
    body = editor.font_style("inter")
    y0 = round(H * (0.27 if room else 0.42))
    styles = [_st("T", editor.font_style(font_key), tsize, "&H00FFFFFF", 0, 0, 5, 3), _st("K", body, 26, accent, 1, 6, 5),
              _st("AI", body, 18, "&H33FFFFFF", 1, 0, 9)]
    events = [_ev(f"{{\\an5\\pos({W // 2},{y0 - round(cap * tsize / 100 * (len(lines) * 0.7)) - 40})}}{reel._clean(event.upper())}", "K")]
    for i, line in enumerate(lines):
        events.append(_ev(f"{{\\an5\\pos({W // 2},{round(y0 + (i - (len(lines) - 1) / 2) * cap * tsize / 100 * 1.4)})}}{line}", "T"))
    if label:
        events.append(_ev(f"{{\\an9\\pos({W - 36},{40})}}{label}", "AI"))
    path.write_text(_ass((W, H), styles, events), encoding="utf-8")


def still(video: Path, t: float, out: Path, ass: Path, size: tuple[int, int], design: dict, dark: bool = False) -> None:
    """Un cadru (crop, look-ul ales, umbră jos pentru text) + textul ASS. `dark`: fundal pentru text mare (story, ultimul cadru)."""
    W, H = size
    grade = editor.grade_chain({"grade": design.get("grade") or "natural", "grain": 0})
    if dark:
        shade = f"color=c=black:s={W}x{H},format=rgba,geq=r=0:g=0:b=0:a='255*(0.45+0.3*pow(abs(Y/H-0.45)*2,1.5))'[shade]"
    else:
        shade = (f"color=c=black:s={W}x{H},format=rgba,"
                 f"geq=r=0:g=0:b=0:a='255*(0.88*pow(clip((Y-H*0.45)/(H*0.55),0,1),1.3)+0.45*pow(clip(1-Y/(H*0.14),0,1),2))'[shade]")
    blur = ",gblur=sigma=3" if dark else ""
    graph = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,{grade}{blur}[img];{shade};"
             f"[img][shade]overlay=format=auto,ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}'[v]")
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0.0, t):.3f}", "-i", str(video), "-filter_complex", graph,
                    "-map", "[v]", "-frames:v", "1", "-q:v", "2", str(out)], check=True, capture_output=True, timeout=60)


def story_clip(video: Path, clip: dict, start: float, out: Path, ass: Path, design: dict, seconds: float = 7.0) -> None:
    """Story video: cel mai bun moment, cu sunetul lui (dacă are), textul sus."""
    grade = editor.grade_chain({"grade": design.get("grade") or "natural", "grain": 0})
    graph = f"[0:v]fps=30,{reel._fill(clip)},setsar=1,{grade},ass=filename='{ass}':fontsdir='{editor.FONTS_DIR}',format=yuv420p[v]"
    sound = media.probe(video).get("has_audio")
    if sound:
        graph += f";[0:a]afade=t=in:d=0.2,afade=t=out:st={seconds - 0.6:.2f}:d=0.6,loudnorm=I=-14:TP=-1.5[a]"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{seconds:.2f}", "-i", str(video), "-filter_complex", graph,
                    "-map", "[v]", *(["-map", "[a]", "-c:a", "aac", "-b:a", "128k"] if sound else []),
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", str(out)],
                   check=True, capture_output=True, timeout=120)


# ---------- planul ----------


def schedule(start: date, platforms: list[str], has_recap: bool, lang: str) -> list[dict]:
    """Sloturile săptămânii: video (pe toate platformele video), carusel (Instagram / Facebook), story (Instagram / Facebook)."""
    feed = [p for p in platforms if p in ("instagram", "facebook")]
    slots = []
    for i, d in enumerate(DAYS):
        day = start + timedelta(days=i)
        weekend = day.weekday() >= 5
        video = d["video"] if d["video"] != "recap" or has_recap else "peak2"
        base = {"day": i + 1, "date": day.isoformat(), "weekday": WEEKDAYS[lang][day.weekday()], "theme": d["theme"]}
        slots.append({**base, "kind": "video", "asset": video if video != "peak2" else "peak", "key": f"d{i + 1}-video", "platforms": platforms,
                      "time": {p: TIMES[p][weekend] for p in platforms}})
        if d["carousel"] and feed:
            slots.append({**base, "kind": "carousel", "asset": d["carousel"], "key": f"d{i + 1}-carousel", "platforms": feed,
                          "time": {p: TIMES["carousel"][weekend] for p in feed}})
        if feed:
            slots.append({**base, "kind": "story", "asset": d["story"], "key": f"d{i + 1}-story", "platforms": feed,
                          "time": {p: TIMES["story"][weekend] for p in feed}})
    return slots


def make(project: dict, lang: str, results: dict, base: Path, params: dict, progress) -> dict:
    """Tot kitul: întâi textele (hook-urile intră în video-uri), apoi video-urile, caruselele și story-urile."""
    platforms = [p for p in params.get("platforms") or [] if p in PLATFORMS] or list(PLATFORMS)
    try:
        start = date.fromisoformat(params.get("start") or "")
    except ValueError:
        start = date.today() + timedelta(days=1)
    tone = params.get("tone") if params.get("tone") in kit.TONES else project.get("tone") if project.get("tone") in kit.TONES else "energic"
    edit = results.get("reel") or results["edit"]
    design = {
        "font": params.get("font") if params.get("font") in editor.FONTS else edit.get("font") or "bricolage",
        "grade": params.get("grade") if params.get("grade") in editor.GRADES else edit.get("grade") or "natural",
        "accent": params.get("accent") if re.fullmatch(r"#[0-9a-fA-F]{6}", params.get("accent") or "") else "",
    }
    prepared = results["preprocess"]["clips"]
    items = results["moments"]["items"]
    frames = results["vision"]["frames"]
    audio = results["audio"]
    label = reel.ai_label(edit.get("style"))
    seed = int(params.get("seed") or random.randint(1, 10_000))
    has_recap = bool(results.get("recap"))
    slots = schedule(start, platforms, has_recap, lang)
    version = (results.get("week") or {}).get("version", 0) + 1
    out_dir = base / "out" / "week"
    work = base / "work" / "week"
    shutil.rmtree(out_dir, ignore_errors=True)
    shutil.rmtree(work, ignore_errors=True)
    out_dir.mkdir(parents=True)
    work.mkdir(parents=True)
    rel = lambda p: str(p.relative_to(base))  # noqa: E731

    pool = Pool()
    pool.add_plan(edit)  # hype reel-ul (și recap-ul, același montaj) e deja „folosit”
    total = len(audio["timeline"]["energy"]) or 1
    top = pool.fresh(items, min(6, len(items)), SPECTACLE | {"artist"})
    crowd = pool.fresh(items, min(5, len(items)), CROWD)
    facts = {
        "event": project["name"], "meta": " · ".join(x for x in (project.get("city"), project.get("date")) if x),
        "numbers": [(len(items), "momente alese" if lang == "ro" else "moments picked"),
                    (len(prepared), "clipuri filmate" if lang == "ro" else "clips filmed"),
                    (round(audio.get("bpm") or 0), "BPM")],
        "url": project.get("tickets") or "",
    }
    if not facts["numbers"][2][0]:
        facts["numbers"][2] = (round(sum(c["duration"] for c in prepared.values()) / 60), "minute de material" if lang == "ro" else "minutes of footage")
    progress(0.04, "texte")
    text, source, error = write_texts(project, lang, tone, slots, top, crowd, facts)
    hooks = {h.key: h.text for h in text.hooks}
    progress(0.12, "video")

    # video-urile, câte unul pe zi
    videos: dict[str, dict] = {}
    used_presets = {(edit.get("spec") or {}).get("id") or edit.get("preset")}
    used_tracks: set[str] = {(edit.get("music") or {}).get("track") or ""}
    vibe = music.guess_vibe(list(audio["clips"].values()))
    video_slots = [s for s in slots if s["kind"] == "video"]
    for n, s in enumerate(video_slots):
        a = s["asset"]
        out = out_dir / f"d{s['day']}-{a}.mp4"
        try:
            if a in ("reel", "recap"):
                src = base / (results[a]["file"])
                shutil.copyfile(src, out)
                info = {"duration": round(results[a]["real_duration"], 1), "what": "hype reel" if a == "reel" else "recap"}
            elif a in ("stats", "next"):
                track = music.choose("house" if a == "stats" else vibe, 6, seed=seed + n, exclude=used_tracks)[0]
                used_tracks.add(track["id"])
                bg = pool.fresh(items, 3, SPECTACLE if a == "next" else CROWD)
                f = {**facts, "cta_head": text.cta_head}
                info = motion.render(a, out, work, base, prepared, bg, track, design, f,
                                     {"title": text.stats_title, "lines": text.next_lines}, audio["timeline"]["energy"],
                                     [m["t"] / total for m in items], label)
            else:
                prefs, want_vibe, want = VARIANTS[a]
                preset = next((p for p in prefs if p not in used_presets), prefs[0])
                used_presets.add(preset)
                picked = moments_mod.pick(pool.frames(frames, want, seed + n), audio, prepared)["items"]
                track = music.choose(want_vibe or vibe, 6, seed=seed + n, exclude=used_tracks)[0]
                used_tracks.add(track["id"])
                style = {"preset": preset, "length": 15, "ai_label": bool(label), "brief": VIDEO_WHAT[a],
                         "overrides": {"texts": [hooks.get(a) or project["name"]], "font": design["font"], "grade": design["grade"],
                                       **({"accent": design["accent"]} if design["accent"] else {})}}
                an = music.analysis(track)
                m_audio = {"anchor": "music", "clips": {"music": an}}
                m_prepared = {**prepared, "music": {"duration": an["duration"], "video": "", "name": track["title"], "width": 0, "height": 0}}
                plan = editor.make_edit(style, project, lang, picked, m_audio, m_prepared, base)
                pool.add_plan(plan)
                ass = work / f"{out.stem}.ass"
                reel.write_ass(ass, plan, kit_line(project, lang), project["name"], label=label)
                seg = work / f"{out.stem}.wav"
                music.segment(track, plan["audio_start"], plan["duration"], seg)
                subprocess.run(["ffmpeg", "-v", "error", *reel.ffmpeg_args(plan, m_prepared, base, ass, out, audio=seg)],
                               check=True, capture_output=True, timeout=600)
                info = {"duration": plan["duration"], "preset": preset, "track": {k: track.get(k, "") for k in ("id", "title", "artist", "license")}}
            poster = out.with_suffix(".jpg")
            media.thumbnail(out, poster, at=1.2)
            videos[s["key"]] = {"files": [rel(out)], "poster": rel(poster), **info}
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError, KeyError, media.InvalidVideo) as e:
            print(f"week {a}: {getattr(e, 'stderr', b'')[-500:] if hasattr(e, 'stderr') else e}", flush=True)
            videos[s["key"]] = {"files": [], "poster": "", "error": "Nu am putut randa video-ul acestei zile."}
        progress(0.12 + 0.68 * (n + 1) / len(video_slots), "video")

    # caruselele (4:5, 1080×1350)
    size = (1080, 1350)
    carousels: dict[str, dict] = {}
    for s in [s for s in slots if s["kind"] == "carousel"]:
        ms, slides = (top, text.top_slides) if s["asset"] == "top" else (crowd, text.crowd_slides)
        if len(ms) < 3:  # prea puțin material pentru un carusel
            continue
        files = []
        n_total = len(ms) + 1  # coperta (primul moment), câte un cadru pentru restul, ultimul cadru cu cererea
        first = ms[0]
        ass = work / f"{s['key']}-00.ass"
        head = "Top momente" if lang == "ro" else "Top moments"
        if s["asset"] == "crowd":
            head = "Publicul" if lang == "ro" else "The crowd"
        cover.write_ass(ass, size, project["name"], head, facts["meta"], {"grade": design["grade"], "accent": design["accent"], "uppercase": True}, design["font"], label)
        p = out_dir / f"{s['key']}-01.jpg"
        cover.render(base / prepared[first["clip"]]["video"], cover.frame_time(first), p, ass, size, {"grade": design["grade"]})
        files.append(rel(p))
        for i, (m, sl) in enumerate(zip(ms[1:], slides), 2):
            ass = work / f"{s['key']}-{i:02d}.ass"
            slide_ass(ass, size, design, i, n_total, sl.title, sl.sub, "")
            p = out_dir / f"{s['key']}-{i:02d}.jpg"
            still(base / prepared[m["clip"]]["video"], cover.frame_time(m), p, ass, size, design)
            files.append(rel(p))
        ass = work / f"{s['key']}-end.ass"
        cta = (("Salvează și trimite" if lang == "ro" else "Save and share") if s["asset"] == "top" else ("Te-ai găsit?" if lang == "ro" else "Found yourself?"))
        end_ass(ass, size, design, cta, project["name"], audio["timeline"]["energy"], label)
        p = out_dir / f"{s['key']}-{n_total:02d}.jpg"
        still(base / prepared[first["clip"]]["video"], cover.frame_time(first) + 1.0, p, ass, size, design, dark=True)
        files.append(rel(p))
        carousels[s["key"]] = {"files": files, "poster": files[0]}
    progress(0.88, "story")

    # story-urile (9:16)
    stories: dict[str, dict] = {}
    st_text = {x.key: x.text for x in text.stories}
    for s in [s for s in slots if s["kind"] == "story"]:
        m = pool.fresh(items, 1, SPECTACLE if s["asset"] in ("clip", "link") else CROWD)[0] if items else None
        if m is None:
            continue
        ass = work / f"{s['key']}.ass"
        room = s["asset"] in ("poll", "slider", "link", "repost", "tag")
        story_ass(ass, design, project["name"], st_text.get(s["key"], ""), label, room)
        clip = prepared[m["clip"]]
        try:
            if s["asset"] == "clip":
                p = out_dir / f"{s['key']}.mp4"
                story_clip(base / clip["video"], clip, max(0.0, m["start"] - 1.0), p, ass, design)
                poster = p.with_suffix(".jpg")
                media.thumbnail(p, poster, at=1.0)
                stories[s["key"]] = {"files": [rel(p)], "poster": rel(poster)}
            else:
                p = out_dir / f"{s['key']}.jpg"
                still(base / clip["video"], cover.frame_time(m), p, ass, (720, 1280), design, dark=True)
                stories[s["key"]] = {"files": [rel(p)], "poster": rel(p)}
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
            print(f"week story {s['key']}: {e}", flush=True)
    progress(0.97, "plan")

    # planul final, pe zile
    base_tags = [kit.slug(project["name"])] + ([kit.slug((project.get("city") or "").split(",")[0])] if project.get("city") else [])
    if project.get("artist"):
        base_tags.append(kit.slug(project["artist"]))
    posts = {p.key: p for p in text.posts}
    days = []
    for i, d in enumerate(DAYS):
        day_slots = [s for s in slots if s["day"] == i + 1]
        entries = []
        for s in day_slots:
            media_ = (videos if s["kind"] == "video" else carousels if s["kind"] == "carousel" else stories).get(s["key"])
            if not media_ or not media_.get("files"):
                continue
            entry = {"key": s["key"], "kind": s["kind"], "asset": s["asset"], **media_, "posts": []}
            if s["kind"] == "story":
                entry["text"] = st_text.get(s["key"], "")
                entry["note"] = STICKER[lang].get(s["asset"], "")
                entry["posts"] = [{"platform": p, "time": s["time"][p]} for p in s["platforms"]]
                if s["asset"] == "link" and project.get("tickets"):
                    entry["link"] = project["tickets"]
            else:
                for p in s["platforms"]:
                    post = posts.get(f"{s['key']}-{p}")
                    if post:
                        entry["posts"].append({**finish_post(post, p, project, lang, base_tags, d["theme"] in ("next", "story") or s["kind"] == "carousel"),
                                               "time": s["time"][p]})
            entries.append(entry)
        day = start + timedelta(days=i)
        days.append({"n": i + 1, "date": day.isoformat(), "weekday": WEEKDAYS[lang][day.weekday()], "theme": d["theme"], "items": entries})
    return {"version": version, "start": start.isoformat(), "platforms": platforms, "tone": tone, "design": design, "language": lang,
            "source": source, "error": error, "seed": seed, "days": days}


def kit_line(project: dict, lang: str) -> str:
    if project.get("tickets"):
        return "Bilete: link în bio" if lang == "ro" else "Tickets: link in bio"
    return "Ne vedem data viitoare" if lang == "ro" else "See you next time"

