"""E.2: measure the in-browser student in a real, visible Chrome.

    python bench_browser.py <app url> <reference.json> <out.json> [chrome|firefox|webkit|android]

"android" attaches to Chrome on a phone through `adb forward tcp:9224 localabstract:chrome_devtools_remote`.
"chrome" attaches to the visible Chrome on localhost:9222 (the real browser with the user's GPU);
Firefox and WebKit are Playwright builds launched headless. Runs next to the browser (the PC's sshd forbids port forwarding) and drives it over CDP on
localhost. Starts the app's own embedder Worker, so it times what a post composer would see:
cold start (download + compile + first vector), steady-state latency, a warm second visit, and
parity with the Python reference vectors. Memory is the sum of Chrome's working sets
(PowerShell), the only view of worker memory without cross-origin isolation.
"""

import json
import statistics
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

url, reference_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
engine = sys.argv[4] if len(sys.argv) > 4 else "chrome"
PROCESS = {"chrome": "chrome", "firefox": "firefox", "webkit": "Playwright", "android": None}[engine]
reference = json.load(open(reference_path, encoding="utf-8"))

RUN = """
async ({ texts, rounds }) => {
  const worker = new Worker('/src/scripts/embedding/embedder.worker.ts', { type: 'module' });
  let id = 0;
  const embed = (text) => new Promise((resolve, reject) => {
    const mine = ++id;
    worker.onmessage = ({ data }) => data.id === mine ? (data.vector ? resolve(data.vector) : reject(data.error)) : undefined;
    worker.postMessage({ id: mine, text, kind: 'passage' });
  });
  const started = performance.now();
  const first = await embed(texts[0]);
  const coldMs = performance.now() - started;
  const vectors = [first];
  for (const t of texts.slice(1)) vectors.push(await embed(t));
  const times = [];
  for (let r = 0; r < rounds; r++) {
    for (const t of texts) {
      const t0 = performance.now();
      await embed(t);
      times.push(performance.now() - t0);
    }
  }
  worker.terminate();
  return { coldMs, vectors, times };
}
"""

ENV = """
async () => {
  const gpu = navigator.gpu ? await navigator.gpu.requestAdapter().catch(() => null) : null;
  const info = gpu ? (gpu.info || {}) : null;
  return {
    userAgent: navigator.userAgent,
    secureContext: window.isSecureContext,
    crossOriginIsolated: window.crossOriginIsolated,
    cores: navigator.hardwareConcurrency,
    deviceMemoryGB: navigator.deviceMemory ?? null,
    webgpu: info ? { vendor: info.vendor, architecture: info.architecture, description: info.description } : null,
  };
}
"""


def chrome_memory_mb():
    if PROCESS is None:
        return 0.0  # a phone: no process list here
    ps = f"(Get-Process {PROCESS} | Measure-Object WorkingSet64 -Sum).Sum / 1MB"
    return round(float(subprocess.check_output(["powershell", "-NoProfile", "-Command", ps]).decode().strip().replace(",", ".")), 1)


def percentile(values, p):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * p))]


def visit(browser, label, clear=False):
    # Chrome: the open window's own context; the others: a fresh context per visit (own cache), so
    # the "warm" visit of those engines only reuses what the server's HTTP caching allows.
    context = browser.contexts[0] if engine in ("chrome", "android") else browser.new_context()
    # A phone browser cannot open pages over CDP the same way: reuse its open tab.
    page = context.pages[0] if engine == "android" and context.pages else context.new_page()
    if clear and engine in ("chrome", "android"):
        # A truly cold start: drop the HTTP cache and the Cache API storage of the app's origin.
        session = context.new_cdp_session(page)
        session.send("Network.clearBrowserCache")
        session.send("Storage.clearDataForOrigin", {"origin": url.rstrip("/"), "storageTypes": "all"})
    page.goto(url, wait_until="load")
    before = chrome_memory_mb()
    result = page.evaluate(RUN, {"texts": [r["text"] for r in reference], "rounds": 8})
    after = chrome_memory_mb()
    cosines = [sum(a * b for a, b in zip(v, r["vector"])) for v, r in zip(result["vectors"], reference)]
    summary = {
        "visit": label,
        "cold_ms": round(result["coldMs"]),
        "latency_ms": {
            "median": round(statistics.median(result["times"]), 1),
            "p95": round(percentile(result["times"], 0.95), 1),
            "max": round(max(result["times"]), 1),
            "n": len(result["times"]),
        },
        "parity_cosine_min": round(min(cosines), 4),
        "memory_mb": {"before": before, "after": after},
    }
    env = page.evaluate(ENV)
    if engine != "android":
        page.close()
    return summary, env


with sync_playwright() as p:
    browser = (
        p.chromium.connect_over_cdp({"chrome": "http://127.0.0.1:9222", "android": "http://127.0.0.1:9224"}[engine])
        if engine in ("chrome", "android")
        else getattr(p, engine).launch()
    )
    version = browser.version
    first, env = visit(browser, "cold (empty cache)", clear=True)
    second, _ = visit(browser, "warm (second visit)")
    report = {"engine": engine, "browser": version, "env": env, "visits": [first, second], "app": url, "at": time.strftime("%Y-%m-%d %H:%M")}
    json.dump(report, open(out, "w", encoding="utf-8"), indent=2)
    print(json.dumps(report, indent=1, ensure_ascii=False))
