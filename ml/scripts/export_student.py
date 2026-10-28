"""D.5: export the student to ONNX (fp32 and dynamic int8) and check both against the PyTorch model.

    python ml/scripts/export_student.py data runs/v1/student.pt runs/v1/onnx
"""

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import sentencepiece as spm
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.eval_data import tatoeba_pairs  # noqa: E402
from scroll_ml.model import Student  # noqa: E402

MAX_LEN = 128

data, weights, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
processor = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))
dim = np.load(data / "teacher" / "pca.npz")["components"].shape[1]
model = Student(vocab=processor.get_piece_size(), out=dim).eval()
model.load_state_dict(torch.load(weights, map_location="cpu"))



class Exported(torch.nn.Module):
    """Names and dtypes transformers.js feature-extraction expects: an int64 attention mask in,
    the finished sentence vector out as `last_hidden_state` (used with pooling 'none')."""

    def __init__(self, student):
        super().__init__()
        self.student = student

    def forward(self, input_ids, attention_mask):
        return self.student(input_ids, attention_mask != 0)


exported = Exported(model).eval()
ids = torch.randint(1, 1000, (2, 16))
mask = torch.ones(2, 16, dtype=torch.long)
batch_dim, length_dim = torch.export.Dim("batch"), torch.export.Dim("length", max=MAX_LEN)
# The legacy tracer bakes the example batch/length into the attention reshapes; the dynamo exporter keeps them symbolic.
torch.onnx.export(
    exported, (ids, mask), out / "student.onnx", input_names=["input_ids", "attention_mask"],
    output_names=["last_hidden_state"],
    dynamic_shapes={"input_ids": {0: batch_dim, 1: length_dim}, "attention_mask": {0: batch_dim, 1: length_dim}},
    dynamo=True,
)
quantize_dynamic(out / "student.onnx", out / "student.int8.onnx", weight_type=QuantType.QInt8)


def batch(texts):
    pieces = [p[:MAX_LEN] for p in processor.encode(texts)]
    longest = max(len(p) for p in pieces)
    arr = np.zeros((len(pieces), longest), dtype=np.int64)
    valid = np.zeros((len(pieces), longest), dtype=np.int64)
    for i, piece in enumerate(pieces):
        arr[i, : len(piece)] = piece
        valid[i, : len(piece)] = 1
    return arr, valid


texts = tatoeba_pairs("ukr")[0][:200] + tatoeba_pairs("deu")[0][:200]
arr, valid = batch(texts)
with torch.no_grad():
    reference = model(torch.from_numpy(arr), torch.from_numpy(valid) != 0).numpy()

report = {}
for name in ("student.onnx", "student.int8.onnx"):
    session = ort.InferenceSession(str(out / name), providers=["CPUExecutionProvider"])
    got = session.run(None, {"input_ids": arr, "attention_mask": valid})[0]
    cosine = (got * reference).sum(1)
    report[name] = {
        "mb": round((out / name).stat().st_size / 1e6, 1),
        "cosine_to_pytorch_mean": float(cosine.mean()),
        "cosine_to_pytorch_min": float(cosine.min()),
    }
print(json.dumps(report, indent=1))
json.dump(report, open(out / "export.json", "w"), indent=1)
