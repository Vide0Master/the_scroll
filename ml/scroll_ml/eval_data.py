"""Small multilingual evaluation sets: Tatoeba translation pairs and SIB-200 topic classification."""

from datasets import load_dataset

# One language of each kind: large, medium, small and very small text resources.
# (Tatoeba code, SIB-200 code); a pair missing from a dataset is skipped with a note.
LANGUAGES = {
    "eng": "eng_Latn",
    "ukr": "ukr_Cyrl",
    "rus": "rus_Cyrl",
    "deu": "deu_Latn",
    "fra": "fra_Latn",
    "spa": "spa_Latn",
    "cmn": "zho_Hans",
    "ara": "arb_Arab",
    "hin": "hin_Deva",
    "swh": "swh_Latn",
    "amh": "amh_Ethi",
    "yor": "yor_Latn",
}


def tatoeba_pairs(lang: str):
    """(sentences in `lang`, their English translations); 1000 pairs, test split."""
    data = load_dataset("mteb/tatoeba-bitext-mining", f"{lang}-eng", split="test")
    return list(data["sentence1"]), list(data["sentence2"])


def sib200(code: str):
    """(train texts, train labels, test texts, test labels) of one SIB-200 language."""
    data = load_dataset("Davlan/sib200", code)
    return (
        list(data["train"]["text"]),
        list(data["train"]["category"]),
        list(data["test"]["text"]),
        list(data["test"]["category"]),
    )
