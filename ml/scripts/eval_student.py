"""D.4: score the trained student on the same Tatoeba / SIB-200 sets as the teachers (bench_teachers.py).

    python ml/scripts/eval_student.py data runs/v1/student.pt ml/results/student.json
"""

import json
import sys
import time
from pathlib import Path

import numpy as np
import sentencepiece as spm
import torch
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.eval_data import LANGUAGES, sib200, tatoeba_pairs  # noqa: E402
from scroll_ml.model import Student  # noqa: E402

MAX_LEN = 128

data, weights, out = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
device = "cuda" if torch.cuda.is_available() else "cpu"
processor = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))
dim = np.load(data / "teacher" / "pca.npz")["components"].shape[1]
model = Student(vocab=processor.get_piece_size(), out=dim).to(device).eval()
model.load_state_dict(torch.load(weights, map_location=device))


@torch.no_grad()
def encode(texts):
    vectors = []
    for start in range(0, len(texts), 256):
        pieces = [p[:MAX_LEN] for p in processor.encode(texts[start : start + 256])]
        longest = max(len(p) for p in pieces)
        ids = torch.zeros(len(pieces), longest, dtype=torch.long)
        mask = torch.zeros(len(pieces), longest, dtype=torch.bool)
        for i, piece in enumerate(pieces):
            ids[i, : len(piece)] = torch.tensor(piece)
            mask[i, : len(piece)] = True
        vectors.append(model(ids.to(device), mask.to(device)).float().cpu().numpy())
    return np.concatenate(vectors)


def retrieval_accuracy(lang):
    """Same definition as bench_teachers: nearest neighbour is the own translation, both ways."""
    own, english = tatoeba_pairs(lang)
    sim = encode(own) @ encode(english).T
    hits = np.arange(len(own))
    return float((sim.argmax(1) == hits).mean() + (sim.argmax(0) == hits).mean()) / 2


def topic_accuracy(code):
    train_x, train_y, test_x, test_y = sib200(code)
    probe = LogisticRegression(max_iter=2000).fit(encode(train_x), train_y)
    return float(probe.score(encode(test_x), test_y))


texts = tatoeba_pairs("ukr")[0] * 8
encode(texts[:256])
started = time.time()
encode(texts)
result = {
    "params_m": sum(p.numel() for p in model.parameters()) / 1e6,
    "dim": dim,
    "sentences_per_second": len(texts) / (time.time() - started),
    "tatoeba": {},
    "sib200": {},
}

for lang, code in LANGUAGES.items():
    for key, metric, arg in (("tatoeba", retrieval_accuracy, lang), ("sib200", topic_accuracy, code)):
        if key == "tatoeba" and lang == "eng":
            continue
        try:
            result[key][lang] = metric(arg)
        except Exception as error:  # a language missing from a dataset is not fatal
            print(f"  {key} {arg}: skipped ({type(error).__name__}: {str(error)[:80]})")

json.dump(result, open(out, "w", encoding="utf-8"), indent=2)
print(json.dumps(result, indent=1))
