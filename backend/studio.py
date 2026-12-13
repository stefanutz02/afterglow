"""Studio: editorul de după randare. Organizatorul (sau AI-ul, din chat) schimbă cadrele, granițele tăieturilor (tot pe beat),
textele și poziția lor, muzica și subtitrările; vede o previzualizare de câteva secunde, apoi randează din nou.

Planul are același format ca la editor.build. Clientul trimite planul modificat, iar `sanitize` păstrează doar ce se
poate schimba și recalculează restul (duratele, clipurile momentelor), ca un plan stricat să nu ajungă la FFmpeg.
"""

import copy
from pathlib import Path

from pydantic import BaseModel, Field

import editor
import music
import reel
import vision

PROMPT = Path(__file__).parent / "prompts" / "studio.md"
SPEEDS = (0.5, 0.75, 1.0, 1.25, 1.5)
MOTIONS = ("static", "push_in", "slow_push", "punch_in", "pull_out")
TRANSITIONS = ("cut", "whip", "flash", "strobe", "zoom_punch")
FX = ("rgb_split", "shake", "glitch", "freeze")
POSITIONS = ("top", "center", "lower", "lower_left")
SIZES = ("s", "m", "l", "xl")
ANIMATIONS = ("fade", "cut", "slide_up", "typewriter", "word_by_word", "pop")
GRADES = tuple(editor.GRADES)
FONTS = tuple(editor.FONTS)
SUBTITLES = ("pop", "bold", "minimal", "karaoke")
MIN_CUT = 0.4  # secunde: o bucată mai scurtă nu se mai vede
MAX_TEXTS = 6
PREVIEW_SECONDS = 5.0


class StudioError(Exception):
    """Mesaj prietenos (în română) pentru UI."""


def _num(x, lo: float, hi: float, default: float) -> float:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v)) if v == v else default


def video_end(p: dict) -> float:
    return p["card"]["at"] if p.get("card") else p["duration"]


def anchor_beats(p: dict, audio: dict) -> list[float]:
    """Beat-urile muzicii din fereastra montajului (relativ la începutul video-ului)."""
    m = p.get("music") or {}
    if m.get("track"):
        t = music.find(m["track"])
        beats = music.analysis(t)["beats"] if t else []
    else:
        beats = audio["clips"][p["anchor"]]["beats"]
    s = p["audio_start"]
    return [round(b - s, 3) for b in beats if s - 0.01 <= b < s + p["duration"]]


def music_limit(p: dict, audio: dict, prepared: dict) -> float:
    """Cât de târziu poate porni muzica (piesa sau clipul ancoră trebuie să țină tot montajul)."""
    m = p.get("music") or {}
    if m.get("track"):
        t = music.find(m["track"])
        total = music.analysis(t)["duration"] if t else 0
    else:
        total = prepared[p["anchor"]]["duration"]
    return max(0.0, total - p["duration"] - 0.05)


def best_start(p: dict, audio: dict, prepared: dict) -> float:
    m = p.get("music") or {}
    if m.get("track") and music.find(m["track"]):
        a = music.analysis(music.find(m["track"]))
        total = a["duration"]
    else:
        a = audio["clips"][p["anchor"]]
        total = prepared[p["anchor"]]["duration"]
    start, _ = reel.audio_window(a["energy"], a["beats"], total, [d["t"] for d in a["drops"]], target=p["duration"])
    return start


def sanitize(draft: dict, base: dict, moments: list[dict], prepared: dict, audio: dict) -> dict:
    """Planul trimis de client (sau rezultat din chat), refăcut pe structura planului de bază.
    Se pot schimba: ordinea / conținutul cadrelor, granițele (se lipesc de beat), viteza, mișcarea, tranziția, efectele,
    sursa din clip; textele (conținut, timp, poziție liberă, mărime, animație); look-ul, fontul; startul muzicii și piesa;
    subtitrările (stil, poziție). Durata totală și finalul rămân."""
    p = copy.deepcopy(base)
    by_id = {m["id"]: m for m in moments}

    # muzica: piesa din bibliotecă (sau ancora) și startul ei; beat-urile se recalculează
    m_in = draft.get("music") or {}
    track = m_in.get("track") or ""
    if track and not music.find(track):
        track = ""
    old_track = (base.get("music") or {}).get("track") or ""
    p["music"] = {"track": track} if track else {}
    start = draft.get("audio_start", p["audio_start"])
    if start is None or (track != old_track and draft.get("audio_start") == base["audio_start"]):
        start = best_start(p, audio, prepared)  # piesă nouă: partea ei cea mai bună (energie + drop), pe beat
    p["audio_start"] = round(_num(start, 0.0, music_limit(p, audio, prepared), p["audio_start"]), 3)
    moved = track != old_track or abs(p["audio_start"] - base["audio_start"]) > 0.01
    beats = anchor_beats(p, audio)
    if len(beats) < 4:  # fără beat clar: grilă regulată pe tempo
        period = 60 / p["tempo"] if 60 <= p.get("tempo", 0) <= 200 else 0.5
        beats = [round(i * period, 3) for i in range(int(p["duration"] / period) + 1)]
    p["beats"] = beats
    end = video_end(p)

    # cadrele: granițele pe beat (sau pe cadru, dacă organizatorul a mutat-o între beat-uri), fără bucăți prea scurte
    cuts_in = [c for c in draft.get("cuts") or [] if isinstance(c, dict)]
    if not cuts_in:
        cuts_in = p["cuts"]
    cuts_in = sorted(cuts_in, key=lambda c: _num(c.get("at"), 0, 1e6, 0))
    snapped: list[dict] = []
    tolerance = 0.6 if moved else 0.12  # muzica s-a mutat: toate tăieturile se relipesc de beat-urile noi
    for c in cuts_in:
        at = _num(c.get("at"), 0.0, end, 0.0)
        near = min(beats, key=lambda b: abs(b - at)) if beats else at
        at = near if abs(near - at) <= tolerance else at
        at = round(round(at * reel.FPS) / reel.FPS, 3)
        if snapped and at - snapped[-1]["at"] < MIN_CUT:
            continue
        if not snapped:
            at = 0.0
        if end - at < MIN_CUT and snapped:
            continue
        snapped.append({**c, "at": at})
    if not snapped:
        raise StudioError("Montajul trebuie să aibă cel puțin un cadru.")

    cuts = []
    for i, c in enumerate(snapped):
        nxt = snapped[i + 1]["at"] if i + 1 < len(snapped) else end
        dur = round(nxt - c["at"], 3)
        if c.get("kind") == "plate":
            cuts.append({**{k: v for k, v in c.items() if k in ("kind", "name", "moment", "clip", "src", "tags", "hype", "role", "beat")},
                         "kind": "plate", "at": c["at"], "duration": dur, "transition": "cut", "motion": "static", "fx": [], "speed": 1.0,
                         "flash": False, "drop": False, "gain": 0.0, "clip": "", "moment": "", "src": 0.0})
            continue
        m = by_id.get(c.get("moment") or "")
        clip_id = m["clip"] if m else c.get("clip")
        if clip_id not in prepared:
            raise StudioError("Un cadru folosește un clip care nu mai există.")
        speed = min(SPEEDS, key=lambda s: abs(s - _num(c.get("speed"), 0.25, 2, 1.0)))
        clip_len = prepared[clip_id]["duration"]
        src = c.get("src") if c.get("src") is not None else (m["start"] if m else 0.0)
        src = round(_num(src, 0.0, max(0.0, clip_len - 0.2), 0.0), 3)
        fx = [x for x in (c.get("fx") or []) if x in FX][:2]
        transition = c.get("transition") if c.get("transition") in TRANSITIONS else "cut"
        cuts.append({
            "kind": "shot", "at": c["at"], "duration": dur, "moment": m["id"] if m else c.get("moment", ""), "clip": clip_id,
            "name": m["name"] if m else prepared[clip_id].get("name", ""), "src": src, "hype": m["hype"] if m else c.get("hype", 0),
            "tags": m["tags"] if m else c.get("tags", []), "transition": "none" if i == 0 else transition,
            "motion": c.get("motion") if c.get("motion") in MOTIONS else "static", "fx": fx, "speed": speed,
            "flash": transition == "flash", "role": c.get("role", "shot"), "drop": bool(c.get("drop")), "peak": bool(c.get("peak")),
            "gain": round(_num(c.get("gain"), -0.1, 0.1, 0.0), 3), "beat": c.get("beat", 0),
        })
    p["cuts"] = cuts

    # textele: conținut curățat, timp în video, poziție liberă (y 0–1)
    texts = []
    for t in (draft.get("texts") if draft.get("texts") is not None else p["texts"])[:MAX_TEXTS]:
        if not isinstance(t, dict):
            continue
        text = editor.clean_text(str(t.get("text") or ""), 80)
        if not text:
            continue
        start = round(_num(t.get("start"), 0, end - 0.3, 0), 3)
        stop = round(_num(t.get("end"), start + 0.3, end, min(end, start + 2)), 3)
        texts.append({
            "text": text, "start": start, "end": stop,
            "position": t.get("position") if t.get("position") in POSITIONS else "top",
            "y": round(_num(t["y"], 0.06, 0.94, 0.23), 3) if t.get("y") is not None else None,
            "size": t.get("size") if t.get("size") in SIZES else "l",
            "animation": t.get("animation") if t.get("animation") in ANIMATIONS else "fade",
            "accent": "", "uppercase": bool(t.get("uppercase", False)),
            "mode": t.get("mode") if t.get("mode") in ("title", "stamp", "pov", "words", "plates", "caption") else "title",
        })
    p["texts"] = texts

    if draft.get("grade") in GRADES:
        p["grade"] = draft["grade"]
    if draft.get("font") in FONTS:
        p["font"] = draft["font"]
    style = dict(p.get("style") or {})
    if draft.get("subtitles") in SUBTITLES:
        style["subtitles"] = draft["subtitles"]
    elif (draft.get("style") or {}).get("subtitles") in SUBTITLES:
        style["subtitles"] = draft["style"]["subtitles"]
    if "ai_label" in (draft.get("style") or {}):
        style["ai_label"] = draft["style"]["ai_label"] is not False
    p["style"] = style
    sub_y = draft.get("sub_y", p.get("sub_y"))
    p["sub_y"] = round(_num(sub_y, 0.1, 0.92, 0.7), 3) if sub_y is not None else None
    if p.get("card") and isinstance(draft.get("card"), dict):
        p["card"]["line"] = editor.clean_text(str(draft["card"].get("line") or ""), 60) or p["card"].get("line", "")
    p["manual"] = True
    return p


def window(p: dict, start: float, seconds: float = PREVIEW_SECONDS) -> dict:
    """O bucată de `seconds` din plan, începând la `start` (previzualizarea unei modificări)."""
    total = p["duration"]
    start = max(0.0, min(start, total - min(seconds, total)))
    stop = min(total, start + seconds)
    q = {**p, "duration": round(stop - start, 3), "audio_start": round(p["audio_start"] + start, 3), "card": None, "intro": "none" if start > 0 else p.get("intro")}
    cuts = []
    for c in p["cuts"]:
        c_end = c["at"] + c["duration"]
        if c_end <= start + 0.01 or c["at"] >= stop - 0.01:
            continue
        cut_from = max(c["at"], start)
        offset = cut_from - c["at"]
        cuts.append({**c, "at": round(cut_from - start, 3), "duration": round(min(c_end, stop) - cut_from, 3),
                     "src": round(c.get("src", 0) + offset * c.get("speed", 1.0), 3), "transition": c["transition"] if offset == 0 else "none"})
    card = p.get("card")
    if card and stop > card["at"]:  # finalul intră în fereastră: un cadru blurat în locul lui (fără text de final)
        last = cuts[-1] if cuts else None
        cut_from = max(card["at"], start)
        cuts.append({**(last or {}), "kind": "shot", "clip": card["clip"], "src": card["src"], "at": round(cut_from - start, 3),
                     "duration": round(stop - cut_from, 3), "transition": "cut", "motion": "static", "fx": [], "speed": 1.0, "gain": 0.0})
    q["cuts"] = cuts
    q["texts"] = [{**t, "start": round(max(0, t["start"] - start), 3), "end": round(t["end"] - start, 3)} for t in p["texts"] if t["end"] > start and t["start"] < stop]
    q["beats"] = [round(b - start, 3) for b in p["beats"] if start <= b < stop]
    return q


# ---------- chatul cu AI ----------


class Op(BaseModel):
    op: str = Field(description="replace | swap | move_cut | remove_cut | split_cut | speed | motion | transition | fx | "
                                "text | add_text | remove_text | move_text | grade | font | music_start | music_track | subtitles | subtitles_y")
    cut: int = Field(-1, description="indexul cadrului (de la 0)")
    other: int = Field(-1, description="al doilea cadru (swap) sau indexul textului")
    moment: str = Field("", description="id-ul momentului (replace)")
    value: str = Field("", description="valoarea: text nou, preset de culoare, font, mișcare, tranziție, efect, stil de subtitrare, id-ul piesei")
    number: float = Field(0, description="număr: viteză, secunde, poziție verticală 0–1 (0 = sus, 1 = jos)")


class ChatOut(BaseModel):
    reply: str = Field(description="răspunsul pentru organizator, 1–3 propoziții, în limba lui: ce ai schimbat sau de ce nu se poate")
    ops: list[Op] = Field(default=[], description="modificările, în ordine; listă goală dacă doar răspunzi la o întrebare")
    focus: float = Field(0, description="secunda din video unde se vede cel mai bine schimbarea (pentru previzualizare)")


def describe(p: dict, moments: list[dict], tracks: list[dict], lang: str) -> str:
    used = {c.get("moment") for c in p["cuts"]}
    lines = [f"Limba organizatorului: {'engleză' if lang == 'en' else 'română'}.",
             f"Durata: {p['duration']} s, finalul (cardul) de la {video_end(p)} s. Tempo {round(p.get('tempo', 0))} BPM.",
             f"Look: {p.get('grade')}, font: {p.get('font')}, subtitrări: {(p.get('style') or {}).get('subtitles', 'pop')} la y={p.get('sub_y') or 0.7}.",
             f"Muzica: {'piesa ' + p['music']['track'] if (p.get('music') or {}).get('track') else 'sunetul clipului ancoră'}, pornește la {p['audio_start']} s.",
             "", "CADRELE (index · start–sfârșit · moment · ce se vede):"]
    for i, c in enumerate(p["cuts"]):
        if c["kind"] == "plate":
            lines.append(f"{i} · {c['at']:.2f}–{c['at'] + c['duration']:.2f} s · carton negru")
            continue
        lines.append(f"{i} · {c['at']:.2f}–{c['at'] + c['duration']:.2f} s · {c['moment']} · {', '.join(c['tags']) or '-'}"
                     f" · viteză {c['speed']} · mișcare {c['motion']} · tranziție {c['transition']} · efecte {','.join(c['fx']) or '-'}")
    lines += ["", "TEXTELE (index · timp · y · text):"]
    for i, t in enumerate(p["texts"]):
        lines.append(f"{i} · {t['start']}–{t['end']} s · y={t.get('y') or t.get('position')} · «{t['text']}»")
    lines += ["", "MOMENTELE DISPONIBILE (id · ce se vede · hype · folosit):"]
    for m in moments:
        lines.append(f"{m['id']} · {', '.join(m['tags']) or '-'} · {m.get('reason', '')[:80]} · hype {m['hype']} · {'da' if m['id'] in used else 'nu'}")
    lines += ["", f"Culori: {', '.join(GRADES)}. Fonturi: {', '.join(FONTS)}. Mișcări: {', '.join(MOTIONS)}. Tranziții: {', '.join(TRANSITIONS)}. "
              f"Efecte: {', '.join(FX)}. Viteze: {', '.join(map(str, SPEEDS))}. Subtitrări: {', '.join(SUBTITLES)}."]
    lines.append("Piese (id · titlu · stil · BPM): " + "; ".join(f"{t['id']} · {t['title']} · {t['vibe']} · {round(t['bpm'])}" for t in tracks[:40]))
    return "\n".join(lines)


def ask(message: str, history: list[dict], p: dict, moments: list[dict], lang: str, ctx: dict | None = None) -> ChatOut:
    if not vision.has_key():
        raise StudioError("AI-ul nu e disponibil acum (lipsește cheia Gemini). Folosește editorul manual.")
    tracks = music.library()
    talk = "\n".join(f"{'Organizator' if h.get('role') == 'user' else 'Tu'}: {str(h.get('text', ''))[:400]}" for h in history[-8:])
    import context

    about = f"\n\nEVENIMENTUL (căutat pe web; textele noi trebuie să i se potrivească):\n{context.block(ctx)}" if ctx else ""
    prompt = (PROMPT.read_text() + about + "\n\n" + describe(p, moments, tracks, lang) + "\n\nCONVERSAȚIA DE PÂNĂ ACUM:\n" + (talk or "-")
              + f"\n\nCEREREA NOUĂ: {message.strip()[:600]}")
    try:
        return vision.generate_json([prompt], ChatOut, temperature=0.3)
    except vision.VisionError as e:
        print(f"studio chat: {e}", flush=True)
        raise StudioError("AI-ul nu a răspuns. Încearcă din nou sau folosește editorul manual.") from e


def apply(ops: list[Op], p: dict, moments: list[dict]) -> tuple[dict, list[str]]:
    """Aplică modificările AI-ului pe o copie a planului (validarea finală o face `sanitize`). Întoarce și ce s-a schimbat."""
    q = copy.deepcopy(p)
    cuts, texts = q["cuts"], q["texts"]
    by_id = {m["id"]: m for m in moments}
    done: list[str] = []
    ok = lambda i: 0 <= i < len(cuts)  # noqa: E731
    for o in ops:
        k = o.op
        if k == "replace" and ok(o.cut) and o.moment in by_id:
            m = by_id[o.moment]
            cuts[o.cut].update(moment=m["id"], clip=m["clip"], src=m["start"], kind="shot", tags=m["tags"])
            done.append(f"cadrul {o.cut + 1} → momentul {m['id']}")
        elif k == "swap" and ok(o.cut) and ok(o.other):
            a, b = cuts[o.cut], cuts[o.other]
            keys = ("moment", "clip", "src", "tags", "name", "kind", "speed", "motion", "fx")
            va, vb = {x: a.get(x) for x in keys}, {x: b.get(x) for x in keys}
            a.update(vb)
            b.update(va)
            done.append(f"cadrele {o.cut + 1} ↔ {o.other + 1}")
        elif k == "move_cut" and ok(o.cut) and o.cut > 0:
            cuts[o.cut]["at"] = o.number
            done.append(f"tăietura {o.cut + 1} la {o.number:.1f} s")
        elif k == "remove_cut" and ok(o.cut) and len(cuts) > 1:
            cuts.pop(o.cut)
            if o.cut == 0:
                cuts[0]["at"] = 0
            done.append(f"cadrul {o.cut + 1} scos")
        elif k == "split_cut" and ok(o.cut):
            c = cuts[o.cut]
            at = o.number if c["at"] < o.number < c["at"] + c["duration"] else c["at"] + c["duration"] / 2
            new = {**copy.deepcopy(c), "at": at, "transition": "cut", "src": c.get("src", 0) + (at - c["at"]) * c.get("speed", 1)}
            if o.moment in by_id:
                m = by_id[o.moment]
                new.update(moment=m["id"], clip=m["clip"], src=m["start"], tags=m["tags"])
            cuts.insert(o.cut + 1, new)
            done.append(f"cadrul {o.cut + 1} împărțit")
        elif k == "speed" and ok(o.cut):
            cuts[o.cut]["speed"] = o.number or 1.0
            done.append(f"viteză {o.number}× pe cadrul {o.cut + 1}")
        elif k == "motion" and ok(o.cut) and o.value in MOTIONS:
            cuts[o.cut]["motion"] = o.value
            done.append(f"mișcare {o.value} pe cadrul {o.cut + 1}")
        elif k == "transition" and ok(o.cut) and o.value in TRANSITIONS:
            cuts[o.cut]["transition"] = o.value
            done.append(f"tranziție {o.value} la cadrul {o.cut + 1}")
        elif k == "fx" and ok(o.cut):
            cuts[o.cut]["fx"] = [o.value] if o.value in FX else []
            done.append(f"efecte pe cadrul {o.cut + 1}: {o.value or 'niciunul'}")
        elif k == "text" and 0 <= o.other < len(texts) and o.value:
            texts[o.other]["text"] = o.value
            done.append(f"textul {o.other + 1}: «{o.value}»")
        elif k == "add_text" and o.value:
            start = max(0.0, o.number)
            texts.append({"text": o.value, "start": start, "end": start + 2.2, "position": "center", "y": 0.46, "size": "l",
                          "animation": "fade", "uppercase": False, "mode": "title"})
            done.append(f"text nou: «{o.value}»")
        elif k == "remove_text" and 0 <= o.other < len(texts):
            texts.pop(o.other)
            done.append(f"textul {o.other + 1} scos")
        elif k == "move_text" and 0 <= o.other < len(texts):
            texts[o.other]["y"] = o.number
            done.append(f"textul {o.other + 1} mutat")
        elif k == "grade" and o.value in GRADES:
            q["grade"] = o.value
            done.append(f"culori {o.value}")
        elif k == "font" and o.value in FONTS:
            q["font"] = o.value
            done.append(f"font {o.value}")
        elif k == "music_start":
            q["audio_start"] = max(0.0, (q["audio_start"] or 0.0) + o.number if o.value == "shift" else o.number)
            done.append(f"muzica pornește la {q['audio_start']:.1f} s")
        elif k == "music_track":
            if o.value in ("", "original"):
                q["music"] = {}
                q["audio_start"] = None
                done.append("muzica: sunetul filmat")
            elif music.find(o.value):
                q["music"] = {"track": o.value}
                q["audio_start"] = None
                done.append(f"muzica: {music.find(o.value)['title']}")
        elif k == "subtitles" and o.value in SUBTITLES:
            q.setdefault("style", {})["subtitles"] = o.value
            done.append(f"subtitrări {o.value}")
        elif k == "subtitles_y":
            q["sub_y"] = o.number
            done.append("subtitrările mutate")
    return q, done

