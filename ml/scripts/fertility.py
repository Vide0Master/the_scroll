"""D.4: tokens per character of the student vocabulary against the teacher's, per corpus language.

    python ml/scripts/fertility.py data ml/results/fertility.json

A language where the student needs far more tokens than the teacher for the same text is split
too finely (short effective context, weak table rows). Also prints the share of Latin letters in
each corpus: a high share in a non-Latin language means the corpus is contaminated.
"""

import json
import sys
from pathlib import Path

import sentencepiece as spm
from transformers import AutoTokenizer

SAMPLE = 2000

data, out = Path(sys.argv[1]), sys.argv[2]
student = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))
teacher = AutoTokenizer.from_pretrained("BAAI/bge-m3")

rows = {}
for file in sorted((data / "corpus").glob("*.txt")):
    lines = [l for l in file.read_text(encoding="utf-8").split("\n") if l]
    sample = lines[-SAMPLE:]
    chars = sum(len(l) for l in sample)
    letters = [c for l in sample for c in l if c.isalpha()]
    rows[file.stem] = {
        "sentences": len(lines),
        "student_tokens_per_char": sum(len(p) for p in student.encode(sample)) / chars,
        "teacher_tokens_per_char": sum(len(p) for p in teacher(sample, add_special_tokens=False)["input_ids"]) / chars,
        "latin_share": sum(c.isascii() for c in letters) / max(1, len(letters)),
    }
    rows[file.stem]["ratio"] = rows[file.stem]["student_tokens_per_char"] / rows[file.stem]["teacher_tokens_per_char"]

json.dump(rows, open(out, "w", encoding="utf-8"), indent=1)
print(f"{'lang':5} {'sents':>8} {'stud':>6} {'teach':>6} {'ratio':>6} {'latin':>6}")
for lang, r in sorted(rows.items(), key=lambda kv: -kv[1]["ratio"]):
    print(
        f"{lang:5} {r['sentences']:8d} {r['student_tokens_per_char']:6.3f} "
        f"{r['teacher_tokens_per_char']:6.3f} {r['ratio']:6.2f} {r['latin_share']:6.2f}"
    )
