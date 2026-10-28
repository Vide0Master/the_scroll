"""D.2: sample sentences of Wikipedia in many languages, one text file per language.

    python ml/scripts/prepare_corpus.py <out dir> <sentences per language> [language code ...]

Wikipedia is streamed, so only the start of each language's dump is read. Sentences are
unlabelled: the student learns to copy the teacher's vector for them, whatever the language.
"""

import re
import sys
import unicodedata
from pathlib import Path

from datasets import load_dataset

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.languages import LANGUAGES, native_share  # noqa: E402

DUMP = "20231101"
MIN_CHARS, MAX_CHARS = 25, 300
# Ends of sentences in the scripts we meet; scripts without spaces also split with no space after.
SPLIT = re.compile(r"(?<=[.!?։።።。！？।॥۔؟])\s+|(?<=[。！？])|\n+")


def sentences(text: str, code: str):
    for part in SPLIT.split(text):
        part = " ".join(part.split())
        # Vowel signs of Indic, Thai and Khmer scripts are marks (category M), not letters.
        letters = sum(c.isalpha() or unicodedata.category(c)[0] == "M" for c in part)

        if (
            MIN_CHARS <= len(part) <= MAX_CHARS
            and letters >= 0.6 * len(part)
            and native_share(part, code) >= 0.8
        ):
            yield part


def sample(code: str, target: int, max_articles: int = 200_000) -> list[str]:
    articles = load_dataset("wikimedia/wikipedia", f"{DUMP}.{code}", split="train", streaming=True)
    seen: set[str] = set()

    for number, article in enumerate(articles):
        for sentence in sentences(article["text"], code):
            seen.add(sentence)

        if len(seen) >= target * 2 or number >= max_articles:
            break

    # Spread over the whole stretch read instead of taking only the first articles' sentences.
    ordered = sorted(seen, key=hash)
    return ordered[:target]


if __name__ == "__main__":
    out, target = Path(sys.argv[1]), int(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)

    for code in sys.argv[3:] or LANGUAGES:
        path = out / f"{code}.txt"

        if path.exists():
            continue

        try:
            lines = sample(code, target)
        except Exception as error:
            print(f"{code}: skipped ({type(error).__name__}: {str(error)[:100]})", flush=True)
            continue

        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"{code}: {len(lines)} sentences", flush=True)
