"""F9: kitul de postare. Texte pentru TikTok, Instagram Reels și YouTube Shorts + calendarul pe 7 zile.

Ca la editor: structura o decide codul (ce se postează în ce zi, unde, la ce oră, ce imagine), Gemini scrie doar
textele (prompts/captions.md). Codul verifică limitele rețelelor, scoate clișeele și pune link-ul de bilete.
Fără Gemini: texte simple din datele evenimentului, fără nimic inventat.
"""

import re
import unicodedata
from datetime import date, datetime, timedelta

from pydantic import BaseModel

import editor
import vision
from recap import LANGUAGE, TAG_WORDS, THEMES, fill

LIMITS = {"tiktok": 2200, "reels": 2200, "shorts": 5000, "shorts_title": 100, "day": 300}
TONES = {
    "energic": {"ro": "energic, direct", "en": "energetic, direct"},
    "elegant": {"ro": "elegant, sobru", "en": "elegant, understated"},
    "amuzant": {"ro": "amuzant, autoironic", "en": "funny, self-aware"},
}
WEEKDAYS = {"ro": ["Lun", "Mar", "Mie", "Joi", "Vin", "Sâm", "Dum"], "en": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]}
MONTHS_RO = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"]

# ce se postează în fiecare zi (rețeta: video-urile întâi, apoi momente, comunitate, la final biletele)
PLAN = [
    {"asset": "reel", "where": "TikTok", "time": "19:00", "what": "hype reel-ul (fără voce)"},
    {"asset": "recap", "where": "Instagram Reels", "time": "18:30", "what": "recap-ul cu voce și subtitrări"},
    {"asset": "peak", "where": "YouTube Shorts", "time": "20:00", "what": "cel mai puternic moment, singur"},
    {"asset": "carousel", "where": "Instagram", "time": "12:00", "what": "carusel cu cele mai bune 5 cadre"},
    {"asset": "crowd", "where": "TikTok", "time": "19:30", "what": "un moment cu publicul"},
    {"asset": "story", "where": "Instagram Stories", "time": "21:00", "what": "o întrebare pentru cei care au fost (sticker de răspuns)"},
    {"asset": "tickets", "where": "Instagram", "time": "18:00", "what": "anunțul pentru ediția următoare (bilete / înscrieri / urmărește pagina, după eveniment)"},
]


class Post(BaseModel):
    title: str = ""
    text: str
    hashtags: list[str] = []


class DayText(BaseModel):
    title: str
    text: str


class KitText(BaseModel):
    tiktok: Post
    reels: Post
    shorts: Post
    days: list[DayText]


def parse_date(value: str) -> date | None:
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(value.strip()[:10], fmt).date()
        except ValueError:
            continue
    return None


def clean(text: str, limit: int) -> str:
    """Emoji permise (1–2 în caption), dar fără clișeele interzise și fără „!!!”."""
    t = re.sub(r"!{2,}", "!", " ".join((text or "").split())).strip()
    low = t.lower()
    if any(b in low for b in editor.BANNED):
        return ""
    if len(t) > limit:
        t = t[: limit - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return t


def tags_of(raw: list[str], fallback: list[str], n: int = 5) -> list[str]:
    out = []
    for x in [*raw, *fallback]:
        x = unicodedata.normalize("NFKD", x).encode("ascii", "ignore").decode()  # #bucuresti, nu #bucurești
        x = re.sub(r"[^\w]", "", x.lstrip("#").lower())
        if x and x not in out and len(x) <= 30:
            out.append(x)
    return out[:n]


def slug(name: str) -> str:
    return name.lower().replace(" ", "")[:24]


def schedule(project: dict, lang: str, moments: list[dict], has_recap: bool) -> list[dict]:
    """Zilele, imaginile și ce se postează: doar din cod, deterministe."""
    start = (parse_date(project.get("date") or "") or date.today()) + timedelta(days=1)
    ranked = sorted(moments, key=lambda m: -m["hype"])
    good = [m for m in ranked if not m.get("bad")] or ranked
    peak = next((m for m in good if m.get("drop")), good[0] if good else None)
    crowd = next((m for m in good if {"crowd", "hands_up", "people"} & set(m["tags"]) and m is not peak), None)
    crowd = crowd or next((m for m in good if m is not peak), peak)
    story = next((m for m in good if m is not peak and m is not crowd), crowd)
    last = next((m for m in good if m not in (peak, crowd, story)), peak)  # ziua 7: alt cadru decât restul săptămânii
    carousel = []
    for m in good:  # cele mai bune 5, din clipuri diferite cât se poate
        if all(c["clip"] != m["clip"] for c in carousel):
            carousel.append(m)
    carousel = (carousel + [m for m in good if m not in carousel])[:5]
    days = []
    for i, p in enumerate(PLAN):
        d = start + timedelta(days=i)
        asset = p["asset"]
        if asset == "recap" and not has_recap:
            asset = "reel"
        m = {"peak": peak, "crowd": crowd, "story": story, "tickets": last}.get(asset)
        tickets = asset == "tickets" and bool(project.get("tickets"))
        days.append({
            "date": d.isoformat(), "day": WEEKDAYS[lang][d.weekday()], "n": d.day,
            "asset": asset if asset != "tickets" or tickets else "thanks",
            "where": p["where"], "time": p["time"], "what": p["what"] if tickets or asset != "tickets" else "mulțumirea pentru cei care au fost",
            "moment": m["id"] if m else None,
            "image": m["frame"] if m else f"out/{asset}.jpg" if asset in ("reel", "recap") else carousel[0]["frame"] if carousel else None,
            "images": [c["frame"] for c in carousel] if asset == "carousel" else [],
            "tickets": tickets,
        })
    return days


def shot_words(moments: list[dict]) -> str:
    tags: list[str] = []
    for m in sorted(moments, key=lambda m: -m["hype"])[:6]:
        tags += [t for t in m["tags"] if t not in tags]
    return ", ".join(TAG_WORDS.get(t, t) for t in tags[:4]) or "scenă, lumini, public"


def fallback(project: dict, lang: str, days: list[dict]) -> KitText:
    name, city = project["name"], project.get("city") or ""
    where = f", {city}" if city else ""
    if lang == "en":
        reel = Post(text=f"This was {name}{where}. Who was there?", hashtags=[])
        recap = Post(text=f"{name}, in under a minute. Tag who you went with.", hashtags=[])
        shorts = Post(title=f"{name}: the moment everyone sang", text=f"{name}{where}.", hashtags=["shorts"])
        texts = {
            "reel": ("Hype reel", "The best seconds of the night."), "recap": ("Recap", "The night, told in under a minute."),
            "peak": ("The drop", "The moment the whole crowd jumped."), "carousel": ("Top 5 shots", "Swipe: which one is yours?"),
            "crowd": ("The crowd", "You made this night."), "story": ("Were you there?", "Send us your best video from the night."),
            "tickets": ("Next edition", ((project.get("context") or {}).get("cta") or "Details: link in bio") + "."), "thanks": ("Thank you", f"Thank you for {name}. See you next time."),
        }
    else:
        reel = Post(text=f"Asta a fost {name}{where}. Cine a fost acolo?", hashtags=[])
        recap = Post(text=f"{name}, în mai puțin de un minut. Dă-i tag celui cu care ai fost.", hashtags=[])
        shorts = Post(title=f"{name}: momentul în care a cântat toată lumea", text=f"{name}{where}.", hashtags=["shorts"])
        texts = {
            "reel": ("Hype reel", "Cele mai bune secunde din seară."), "recap": ("Recap", "Seara, povestită în mai puțin de un minut."),
            "peak": ("Drop-ul", "Momentul în care a sărit toată lumea."), "carousel": ("Top 5 cadre", "Dă swipe: care e al tău?"),
            "crowd": ("Publicul", "Voi ați făcut seara asta."), "story": ("Ai fost acolo?", "Trimite-ne cel mai bun video al tău din seara asta."),
            "tickets": ("Ediția următoare", ((project.get("context") or {}).get("cta") or "Detalii: link în bio") + "."), "thanks": ("Mulțumim", f"Mulțumim pentru {name}. Ne vedem data viitoare."),
        }
    return KitText(tiktok=reel, reels=recap, shorts=shorts, days=[DayText(title=texts[d["asset"]][0], text=texts[d["asset"]][1]) for d in days])


def kind_tag(project: dict) -> str:
    """Hashtag-ul generic după tipul evenimentului (nu „concert” la un hackathon)."""
    kind = (project.get("context") or {}).get("kind") or "concert"
    return {"conferinta": "conference", "corporate": "event", "nunta": "wedding", "lansare": "launch", "altul": "event"}.get(kind, kind)


def write(project: dict, lang: str, moments: list[dict], has_recap: bool, tone: str | None = None) -> dict:
    tone = tone if tone in TONES else project.get("tone") if project.get("tone") in TONES else "energic"
    days = schedule(project, lang, moments, has_recap)
    values = {
        "event": project["name"], "artist": project.get("artist") or "-", "city": project.get("city") or "-",
        "date": project.get("date") or "-", "tickets": __import__("editor").link_line(project), "language": LANGUAGE[lang],
        "theme": THEMES.get(project.get("theme") or "atmosfera", THEMES["atmosfera"])[lang], "tone": TONES[tone][lang],
        "shots": shot_words(moments), "context": __import__("editor").context_block(project),
        "plan": "\n".join(f"{i + 1}. {d['day']} {d['time']}, {d['where']}: {d['what']}" for i, d in enumerate(days)),
    }
    city = (project.get("city") or "").split(",")[0].strip()  # „București, HALO Events” → #bucuresti
    base = [slug(project["name"])] + ([slug(city)] if city else [])
    source, error = "local", ""
    text = fallback(project, lang, days)
    if vision.has_key():
        try:
            g = vision.generate_json([fill((vision.PROMPTS / "captions.md").read_text(), values)], KitText, temperature=0.8)
            source = "gemini"
            fb = text
            text = KitText(
                tiktok=g.tiktok if clean(g.tiktok.text, LIMITS["tiktok"]) else fb.tiktok,
                reels=g.reels if clean(g.reels.text, LIMITS["reels"]) else fb.reels,
                shorts=g.shorts if clean(g.shorts.text, LIMITS["shorts"]) and clean(g.shorts.title, LIMITS["shorts_title"]) else fb.shorts,
                days=[g.days[i] if i < len(g.days) and clean(g.days[i].text, LIMITS["day"]) else fb.days[i] for i in range(len(days))],
            )
        except vision.VisionError as e:
            error = str(e)
    else:
        error = "fără cheie Gemini"

    tickets = project.get("tickets") or ""
    cta = ((project.get("context") or {}).get("link_label") or {"ro": "Link", "en": "Link"}[lang]).capitalize()

    def post(p: Post, key: str, extra_tags: list[str]) -> dict:
        body = clean(p.text, LIMITS[key])
        if key == "shorts" and tickets and tickets not in body:  # pe Shorts link-ul merge în descriere
            body = f"{body}\n{cta}: {tickets}"
        out = {"text": body, "hashtags": tags_of(p.hashtags, base + extra_tags)}
        if key == "shorts":
            out["title"] = clean(p.title, LIMITS["shorts_title"]) or project["name"][:LIMITS["shorts_title"]]
        return out

    posts = {
        "tiktok": {**post(text.tiktok, "tiktok", ["fyp", kind_tag(project)]), "video": "reel", "limit": LIMITS["tiktok"]},
        "reels": {**post(text.reels, "reels", ["recap", kind_tag(project)]), "video": "recap" if has_recap else "reel", "limit": LIMITS["reels"]},
        "shorts": {**post(text.shorts, "shorts", ["shorts"]), "video": "reel", "limit": LIMITS["shorts_title"]},
    }
    for d, t in zip(days, text.days):
        d["title"] = clean(t.title, 60) or "—"
        d["text"] = clean(t.text, LIMITS["day"])
        if d["tickets"] and tickets not in d["text"]:
            d["link"] = tickets
    return {"source": source, "error": error, "tone": tone, "language": lang, "posts": posts, "calendar": days, "prompt": values}
