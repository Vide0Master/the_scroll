"""D.4 follow-up: more text for weak languages and translation pairs, to fix what Wikipedia alone could not.

    python ml/scripts/prepare_extra.py <out dir> [--only uk,...] [--pairs N] [--offset N]

Writes <out>/mono/<code>.txt (FineWeb-2 sentences in the language's own script, Indic and
South-East Asian languages) and <out>/pairs/<code>.tsv (OPUS-100 train pairs: sentence in the
language, tab, its English translation). Skips a language that already has its file, so a
dropped run continues where it stopped. --only limits the run to some languages, --pairs sets
the pairs per language and --offset skips that many OPUS-100 rows first, so a later run does not
repeat the pairs of an earlier one.
"""

import argparse
import sys
from pathlib import Path

from datasets import load_dataset

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from prepare_corpus import sentences  # noqa: E402
from scroll_ml.languages import LANGUAGES  # noqa: E402

# FineWeb-2 config per Wikipedia code; Nepali is `npi` there.
FINEWEB = {
    "hi": "hin_Deva", "mr": "mar_Deva", "ne": "npi_Deva", "bn": "ben_Beng", "as": "asm_Beng",
    "pa": "pan_Guru", "gu": "guj_Gujr", "or": "ory_Orya", "ta": "tam_Taml", "te": "tel_Telu",
    "kn": "kan_Knda", "ml": "mal_Mlym", "si": "sin_Sinh", "my": "mya_Mymr", "km": "khm_Khmr",
    "uk": "ukr_Cyrl",
}
MONO_PER_LANGUAGE = 30_000
PAIRS_PER_LANGUAGE = 10_000
MAX_DOCS = 60_000


def mono(code: str, config: str) -> list[str]:
    docs = load_dataset("HuggingFaceFW/fineweb-2", config, split="train", streaming=True)
    seen: set[str] = set()
    for number, doc in enumerate(docs):
        seen.update(sentences(doc["text"], code))
        if len(seen) >= MONO_PER_LANGUAGE or number >= MAX_DOCS:
            break
    return sorted(seen, key=hash)[:MONO_PER_LANGUAGE]


def pairs(code: str, count: int, offset: int) -> list[tuple[str, str]]:
    # The dataset names a pair alphabetically ("en-hi", "bn-en"); try both orders.
    for name in (f"{code}-en", f"en-{code}"):
        try:
            data = load_dataset("Helsinki-NLP/opus-100", name, split="train")
        except Exception:
            continue
        rows = [t["translation"] for t in data.select(range(min(offset, len(data)), min(offset + count * 2, len(data))))]
        found = [(r[code], r["en"]) for r in rows if 25 <= len(r[code]) <= 300 and r["en"] != r[code]]
        return found[:count]
    raise FileNotFoundError(f"no opus-100 pair for {code}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("out")
    parser.add_argument("--only", default="")
    parser.add_argument("--pairs", type=int, default=PAIRS_PER_LANGUAGE)
    parser.add_argument("--offset", type=int, default=0)
    args = parser.parse_args()
    out = Path(args.out)
    only = set(filter(None, args.only.split(",")))
    (out / "mono").mkdir(parents=True, exist_ok=True)
    (out / "pairs").mkdir(parents=True, exist_ok=True)

    for code, config in FINEWEB.items():
        if only and code not in only:
            continue
        path = out / "mono" / f"{code}.txt"
        if path.exists():
            continue
        try:
            lines = mono(code, config)
        except Exception as error:
            print(f"mono {code}: skipped ({type(error).__name__}: {str(error)[:100]})", flush=True)
            continue
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"mono {code}: {len(lines)} sentences", flush=True)

    for code in LANGUAGES:
        path = out / "pairs" / f"{code}.tsv"
        if code == "en" or path.exists() or (only and code not in only):
            continue
        try:
            found = pairs(code, args.pairs, args.offset)
        except Exception as error:
            print(f"pairs {code}: skipped ({type(error).__name__}: {str(error)[:100]})", flush=True)
            continue
        # Tabs and newlines inside a sentence would break the format.
        path.write_text(
            "\n".join(f"{a.replace(chr(9), ' ')}\t{b.replace(chr(9), ' ')}" for a, b in found if "\n" not in a + b) + "\n",
            encoding="utf-8",
        )
        print(f"pairs {code}: {len(found)} pairs", flush=True)
    print("done", flush=True)
