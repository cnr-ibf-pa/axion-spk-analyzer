"""Compare the correlation (STTC) computed by mea_pipeline.html (dumped by dump_page_corr.js) with correlation.py.
   node dump_page_corr.js .. recording.spk /tmp/corr.json [exclude]
   python compare_correlation.py recording.spk /tmp/corr.json [exclude]      (exclude: all, isin, group or recruit)"""
import json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "python"))
from axion_spk import read_spk
from correlation import correlation

spk, js = sys.argv[1], sys.argv[2]
excl = sys.argv[3] if len(sys.argv) > 3 else "all"
page = json.load(open(js))
n_sur = next(iter(page.values()), {}).get("nSur", 19)   # the number of surrogates the page dump used
py = {w: r for w, r in correlation(read_spk(spk), exclude=excl, n_sur=n_sur).items()}
bad, worst, n_pairs, n_sig = [], 0.0, 0, 0
def close(a, b, what):
    global worst
    if a is None or (isinstance(b, float) and math.isnan(b)):
        if not (a is None and isinstance(b, float) and math.isnan(b)): bad.append(f"{what}: page {a} python {b}")
        return
    d = abs(a - b); worst = max(worst, d)
    if d > 1e-9: bad.append(f"{what}: page {a} python {b}")
if set(page) != set(py): bad.append(f"wells differ: page {sorted(page)} python {sorted(py)}")
for w in sorted(set(page) & set(py)):
    p, q = page[w], py[w]
    if p["spikes"] != q["spikes"]: bad.append(f"{w}: spike counts differ")
    if len(p["pairs"]) != len(q["pairs"]): bad.append(f"{w}: {len(p['pairs'])} vs {len(q['pairs'])} pairs"); continue
    for x, y in zip(p["pairs"], q["pairs"]):
        what = f"{w} {x[0]}-{x[1]}"
        if (x[0], x[1]) != (y["a"], y["b"]): bad.append(f"{what}: electrodes differ"); break
        close(x[2], y["dist"], what + " distance"); close(x[3], y["sttc"], what + " STTC"); close(x[4], y["null_max"], what + " surrogate max")
        close(x[6], y["cpeak"], what + " C_peak"); close(x[7], y["cpeak_lag"], what + " C_peak lag")
        if x[5] != y["sig"]: bad.append(f"{what}: correlated page {x[5]} python {y['sig']}")
        n_pairs += 1; n_sig += y["sig"]
    for k, kk in [("pairs", "pairs"), ("median", "median"), ("mean", "mean"), ("pctSig", "pct_sig"), ("near", "near"), ("far", "far"), ("cpeakMean", "cpeak_mean"), ("cpeakMedian", "cpeak_median")]:
        close(p["summary"][k], q["summary"][kk], f"{w} {k}")
print(f"{os.path.basename(spk)}: {len(py)} wells, {n_pairs} pairs ({n_sig} correlated), network bursts left out: {excl}, {n_sur} surrogates")
print(f"  largest absolute difference {worst:.2e}")
print("  RESULT:", "IDENTICAL (correlated pairs exact, values within 1e-9)" if not bad else f"{len(bad)} DIFFERENCES: " + "; ".join(bad[:5]))
