"""Write the English side of every pair of <extra>/pairs to <extra>/pairs_en/<code>.txt, in order,
so embed_teacher.py can embed it."""

import sys
from pathlib import Path

extra = Path(sys.argv[1])
(extra / "pairs_en").mkdir(exist_ok=True)
for file in sorted((extra / "pairs").glob("*.tsv")):
    lines = [l.partition("\t")[2] for l in file.read_text(encoding="utf-8").split("\n") if l]
    (extra / "pairs_en" / file.name.replace(".tsv", ".txt")).write_text("\n".join(lines) + "\n", encoding="utf-8")
