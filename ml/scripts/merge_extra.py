"""D.4 follow-up: add FineWeb-2 sentences and OPUS-100 pairs to the training set.

    python ml/scripts/merge_extra.py <teacher dir> <extra dir> <mono teacher dir> <pairs-en teacher dir> <out dir>

<extra dir> is prepare_extra.py's output; the two teacher dirs are embed_teacher.py's output for
<extra>/mono and <extra>/pairs_en (the English side of each pair, same order as the pairs file).
A mono row's target is the teacher's vector of the sentence itself. A pair row keeps the foreign
sentence as input but takes the vector of its English translation as target, which pulls
translations of one sentence together. Projects with the existing pca.npz, like merge_fix.py.
"""

import shutil
import sys
from pathlib import Path

import numpy as np

CHUNK = 100_000


def read_index(path):
    with open(path, encoding="utf-8") as f:
        return [line.rstrip("\n").partition("\t") for line in f]


if __name__ == "__main__":
    base, extra, mono_dir, en_dir, out = map(Path, sys.argv[1:6])
    out.mkdir(parents=True, exist_ok=True)
    rows = read_index(base / "index.tsv")
    mono = read_index(mono_dir / "index.tsv")
    english = read_index(en_dir / "index.tsv")

    foreign = []
    for file in sorted((extra / "pairs").glob("*.tsv")):
        for line in file.read_text(encoding="utf-8").split("\n"):
            if line:
                src, _, en = line.partition("\t")
                foreign.append((file.stem, src, en))
    assert len(foreign) == len(english), (len(foreign), len(english))
    # A shifted row would silently train every pair towards the wrong sentence.
    assert all(f[0] == e[0] and f[2] == e[2] for f, e in zip(foreign, english))

    pca = np.load(base / "pca.npz")
    base_targets = np.load(base / "targets.npy", mmap_mode="r")
    mono_vectors = np.load(mono_dir / "vectors.npy", mmap_mode="r")
    en_vectors = np.load(en_dir / "vectors.npy", mmap_mode="r")
    total = len(rows) + len(mono) + len(foreign)
    targets = np.lib.format.open_memmap(
        out / "targets.npy", mode="w+", dtype=np.float16, shape=(total, base_targets.shape[1])
    )

    def project(vectors):
        part = (vectors.astype(np.float32) - pca["mean"]) @ pca["components"]
        return (part / np.linalg.norm(part, axis=1, keepdims=True)).astype(np.float16)

    position = 0
    for source in (base_targets, None, None):
        if source is not None:
            for start in range(0, len(source), CHUNK):
                part = source[start : start + CHUNK]
                targets[position : position + len(part)] = part
                position += len(part)
        else:
            vectors = mono_vectors if position == len(rows) else en_vectors
            for start in range(0, len(vectors), CHUNK):
                part = project(vectors[start : start + CHUNK])
                targets[position : position + len(part)] = part
                position += len(part)
    assert position == total
    targets.flush()

    with open(out / "index.tsv", "w", encoding="utf-8") as f:
        for code, _, text in rows + mono:
            f.write(f"{code}\t{text}\n")
        for code, src, _ in foreign:
            f.write(f"{code}\t{src}\n")
    shutil.copy(base / "pca.npz", out / "pca.npz")
    print(f"{len(rows)} base + {len(mono)} mono + {len(foreign)} pairs = {total}", flush=True)
