"""D.3: shrink the teacher's vectors to the student's size with PCA, so the student has its own space.

    python ml/scripts/make_targets.py <teacher dir> <dimensions>

Reads <teacher dir>/vectors.npy; writes targets.npy (centred, projected, unit length, float16) and
pca.npz (mean and components, to project other vectors the same way). Centring removes the
direction every vector shares, which spreads the cosine similarities of such models out.
"""

import sys
from pathlib import Path

import numpy as np

CHUNK = 100_000
FIT_SAMPLE = 300_000

if __name__ == "__main__":
    folder, dims = Path(sys.argv[1]), int(sys.argv[2])
    vectors = np.load(folder / "vectors.npy", mmap_mode="r")
    rng = np.random.default_rng(0)
    pick = np.sort(rng.choice(len(vectors), min(FIT_SAMPLE, len(vectors)), replace=False))
    sample = vectors[pick].astype(np.float32)

    mean = sample.mean(0)
    values, axes = np.linalg.eigh(np.cov(sample - mean, rowvar=False))
    order = np.argsort(values)[::-1][:dims]
    components = axes[:, order].astype(np.float32)
    print(f"variance kept by {dims} components: {values[order].sum() / values.sum():.3f}", flush=True)

    targets = np.lib.format.open_memmap(
        folder / "targets.npy", mode="w+", dtype=np.float16, shape=(len(vectors), dims)
    )
    for start in range(0, len(vectors), CHUNK):
        part = (vectors[start : start + CHUNK].astype(np.float32) - mean) @ components
        targets[start : start + len(part)] = (
            part / np.linalg.norm(part, axis=1, keepdims=True)
        ).astype(np.float16)

    targets.flush()
    np.savez(folder / "pca.npz", mean=mean, components=components)
    print("done", flush=True)
