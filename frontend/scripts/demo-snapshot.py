#!/usr/bin/env python3
"""F12: copiază un proiect procesat de pe server în public/demo/project/, ca modul demo să meargă fără server.

Folosire (din frontend/):  python3 scripts/demo-snapshot.py [id-proiect] [--texts]
  --texts  cere întâi serverului să (re)scrie textele și calendarul (F9), apoi copiază.
Proiectul implicit: filmarea HACKSTAGE. Ia doar ce arată ecranele: reel, recap, coperțile (F13; le face dacă lipsesc) și cadrele momentelor.
"""

import json
import shutil
import sys
import time
import urllib.request
from pathlib import Path

API = "https://api-afterglow.erainnovations.ro/api"
OUT = Path(__file__).resolve().parent.parent / "public" / "demo" / "project"


def get(path: str, data: bytes | None = None) -> bytes:
    req = urllib.request.Request(f"{API}{path}", data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    pid = args[0] if args else "5073a0bb7138"
    if "--texts" in sys.argv:
        get(f"/projects/{pid}/texts", b"{}")
        while json.loads(get(f"/projects/{pid}/status"))["status"] in ("queued", "processing"):
            time.sleep(1)

    analysis = json.loads(get(f"/projects/{pid}/analysis"))
    if analysis.get("reel") and not (analysis.get("cover") or {}).get("files"):  # proiect procesat înainte de F13
        get(f"/projects/{pid}/cover", b"{}")
        analysis = json.loads(get(f"/projects/{pid}/analysis"))
    project = json.loads(get(f"/projects/{pid}"))
    project["id"] = "demo"
    for c in project["clips"]:
        c["thumb_url"] = ""
    # doar fișierele pe care le arată ecranele
    files = set()
    for k in ("reel", "recap"):
        if analysis.get(k):
            files |= {analysis[k]["file"], analysis[k]["poster"]}
    files |= set((analysis.get("cover") or {}).get("files", {}).values())  # F13
    files |= {m["frame"] for m in analysis.get("moments", {}).get("items", []) if m.get("frame")}
    files |= {f["frame"] for f in analysis.get("vision", {}).get("frames", []) if f.get("frame")}  # ecranul de procesare
    for d in (analysis.get("kit") or {}).get("calendar", []):
        files |= {x for x in [d.get("image"), *d.get("images", [])] if x}
    analysis.get("vision", {}).pop("prompt", None)

    if OUT.exists():
        shutil.rmtree(OUT)
    for rel in sorted(files):
        dest = OUT / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(get(f"/projects/{pid}/files/{rel}"))
    (OUT / "project.json").write_text(json.dumps(project, ensure_ascii=False))
    (OUT / "analysis.json").write_text(json.dumps(analysis, ensure_ascii=False))
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"demo: {project['name']} · {len(files)} fișiere · {size / 1e6:.1f} MB · kit: {'da' if analysis.get('kit') else 'nu'} → {OUT}")


if __name__ == "__main__":
    main()
