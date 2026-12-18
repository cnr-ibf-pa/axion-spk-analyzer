"""
correlation.py - correlation between the active electrodes of each well of an Axion .spk file, with the same
definitions as the "Correlation" panel of mea_pipeline.html (written independently, with numpy).

Spike time tiling coefficient (STTC; Cutts & Eglen 2014, J Neurosci 34:14288, doi:10.1523/JNEUROSCI.2767-14.2014)
of electrodes A and B, in the period [a, a + T] minus the left-out intervals X (network bursts, or none):
  T_A = |union of [t - dt, t + dt] over the spikes t of A, clipped to [a, a + T], minus X| / |[a, a + T] minus X|
  P_A = fraction of the spikes of A with a spike of B within +-dt (|t_A - t_B| <= dt)
  STTC = 1/2 [ (P_A - T_B) / (1 - P_A T_B) + (P_B - T_A) / (1 - P_B T_A) ]   (undefined when a denominator is 0)
Spikes inside X (bounds included) are left out of both trains.
Significance: K surrogates; in each, every spike of every train is moved by (2u - 1) w, u from mulberry32(seed)
(uniform in [0, 1), drawn surrogate by surrogate, train by train, spike by spike), reflected at the period's edges,
then the spikes inside X are left out again. A pair is correlated when its STTC is larger than the STTC of each of the K surrogates.
Distance: between the electrodes' positions on the well's grid, in electrode spacings.
Cross-correlation peak (Chiappalone et al. 2006; Zanini et al. 2026), on the same trains (spikes inside X left out):
lags d = t_B - t_A of every pair of spikes with -W <= d < W, counted in 2K bins [-W + k b, -W + (k+1) b),
K = round(W / b), divided by sqrt(N_A N_B). C_peak = the largest bin (the first of equal bins), at the lag of its
centre (-W + (k + 1/2) b). Defaults W = 150 ms, b = 5 ms.

    python correlation.py recording.spk [--dt 10] [--jitter 50] [--surrogates 19] [--exclude all|isin|group|recruit]
"""
from __future__ import annotations

import argparse
import math

import numpy as np

from firing_stats import DEFAULTS as FS_DEFAULTS, firing_stats
from network_bursts import well_network_bursts

DEFAULTS = dict(dt=0.010, jitter=0.050, n_sur=19, seed=1, cc_w=0.150, cc_b=0.005)


def mulberry32(seed):
    s = seed & 0xFFFFFFFF
    def imul(x, y):
        return (x * y) & 0xFFFFFFFF
    def nxt():
        nonlocal s
        s = (s + 0x6D2B79F5) & 0xFFFFFFFF
        z = s
        z = imul(z ^ (z >> 15), z | 1)
        z ^= (z + imul(z ^ (z >> 7), z | 61)) & 0xFFFFFFFF
        return ((z ^ (z >> 14)) & 0xFFFFFFFF) / 4294967296
    return nxt


def outside(t, X):
    if not len(X):
        return t
    X = np.asarray(X, float)
    k = np.searchsorted(X[:, 1], t, side="left")          # first interval ending at or after t
    inside = (k < len(X)) & (X[np.minimum(k, len(X) - 1), 0] <= t)
    return t[~inside]


def jitter(t, w, a, T, rnd):
    u = np.array([rnd() for _ in range(len(t))])
    x = t + (2 * u - 1) * w
    b = a + T
    x = np.where(x < a, 2 * a - x, x)
    x = np.where(x > b, 2 * b - x, x)
    return np.sort(np.clip(x, a, b))


def merged(lo, hi):
    out = []
    for l, h in zip(lo, hi):
        if h <= l:
            continue
        if out and l <= out[-1][1]:
            out[-1][1] = max(out[-1][1], h)
        else:
            out.append([l, h])
    return out


def overlap(p, q):
    s = 0.0
    for l1, h1 in p:
        for l2, h2 in q:
            s += max(0.0, min(h1, h2) - max(l1, l2))
    return s


def tiling(t, dt, a, T, X):
    u = merged(np.maximum(a, t - dt), np.minimum(a + T, t + dt))
    L = sum(h - l for l, h in u)
    E = sum(h - l for l, h in X)
    return (L - overlap(u, X)) / (T - E) if T - E > 0 else math.nan


def prop(x, y, dt):
    if not len(x):
        return math.nan
    if not len(y):
        return 0.0
    k = np.searchsorted(y, x - dt, side="left")
    ok = (k < len(y)) & (y[np.minimum(k, len(y) - 1)] <= x + dt)
    return float(ok.mean())


def sttc(pa, pb, ta, tb):
    d1, d2 = 1 - pa * tb, 1 - pb * ta
    return 0.5 * ((pa - tb) / d1 + (pb - ta) / d2) if d1 > 0 and d2 > 0 else math.nan


def cc_peak(x, y, W, b):
    """Peak of the normalised cross-correlogram of y relative to x and its lag (s): (peak, lag), NaN if a train is empty."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    K = math.floor(W / b + 0.5)
    nrm = math.sqrt(len(x) * len(y))
    if not nrm or not K:
        return math.nan, math.nan
    lo = np.searchsorted(y, x - W, side="left")            # first spike of y at or after x - W
    hi = np.searchsorted(y, x + W, side="left")            # first spike of y at or after x + W (excluded)
    m = hi - lo
    xi = np.repeat(x, m)
    yj = np.repeat(lo - np.concatenate([[0], np.cumsum(m)[:-1]]), m) + np.arange(m.sum())
    k = np.floor((y[yj] - xi + W) / b).astype(np.int64)
    c = np.bincount(k[(k >= 0) & (k < 2 * K)], minlength=2 * K)
    km = int(np.argmax(c))
    return float(c[km] / nrm), (km - K + 0.5) * b


def all_pairs(tr, dt, a, T, X):
    ti = [tiling(t, dt, a, T, X) for t in tr]
    return np.array([sttc(prop(tr[i], tr[j], dt), prop(tr[j], tr[i], dt), ti[i], ti[j])
                     for i in range(len(tr)) for j in range(i + 1, len(tr))], float)


def well_correlation(trains, pos, a, T, X=(), dt=DEFAULTS["dt"], jitter_w=DEFAULTS["jitter"], n_sur=DEFAULTS["n_sur"], seed=DEFAULTS["seed"],
                     cc_w=DEFAULTS["cc_w"], cc_b=DEFAULTS["cc_b"]):
    """trains: [(electrode, sorted times)]; pos: [(row, col)] on the well's grid. Returns pairs and summary."""
    X = [list(x) for x in X]
    tr = [outside(np.asarray(t, float), X) for _, t in trains]
    obs = all_pairs(tr, dt, a, T, X)
    mx = np.full(len(obs), -np.inf)
    rnd = mulberry32(seed)
    for _ in range(n_sur):
        sur = all_pairs([outside(jitter(t, jitter_w, a, T, rnd), X) for t in tr], dt, a, T, X)
        mx = np.where(np.isfinite(sur) & (sur > mx), sur, mx)
    pairs, k = [], 0
    for i in range(len(tr)):
        for j in range(i + 1, len(tr)):
            m = mx[k] if n_sur and mx[k] > -np.inf else math.nan
            v = obs[k]
            cp, cl = cc_peak(tr[i], tr[j], cc_w, cc_b) if cc_w > 0 else (math.nan, math.nan)
            pairs.append(dict(a=trains[i][0], b=trains[j][0], dist=math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]),
                              sttc=v, null_max=m, sig=bool(np.isfinite(v) and np.isfinite(m) and v > m), cpeak=cp, cpeak_lag=cl))
            k += 1
    return dict(spikes=[len(t) for t in tr], pairs=pairs, summary=summary(pairs))


def summary(pairs):
    v = [p for p in pairs if np.isfinite(p["sttc"])]
    med = lambda x: float(np.median(x)) if len(x) else math.nan
    tested = [p for p in v if np.isfinite(p["null_max"])]
    cp = [p["cpeak"] for p in pairs if np.isfinite(p["cpeak"])]     # over every pair with a defined C_peak
    return dict(pairs=len(v), median=med([p["sttc"] for p in v]), mean=float(np.mean([p["sttc"] for p in v])) if v else math.nan,
                pct_sig=100 * sum(p["sig"] for p in tested) / len(tested) if tested else math.nan,
                near=med([p["sttc"] for p in v if p["dist"] <= 1.5]), far=med([p["sttc"] for p in v if p["dist"] >= 4]),
                cpeak_mean=float(np.mean(cp)) if cp else math.nan, cpeak_median=med(cp))


def correlation(sf, t0=0.0, t1=None, active_per_min=FS_DEFAULTS["active_per_min"], exclude="all", nb_params=None, **params):
    """Correlation of every recorded well of a SpikeFile (axion_spk.read_spk) over [t0, t1]."""
    duration = sf.header.get("Duration") or float(sf.spike_times_s.max())
    t1 = duration if t1 is None else t1
    a, T = t0, t1 - t0
    el, _ = firing_stats(sf, t0, t1, active_per_min=active_per_min)
    chans = list(sf.channels)
    lab_all = [sf._label(c) for c in chans]
    labels, times = sf.electrode_labels(), sf.spike_times_s
    wells = {}
    for lab in el:
        wells.setdefault(lab.split("_")[0], []).append(lab)
    out = {}
    for w, labs in sorted(wells.items()):
        trains, pos = [], []
        for lab in sorted(labs, key=lab_all.index):
            if not el[lab]["active"]:
                continue
            t = np.sort(times[labels == lab]); c = lab_all.index(lab)
            trains.append((c, t[(t >= a) & (t <= a + T)]))
            pos.append((int(chans[c]["ElectrodeRow"]), int(chans[c]["ElectrodeColumn"])))
        X = []
        if exclude != "all":
            X = [(b["start"], b["end"]) for b in well_network_bursts(trains, a, T, **(nb_params or {}))["bursts"][exclude]]
        out[w] = well_correlation(trains, pos, a, T, X, **params)
    return out


def _main(argv=None):
    from axion_spk import read_spk
    ap = argparse.ArgumentParser(description="STTC between the active electrodes of each well (same definitions as mea_pipeline.html)")
    ap.add_argument("spk")
    ap.add_argument("--start", type=float, default=0.0); ap.add_argument("--end", type=float, default=None)
    ap.add_argument("--active", type=float, default=5.0, help="active electrode threshold, spikes/min")
    ap.add_argument("--dt", type=float, default=10, help="ms"); ap.add_argument("--jitter", type=float, default=50, help="ms")
    ap.add_argument("--surrogates", type=int, default=19); ap.add_argument("--exclude", default="all", choices=["all", "isin", "group", "recruit"])
    ap.add_argument("--cc-window", type=float, default=150, help="cross-correlation window +-W, ms (0 = none)")
    ap.add_argument("--cc-bin", type=float, default=5, help="cross-correlation bin, ms")
    ap.add_argument("--csv", help="write every pair to this CSV")
    a = ap.parse_args(argv)
    res = correlation(read_spk(a.spk), a.start, a.end, active_per_min=a.active, exclude=a.exclude,
                      dt=a.dt / 1000, jitter_w=a.jitter / 1000, n_sur=a.surrogates,
                      cc_w=a.cc_window / 1000, cc_b=a.cc_bin / 1000)
    for w, r in res.items():
        s = r["summary"]
        print(f"{w}: {len(r['spikes'])} active electrodes, {s['pairs']} pairs, median STTC {s['median']:.4f}, correlated {s['pct_sig']:.1f} %, median C_peak {s['cpeak_median']:.4f}")
    if a.csv:
        with open(a.csv, "w") as fh:
            fh.write("well,electrode_a,electrode_b,distance_spacings,sttc,surrogate_max,correlated,cpeak,cpeak_lag_ms\n")
            for w, r in res.items():
                for p in r["pairs"]:
                    fh.write(f"{w},{p['a']},{p['b']},{p['dist']:.6f},{p['sttc']:.9f},{p['null_max']:.9f},{int(p['sig'])},{p['cpeak']:.9f},{p['cpeak_lag'] * 1000:.3f}\n")


if __name__ == "__main__":
    _main()
