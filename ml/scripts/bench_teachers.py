"""D.1: compare candidate teacher models on translation retrieval, topic probe and speed.

    python ml/scripts/bench_teachers.py ml/results/teachers.json [model name ...]
"""

import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
from sentence_transformers import SentenceTransformer
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.eval_data import LANGUAGES, sib200, tatoeba_pairs  # noqa: E402

# name -> text prefix the model was trained with
CANDIDATES = {
    "intfloat/multilingual-e5-small": "query: ",
    "intfloat/multilingual-e5-base": "query: ",
    "intfloat/multilingual-e5-large": "query: ",
    "sentence-transformers/LaBSE": "",
    "BAAI/bge-m3": "",
}


def encode(model, texts, prefix):
    return model.encode(
        [prefix + t for t in texts],
        batch_size=128,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )


def retrieval_accuracy(model, prefix, lang):
    """Share of sentences whose nearest neighbour is their own translation, both directions."""
    own, english = tatoeba_pairs(lang)
    a, b = encode(model, own, prefix), encode(model, english, prefix)
    sim = a @ b.T
    hits = np.arange(len(own))
    return float((sim.argmax(1) == hits).mean() + (sim.argmax(0) == hits).mean()) / 2


def topic_accuracy(model, prefix, code):
    """Accuracy of a logistic-regression probe over the embeddings (7 SIB-200 topics)."""
    train_x, train_y, test_x, test_y = sib200(code)
    probe = LogisticRegression(max_iter=2000).fit(encode(model, train_x, prefix), train_y)
    return float(probe.score(encode(model, test_x, prefix), test_y))


def speed(model, prefix):
    own, english = tatoeba_pairs("ukr")
    texts = (own + english) * 2
    encode(model, texts[:256], prefix)
    torch.cuda.synchronize()
    started = time.time()
    encode(model, texts, prefix)
    torch.cuda.synchronize()
    return len(texts) / (time.time() - started)


def run(name, prefix):
    model = SentenceTransformer(name, device="cuda", model_kwargs={"torch_dtype": torch.float16})
    result = {
        "params_m": sum(p.numel() for p in model.parameters()) / 1e6,
        "dim": model.get_sentence_embedding_dimension(),
        "sentences_per_second": speed(model, prefix),
        "tatoeba": {},
        "sib200": {},
    }

    for lang, code in LANGUAGES.items():
        for key, metric, arg in (("tatoeba", retrieval_accuracy, lang), ("sib200", topic_accuracy, code)):
            if key == "tatoeba" and lang == "eng":
                continue
            try:
                result[key][lang] = metric(model, prefix, arg)
            except Exception as error:  # a language missing from a dataset is not fatal
                print(f"  {name} {key} {arg}: skipped ({type(error).__name__}: {str(error)[:80]})")

    del model
    torch.cuda.empty_cache()
    return result


if __name__ == "__main__":
    out = sys.argv[1]
    names = sys.argv[2:] or list(CANDIDATES)
    results = {}

    for name in names:
        print(f"== {name}", flush=True)
        results[name] = run(name, CANDIDATES[name])
        mean = lambda d: sum(d.values()) / max(1, len(d))  # noqa: E731
        print(
            f"   {results[name]['params_m']:.0f}M params, {results[name]['sentences_per_second']:.0f} sent/s, "
            f"tatoeba {mean(results[name]['tatoeba']):.3f}, sib200 {mean(results[name]['sib200']):.3f}",
            flush=True,
        )
        with open(out, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
