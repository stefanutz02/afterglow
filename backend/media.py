"""ffprobe / ffmpeg pentru clipurile urcate. Mereu cu liste de argumente, niciodată shell."""

import json
import subprocess
from pathlib import Path


class InvalidVideo(Exception):
    pass


def probe(path: Path) -> dict:
    """Durata, rezoluția afișată (după rotație), fps, codec, dacă are sunet."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
            capture_output=True, text=True, timeout=30, check=True,
        ).stdout
        info = json.loads(out)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, json.JSONDecodeError) as e:
        raise InvalidVideo from e

    video = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    if video is None or "duration" not in info.get("format", {}):
        raise InvalidVideo

    width, height = int(video.get("width", 0)), int(video.get("height", 0))
    # Telefoanele salvează adesea clipul orizontal cu o etichetă de rotație.
    rotation = int(video.get("tags", {}).get("rotate", 0))
    for side in video.get("side_data_list", []):
        rotation = int(side.get("rotation", rotation))
    if abs(rotation) % 180 == 90:
        width, height = height, width

    num, _, den = video.get("avg_frame_rate", "0/1").partition("/")
    fps = float(num) / float(den) if float(den or 0) else 0.0

    return {
        "duration": round(float(info["format"]["duration"]), 2),
        "width": width,
        "height": height,
        "fps": round(fps, 2),
        "codec": video.get("codec_name", ""),
        "has_audio": any(s.get("codec_type") == "audio" for s in info["streams"]),
        # durata fluxului video, separat de a fișierului (care poate veni din audio)
        "video_duration": round(float(video.get("duration") or info["format"]["duration"]), 2),
    }


def thumbnail(src: Path, dst: Path, at: float) -> bool:
    dst.parent.mkdir(parents=True, exist_ok=True)
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{at:.2f}", "-i", str(src), "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", str(dst)],
        capture_output=True, timeout=30,
    )
    return result.returncode == 0 and dst.exists()


def tool_version(name: str) -> str:
    try:
        return subprocess.run([name, "-version"], capture_output=True, text=True, timeout=10).stdout.split("\n")[0]
    except (OSError, subprocess.TimeoutExpired):
        return ""
