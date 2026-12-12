"""F17: multi-cameră. Găsește clipurile filmate în același timp (de pe telefoane diferite) după sunet și le pune pe un
timeline comun, ca la selecție să păstrăm doar cel mai bun unghi al fiecărui moment.

Cum: curba de onset (cât de tare „lovește” sunetul, ~43 de valori pe secundă) a fiecărui clip, corelată cu a celorlalte
pe toate decalajele (FFT). Două telefoane din aceeași sală aud aceleași lovituri, deci curbele se suprapun la un singur
decalaj; muzica repetitivă dă și vârfuri secundare (la 1, 2, 4 beat-uri), așa că cerem ca vârful real să fie clar
peste ele. Fără metadate (ora din telefon e des greșită), doar sunetul.
"""

import numpy as np

RATE = 22050 / 512  # valori pe secundă ale curbei de onset (librosa, hop 512)
MIN_OVERLAP = 5.0  # secunde comune ca să credem o potrivire
MIN_CORR = 0.4  # corelația (Pearson, pe zona comună) la decalajul găsit; testat: potrivirile reale 0,59–0,90, cele false ≤ 0,5
MIN_RATIO = 1.6  # vârful real față de cel mai bun vârf aflat la peste 1,5 s de el (real ≥ 2,1, fals ≤ 1,5)


def onset(wav_path: str):
    """Curba de onset a unui clip (aceeași ca în analiza audio), pentru sincronizare fără restul analizei."""
    import librosa

    y, sr = librosa.load(wav_path, sr=22050, mono=True)
    return librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)


def _pearson(a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Corelația Pearson pe zona comună, pentru fiecare decalaj (sume cumulative + FFT, nu O(n²))."""
    from scipy.signal import fftconvolve

    n_a, n_b = len(a), len(b)
    lags = np.arange(-(n_b - 1), n_a)
    lo_a, hi_a = np.maximum(0, lags), np.minimum(n_a, lags + n_b)  # a[lo_a:hi_a] ↔ b[lo_a - k : hi_a - k]
    lo_b, hi_b = lo_a - lags, hi_a - lags
    n = (hi_a - lo_a).astype(float)
    ca, ca2 = np.concatenate([[0], np.cumsum(a)]), np.concatenate([[0], np.cumsum(a * a)])
    cb, cb2 = np.concatenate([[0], np.cumsum(b)]), np.concatenate([[0], np.cumsum(b * b)])
    sa, sa2 = ca[hi_a] - ca[lo_a], ca2[hi_a] - ca2[lo_a]
    sb, sb2 = cb[hi_b] - cb[lo_b], cb2[hi_b] - cb2[lo_b]
    sab = fftconvolve(a, b[::-1], mode="full")  # sab[k + n_b - 1] = Σ a[i] · b[i - k]
    nn = np.maximum(n, 1)
    cov = sab - sa * sb / nn
    var = np.maximum(sa2 - sa * sa / nn, 1e-9) * np.maximum(sb2 - sb * sb / nn, 1e-9)
    return lags, n, cov / np.sqrt(var)


def match(a: np.ndarray, b: np.ndarray) -> dict | None:
    """Decalajul lui b față de a (b începe la secunda `offset` din a; negativ = b a pornit înainte) sau None."""
    if min(len(a), len(b)) < MIN_OVERLAP * RATE:
        return None
    a = np.log1p(np.maximum(np.asarray(a, dtype=float), 0))  # loviturile mari nu domină
    b = np.log1p(np.maximum(np.asarray(b, dtype=float), 0))
    lags, n, r = _pearson(a, b)
    ok = n >= MIN_OVERLAP * RATE
    score = np.where(ok, r, -1.0)
    i = int(np.argmax(score))
    best = float(score[i])
    # vârfurile secundare se caută și pe suprapuneri mai scurte, altfel la clipuri scurte n-ar exista nimic de comparat
    far = (n >= MIN_OVERLAP * RATE / 2) & (np.abs(lags - lags[i]) > 1.5 * RATE)
    second = float(score[far].max()) if far.any() else 0.0
    ratio = best / second if second > 0.01 else 9.9
    if best < MIN_CORR or ratio < MIN_RATIO:
        return None
    return {"offset": round(float(lags[i]) / RATE, 3), "corr": round(best, 3), "ratio": round(min(ratio, 9.9), 2),
            "overlap": round(float(n[i]) / RATE, 1)}


def groups(onsets: dict[str, np.ndarray], durations: dict[str, float]) -> dict:
    """Perechile potrivite și grupurile de clipuri sincronizate, cu decalajul fiecăruia față de clipul de referință
    (cel mai lung din grup). Un clip fără pereche nu apare în niciun grup."""
    ids = list(onsets)
    pairs = []
    for i, x in enumerate(ids):
        for y in ids[i + 1 :]:
            m = match(onsets[x], onsets[y])
            if m:
                pairs.append({"a": x, "b": y, **m})

    # componente conexe, apoi decalajele din cea mai bună potrivire spre fiecare clip (BFS de la referință)
    edges: dict[str, list[tuple[str, float, float]]] = {c: [] for c in ids}
    for p in pairs:
        edges[p["a"]].append((p["b"], p["offset"], p["corr"]))
        edges[p["b"]].append((p["a"], -p["offset"], p["corr"]))
    seen: set[str] = set()
    out = []
    for c in sorted(ids, key=lambda c: -durations.get(c, 0)):
        if c in seen or not edges[c]:
            continue
        offsets, frontier = {c: 0.0}, [c]
        while frontier:
            cur = frontier.pop(0)
            for nxt, off, _ in sorted(edges[cur], key=lambda e: -e[2]):
                if nxt not in offsets:
                    offsets[nxt] = round(offsets[cur] + off, 3)
                    frontier.append(nxt)
        seen |= set(offsets)
        start = min(offsets.values())
        end = max(o + durations.get(k, 0) for k, o in offsets.items())
        out.append({"ref": c, "offsets": offsets, "span": round(end - start, 2),
                    "corr": round(min(p["corr"] for p in pairs if p["a"] in offsets), 3)})
    return {"pairs": pairs, "groups": out}


def lookup(sync: dict | None) -> dict[str, tuple[int, float]]:
    """clip → (grupul, decalajul pe timeline-ul grupului)."""
    out = {}
    for gi, g in enumerate((sync or {}).get("groups", [])):
        for cid, off in g["offsets"].items():
            out[cid] = (gi, off)
    return out
