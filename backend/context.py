"""Ce fel de eveniment e: înainte de orice text, Afterglow caută evenimentul pe web (Gemini cu Google Search) și
își face un rezumat: tipul (hackathon, festival, conferință…), pentru cine e, cum se vorbește despre el, ce cuvinte să
evite și ce îndemn are sens la final (bilete, înscrieri, ediția următoare, urmărește pagina…).

Fără asta, AI-ul presupunea că orice e concert sau petrecere („bilete în bio” la un hackathon). Rezumatul intră în
toate prompturile (montaj, voce, texte, kitul pe 7 zile, Studio). Organizatorul îl poate corecta din ecranul de rezultat.
Două cereri: prima caută (text liber, cu sursele), a doua îl transformă în JSON validat. Fără Gemini: o ghicire după
nume și descriere, marcată ca atare.
"""

import os
import re

from pydantic import BaseModel

import vision
from recap import fill

KINDS = ["festival", "concert", "club", "hackathon", "conferinta", "sport", "corporate", "nunta", "lansare", "altul"]
KIND_NAMES = {
    "festival": ("festival de muzică", "music festival"), "concert": ("concert", "concert"), "club": ("petrecere / club", "party / club night"),
    "hackathon": ("hackathon", "hackathon"), "conferinta": ("conferință / summit", "conference / summit"), "sport": ("eveniment sportiv", "sports event"),
    "corporate": ("eveniment de companie", "corporate event"), "nunta": ("nuntă / eveniment privat", "wedding / private event"),
    "lansare": ("lansare de produs", "product launch"), "altul": ("eveniment", "event"),
}
GUESS = [  # (cuvinte din nume / descriere, tipul)
    (r"hack|hackathon|hackstage|codefest|jam\b", "hackathon"),
    (r"conf|summit|forum|congres|talks?\b|meetup|tedx", "conferinta"),
    (r"fest\b|festival|untold|neversea|electric castle|beach", "festival"),
    (r"concert|live\b|tour|turneu|recital", "concert"),
    (r"party|petrecere|club|rave|after", "club"),
    (r"maraton|marathon|cup|cupa|meci|match|run\b|race", "sport"),
    (r"nunt|wedding|botez", "nunta"),
    (r"launch|lansare", "lansare"),
]


class Context(BaseModel):
    kind: str
    summary: str
    audience: str
    vocabulary: list[str] = []
    avoid: list[str] = []
    cta: str
    link_label: str = ""


def guess(project: dict) -> str:
    text = f"{project.get('name', '')} {project.get('about', '')} {project.get('artist', '')}".lower()
    return next((k for pattern, k in GUESS if re.search(pattern, text)), "altul")


def local(project: dict, lang: str) -> dict:
    kind = guess(project)
    ro = lang != "en"
    name = KIND_NAMES[kind][0 if ro else 1]
    about = (project.get("about") or "").strip()
    link = project.get("tickets") or ""
    music_like = kind in ("festival", "concert", "club")
    cta = ("Bilete: link în bio" if ro else "Tickets: link in bio") if link and music_like else \
          ("Detalii: link în bio" if ro else "Details: link in bio") if link else ("Ne vedem data viitoare" if ro else "See you next time")
    return {
        "kind": kind, "kind_name": name,
        "summary": about or (f"{project['name']}: {name}." if ro else f"{project['name']}: {name}."),
        "audience": "", "vocabulary": [], "avoid": [] if music_like else (["petrecere", "festival", "DJ", "bilete"] if ro else ["party", "festival", "DJ", "tickets"]),
        "cta": cta, "link_label": ("bilete" if music_like else "detalii") if ro else ("tickets" if music_like else "details"),
        "sources": [], "source": "manual" if about else "local", "error": "",
    }


def _search(prompt: str) -> tuple[str, list[dict]]:
    """Prima cerere: Gemini cu Google Search. Întoarce textul și sursele (titlu + link)."""
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"], http_options=types.HttpOptions(timeout=vision.TIMEOUT_MS))
    config = types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())], temperature=0.2)
    response = client.models.generate_content(model=vision.model_name(), contents=[prompt], config=config)
    sources = []
    try:
        meta = response.candidates[0].grounding_metadata
        for ch in (meta.grounding_chunks or [])[:6] if meta else []:
            if ch.web and ch.web.uri:
                sources.append({"title": (ch.web.title or "")[:120], "url": ch.web.uri})
    except (AttributeError, IndexError, TypeError):
        pass
    return response.text or "", sources


def research(project: dict, lang: str) -> dict:
    """Rezumatul evenimentului. Nu oprește niciodată procesarea: la orice eroare rămâne ghicirea locală."""
    base = local(project, lang)
    if not vision.has_key():
        return {**base, "error": "fără cheie Gemini"}
    values = {
        "event": project["name"], "artist": project.get("artist") or "-", "city": project.get("city") or "-", "date": project.get("date") or "-",
        "link": project.get("tickets") or "-", "about": (project.get("about") or "").strip() or "-",
        "language": "engleză" if lang == "en" else "română", "kinds": ", ".join(KINDS),
    }
    template = (vision.PROMPTS / "context.md").read_text()
    search_part, _, shape_part = template.partition("<!-- JSON -->")
    found, sources, error = "", [], ""
    try:
        found, sources = _search(fill(search_part, values))
    except Exception as e:  # noqa: BLE001 — căutarea e un bonus: fără ea, Gemini lucrează doar cu ce a scris organizatorul
        error = f"căutarea pe web: {type(e).__name__}: {str(e)[:120]}"
        print(f"context: {error}", flush=True)
    try:
        c = vision.generate_json([fill(shape_part, {**values, "found": found.strip()[:4000] or "(nimic găsit pe web)"})], Context, temperature=0.2)
    except vision.VisionError as e:
        return {**base, "error": str(e)}
    kind = c.kind if c.kind in KINDS else base["kind"]
    return {
        "kind": kind, "kind_name": KIND_NAMES[kind][0 if lang != "en" else 1],
        "summary": c.summary.strip()[:600] or base["summary"], "audience": c.audience.strip()[:200],
        "vocabulary": [x.strip() for x in c.vocabulary if x.strip()][:8], "avoid": [x.strip() for x in c.avoid if x.strip()][:10],
        "cta": c.cta.strip()[:60] or base["cta"], "link_label": c.link_label.strip()[:30] or base["link_label"],
        "sources": sources, "source": "web" if found else "gemini", "error": error,
    }


def block(ctx: dict | None) -> str:
    """Rezumatul, ca bloc pentru prompturi."""
    if not ctx:
        return "-"
    lines = [f"Tipul evenimentului: {ctx.get('kind_name') or ctx.get('kind')}", f"Ce e: {ctx.get('summary', '')}"]
    if ctx.get("audience"):
        lines.append(f"Publicul: {ctx['audience']}")
    if ctx.get("vocabulary"):
        lines.append(f"Cuvinte potrivite: {', '.join(ctx['vocabulary'])}")
    if ctx.get("avoid"):
        lines.append(f"NU folosi (nu se potrivesc acestui eveniment): {', '.join(ctx['avoid'])}")
    lines.append(f"Îndemnul potrivit la final (adaptează-l, nu-l copia identic peste tot): {ctx.get('cta', '')}")
    if ctx.get("link_label"):
        lines.append(f"Linkul organizatorului duce la: {ctx['link_label']}")
    return "\n".join(f"- {x}" for x in lines)
