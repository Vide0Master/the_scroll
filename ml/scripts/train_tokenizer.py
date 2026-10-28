"""D.2: one SentencePiece vocabulary for all corpus languages, trained on a balanced sample.

    python ml/scripts/train_tokenizer.py <corpus dir> <out dir> [vocab size] [sentences per language]

Every language contributes the same number of sentences (fewer where it has fewer), so large
languages do not take the whole vocabulary. Byte fallback keeps rare characters representable.
Prints tokens per sentence for each language: a language far above the others is split too finely.
"""

import sys
from pathlib import Path

import sentencepiece as spm

if __name__ == "__main__":
    corpus, out = Path(sys.argv[1]), Path(sys.argv[2])
    vocab = int(sys.argv[3]) if len(sys.argv) > 3 else 48_000
    per_language = int(sys.argv[4]) if len(sys.argv) > 4 else 20_000
    out.mkdir(parents=True, exist_ok=True)

    sample = out / "train.txt"
    with open(sample, "w", encoding="utf-8") as f:
        for file in sorted(corpus.glob("*.txt")):
            lines = [l for l in file.read_text(encoding="utf-8").split("\n") if l]
            f.write("\n".join(lines[:per_language]) + "\n")

    spm.SentencePieceTrainer.train(
        input=str(sample),
        model_prefix=str(out / "scroll"),
        vocab_size=vocab,
        model_type="unigram",
        character_coverage=0.9995,
        byte_fallback=True,
        normalization_rule_name="nmt_nfkc",
        shuffle_input_sentence=True,
        input_sentence_size=2_000_000,
        num_threads=8,
    )

    processor = spm.SentencePieceProcessor(model_file=str(out / "scroll.model"))
    print("tokens per sentence:")
    for file in sorted(corpus.glob("*.txt")):
        lines = [l for l in file.read_text(encoding="utf-8").split("\n") if l][:500]
        lengths = [len(ids) for ids in processor.encode(lines)]
        print(f"  {file.stem}: {sum(lengths) / len(lengths):.1f}")
