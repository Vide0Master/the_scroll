"""D.4 fix: replace the Latin-contaminated sentences of the Indic-script languages with clean ones.

    python ml/scripts/merge_fix.py <teacher dir> <fix teacher dir> <out dir>

<fix teacher dir> is embed_teacher.py's output for a re-sampled corpus of the affected languages.
Keeps every old row except those of an affected language that fail `native_share`, appends the
fixed rows, and projects the vectors with the OLD pca.npz: the student already lives in that
space, so refitting the PCA would silently move its targets.
"""

import shutil
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.languages import NATIVE_RANGE, native_share  # noqa: E402

CHUNK = 100_000


def read_index(path):
    with open(path, encoding="utf-8") as f:
        return [line.rstrip("\n").partition("\t") for line in f]


if __name__ == "__main__":
    old_dir, fix_dir, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    old_rows, fix_rows = read_index(old_dir / "index.tsv"), read_index(fix_dir / "index.tsv")
    fixed_languages = {code for code, _, _ in fix_rows}
    assert fixed_languages <= set(NATIVE_RANGE), fixed_languages - set(NATIVE_RANGE)

    keep = [
        i for i, (code, _, text) in enumerate(old_rows)
        if code not in fixed_languages or native_share(text, code) >= 0.8
    ]
    print(f"old {len(old_rows)}, kept {len(keep)}, added {len(fix_rows)}", flush=True)

    old_vectors = np.load(old_dir / "vectors.npy", mmap_mode="r")
    fix_vectors = np.load(fix_dir / "vectors.npy", mmap_mode="r")
    pca = np.load(old_dir / "pca.npz")
    total = len(keep) + len(fix_rows)
    targets = np.lib.format.open_memmap(
        out / "targets.npy", mode="w+", dtype=np.float16, shape=(total, pca["components"].shape[1])
    )

    def project(vectors):
        part = (vectors.astype(np.float32) - pca["mean"]) @ pca["components"]
        return (part / np.linalg.norm(part, axis=1, keepdims=True)).astype(np.float16)

    for start in range(0, len(keep), CHUNK):
        end = min(start + CHUNK, len(keep))
        targets[start:end] = project(old_vectors[keep[start:end]])
    targets[len(keep) :] = project(fix_vectors[:])
    targets.flush()

    # Rows of one language must stay contiguous at the end: train_student holds out the LAST rows
    # of each language, and the fixed rows of an affected language now come after all others.
    with open(out / "index.tsv", "w", encoding="utf-8") as f:
        for i in keep:
            f.write(f"{old_rows[i][0]}\t{old_rows[i][2]}\n")
        for code, _, text in fix_rows:
            f.write(f"{code}\t{text}\n")
    shutil.copy(old_dir / "pca.npz", out / "pca.npz")
    print("done", flush=True)
