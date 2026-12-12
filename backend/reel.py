"""F7: hype reel vertical 720×1280, tăiat pe beat-urile clipului ancoră, cu o singură pistă audio (a ancorei)."""

from pathlib import Path

W, H, FPS = 720, 1280, 30
TARGET_SECONDS, MIN_SECONDS = 18.0, 15.0

FONTS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",  # serverul (Ubuntu)
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",  # Mac, pentru teste locale
]


def font() -> str:
    return next((f for f in FONTS if Path(f).exists()), "")


def audio_window(energy: list[float], beats: list[float], duration: float) -> tuple[float, float]:
    """Fereastra de 15–20 s din ancoră cu cea mai mare energie medie, pornită pe un beat."""
    length = min(TARGET_SECONDS, duration)
    starts = [b for b in beats if b + length <= duration + 0.01] or [0.0]

    def mean_energy(s: float) -> float:
        window = energy[int(s) : int(s + length)] or [0]
        return sum(window) / len(window)

    start = max(starts, key=mean_energy)
    return round(start, 3), round(length, 3)


BEATS_PER_CUT = 4  # ~2 s la 120 BPM: ritmul obișnuit al unui hype reel


def cut_grid(beats: list[float], start: float, length: float) -> list[tuple[int, int]]:
    """Tăieturile, în cadre de la începutul reel-ului, la fiecare 4 beat-uri (fără beat-uri: la 2 s)."""
    rel = [b - start for b in beats if start - 0.01 <= b < start + length - 0.5]
    if len(rel) < 4:
        rel = [i * 2.0 for i in range(int(length // 2))]
        per = 1
    else:
        per = BEATS_PER_CUT
    edges = sorted({round(t * FPS) for t in rel[::per]} | {0})
    end = round(length * FPS)
    edges = [e for e in edges if e < end - FPS // 2] + [end]  # ultima bucată măcar 0,5 s
    return list(zip(edges, edges[1:]))


def plan(moments: list[dict], audio: dict, prepared: dict) -> dict:
    anchor = audio["anchor"]
    a = audio["clips"][anchor]
    start, length = audio_window(a["energy"], a["beats"], prepared[anchor]["duration"])
    segments = cut_grid(a["beats"], start, length)

    # cele mai puternice momente pe bucățile cele mai tari din sunet
    def loudness(seg: tuple[int, int]) -> float:
        s, e = start + seg[0] / FPS, start + seg[1] / FPS
        window = a["energy"][int(s) : max(int(s) + 1, int(e))] or [0]
        return sum(window) / len(window)

    by_loudness = sorted(range(len(segments)), key=lambda i: loudness(segments[i]), reverse=True)
    by_hype = sorted(moments, key=lambda m: m["hype"], reverse=True)
    used: dict[str, int] = {}
    cuts: list[dict] = [{}] * len(segments)
    for rank, i in enumerate(by_loudness):
        m = by_hype[rank % len(by_hype)]
        repeat = used.get(m["id"], 0)  # mai multe bucăți decât momente: continuăm din același clip, nu repetăm cadrele
        used[m["id"]] = repeat + 1
        dur = (segments[i][1] - segments[i][0]) / FPS
        clip_len = prepared[m["clip"]]["duration"]
        src = m["start"] + repeat * (m["end"] - m["start"])
        src = max(0.0, min(src, clip_len - dur))
        cuts[i] = {
            "at": round(segments[i][0] / FPS, 3),
            "duration": round(dur, 3),
            "moment": m["id"],
            "clip": m["clip"],
            "name": m["name"],
            "src": round(src, 3),
            "hype": m["hype"],
            "loudness": round(loudness(segments[i]), 3),
        }
    separate_neighbours(cuts)
    return {"anchor": anchor, "audio_start": start, "duration": length, "cuts": cuts}


def separate_neighbours(cuts: list[dict]) -> None:
    """Două bucăți la rând din același clip par o singură tăietură ratată: schimbăm sursa cu o bucată mai încolo."""
    keys = ("moment", "clip", "name", "src", "hype")
    for i in range(1, len(cuts)):
        if cuts[i]["clip"] != cuts[i - 1]["clip"]:
            continue
        for j in range(i + 1, len(cuts)):
            ok_here = cuts[j]["clip"] != cuts[i - 1]["clip"] and (i + 1 >= len(cuts) or cuts[j]["clip"] != cuts[i + 1]["clip"])
            ok_there = cuts[i]["clip"] != cuts[j - 1]["clip"] and (j + 1 >= len(cuts) or cuts[i]["clip"] != cuts[j + 1]["clip"])
            if ok_here and ok_there:
                for k in keys:
                    cuts[i][k], cuts[j][k] = cuts[j][k], cuts[i][k]
                break


def ffmpeg_args(p: dict, prepared: dict, base: Path, title_file: Path, title_size: int, out: Path) -> list[str]:
    args: list[str] = []
    filters: list[str] = []
    for i, c in enumerate(p["cuts"]):
        clip = prepared[c["clip"]]
        args += ["-ss", f"{c['src']:.3f}", "-t", f"{c['duration'] + 0.5:.3f}", "-i", str(base / clip["video"])]
        frames = round(c["duration"] * FPS)
        tail = f"setsar=1,fps={FPS},tpad=stop_mode=clone:stop_duration=2,trim=end_frame={frames},setpts=PTS-STARTPTS[v{i}]"
        if clip["height"] >= clip["width"]:
            filters.append(f"[{i}:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},{tail}")
        else:  # orizontal: imaginea întreagă la mijloc, peste o copie blurată care umple ecranul
            filters.append(
                f"[{i}:v]split[f{i}][b{i}];[b{i}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=28,eq=brightness=-0.1[bg{i}];"
                f"[f{i}]scale={W}:-2[fg{i}];[bg{i}][fg{i}]overlay=(W-w)/2:(H-h)/2,{tail}"
            )
    n = len(p["cuts"])
    anchor = prepared[p["anchor"]]
    args += ["-ss", f"{p['audio_start']:.3f}", "-t", f"{p['duration']:.3f}", "-i", str(base / anchor["video"])]

    f = font()
    fontopt = f"fontfile='{f}':" if f else ""
    filters.append(
        "".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,"
        f"drawtext={fontopt}textfile='{title_file}':fontsize={title_size}:fontcolor=white:x=(w-text_w)/2:y=h*0.14:"
        f"shadowcolor=black@0.55:shadowy=3:enable='lt(t,2.2)',"
        f"drawtext={fontopt}text='Made with AI':fontsize=26:fontcolor=white@0.9:box=1:boxcolor=black@0.4:boxborderw=10:"
        f"x=w-text_w-30:y=h-text_h-44,format=yuv420p[v]"
    )
    fade_out = max(0.0, p["duration"] - 1.2)
    filters.append(
        f"[{n}:a]atrim=duration={p['duration']:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.15,afade=t=out:st={fade_out:.3f}:d=1.2,"
        "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]"
    )
    return args + [
        "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{p['duration']:.3f}", str(out),
    ]
