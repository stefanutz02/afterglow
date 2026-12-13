"""F8: recap = același montaj ca hype reel-ul + voice over, ca să se poată compara cu și fără voce (rețeta lui Riki).

Gemini scrie scriptul (prompts/voiceover.md) → TTS (edge-tts sau ElevenLabs) → muzica scade sub voce
→ faster-whisper dă timpii fiecărui cuvânt → subtitrări cuvânt cu cuvânt arse în video + „Made with Afterglow AI” (opțional).
"""

import asyncio
import hashlib
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

from pydantic import BaseModel, Field

import vision

def max_words(seconds: float) -> int:
    """~2 cuvinte pe secundă, cu pauze: 35 la 18 s, ~85 la 45 s. Lăsăm o mică toleranță peste ce cere promptul."""
    return max(35, round(seconds * 1.9))
GAP = 0.12  # pauza minimă între replici

THEMES = {
    "atmosfera": {"ro": "atmosferă", "en": "atmosphere"},
    "nostalgie": {"ro": "nostalgie", "en": "nostalgia"},
    "anunt": {"ro": "anunț artist", "en": "artist announcement"},
}
LANGUAGE = {"ro": "română", "en": "engleză"}
TAG_WORDS = {
    "fireworks": "artificii", "confetti": "confetti", "lights": "lumini de scenă", "crowd": "mulțimea",
    "hands_up": "mâini sus", "artist": "artistul pe scenă", "wide": "cadru larg cu scena", "people": "oameni care dansează și cântă",
}
EDGE_VOICES = {"ro": "ro-RO-EmilNeural", "en": "en-US-AndrewNeural"}


class Line(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str


class Variant(BaseModel):
    lines: list[Line]


class RecapError(Exception):
    pass


# ---------- 1. scriptul ----------


def shots(p: dict) -> str:
    """Cadrele reel-ului, în ordine, cu secunda la care apar (din etichetele Gemini)."""
    out = []
    for c in p["cuts"]:
        words = [TAG_WORDS[t] for t in c["tags"] if t in TAG_WORDS][:2] or ["mulțimea la concert"]
        out.append(f"{c['at']:.0f} s: {', '.join(words)}")
    if p.get("card"):
        out.append(f"{p['card']['at']:.0f} s: final cu numele evenimentului")
    return "; ".join(out)


def fill(template: str, values: dict) -> str:
    # doar câmpurile cunoscute: Riki poate folosi acolade în text fără să strice nimic
    for k, v in values.items():
        template = template.replace("{" + k + "}", str(v))
    return re.sub(r"<!--.*?-->", "", template, flags=re.S).strip()


def words_of(v: Variant) -> int:
    return sum(len(line.text.split()) for line in v.lines)


def fallback(project: dict, lang: str, duration: float, drop: float | None) -> Variant:
    """Fără Gemini: un script scurt, fără nimic inventat (doar numele evenimentului și cererea de final)."""
    name = project["name"]
    if lang == "en":
        texts = [f"This was {name}.", "Lights, the beat, and everyone who stayed till the end.", "Send this to who you're going with."]
    else:
        texts = [f"Asta a fost {name}.", "Lumini, beat și oameni care n-au plecat până la final.", "Trimite-i cuiva cu care mergi."]
    if duration < 10:
        texts = texts[:1] + texts[2:]
    starts = [0.3, (drop + 0.8) if drop and drop < duration - 6 else duration * 0.35, duration - 3.2][: len(texts)]
    if len(texts) == 2:
        starts = [0.3, max(2.5, duration - 2.6)]
    return Variant(lines=[Line(start=s, end=s + 2, text=t) for s, t in zip(starts, texts)])


def write_script(project: dict, lang: str, p: dict, drop: float | None) -> dict:
    import context  # aici, nu sus: context folosește `fill` de aici
    values = {
        "event": project["name"],
        "seconds": round(p["duration"]),
        "theme": THEMES.get(project.get("theme") or "atmosfera", THEMES["atmosfera"])[lang],
        "shots": shots(p),
        "drop": f"{drop:.0f}" if drop is not None else "fără drop clar",
        "language": LANGUAGE[lang],
        "words": max_words(p["duration"]),
        "context": context.block(project.get("context")),
    }
    limit = values["words"] + 5
    prompt = fill((vision.PROMPTS / "voiceover.md").read_text(), values)
    if vision.has_key():
        try:
            variants = vision.generate_json([prompt], list[Variant], temperature=0.8)
            for v in variants:  # pauza pentru drop vine uneori ca replică goală: e doar liniște
                v.lines = sorted((x for x in v.lines if re.search(r"\w", x.text)), key=lambda x: x.start)
            import editor  # anti-clișeu și în cod: o variantă cu expresii interzise nu se folosește

            usable = [v for v in variants if v.lines and words_of(v) <= limit
                      and all(editor.clean_text(x.text, 400) for x in v.lines)]
            if usable:
                return {"source": "gemini", "variants": [v.model_dump() for v in variants], "chosen": variants.index(usable[0]), "prompt": values}
            error = f"toate variantele au peste {limit} de cuvinte"
        except vision.VisionError as e:
            error = str(e)
    else:
        error = "fără cheie Gemini"
    v = fallback(project, lang, p["duration"], drop)
    return {"source": "local", "error": error, "variants": [v.model_dump()], "chosen": 0, "prompt": values}


# ---------- 2. vocea ----------


def tts_provider() -> str:
    if os.getenv("TTS_PROVIDER", "edge") == "elevenlabs" and os.getenv("ELEVENLABS_API_KEY"):
        return "elevenlabs"
    return "edge"


ELEVEN_API = "https://api.elevenlabs.io/v1"


def eleven_model() -> str:
    # multilingual_v2: cea mai bună voce în română (1 credit / caracter); flash_v2_5: jumătate de preț, mai plată
    return os.getenv("ELEVENLABS_MODEL") or "eleven_multilingual_v2"


def eleven_voice(lang: str) -> str:
    return os.getenv(f"ELEVENLABS_VOICE_ID_{lang.upper()}") or os.getenv("ELEVENLABS_VOICE_ID_RO", "")


def _eleven_call(path: str, body: dict | None = None, timeout: int = 60) -> bytes:
    req = urllib.request.Request(
        f"{ELEVEN_API}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        # mesajul ElevenLabs spune exact ce e greșit (cheie, voce, credite, permisiuni)
        detail = e.read()[:300].decode(errors="replace")
        try:
            d = json.loads(detail).get("detail")
            detail = d.get("message") or d.get("status") or detail if isinstance(d, dict) else str(d or detail)
        except (ValueError, AttributeError):
            pass
        raise RecapError(f"ElevenLabs {e.code}: {detail}") from e


def _elevenlabs(text: str, lang: str, out: Path) -> str:
    voice = eleven_voice(lang)
    if not voice:
        raise RecapError("lipsește ELEVENLABS_VOICE_ID_RO / _EN")
    model = eleven_model()
    body = {"text": text, "model_id": model}
    if "v2_5" in model:  # doar modelele v2.5 acceptă limba impusă; restul o deduc din text
        body["language_code"] = lang
    out.write_bytes(_eleven_call(f"/text-to-speech/{voice}?output_format=mp3_44100_128", body))
    return voice


_eleven_cache: dict = {"at": 0.0, "data": None}


def elevenlabs_status() -> dict:
    """Pentru /api/diagnostics: vocile există? câte credite au rămas? Nu consumă credite. Cache 2 min."""
    if not os.getenv("ELEVENLABS_API_KEY"):
        return {"ok": False, "error": "fără cheie"}
    if _eleven_cache["data"] and time.time() - _eleven_cache["at"] < 120:
        return _eleven_cache["data"]
    data: dict = {"model": eleven_model(), "voices": {}}
    try:
        sub = json.loads(_eleven_call("/user/subscription", timeout=10))
        data.update(tier=sub.get("tier"), used=sub.get("character_count"), limit=sub.get("character_limit"))
    except (RecapError, OSError, ValueError) as e:
        data["subscription_error"] = str(e)[:160]  # cheile cu permisiuni restrânse nu pot citi contul
    for lang in ("ro", "en"):
        vid = os.getenv(f"ELEVENLABS_VOICE_ID_{lang.upper()}", "")
        if not vid:
            data["voices"][lang] = {"ok": False, "error": "nesetat"}
            continue
        try:
            v = json.loads(_eleven_call(f"/voices/{vid}", timeout=10))
            data["voices"][lang] = {"ok": True, "name": v.get("name"), "category": v.get("category")}
        except (RecapError, OSError, ValueError) as e:
            data["voices"][lang] = {"ok": False, "error": str(e)[:160]}
    data["ok"] = data["voices"].get("ro", {}).get("ok", False)
    _eleven_cache.update(at=time.time(), data=data)
    return data


def _edge(text: str, lang: str, out: Path) -> str:
    import edge_tts

    voice = os.getenv(f"EDGE_VOICE_{lang.upper()}") or EDGE_VOICES[lang]
    for attempt in range(3):  # serviciul gratuit închide uneori conexiunea (limită de cereri): reîncercăm
        try:
            asyncio.run(edge_tts.Communicate(text, voice, rate="+6%").save(str(out)))
            if out.exists() and out.stat().st_size > 0:
                return voice
        except Exception:  # noqa: BLE001
            if attempt == 2:
                out.unlink(missing_ok=True)
                raise
        time.sleep(2 * (attempt + 1))
    out.unlink(missing_ok=True)
    raise RecapError("edge-tts a trimis un fișier gol")


def speak(text: str, lang: str, folder: Path) -> tuple[Path, str, str, str | None]:
    """O replică → mp3 + furnizorul real + vocea + motivul rezervei (dacă ElevenLabs a picat).
    Cache după furnizor, text și voce: o reîncercare nu mai consumă credite ElevenLabs."""
    provider = tts_provider()
    folder.mkdir(parents=True, exist_ok=True)

    def path(p: str) -> Path:
        return folder / (hashlib.sha1(f"{p}|{lang}|{text}".encode()).hexdigest()[:16] + ".mp3")

    out = path(provider)
    if out.exists() and out.stat().st_size > 0:
        return out, provider, "cache", None
    if provider == "elevenlabs":
        try:
            return out, provider, _elevenlabs(text, lang, out), None
        except Exception as e:  # noqa: BLE001 — plasă de siguranță: vocea gratuită, cu motivul păstrat
            out.unlink(missing_ok=True)
            reason = str(e)[:200] or type(e).__name__
            print(f"elevenlabs: {reason}", flush=True)
            out = path("edge")  # separat, ca vocea de rezervă să nu fie luată din cache drept ElevenLabs
            if out.exists() and out.stat().st_size > 0:
                return out, "edge", "cache", reason
            try:
                return out, "edge", _edge(text, lang, out), reason
            except Exception as e2:  # noqa: BLE001
                raise RecapError(f"Vocea nu a putut fi generată: {reason}; edge: {type(e2).__name__}") from e2
    try:
        return out, provider, _edge(text, lang, out), None
    except Exception as e:  # noqa: BLE001
        raise RecapError(f"Vocea nu a putut fi generată: {type(e).__name__}: {str(e)[:120]}") from e


def audio_len(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=30)
    return float(r.stdout.strip() or 0)


def place(lines: list[dict], lengths: list[float], total: float) -> tuple[list[float], float]:
    """Pornirea fiecărei replici: cât mai aproape de timpul cerut de Gemini, fără suprapuneri, totul înainte de final.
    Dacă vocea nu încape, o grăbim puțin (max. 1,25×)."""
    room = total - 0.5
    speed = max(1.0, min(1.25, (sum(lengths) + GAP * (len(lengths) - 1)) / max(room - 0.15, 1)))
    lens = [x / speed for x in lengths]
    starts: list[float] = []
    prev_end = 0.15
    for line, ln in zip(lines, lens):
        starts.append(max(min(line["start"], room - ln), prev_end))
        prev_end = starts[-1] + ln + GAP
    # dacă tot depășește, tragem replicile înapoi de la coadă
    overflow = starts[-1] + lens[-1] - room
    if overflow > 0:
        for i in range(len(starts) - 1, -1, -1):
            limit = (starts[i - 1] + lens[i - 1] + GAP) if i else 0.1
            move = min(overflow, starts[i] - limit)
            starts[i] -= max(move, 0)
            overflow = starts[-1] + lens[-1] - room
            if overflow <= 0:
                break
    return [round(s, 3) for s in starts], speed


def voice_track(files: list[Path], starts: list[float], speed: float, total: float, out: Path) -> None:
    args = ["ffmpeg", "-y", "-v", "error"]
    for f in files:
        args += ["-i", str(f)]
    parts = [f"[{i}:a]aresample=48000,aformat=channel_layouts=mono,atempo={speed:.3f},adelay={round(s * 1000)}:all=1[a{i}]" for i, s in enumerate(starts)]
    mix = "".join(f"[a{i}]" for i in range(len(files))) + f"amix=inputs={len(files)}:normalize=0,apad=whole_dur={total:.3f}[v]"
    subprocess.run(args + ["-filter_complex", ";".join(parts + [mix]), "-map", "[v]", "-t", f"{total:.3f}", "-ar", "48000", "-ac", "1", str(out)], check=True, capture_output=True, timeout=120)


def mix(music_src: Path, start: float, total: float, voice: Path, out: Path) -> None:
    """Muzica ancorei scade sub voce (sidechain) și revine în pauze; totul la -14 LUFS."""
    fade_out = max(0.0, total - 0.6)
    graph = (
        f"[0:a]atrim=duration={total:.3f},asetpts=PTS-STARTPTS,aresample=48000,afade=t=in:d=0.05,afade=t=out:st={fade_out:.3f}:d=0.6[m];"
        "[1:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[sc][vo];"
        "[m][sc]sidechaincompress=threshold=0.015:ratio=12:attack=15:release=350:makeup=1[duck];"
        "[vo]volume=1.9[vo2];[duck][vo2]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[out]"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-ss", f"{start:.3f}", "-t", f"{total:.3f}", "-i", str(music_src), "-i", str(voice),
         "-filter_complex", graph, "-map", "[out]", "-t", f"{total:.3f}", "-ac", "2", str(out)],
        check=True, capture_output=True, timeout=180,
    )


# ---------- 3. timpii cuvintelor ----------

_whisper = {}


def whisper_model_name() -> str:
    return os.getenv("WHISPER_MODEL") or ("small" if (os.cpu_count() or 1) >= 6 else "base")


def transcribe(voice: Path, lang: str) -> list[dict]:
    from faster_whisper import WhisperModel

    name = whisper_model_name()
    if name not in _whisper:
        _whisper[name] = WhisperModel(name, device="cpu", compute_type="int8")
    segments, _ = _whisper[name].transcribe(str(voice), language=lang, word_timestamps=True, vad_filter=False, beam_size=1)
    return [{"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for s in segments for w in (s.words or []) if w.word.strip()]


def align(lines: list[dict], starts: list[float], lengths: list[float], heard: list[dict]) -> tuple[list[dict], str]:
    """Textul exact din script, cu timpii auziți de whisper. Unde numărul de cuvinte nu se potrivește, împărțim replica
    proporțional cu lungimea cuvintelor (tot sincron, doar mai puțin precis)."""
    words, exact = [], 0
    for line, s, ln in zip(lines, starts, lengths):
        mine = line["text"].split()
        got = [w for w in heard if s - 0.25 <= w["start"] < s + ln + 0.25]
        if len(got) == len(mine):
            words += [{"text": m, "start": g["start"], "end": g["end"]} for m, g in zip(mine, got)]
            exact += 1
            continue
        weights = [len(m) + 2 for m in mine]
        t = s
        for m, wgt in zip(mine, weights):
            d = ln * wgt / sum(weights)
            words.append({"text": m, "start": round(t, 3), "end": round(t + d, 3)})
            t += d
    source = "whisper" if exact == len(lines) else "whisper parțial" if exact else "estimat"
    return words, source


# ---------- 4. subtitrările ----------


SUBTITLE_STYLES = ("pop", "bold", "minimal", "karaoke")  # F15; „pop” = stilul de până acum, implicit
YELLOW = "&H0000D7FF&"  # #FFD700 în ASS (&HBBGGRR&)


def groups(words: list[dict], size: int = 3, gap: float = 0.35) -> list[list[dict]]:
    """Câte 1–`size` cuvinte pe ecran; grupul se rupe la punctuație și la pauze."""
    out: list[list[dict]] = []
    for w in words:
        cur = out[-1] if out else None
        if cur and len(cur) < size and w["start"] - cur[-1]["end"] < gap and not re.search(r"[.!?,;:…]$", cur[-1]["text"]):
            cur.append(w)
        else:
            out.append([w])
    return out


def _esc(text: str) -> str:
    return text.replace("{", "(").replace("}", ")")


def subtitle_events(words: list[dict], ts, W: int, H: int, font_key: str, accent: str = "&H0047B5FF&", mode: str = "pop",
                    y_rel: float | None = None) -> tuple[list[str], list[str]]:
    """Subtitrările cuvânt cu cuvânt, în 4 stiluri (F15):
    - pop: 1–3 cuvinte, cel spus acum în culoarea de accent, puțin mai mare (stilul de până acum);
    - bold: galben, majuscule, contur negru gros, 1–2 cuvinte, cu „pop” la fiecare grup (stilul TikTok clasic);
    - minimal: alb, mai mic, umbră fină, o frază scurtă jos, fără evidențiere;
    - karaoke: rândul întreg alb, cuvântul spus se umple cu accentul de la stânga la dreapta (\\kf)."""
    import editor

    mode = mode if mode in SUBTITLE_STYLES else "pop"
    events: list[str] = []
    y = round(H * (y_rel if y_rel is not None else 0.7))  # y_rel: mutate în Studio

    def ends(gs: list[list[dict]], gi: int) -> float:
        g_end = gs[gi][-1]["end"]
        nxt = gs[gi + 1][0]["start"] if gi + 1 < len(gs) else g_end + 0.4
        return nxt if nxt - g_end < 0.3 else g_end

    if mode == "minimal":
        style = [editor.ass_style("Sub", "inter", 44, "&H00FFFFFF", "&H00000000", 0, shadow=2, back="&H99000000")]
        gs = groups(words, size=6, gap=0.5)
        for gi, g in enumerate(gs):
            text = " ".join(_esc(w["text"]) for w in g)
            events.append(f"Dialogue: 3,{ts(g[0]['start'])},{ts(ends(gs, gi))},Sub,,0,0,0,,{{\\pos({W // 2},{round(H * (y_rel if y_rel is not None else 0.8))})\\fad(120,80)}}{text}")
        return style, events

    if mode == "karaoke":
        # \\kf umple textul din SecondaryColour (alb) în PrimaryColour (accent), cuvânt cu cuvânt, pe durata lui
        _, _, family, bold, italic = editor.FONTS.get(font_key, editor.FONTS["bricolage"])
        style = [f"Style: Sub,{family},58,{accent},&H00FFFFFF,&H00000000,&H00000000,{bold},{italic},0,0,100,100,1,0,1,5,0,5,40,40,0,1"]
        gs = groups(words, size=4, gap=0.45)
        for gi, g in enumerate(gs):
            start, parts, t = g[0]["start"], [], g[0]["start"]
            for w in g:
                lead = max(0, round((w["start"] - t) * 100))  # pauza dinaintea cuvântului: nimic nu se umple
                if lead:
                    parts.append(f"{{\\k{lead}}}")
                parts.append(f"{{\\kf{max(1, round((w['end'] - w['start']) * 100))}}}{_esc(w['text'])} ")
                t = w["end"]
            events.append(f"Dialogue: 3,{ts(start)},{ts(ends(gs, gi))},Sub,,0,0,0,,{{\\pos({W // 2},{y})}}{''.join(parts).rstrip()}")
        return style, events

    if mode == "bold":
        style = [editor.ass_style("Sub", "montserrat", 74, YELLOW, "&H00000000", 7, shadow=3, back="&H80000000")]
        gs = groups(words, size=2, gap=0.3)
        for gi, g in enumerate(gs):
            text = " ".join(_esc(w["text"].upper()) for w in g)
            events.append(f"Dialogue: 3,{ts(g[0]['start'])},{ts(ends(gs, gi))},Sub,,0,0,0,,"
                          f"{{\\pos({W // 2},{y})\\fscx70\\fscy70\\t(0,90,\\fscx112\\fscy112)\\t(90,160,\\fscx100\\fscy100)}}{text}")
        return style, events

    style = [editor.ass_style("Sub", font_key, 62, "&H00FFFFFF", "&H00000000", 5)]
    gs = groups(words)
    for gi, g in enumerate(gs):
        g_end = ends(gs, gi)
        for wi, w in enumerate(g):
            start = w["start"]
            end = g[wi + 1]["start"] if wi + 1 < len(g) else g_end
            if end <= start:
                continue
            parts = []
            for k, x in enumerate(g):
                txt = _esc(x["text"])
                if k == wi:  # cuvântul spus acum: amber, puțin mai mare, cu pop scurt
                    parts.append(f"{{\\c{accent}\\fscx118\\fscy118\\t(0,90,\\fscx108\\fscy108)}}{txt}{{\\c&H00FFFFFF&\\fscx100\\fscy100}}")
                else:
                    parts.append(txt)
            pop = "\\fscx92\\fscy92\\t(0,80,\\fscx100\\fscy100)" if wi == 0 else ""
            events.append(f"Dialogue: 3,{ts(start)},{ts(end)},Sub,,0,0,0,,{{\\pos({W // 2},{y}){pop}}}{' '.join(parts)}")
    return style, events
