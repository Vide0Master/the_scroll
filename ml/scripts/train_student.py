"""D.3: train the student to copy the teacher's (projected) vectors.

    python ml/scripts/train_student.py <data dir> <out dir> [--epochs N] [--batch N] [--lr X] [--max-steps N]

<data dir> holds teacher/index.tsv, teacher/targets.npy and tokenizer/scroll.model. 100 sentences
per language are held out; after each epoch the mean cosine to the target is printed per language
and saved with a checkpoint.
"""

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import sentencepiece as spm
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scroll_ml.model import Student  # noqa: E402

MAX_LEN = 128
HELD_OUT = 100

parser = argparse.ArgumentParser()
parser.add_argument("data")
parser.add_argument("out")
parser.add_argument("--epochs", type=int, default=5)
parser.add_argument("--batch", type=int, default=256)
parser.add_argument("--lr", type=float, default=5e-4)
parser.add_argument("--max-steps", type=int, default=0)
parser.add_argument("--init", help="start from these student weights (fresh optimizer), for fine-tuning on changed data")
parser.add_argument("--resume", action="store_true", help="continue from <out>/ckpt.pt")
args = parser.parse_args()

if sys.platform == "win32":
    import ctypes

    # A run takes hours and Windows sleeps an idle session, killing the SSH link (it did once);
    # ES_CONTINUOUS | ES_SYSTEM_REQUIRED holds only while this process lives.
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)

data, out = Path(args.data), Path(args.out)
out.mkdir(parents=True, exist_ok=True)

codes, texts = [], []
with open(data / "teacher" / "index.tsv", encoding="utf-8") as f:
    for line in f:
        code, _, text = line.rstrip("\n").partition("\t")
        codes.append(code)
        texts.append(text)

processor = spm.SentencePieceProcessor(model_file=str(data / "tokenizer" / "scroll.model"))
print(f"tokenising {len(texts)} sentences", flush=True)
ids = np.zeros((len(texts), MAX_LEN), dtype=np.int32)
lengths = np.zeros(len(texts), dtype=np.int32)
for start in range(0, len(texts), 100_000):
    for i, piece in enumerate(processor.encode(texts[start : start + 100_000]), start):
        piece = piece[:MAX_LEN]
        ids[i, : len(piece)] = piece
        lengths[i] = len(piece)

targets = np.load(data / "teacher" / "targets.npy", mmap_mode="r")
targets = torch.from_numpy(np.array(targets))

# The last HELD_OUT sentences of each language are never trained on.
held, train = [], []
last = {}
for i, code in enumerate(codes):
    last[code] = i
held_set = set()
for code, end in last.items():
    held_set.update(range(max(0, end - HELD_OUT + 1), end + 1))
train = np.array([i for i in range(len(codes)) if i not in held_set])
held = np.array(sorted(held_set))

device = "cuda"
model = Student(vocab=processor.get_piece_size(), out=targets.shape[1]).to(device)
print(f"{sum(p.numel() for p in model.parameters()) / 1e6:.1f}M parameters", flush=True)

steps_per_epoch = len(train) // args.batch
total = args.max_steps or steps_per_epoch * args.epochs
optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
warmup = min(2000, total // 10)
schedule = torch.optim.lr_scheduler.LambdaLR(
    optimizer,
    lambda s: min(1, (s + 1) / warmup) * 0.5 * (1 + math.cos(math.pi * min(1, s / total))),
)


def batch_of(rows):
    longest = int(lengths[rows].max())
    batch_ids = torch.from_numpy(ids[rows, :longest]).long().to(device)
    mask = torch.arange(longest, device=device)[None] < torch.from_numpy(lengths[rows]).to(device)[:, None]
    return batch_ids, mask, targets[rows].float().to(device)


@torch.no_grad()
def evaluate():
    model.eval()
    cosines = []
    for start in range(0, len(held), 512):
        rows = held[start : start + 512]
        batch_ids, mask, target = batch_of(rows)
        with torch.autocast(device, dtype=torch.bfloat16):
            cosines.append((model(batch_ids, mask).float() * target).sum(-1).cpu())
    model.train()
    cosine = torch.cat(cosines).numpy()
    per_language = {}
    for code, value in zip(np.array(codes)[held], cosine):
        per_language.setdefault(code, []).append(float(value))
    return {code: sum(v) / len(v) for code, v in per_language.items()}


start_epoch, step = 0, 0
if args.init:
    model.load_state_dict(torch.load(args.init, map_location=device))
if args.resume and (out / "ckpt.pt").exists():
    state = torch.load(out / "ckpt.pt", map_location=device)
    model.load_state_dict(state["model"])
    optimizer.load_state_dict(state["optimizer"])
    schedule.load_state_dict(state["schedule"])
    start_epoch, step = state["epoch"] + 1, state["step"]
    print(f"resuming after epoch {state['epoch']}", flush=True)

first_step, started = step, time.time()
model.train()

for epoch in range(start_epoch, args.epochs):
    order = np.random.default_rng(epoch).permutation(train)
    for i in range(steps_per_epoch):
        batch_ids, mask, target = batch_of(order[i * args.batch : (i + 1) * args.batch])
        with torch.autocast(device, dtype=torch.bfloat16):
            prediction = model(batch_ids, mask)
        loss = 1 - (prediction.float() * target).sum(-1).mean()
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        schedule.step()
        step += 1

        if step % 200 == 0:
            speed = (step - first_step) * args.batch / (time.time() - started)
            print(f"epoch {epoch} step {step}/{total} loss {loss.item():.4f} {speed:.0f} sent/s", flush=True)

        if args.max_steps and step >= args.max_steps:
            break

    scores = evaluate()
    worst = sorted(scores.items(), key=lambda kv: kv[1])[:5]
    print(
        f"== epoch {epoch}: held-out cosine {sum(scores.values()) / len(scores):.4f}, "
        f"worst {[(c, round(v, 3)) for c, v in worst]}",
        flush=True,
    )
    torch.save(model.state_dict(), out / "student.pt")
    torch.save(
        {
            "model": model.state_dict(),
            "optimizer": optimizer.state_dict(),
            "schedule": schedule.state_dict(),
            "epoch": epoch,
            "step": step,
        },
        out / "ckpt.pt",
    )
    (out / "metrics.json").write_text(json.dumps({"epoch": epoch, "cosine": scores}, indent=1))

    if args.max_steps and step >= args.max_steps:
        break

print("done", flush=True)
