"""F4: analiza audio cu librosa. Beat-uri, tempo, RMS și onset strength pe secundă → curba de energie.

Energia e normalizată pe tot proiectul (nu pe clip), ca un clip liniștit să nu pară la fel de „tare” ca drop-ul.
"""

import numpy as np

HOP = 512
SR = 22050
RMS_WEIGHT = 0.6  # restul (0.4) vine din onset strength: cât de des „lovește” muzica
DB_FLOOR = -80.0


def per_second(values: np.ndarray, frames_per_second: float, seconds: int) -> np.ndarray:
    out = np.zeros(seconds)
    for i in range(seconds):
        chunk = values[int(i * frames_per_second) : int((i + 1) * frames_per_second)]
        out[i] = chunk.mean() if chunk.size else 0.0
    return out


def analyze_clip(wav_path: str) -> dict:
    """Mărimile brute pentru un clip; normalizarea se face după ce avem toate clipurile."""
    import librosa  # import lent (~1 s), doar când chiar rulează analiza

    y, sr = librosa.load(wav_path, sr=SR, mono=True)
    duration = len(y) / sr
    seconds = max(1, int(np.ceil(duration)))
    fps = sr / HOP

    onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset, sr=sr, hop_length=HOP, units="time")
    rms = librosa.feature.rms(y=y, hop_length=HOP)[0]
    rms_db = 20 * np.log10(np.maximum(rms, 1e-4))

    return {
        "duration": round(duration, 2),
        "tempo": round(float(np.atleast_1d(tempo)[0]), 1),
        "beats": [round(float(b), 3) for b in beats],
        "rms_db": per_second(rms_db, fps, seconds),
        "onset": per_second(onset, fps, seconds),
        "peak_db": round(float(rms_db.max()), 1) if rms.size else DB_FLOOR,
        "_onset": onset,  # curba întreagă (~43/s), doar pentru sincronizarea multi-cameră (F17); nu se salvează
    }


def find_drops(energy: np.ndarray, min_gap: int = 8) -> list[dict]:
    """Drop = energia urcă brusc (media pe 2 s după vs. 3 s înainte) și rămâne sus."""
    candidates = []
    for t in range(3, len(energy) - 1):
        before, after = energy[t - 3 : t].mean(), energy[t : t + 2].mean()
        jump = after - before
        if jump > 0.25 and after > 0.55:
            candidates.append((jump, t))
    drops: list[dict] = []
    for jump, t in sorted(candidates, reverse=True):
        if all(abs(t - d["t"]) >= min_gap for d in drops):
            drops.append({"t": t, "strength": round(float(jump), 2)})
    return sorted(drops, key=lambda d: d["t"])


def normalize(clips: dict[str, dict]) -> None:
    """Pune `energy` (0–1 pe secundă), `drops`, `mean`, `peak` pe fiecare clip, cu referințe comune pe proiect."""
    all_db = np.concatenate([c["rms_db"] for c in clips.values()])
    all_on = np.concatenate([c["onset"] for c in clips.values()])
    lo, hi = np.percentile(all_db, 5), np.percentile(all_db, 98)
    on_ref = np.percentile(all_on, 95) or 1.0

    for c in clips.values():
        loud = np.clip((c["rms_db"] - lo) / max(hi - lo, 1e-6), 0, 1)
        hits = np.clip(c["onset"] / on_ref, 0, 1)
        energy = np.clip(RMS_WEIGHT * loud + (1 - RMS_WEIGHT) * hits, 0, 1)
        c["energy"] = [round(float(v), 3) for v in energy]
        c["drops"] = find_drops(energy)
        c["mean"] = round(float(energy.mean()), 3)
        c["peak"] = round(float(energy.max()), 3)
        c["rms_db"] = [round(float(v), 1) for v in c["rms_db"]]
        c["onset"] = [round(float(v), 2) for v in c["onset"]]


def pick_anchor(clips: dict[str, dict]) -> str:
    """Clipul „ancoră” dă singura pistă audio a hype reel-ului (F7): cel mai energic, de preferat ≥ 15 s."""
    return max(clips, key=lambda cid: clips[cid]["mean"] * min(1.0, clips[cid]["duration"] / 15))
