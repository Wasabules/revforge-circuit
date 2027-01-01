#!/usr/bin/env python3
"""Prépare la musique du jeu : les pistes séparées d'un morceau, coupées en tranches de quatre mesures, prêtes à s'enchaîner à l'échantillon près.

    python3 -I scripts/musique.py <dossier des pistes .mp3> <dossier de sortie>

Il faut ffmpeg (libopus) et numpy. Le jeu joue des couches (batterie, basse, clavier, nappe), en saute ou en reprend des tranches sur une barre de mesure,
et n'en garde que quelques-unes en mémoire : le morceau entier, décodé, pèserait un demi-gigaoctet. Chaque tranche déborde un peu de chaque côté : le codec
s'y installe, et une reprise y fond l'ancienne dans la nouvelle. Une tranche muette ne s'écrit pas.
"""
import json, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

RATE, BPM, BEATS, BARS, SLICE, BLOCK = 48000, 172, 4, 145, 4, 16
#: Le jeu reprend avant la fin du morceau (score.ts, `END`) : ce qui suit ne s'écrit pas.
END = 140
#: Le premier temps du morceau (échantillons) : mesuré sur la grosse caisse et sur la basse, qui change de note avec lui. Le fichier commence un demi-temps plus tôt.
ORIGIN = 7776
#: Ce qui déborde avant et après (échantillons).
BEFORE, AFTER = 4800, 14400
#: Une couche : ses pistes, ses canaux, son débit (kbit/s).
LAYERS = {'drums': (('Drums', 'Percussion'), 2, 128), 'bass': (('Bass',), 1, 56), 'keys': (('Keyboard',), 2, 72), 'pad': (('Synth', 'Guitar'), 2, 72)}
BAR = BEATS * 60 / BPM * RATE
SILENT = 10 ** (-58 / 20)


def read(folder: Path, name: str) -> np.ndarray:
    [path] = folder.glob(f'*({name}).mp3')
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


def encode(x: np.ndarray, channels: int, rate: int) -> bytes:
    if channels == 1:
        x = x.mean(1, keepdims=True)
    return subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ac', str(channels), '-ar', str(RATE), '-i', '-', '-c:a', 'libopus', '-b:a', f'{rate}k',
                           '-application', 'audio', '-map_metadata', '-1', '-fflags', '+bitexact', '-f', 'ogg', '-'], input=x.astype('<f4').tobytes(), check=True, capture_output=True).stdout


def main() -> None:
    source, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    layers = {k: sum(read(source, n) for n in names) for k, (names, _, _) in LAYERS.items()}
    length = min(len(x) for x in layers.values())

    def cut(layer: str, bar: int, bars: int) -> np.ndarray:
        a, b = ORIGIN + round(bar * BAR) - BEFORE, ORIGIN + round((bar + bars) * BAR) + AFTER
        x = np.zeros((b - a, 2), np.float32)
        lo, hi = max(a, 0), min(b, length)
        x[lo - a:hi - a] = layers[layer][lo:hi]
        return x

    jobs = []
    for bar in range(0, END, SLICE):
        for k, (layer, (_, channels, rate)) in enumerate(LAYERS.items()):
            x = cut(layer, bar, SLICE)
            if np.sqrt((x ** 2).mean()) > SILENT:
                jobs.append((bar, k, x, channels, rate))
    with ThreadPoolExecutor(8) as pool:
        files = list(pool.map(lambda j: encode(*j[2:]), jobs))

    # Un fichier par bloc de seize mesures : le nombre de tranches, puis pour chacune sa couche, sa mesure et sa taille, puis les tranches.
    total = 0
    for block in range(0, END, BLOCK):
        mine = [(j, f) for j, f in zip(jobs, files) if block <= j[0] < block + BLOCK]
        data = struct.pack('<I', len(mine)) + b''.join(struct.pack('<III', j[1], j[0], len(f)) for j, f in mine) + b''.join(f for _, f in mine)
        (out / f'bloc-{block:03d}.bin').write_bytes(data)
        total += len(data)

    # La force de la batterie à chaque temps, de 0 à 9 : ce qui fait battre la lumière.
    d = layers['drums'].mean(1)
    beat = RATE * 60 / BPM
    starts = [ORIGIN + int(i * beat) for i in range(BARS * BEATS)]
    hit = np.array([np.sqrt((d[a - 480:a + 4320] ** 2).mean()) if a + 4320 < length else 0 for a in starts])
    hits = np.clip(np.round(9 * (hit / np.percentile(hit, 95)) ** 0.7), 0, 9).astype(int)
    song = {'bpm': BPM, 'beats': BEATS, 'bars': BARS, 'slice': SLICE, 'block': BLOCK, 'rate': RATE, 'before': BEFORE, 'after': AFTER, 'layers': list(LAYERS), 'hits': ''.join(map(str, hits))}
    (out / 'morceau.json').write_text(json.dumps(song, ensure_ascii=False) + '\n')
    print(f'{len(jobs)} tranches, {total / 1e6:.1f} Mo')


main()
