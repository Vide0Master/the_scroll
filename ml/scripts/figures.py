"""G.1: charts of the results as plain SVG (no plotting library needed).

    python ml/scripts/figures.py

Reads ml/results/*.json, writes ml/results/figures/*.svg.
"""

import json
from pathlib import Path

results = Path(__file__).resolve().parents[1] / "results"
out = results / "figures"
out.mkdir(exist_ok=True)
COLORS = ["#2a6fdb", "#e08a1e", "#3a9d5d", "#8a5cc8"]


def grouped_bars(path, title, categories, series, ymax=1.0, ylabel=""):
    """series: {name: [value per category]}; values drawn as bars with their number on top."""
    width, height, left, bottom, top = 760, 380, 60, 70, 50
    plot_w, plot_h = width - left - 20, height - bottom - top
    group = plot_w / len(categories)
    bar = group * 0.8 / len(series)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" font-family="sans-serif" font-size="12">',
        f'<rect width="{width}" height="{height}" fill="white"/>',
        f'<text x="{width / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold">{title}</text>',
    ]
    for tick in range(0, 6):
        value = ymax * tick / 5
        y = top + plot_h - plot_h * tick / 5
        parts.append(f'<line x1="{left}" x2="{width - 20}" y1="{y}" y2="{y}" stroke="#ddd"/>')
        parts.append(f'<text x="{left - 6}" y="{y + 4}" text-anchor="end">{value:g}</text>')
    if ylabel:
        parts.append(f'<text x="14" y="{top + plot_h / 2}" transform="rotate(-90 14 {top + plot_h / 2})" text-anchor="middle">{ylabel}</text>')
    for c, category in enumerate(categories):
        x0 = left + c * group + group * 0.1
        for s, (name, values) in enumerate(series.items()):
            h = plot_h * min(values[c], ymax) / ymax
            x = x0 + s * bar
            parts.append(f'<rect x="{x:.1f}" y="{top + plot_h - h:.1f}" width="{bar - 2:.1f}" height="{h:.1f}" fill="{COLORS[s]}"/>')
            parts.append(f'<text x="{x + (bar - 2) / 2:.1f}" y="{top + plot_h - h - 4:.1f}" text-anchor="middle" font-size="10">{values[c]:.2f}</text>')
        parts.append(f'<text x="{left + c * group + group / 2:.1f}" y="{top + plot_h + 16}" text-anchor="middle">{category}</text>')
    for s, name in enumerate(series):
        step = plot_w / len(series)
        parts.append(f'<rect x="{left + s * step:.0f}" y="{height - 26}" width="12" height="12" fill="{COLORS[s]}"/>')
        parts.append(f'<text x="{left + s * step + 17:.0f}" y="{height - 16}" font-size="10">{name}</text>')
    parts.append("</svg>")
    (out / path).write_text("\n".join(parts), encoding="utf-8")


# 1. Models on the three retrieval/separation measures.
opus = json.load(open(results / "opus_test_v4.json"))["models"]
topics = json.load(open(results / "topics.json"))["models"]
names = {
    "student-int8": "student (int8, 24 MB)",
    "intfloat/multilingual-e5-small": "e5-small",
    "BAAI/bge-m3": "bge-m3 (teacher)",
}
grouped_bars(
    "models.svg",
    "Student against baselines (higher is better)",
    ["OPUS-100 test retrieval", "40 topics, other-language nn", "40 topics, leave-one-language-out"],
    {
        label: [
            sum(opus[key].values()) / len(opus[key]),
            topics[key if key in topics else "student-int8"]["nn_x"],
            topics[key if key in topics else "student-int8"]["lolo"]["all"],
        ]
        for key, label in names.items()
    },
)

# 2. Browser latency.
browser = json.load(open(results / "browser.json"))["engines"]
labels, medians, colds = [], [], []
for engine, data in browser.items():
    if not isinstance(data, dict) or "visits" not in data:
        continue
    cold = data["visits"][0]
    labels.append(f"{engine}")
    medians.append(cold["latency_ms"]["median"])
    colds.append(cold["cold_ms"] / 100)
grouped_bars(
    "browsers.svg",
    "Student in the browser: median ms per vector, and cold start in 100 ms",
    labels,
    {"median ms per vector": medians, "cold start (x100 ms)": colds},
    ymax=max(medians + colds) * 1.15,
    ylabel="ms",
)

# 3. One interest vector against several (B.5).
profile = json.load(open(results / "profile.json"))["scenarios"]
scenarios = list(profile)
grouped_bars(
    "profile.svg",
    "Held-out posts of the person's themes found in 30 results",
    scenarios,
    {
        "one vector: mean": [profile[s]["single"]["recallPerTheme"] for s in scenarios],
        "several vectors: mean": [profile[s]["multi"]["recallPerTheme"] for s in scenarios],
        "one vector: weakest theme": [profile[s]["single"]["weakestTheme"] for s in scenarios],
        "several: weakest theme": [profile[s]["multi"]["weakestTheme"] for s in scenarios],
    },
)
print("wrote", *sorted(p.name for p in out.glob("*.svg")))
