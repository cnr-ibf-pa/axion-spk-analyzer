// Correlation between electrodes (STTC) with the page's own code (js/spk_reader.js + js/analysis.js) in Node,
// for compare_correlation.py.   node dump_page_corr.js .. recording.spk out.json [exclude]   (.. = the app folder)
// exclude: all (default) or isin / group / recruit = leave out the network bursts of that method. Page defaults otherwise.
const fs = require("fs"), path = require("path");
const [appArg, spk, out, excl = "all"] = process.argv.slice(2);
const app = /\.html?$/i.test(appArg) ? path.dirname(appArg) : appArg;
const src = ["spk_reader.js", "analysis.js"].map(f => fs.readFileSync(path.join(app, "js", f), "utf8")).join("\n");
const lib = new Function(src + "\nreturn { parseSpk, electrodeStats, nbWell, crWell };")();
const b0 = fs.readFileSync(spk), F = lib.parseSpk(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.byteLength));
const a = 0, T = F.header.Duration || F.times[F.n - 1];
const nbPrm = { minEl: 3, isinN: 10, isinThr: 25 / 1000, isinMinSpikes: 10, burstIsi: 100 / 1000, burstMinSpikes: 5, onsetGap: 100 / 1000, groupPct: 20, recBin: 50 / 1000, recPct: 25 };
const crPrm = { dt: 10 / 1000, jitter: 50 / 1000, nSur: +(process.env.NSUR ?? 19), seed: 1, ccW: 150 / 1000, ccB: 5 / 1000 };   // NSUR: fewer surrogates for a quick check
const per = new Map();
for (let i = 0; i < F.n; i++) { const c = F.ch[i]; if (c < 0) continue; const t = F.times[i]; if (t < a || t > a + T) continue; if (!per.has(c)) per.set(c, []); per.get(c).push(t); }
const wells = new Map();
for (const c of [...per.keys()].sort((p, q) => p - q)) {
  const t = Float64Array.from(per.get(c)).sort();
  if (!lib.electrodeStats(t, a, T, { activePerMin: 5, fanoBin: 1, shortIsi: 0.0015, minIsi: 20 }).active) continue;
  const w = F.channels[c].well; if (!wells.has(w)) wells.set(w, []); wells.get(w).push({ c, t });
}
const res = {}; let ms = 0;
for (const [w, trains] of wells) {
  const ex = excl === "all" ? [] : lib.nbWell(trains, a, T, nbPrm).bursts[excl].map(b => [b.start, b.end]);
  const t0 = Date.now(), r = lib.crWell(trains, trains.map(x => [F.channels[x.c].er, F.channels[x.c].ec]), a, T, crPrm, ex); ms += Date.now() - t0;
  res[w] = { electrodes: trains.map(x => x.c), spikes: r.spikes, nSur: crPrm.nSur, pairs: r.pairs.map(q => [q.a, q.b, q.dist, q.sttc, q.nullMax, q.sig, q.cpeak, q.cpeakLag]), summary: r.summary };
}
fs.writeFileSync(out, JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isFinite(v)) ? null : v));
console.log(`page correlation (${excl}) for ${Object.keys(res).length} wells in ${ms} ms -> ${out}`);
