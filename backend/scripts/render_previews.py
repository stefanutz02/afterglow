"""Randează un proiect deja analizat cu fiecare preset: pentru comparații (contact sheet) și pentru previzualizările din galerie.

    python scripts/render_previews.py <id-proiect> <folder> [--presets mainstage,pov] [--sheets] [--previews DIR]

--sheets: lângă fiecare <preset>.mp4 pune <preset>.jpg, cadre la fiecare 0,5 s (pentru Riki: compară preseturile).
--previews: MP4 360×640, 6 s, fără sunet, sub 400 KB, în DIR/<preset>.mp4 (frontend/public/presets/).
"""

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db  # noqa: E402
import editor  # noqa: E402
import media  # noqa: E402
import pipeline  # noqa: E402
import presets  # noqa: E402
import reel  # noqa: E402


def render(project_id: str, preset: str, out: Path, overrides: dict | None = None) -> dict:
    results = pipeline.read_results(project_id)
    base = pipeline.project_dir(project_id)
    with db.connect() as conn:
        project = dict(conn.execute("SELECT name, artist, date, city, tickets, language, theme FROM projects WHERE id = ?", (project_id,)).fetchone())
    lang = "en" if project["language"] == "en" else "ro"
    style = {"preset": preset, "overrides": overrides or {}}
    plan = editor.make_edit(style, project, lang, results["moments"]["items"], results["audio"], results["preprocess"]["clips"], base)
    ass = out.with_suffix(".ass")
    reel.write_ass(ass, plan, (plan.get("card") or {}).get("line") or pipeline.CARD_LINE[lang], project["name"])
    args = reel.ffmpeg_args(plan, results["preprocess"]["clips"], base, ass, out)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-3000:])
    info = media.probe(out)
    out.with_suffix(".json").write_text(json.dumps(plan, ensure_ascii=False, indent=1))
    return {"plan": plan, "info": info}


def sheet(video: Path, out: Path, every: float = 0.5) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-vf", f"fps=1/{every},scale=180:-2,tile=12x3:padding=4:color=black",
                    "-frames:v", "1", "-q:v", "4", str(out)], check=True)


def preview(video: Path, out: Path) -> None:
    """6 s, 360×640, fără sunet, în buclă pe card: sub 400 KB, plus coperta .jpg."""
    for crf in (30, 33, 36):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", "6", "-i", str(video), "-an", "-vf", "scale=360:640", "-c:v", "libx264",
                        "-preset", "slow", "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], check=True)
        if out.stat().st_size < 400_000:
            break
    # coperta cardului, până se încarcă video-ul
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1.2", "-i", str(out), "-frames:v", "1", "-q:v", "5", str(out.with_suffix(".jpg"))], check=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("folder")
    ap.add_argument("--presets", default=",".join(presets.PRESETS))
    ap.add_argument("--sheets", action="store_true")
    ap.add_argument("--previews")
    a = ap.parse_args()
    folder = Path(a.folder)
    folder.mkdir(parents=True, exist_ok=True)
    for pid in a.presets.split(","):
        started = time.time()
        out = folder / f"{pid}.mp4"
        r = render(a.project, pid, out)
        p = r["plan"]
        cuts = [c for c in p["cuts"]]
        special = [c["transition"] for c in cuts[1:] if c["transition"] not in ("cut", "none")]
        fx = [x for c in cuts for x in c["fx"]]
        print(f"{pid:10} {r['info']['video_duration']:.2f} s · {len(cuts)} cadre · tăieturi seci {100 - 100 * len(special) // max(1, len(cuts) - 1)}% "
              f"· speciale {special} · efecte {fx} · texte {[t['text'] for t in p['texts']]} · final „{(p.get('card') or {}).get('line', '')}” "
              f"· {p['source']} · {time.time() - started:.1f} s", flush=True)
        if a.sheets:
            sheet(out, out.with_suffix(".jpg"))
        if a.previews:
            Path(a.previews).mkdir(parents=True, exist_ok=True)
            preview(out, Path(a.previews) / f"{pid}.mp4")


if __name__ == "__main__":
    main()
