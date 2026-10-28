"""D.2: the teacher's vector for every corpus sentence, saved as float16 next to a language-keyed index.

    python ml/scripts/embed_teacher.py <corpus dir> <out dir> [max sentences per language]

Writes <out>/vectors.npy (N x dim, float16, unit length) and <out>/index.tsv (language code and
sentence per row, same order). Sentences are encoded longest-first inside a batch group so the
padding stays small.
"""

import sys
from pathlib import Path

import numpy as np
import torch
from sentence_transformers import SentenceTransformer

TEACHER = "BAAI/bge-m3"
BATCH = 256

if __name__ == "__main__":
    corpus, out = Path(sys.argv[1]), Path(sys.argv[2])
    limit = int(sys.argv[3]) if len(sys.argv) > 3 else None
    out.mkdir(parents=True, exist_ok=True)

    rows: list[tuple[str, str]] = []
    for file in sorted(corpus.glob("*.txt")):
        lines = [l for l in file.read_text(encoding="utf-8").split("\n") if l]
        rows += [(file.stem, l) for l in lines[:limit]]

    print(f"{len(rows)} sentences", flush=True)
    model = SentenceTransformer(TEACHER, device="cuda", model_kwargs={"torch_dtype": torch.float16})
    model.max_seq_length = 128

    vectors = np.lib.format.open_memmap(
        out / "vectors.npy", mode="w+", dtype=np.float16,
        shape=(len(rows), model.get_embedding_dimension()),
    )
    texts = [text for _, text in rows]

    for start in range(0, len(texts), BATCH * 20):
        chunk = texts[start : start + BATCH * 20]
        vectors[start : start + len(chunk)] = model.encode(
            chunk, batch_size=BATCH, convert_to_numpy=True, normalize_embeddings=True,
            show_progress_bar=False,
        ).astype(np.float16)
        print(f"{start + len(chunk)}/{len(texts)}", flush=True)

    vectors.flush()
    with open(out / "index.tsv", "w", encoding="utf-8") as f:
        for code, text in rows:
            f.write(f"{code}\t{text}\n")
    print("done", flush=True)
