"""D.4: translation retrieval on the OPUS-100 *test* split, which the student never trained on.

    python ml/scripts/opus_test.py data runs/v3/student.pt ml/results/opus_test.json [runs/v3/onnx/student.int8.onnx]

Tatoeba got inflated after the student trained on OPUS-100 train pairs; this uses the held-out
split instead, for the student, multilingual-e5-small and the teacher bge-m3. Also counts test
sentences that appear verbatim in the student's training texts (should be ~0). With an ONNX file
the quantised student is scored too, to see what int8 costs in retrieval, not just in cosine.
"""

import json
import sys
from pathlib import Path

import numpy as np
import sentencepiece as spm
import torch
from datasets import load_dataset
from sentence_transformers import SentenceTransformer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.model import Student  # noqa: E402

MAX_LEN = 128
PAIRS = 1000
# Tatoeba-style name used elsewhere in the results -> OPUS-100 code.
LANGUAGES = {
    "ukr": "uk", "rus": "ru", "deu": "de", "fra": "fr", "spa": "es", "cmn": "zh",
    "ara": "ar", "hin": "hi", "swh": "sw", "amh": "am", "yor": "yo",
}  # fmt: skip

data, weights, out = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
onnx_path = sys.argv[4] if len(sys.argv) > 4 else None
device = "cuda" if torch.cuda.is_available() else "cpu"
processor = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))
dim = np.load(data / "teacher" / "pca.npz")["components"].shape[1]
student = Student(vocab=processor.get_piece_size(), out=dim).to(device).eval()
student.load_state_dict(torch.load(weights, map_location=device))

with open(data / "teacher" / "index.tsv", encoding="utf-8") as f:
    trained_on = {line.rstrip("\n").partition("\t")[2] for line in f}


def batches(texts):
    for start in range(0, len(texts), 256):
        pieces = [p[:MAX_LEN] for p in processor.encode(texts[start : start + 256])]
        longest = max(len(p) for p in pieces)
        ids = torch.zeros(len(pieces), longest, dtype=torch.long)
        mask = torch.zeros(len(pieces), longest, dtype=torch.bool)
        for i, piece in enumerate(pieces):
            ids[i, : len(piece)] = torch.tensor(piece)
            mask[i, : len(piece)] = True
        yield ids, mask


@torch.no_grad()
def encode_student(texts):
    return np.concatenate([student(i.to(device), m.to(device)).float().cpu().numpy() for i, m in batches(texts)])


def onnx_encoder(path):
    import onnxruntime as ort

    session = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    return lambda texts: np.concatenate(
        [
            session.run(["last_hidden_state"], {"input_ids": i.numpy(), "attention_mask": m.long().numpy()})[0]
            for i, m in batches(texts)
        ]
    )


def sentence_transformer(name, prefix):
    model = SentenceTransformer(name, device=device, model_kwargs={"torch_dtype": torch.float16})
    return lambda texts: model.encode(
        [prefix + t for t in texts], batch_size=128, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False
    )


def test_pairs(code):
    # The dataset names a pair alphabetically ("en-hi", "bn-en"); try both orders.
    for name in (f"{code}-en", f"en-{code}"):
        try:
            rows = load_dataset("Helsinki-NLP/opus-100", name, split="test")["translation"]
        except Exception:
            continue
        found = [(r[code], r["en"]) for r in rows if 25 <= len(r[code]) <= 300 and r["en"] != r[code]]
        return found[:PAIRS]
    raise FileNotFoundError(f"no opus-100 pair for {code}")


def retrieval_accuracy(encode, own, english):
    """Nearest neighbour is the own translation, both directions averaged (as in bench_teachers)."""
    sim = encode(own) @ encode(english).T
    hits = np.arange(len(own))
    return float((sim.argmax(1) == hits).mean() + (sim.argmax(0) == hits).mean()) / 2


pairs = {}
overlap = {}
for lang, code in LANGUAGES.items():
    try:
        pairs[lang] = test_pairs(code)
    except Exception as error:  # a language missing from the dataset is not fatal
        print(f"  {lang}: skipped ({type(error).__name__}: {str(error)[:80]})")
        continue
    overlap[lang] = sum(a in trained_on or b in trained_on for a, b in pairs[lang])

result = {"pairs": {l: len(p) for l, p in pairs.items()}, "seen_in_training": overlap, "models": {}}
encoders = {
    "student": encode_student,
    **({"student-int8": onnx_encoder(onnx_path)} if onnx_path else {}),
    "intfloat/multilingual-e5-small": None,
    "BAAI/bge-m3": None,
}
for name in encoders:
    encode = encoders[name] or sentence_transformer(name, "query: " if "e5" in name else "")
    result["models"][name] = {
        lang: retrieval_accuracy(encode, [a for a, _ in p], [b for _, b in p]) for lang, p in pairs.items()
    }
    scores = result["models"][name]
    print(f"{name}: mean {sum(scores.values()) / len(scores):.3f}", flush=True)
    del encode
    torch.cuda.empty_cache()
    # Saved after every model: a later one running out of GPU memory keeps the earlier scores.
    json.dump(result, open(out, "w", encoding="utf-8"), indent=2)
print(json.dumps(result, indent=1))
