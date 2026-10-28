"""D.5: the student's SentencePiece vocabulary as a Hugging Face tokenizer.json, plus the small
config files transformers.js needs, and a check that both produce the same token ids.

    python ml/scripts/export_tokenizer.py data <out dir>

The student takes raw SentencePiece ids with no start/end tokens, so the tokenizer adds none.
"""

import json
import sys
from pathlib import Path

import sentencepiece as spm
from sentencepiece import sentencepiece_model_pb2 as pb
from tokenizers import Regex, Tokenizer, decoders, models, normalizers, pre_tokenizers

data, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
model_file = data / "tokenizer" / "scroll.model"

proto = pb.ModelProto()
proto.ParseFromString(model_file.read_bytes())
tokenizer = Tokenizer(
    models.Unigram(
        [(p.piece, p.score) for p in proto.pieces],
        unk_id=proto.trainer_spec.unk_id,
        byte_fallback=proto.trainer_spec.byte_fallback,
    )
)
# Same steps as SentencePiece's default: NFKC-like charsmap, collapse spaces, mark word starts with ▁.
tokenizer.normalizer = normalizers.Sequence(
    [
        normalizers.Precompiled(proto.normalizer_spec.precompiled_charsmap),
        normalizers.Replace(Regex(" {2,}"), " "),
        normalizers.Strip(),
    ]
)
tokenizer.pre_tokenizer = pre_tokenizers.Metaspace(replacement="▁", prepend_scheme="always")
tokenizer.decoder = decoders.Metaspace(replacement="▁", prepend_scheme="always")
tokenizer.save(str(out / "tokenizer.json"))

unk = proto.pieces[proto.trainer_spec.unk_id].piece
(out / "tokenizer_config.json").write_text(
    json.dumps({"tokenizer_class": "PreTrainedTokenizerFast", "unk_token": unk, "pad_token": unk,
                "model_max_length": 128, "clean_up_tokenization_spaces": False}, indent=1)
)
# BERT-shaped config: transformers.js only needs a known model type to run the ONNX graph.
(out / "config.json").write_text(json.dumps({"model_type": "bert", "hidden_size": 384}, indent=1))

reference = spm.SentencePieceProcessor(model_file=str(model_file))
texts = []
for file in sorted((data / "corpus").glob("*.txt")):
    texts += [l for l in file.read_text(encoding="utf-8").split("\n") if l][-40:]
bad = [t for t in texts if reference.encode(t)[:128] != tokenizer.encode(t, add_special_tokens=False).ids[:128]]
print(f"{len(texts) - len(bad)}/{len(texts)} sentences get identical ids")
for t in bad[:5]:
    print(repr(t[:80]), reference.encode(t)[:12], tokenizer.encode(t, add_special_tokens=False).ids[:12])
