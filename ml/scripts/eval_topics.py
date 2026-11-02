"""D.4: topic separation on our own set of 200 short posts (ml/eval/topics.tsv: 40 topics x 5 posts, 9 languages).

    python ml/scripts/eval_topics.py data runs/v4/student.pt runs/v4/onnx/student.int8.onnx ml/results/topics.json

Two scores per model, both over 40 classes (chance 0.025):
  nn   - the nearest other post (cosine) has the same topic; every topic's five posts are in
         five different languages, so a hit is always cross-lingual.
  nn_x - the same, but only posts in other languages are candidates, which removes the
         distraction of same-language posts on other topics.
  lolo - a logistic-regression probe trained on eight languages, tested on the ninth.
The posts are written by hand (no real user data exists), so read the scores as separation on
synthetic posts: 200 examples give a standard error of about 0.03.
"""

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import sentencepiece as spm
import torch
from sentence_transformers import SentenceTransformer
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.model import Student  # noqa: E402

MAX_LEN = 128
data, weights, onnx_path, out = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
rows = [line.rstrip("\n").split("\t") for line in open(Path(__file__).resolve().parents[1] / "eval" / "topics.tsv", encoding="utf-8")]
topics, languages, texts = (np.array(column) for column in zip(*rows))

processor = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))


def padded(batch):
    pieces = [p[:MAX_LEN] for p in processor.encode(batch)]
    ids = np.zeros((len(pieces), max(map(len, pieces))), dtype=np.int64)
    mask = np.zeros_like(ids)
    for i, piece in enumerate(pieces):
        ids[i, : len(piece)] = piece
        mask[i, : len(piece)] = 1
    return ids, mask


def student_pt():
    dim = np.load(data / "teacher" / "pca.npz")["components"].shape[1]
    model = Student(vocab=processor.get_piece_size(), out=dim).eval()
    model.load_state_dict(torch.load(weights, map_location="cpu"))

    def encode(batch):
        ids, mask = padded(batch)
        with torch.no_grad():
            return model(torch.from_numpy(ids), torch.from_numpy(mask).bool()).numpy()

    return encode


def student_onnx():
    session = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])

    def encode(batch):
        ids, mask = padded(batch)
        return session.run(["last_hidden_state"], {"input_ids": ids, "attention_mask": mask})[0]

    return encode


def sentence_transformer(name, prefix):
    model = SentenceTransformer(name, device="cuda" if torch.cuda.is_available() else "cpu")
    return lambda batch: model.encode([prefix + t for t in batch], normalize_embeddings=True, show_progress_bar=False)


def score(vectors):
    sim = vectors @ vectors.T
    np.fill_diagonal(sim, -np.inf)
    hit = topics[sim.argmax(1)] == topics
    nn = {"all": float(hit.mean()), **{lang: float(hit[languages == lang].mean()) for lang in sorted(set(languages))}}
    sim[languages[:, None] == languages[None, :]] = -np.inf
    nn_x = float((topics[sim.argmax(1)] == topics).mean())
    lolo = {}
    for lang in sorted(set(languages)):
        test = languages == lang
        probe = LogisticRegression(max_iter=3000, C=10).fit(vectors[~test], topics[~test])
        lolo[lang] = float(probe.score(vectors[test], topics[test]))
    lolo["all"] = float(np.mean([lolo[l] for l in set(languages)]))
    return {"nn": nn, "nn_x": nn_x, "lolo": lolo}


encoders = {
    "student-fp32": student_pt,
    "student-int8": student_onnx,
    "intfloat/multilingual-e5-small": lambda: sentence_transformer("intfloat/multilingual-e5-small", "query: "),
    "BAAI/bge-m3": lambda: sentence_transformer("BAAI/bge-m3", ""),
}
result = {"posts": len(texts), "topics": len(set(topics)), "models": {}}
for name, make in encoders.items():
    encode = make()
    vectors = np.concatenate([encode(list(texts[i : i + 64])) for i in range(0, len(texts), 64)])
    result["models"][name] = score(vectors / np.linalg.norm(vectors, axis=1, keepdims=True))
    print(f"{name}: nn {result['models'][name]['nn']['all']:.3f}, nn_x {result['models'][name]['nn_x']:.3f}, lolo {result['models'][name]['lolo']['all']:.3f}", flush=True)
    del encode
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    json.dump(result, open(out, "w", encoding="utf-8"), indent=2)
