"""The ~100 languages of the corpus: the languages XLM-R (and so bge-m3) was trained on.

Codes are Wikipedia language codes; they also name the corpus files.
"""

LANGUAGES = (
    "af am ar as az be bg bn br bs ca cs cy da de el en eo es et eu fa fi fr fy ga gd gl gu ha he "
    "hi hr hu hy id is it ja jv ka kk km kn ko ku ky la lo lt lv mg mk ml mn mr ms my ne nl no om "
    "or pa pl ps pt ro ru sa sd si sk sl so sq sr su sv sw ta te th tl tr ug uk ur uz vi xh yi zh"
).split()

# Unicode block of the native script for languages whose Wikipedia is full of Latin fragments
# (references, titles, infoboxes). Other languages are not checked.
NATIVE_RANGE = {
    "hi": (0x0900, 0x097F), "mr": (0x0900, 0x097F), "ne": (0x0900, 0x097F),
    "bn": (0x0980, 0x09FF), "as": (0x0980, 0x09FF), "pa": (0x0A00, 0x0A7F),
    "gu": (0x0A80, 0x0AFF), "or": (0x0B00, 0x0B7F), "ta": (0x0B80, 0x0BFF),
    "te": (0x0C00, 0x0C7F), "kn": (0x0C80, 0x0CFF), "ml": (0x0D00, 0x0D7F),
    "si": (0x0D80, 0x0DFF), "my": (0x1000, 0x109F), "km": (0x1780, 0x17FF),
}


def native_share(text: str, code: str) -> float:
    """Share of letters in the language's own script; 1.0 for languages that are not checked.
    Vowel signs are not `isalpha`, so characters inside the block count as native regardless."""
    if code not in NATIVE_RANGE:
        return 1.0
    low, high = NATIVE_RANGE[code]
    native = sum(low <= ord(c) <= high for c in text)
    other = sum(c.isalpha() and not low <= ord(c) <= high for c in text)
    return native / max(1, native + other)
