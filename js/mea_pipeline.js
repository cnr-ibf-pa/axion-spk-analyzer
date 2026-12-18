"use strict";
/* MEA pipeline: page state, drawing, controls and tabs. The analysis itself is in js/analysis.js,
 * the .spk reader in js/spk_reader.js (both loaded before this file). */
/* =====================================================================
 * State and helpers
 * ===================================================================== */
let F = null;                         // the loaded recording
const S = { sel: -1, t0: 0, t1: 1 };  // selected electrode (index into F.channels), shared time window (s)
const $ = id => document.getElementById(id);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const fmt = (v, d = 2) => Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 }) : "–";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function fmtTime(s) { if (Math.abs(s) >= 120) { const t = Math.round(s), m = Math.floor(t / 60); return `${m}:${String(t - m * 60).padStart(2, "0")}`; } return fmt(s, s < 1 ? 3 : 1) + " s"; }

const C = {};                         // theme colours, refreshed on every full redraw
function readColors() {
  C.stops = [0, 1, 2, 3, 4, 5, 6].map(i => css("--seq-" + i)).map(h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)));
  for (const k of ["muted", "grid", "empty", "ink", "ink-2", "accent", "accent-wash", "axis", "surface", "font", "critical", "mean", "nb1", "nb2", "nb3", "meas-n", "meas-r", "meas-d"]) C[k] = css("--" + k);
}
function seqColor(f) { // f in [0,1] -> sequential ramp (light -> dark in light mode, the reverse in dark mode)
  const s = C.stops, x = Math.min(Math.max(f, 0), 1) * 6, i = Math.min(Math.floor(x), 5), r = x - i;
  return `rgb(${s[i].map((v, k) => Math.round(v + (s[i + 1][k] - v) * r)).join(",")})`;
}
const folded = id => $(id).classList.contains("collapsed");
const FIGURES_ON = false; // the Figures tab (js/figures.js) is switched off for now: set true and restore its <script> tag in mea_pipeline.html
let FIG_DPR = 0; // set by js/figures.js while a chart is drawn again for a figure (pixels per CSS pixel)
function setup(cv) { // device-pixel-ratio aware canvas
  const dpr = FIG_DPR || window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const z = ZOOM[cv.id]; if (z && z.s > 1 && !FIG_DPR) ctx.setTransform(dpr * z.s, 0, 0, dpr * z.s, dpr * z.tx, dpr * z.ty);   // zoomed view (zoomable plots)
  ctx.font = `14px ${C.font}`; return { ctx, W, H };
}
// Zoomable plots: the view is scaled by s about the canvas origin and shifted by (tx, ty) CSS px; drawings use unzoomed coordinates
const ZOOM = {};
function zoomXY(cv, e) { const rc = cv.getBoundingClientRect(), z = ZOOM[cv.id] || { s: 1, tx: 0, ty: 0 }; return [(e.clientX - rc.left - z.tx) / z.s, (e.clientY - rc.top - z.ty) / z.s, z.s]; }
function makeZoomable(cv, redraw) { // pinch or Ctrl/⌘ + scroll zooms at the pointer, + / − buttons at the centre; drag moves; double-click or Reset restores
  const z = ZOOM[cv.id] = { s: 1, tx: 0, ty: 0 }, wrap = document.createElement("div"), bar = document.createElement("div");
  wrap.className = "zoomwrap"; cv.before(wrap); wrap.append(cv, bar); bar.className = "zoomctl";
  bar.innerHTML = `<span class="zl"></span><button type="button" data-z="in" aria-label="Zoom in" title="Zoom in">＋</button><button type="button" data-z="out" aria-label="Zoom out" title="Zoom out">－</button><button type="button" data-z="reset" title="Back to the whole plot (or double-click the plot)">Reset</button>`;
  cv.title = "Pinch or Ctrl/⌘ + scroll to zoom · drag to move when zoomed · double-click to reset";
  let raf = 0; const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
  const ui = () => { bar.querySelector(".zl").textContent = z.s > 1.001 ? `×${fmt(z.s, 1)}` : ""; bar.querySelector("[data-z=out]").disabled = bar.querySelector("[data-z=reset]").disabled = z.s <= 1.001; cv.classList.toggle("zoomed", z.s > 1.001); };
  const clamp = () => { const W = cv.clientWidth, H = cv.clientHeight; z.tx = Math.min(0, Math.max(W * (1 - z.s), z.tx)); z.ty = Math.min(0, Math.max(H * (1 - z.s), z.ty)); };
  const zoomAt = (f, px, py) => { const s = Math.min(8, Math.max(1, z.s * f)), k = s / z.s; z.tx = px - (px - z.tx) * k; z.ty = py - (py - z.ty) * k; z.s = s; if (s === 1) z.tx = z.ty = 0; clamp(); ui(); hideTip(); draw(); };
  cv.addEventListener("wheel", e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const rc = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - rc.left, e.clientY - rc.top); }, { passive: false });
  bar.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const a = b.dataset.z;
    if (a === "reset") { z.s = 1; z.tx = z.ty = 0; ui(); draw(); } else zoomAt(a === "in" ? 1.5 : 1 / 1.5, cv.clientWidth / 2, cv.clientHeight / 2); });
  cv.addEventListener("dblclick", () => { z.s = 1; z.tx = z.ty = 0; ui(); draw(); });
  let drag = null;
  cv.addEventListener("pointerdown", e => { if (z.s <= 1.001 || e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, tx: z.tx, ty: z.ty }; cv.setPointerCapture(e.pointerId); cv.classList.add("dragging"); hideTip(); });
  cv.addEventListener("pointermove", e => { if (!drag) return; z.tx = drag.tx + e.clientX - drag.x; z.ty = drag.ty + e.clientY - drag.y; clamp(); draw(); });
  const end = () => { drag = null; cv.classList.remove("dragging"); }; cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  ui(); return { dragging: () => !!drag };
}
const tip = $("tip");
function showTip(e, html) {
  tip.innerHTML = html; tip.style.display = "block";
  const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
}
function hideTip() { tip.style.display = "none"; }

/* =====================================================================
 * Summary tiles
 * ===================================================================== */
function drawTiles() {
  const h = F.header, active = F.counts.filter(c => c > 0).length, st = h.ExperimentStartTime;
  const treat = [...new Set([...F.recordedWells].map(w => F.wells[w] && F.wells[w].what).filter(Boolean))];
  const tiles = [
    ["Spikes", fmt(F.n, 0), `${fmt(F.n / F.duration, 1)} spikes/s across the plate`],
    ["Active electrodes", `${active} / ${F.recorded.size}`, `with ≥1 spike / recorded (${F.channels.length} on plate)`],
    ["Duration", fmtTime(F.duration), st ? st.toLocaleString() : ""],
    ["Sampling rate", fmt(h.SamplingFrequency / 1000, 3) + " kHz", `${h.NumSamplesPerBlock} samples per spike (${fmt(h.NumSamplesPerBlock / F.fs * 1000, 2)} ms)`],
    ["Plate", F.plateName, `${F.geo.WR}×${F.geo.WC} wells · ${F.geo.EC}×${F.geo.ER} electrodes per well`],
    ["Wells recorded", `${F.recordedWells.size} / ${F.geo.WR * F.geo.WC}`, treat.length ? "Treatments: " + treat.join(", ") : "no treatment labels"],
  ];
  $("recName").textContent = F.name; $("recName").title = F.name;
  $("tiles").innerHTML = tiles.map(([k, v, s]) => `<div class="tile"><div class="kv1"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div><div class="s" title="${esc(s)}">${esc(s)}</div></div>`).join("");
}

/* =====================================================================
 * Plate map
 * ===================================================================== */
const METRICS = {
  rate:    { name: "Mean firing rate", unit: "Hz", val: c => F.rate[c], d: 2 },
  lograte: { name: "Mean firing rate", unit: "Hz", val: c => F.rate[c], d: 2, log: true },
  count:   { name: "Spike count", unit: "spikes", val: c => F.counts[c], d: 0 },
  amp:     { name: "Median peak-to-peak amplitude", unit: "µV", val: c => F.medPtp[c], d: 1 },
  fano:    { name: "Fano factor", unit: "", val: c => FS.el[c] && FS.el[c].fano, d: 2 },
  cv:      { name: "ISI coefficient of variation (CV)", unit: "", val: c => FS.el[c] && FS.el[c].cv, d: 2 },
  cv2:     { name: "CV2", unit: "", val: c => FS.el[c] && FS.el[c].cv2, d: 2 },
  lv:      { name: "Local variation (LV)", unit: "", val: c => FS.el[c] && FS.el[c].lv, d: 2 },
  medIsi:  { name: "Median ISI", unit: "ms", val: c => FS.el[c] && FS.el[c].medIsi * 1000, d: 1 },
  shortPct:{ name: "ISIs below the short-ISI limit", unit: "%", val: c => FS.el[c] && FS.el[c].shortPct, d: 2 },
};
const hit = { plate: [], wells: [], raster: null, rate: null, wf: null, wg: [], tl: null, plateKey: null, fsRate: null, fsIsi: null, fsAcg: null };
function plateScale() {
  if (P.active) return { m: { name: `Spikes in the last ${fmtWin(P.win)}`, unit: "spikes", val: c => P.counts[c], d: 0 }, lo: 0, hi: P.N, f: v => v / P.N, replay: true };
  const m = METRICS[$("plateMetric").value], vals = [...F.recorded].map(m.val).filter(v => Number.isFinite(v) && v > 0);
  if (!vals.length) return { m, f: () => 0, lo: 0, hi: 1 };
  if (m.log) {
    const lo = Math.min(...vals), hi = Math.max(...vals), a = Math.log10(lo), b = Math.log10(hi);
    return { m, lo, hi, f: v => b > a ? (Math.log10(v) - a) / (b - a) : 1 };
  }
  const hi = Math.max(...vals); return { m, lo: 0, hi, f: v => v / hi };
}
function drawPlate() {
  if (folded("mapCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const cv = $("plate"), { WR, WC, ER, EC } = F.geo;
  // square electrodes: two thirds of the largest size that fits half the panel's width and ~65 % of the window height.
  // The plate's column is then made just wide enough for the plate, and the raster takes the rest of the row.
  const pair = $("mapPair"), stacked = getComputedStyle(pair).gridTemplateColumns.split(" ").length < 2;
  const avail = stacked ? pair.clientWidth : pair.clientWidth / 2, T = 20, gap = Math.max(6, Math.min(14, avail / WC / 14));
  const maxH = Math.max(260, Math.min(640, innerHeight * .65)), PLATE_SCALE = 2 / 3;
  const cell = Math.max(3, PLATE_SCALE * Math.min((avail - 28 - WC * (gap + 8)) / (WC * EC), (maxH - T - 4 - WR * (gap + 8)) / (WR * ER)));
  const ww = cell * EC + gap + 8, wh = cell * ER + gap + 8;
  pair.style.setProperty("--plate-w", Math.ceil(Math.max(340, 28 + WC * ww + 8)) + "px");
  cv.style.height = Math.round(T + WR * wh + 4) + "px";
  const { ctx, W, H } = setup(cv);
  const L = Math.max(24, (W - WC * ww) / 2), sc = plateScale();
  hit.plate = []; hit.wells = [];
  ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let c = 1; c <= WC; c++) ctx.fillText(c, L + (c - .5) * ww, T / 2);
  for (let r = 1; r <= WR; r++) ctx.fillText(String.fromCharCode(64 + r), L / 2, T + (r - .5) * wh);
  for (let r = 1; r <= WR; r++) for (let c = 1; c <= WC; c++) {
    const name = String.fromCharCode(64 + r) + c, x = L + (c - 1) * ww + gap / 2, y = T + (r - 1) * wh + gap / 2, w = ww - gap, h = wh - gap;
    const recd = F.recordedWells.has(name), t = F.wells[name];
    ctx.strokeStyle = recd ? C.axis : C.grid; ctx.lineWidth = 1; ctx.setLineDash(recd ? [] : [3, 3]);
    ctx.beginPath(); ctx.roundRect(x + .5, y + .5, w - 1, h - 1, 6); ctx.stroke(); ctx.setLineDash([]);
    if (t && t.color && recd) { ctx.fillStyle = t.color; ctx.fillRect(x + 6, y - 1, Math.min(28, w - 12), 3); } // treatment colour tab (AxIS colour)
    hit.wells.push({ x, y, w, h, name });
  }
  for (const ch of F.channels) {
    const wx = L + (ch.wc - 1) * ww + gap / 2 + 4, wy = T + (ch.wr - 1) * wh + gap / 2 + 4;
    const cw = (ww - gap - 8) / EC, chh = (wh - gap - 8) / ER, pad = Math.min(1.5, cw * .08);
    const x = wx + (ch.ec - 1) * cw + pad / 2, y = wy + (ch.er - 1) * chh + pad / 2, w = cw - pad, h = chh - pad;
    const rec = F.recorded.has(ch.i), v = sc.m.val(ch.i);
    if (!rec) { ctx.fillStyle = C.empty; ctx.globalAlpha = .45; }
    else if (!(v > 0)) ctx.fillStyle = C.empty;
    else ctx.fillStyle = seqColor(0.08 + 0.92 * Math.min(1, Math.max(0, sc.f(v))));
    ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(3, w / 5)); ctx.fill(); ctx.globalAlpha = 1;
    if (ch.i === S.sel) { ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x - 1.5, y - 1.5, w + 3, h + 3, 4); ctx.stroke(); }
    hit.plate.push({ x, y, w, h, c: ch.i });
  }
  // subtitle + legend (rebuilt only when they change: the map is redrawn on every replay frame)
  const m = sc.m, key = `${sc.replay}|${m.name}|${sc.lo}|${sc.hi}|${C.ink}`;
  if (key === hit.plateKey) return; hit.plateKey = key;
  $("plateTitle").textContent = sc.replay ? "Plate map · replay" : "Plate map";
  $("plateMetric").disabled = !!sc.replay;
  if (sc.replay) {
    $("plateSub").textContent = `Spikes per electrode in the ${fmtWin(P.win)} before the playhead (count, no smoothing) · colours saturate at ${sc.hi} spike${sc.hi > 1 ? "s" : ""} (99th percentile over the recording) · Stop returns to the whole-recording map`;
    $("plateLegend").innerHTML = `<span>1 spike</span><span class="ramp" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(f => seqColor(.08 + .92 * f)).join(",")})"></span><span>≥ ${sc.hi} spikes</span><span><span class="sw" style="background:var(--empty)"></span> silent in the window</span><span><span class="sw" style="background:var(--empty);opacity:.45"></span> not recorded</span>`;
    return;
  }
  $("plateSub").textContent = `${m.name}${m.log ? " (log scale)" : ""} per electrode over the whole recording · click an electrode to select it (arrow keys move the selection)`;
  const ramp = `linear-gradient(90deg,${[0, .25, .5, .75, 1].map(f => seqColor(.08 + .92 * f)).join(",")})`;
  const treat = [...F.recordedWells].map(w => F.wells[w]).filter(t => t && t.what);
  const uniq = [...new Map(treat.map(t => [t.what + t.color, t])).values()];
  const sig = v => v > 0 && v < 0.1 ? String(+v.toPrecision(2)) : fmt(v, m.d); // keep small rates readable (e.g. 0.0033 Hz)
  $("plateLegend").innerHTML = `<span>${sig(sc.lo)} ${esc(m.unit)}</span><span class="ramp" style="background:${ramp}"></span><span>${sig(sc.hi)} ${esc(m.unit)}</span>`
    + `<span><span class="sw" style="background:var(--empty)"></span> no spikes</span><span><span class="sw" style="background:var(--empty);opacity:.45"></span> not recorded</span>`
    + uniq.map(t => `<span><span class="sw" style="background:${esc(t.color || "transparent")};height:4px;border:0"></span> ${esc(t.what)}</span>`).join("");
}
function plateHit(e) {
  const r = $("plate").getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const el = hit.plate.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  return el ? { el } : { well: hit.wells.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) };
}
function electrodeTip(c) {
  const ch = F.channels[c], t = F.wells[ch.well];
  if (!F.recorded.has(c)) return `<b>${ch.label}</b><br>not recorded`;
  const now = P.active ? `<br>${fmt(P.counts[c], 0)} spike${P.counts[c] === 1 ? "" : "s"} in ${fmtClock(Math.max(0, P.t - P.win))} – ${fmtClock(P.t)}` : "";
  return `<b>${ch.label}</b>${t && t.what ? ` · ${esc(t.what)}` : ""}<br>${fmt(F.counts[c], 0)} spikes · ${fmt(F.rate[c], 3)} Hz`
    + (F.counts[c] ? `<br>median peak-to-peak ${fmt(F.medPtp[c], 1)} µV · noise SD ${fmt(F.medNoise[c], 2)} µV` : "") + now;
}
function wellTip(name) {
  const t = F.wells[name], chans = F.channels.filter(c => c.well === name && F.recorded.has(c.i));
  if (!chans.length) return `<b>Well ${name}</b><br>not recorded`;
  const n = chans.reduce((s, c) => s + F.counts[c.i], 0), act = chans.filter(c => F.counts[c.i] > 0).length;
  return `<b>Well ${name}</b>${t && t.what ? ` · ${esc(t.what)}` : ""}<br>${act} of ${chans.length} electrodes active · ${fmt(n, 0)} spikes (${fmt(n / F.duration, 1)} /s)`;
}

/* ---------- selection ---------- */
function select(c) {
  if (c === undefined || c < 0 || !F.recorded.has(c)) return;
  S.sel = c; drawPlate(); drawSelection(); drawRaster(); drawWaveforms(); drawPlayheads(); if (FS.prm) { drawStatsTable(); drawStatCharts(); } drawCrCharts();
}
function drawSelection() {
  const c = S.sel; if (c < 0) { $("selbar").innerHTML = ""; return; }
  const ch = F.channels[c], t = F.wells[ch.well];
  $("selbar").innerHTML = `<b>${ch.label}</b><span>well ${ch.well}${t && t.what ? ` · ${esc(t.what)}` : ""}</span>`
    + `<span>${fmt(F.counts[c], 0)} spikes · ${fmt(F.rate[c], 3)} Hz</span>`
    + (F.counts[c] ? `<span>median peak-to-peak ${fmt(F.medPtp[c], 1)} µV</span><span>detector noise SD ${fmt(F.medNoise[c], 2)} µV · threshold ${fmt(F.thrMult[c], 1)} × SD</span>` : "<span>no spikes</span>");
}
function moveSel(dx, dy) { // arrow keys: nearest recorded electrode in that direction on the plate grid
  const g = F.geo, pos = c => { const ch = F.channels[c]; return [(ch.wc - 1) * g.EC + ch.ec, (ch.wr - 1) * g.ER + ch.er]; };
  const [x0, y0] = pos(S.sel); let best = -1, bd = Infinity;
  for (const c of F.recorded) {
    const [x, y] = pos(c), ax = (x - x0) * dx + (y - y0) * dy; if (ax <= 0) continue;
    const d = ax + 3 * Math.abs(dx ? y - y0 : x - x0); if (d < bd) { bd = d; best = c; }
  }
  if (best >= 0) select(best);
}

/* =====================================================================
 * Spike raster + population rate (shared time window S.t0 – S.t1)
 * ===================================================================== */
function parseTime(str) { // "385.2", "6:25.2", "1:02:03.5" -> seconds
  const t = String(str).trim().replace(",", "."); if (!t) return NaN;
  if (!t.includes(":")) return /^\d*\.?\d+(e[+-]?\d+)?$/i.test(t) ? +t : NaN;
  const parts = t.split(":"); if (parts.length > 3 || parts.some(p => !/^\d*\.?\d+$/.test(p))) return NaN;
  return parts.reduce((a, p) => a * 60 + +p, 0);
}
function niceTicks(a, b, n = 6) {
  const span = b - a; if (!(span > 0)) return [a];
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), e = raw / mag, step = (e >= 5 ? 10 : e >= 2 ? 5 : e >= 1 ? 2 : 1) * mag;
  const out = []; for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) out.push(+v.toPrecision(12)); return out;
}
function timeLabel(v, span) { return span >= 120 ? fmtTime(v) : fmt(v, span < 0.05 ? 4 : span < 2 ? 3 : span < 20 ? 2 : 1) + " s"; }
function rasterRows() { // rows shown: recorded electrodes in plate order, filtered by well and activity
  const well = $("rWell").value, all = $("rRows").value === "all";
  return F.rows.filter(c => (well === "*" || F.channels[c].well === well) && (all || F.counts[c] > 0 || c === S.sel));
}
function setWindow(a, b) {
  const minSpan = 2 / F.fs;                                   // at least two samples
  a = Math.max(0, Math.min(a, F.duration - minSpan)); b = Math.min(F.duration, Math.max(b, a + minSpan));
  S.t0 = a; S.t1 = b; drawRaster(); drawWaveforms(); drawPlayheads(); if (FS.prm && $("fsPeriod").value === "window") drawStats();
}
const RL = 64, RR = 12;                                       // left label column / right margin (px), shared by both canvases
function drawRaster() {
  if (folded("mapCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const rows = rasterRows(), rowOf = new Map(rows.map((c, r) => [c, r])), span = S.t1 - S.t0;
  // population rate strip
  const cvR = $("rate"), { ctx: cr, W } = setup(cvR), pw = W - RL - RR, HR = cvR.clientHeight, TR = 6, BR = 4, phR = HR - TR - BR;
  const fx = t => RL + (t - S.t0) / span * pw;
  const nb = Math.max(10, Math.min(400, Math.floor(pw / 3))), bw = span / nb, bins = new Float64Array(nb);
  const lo = lowerBound(F.times, S.t0), hi = lowerBound(F.times, S.t1 + 1e-12);
  for (let i = lo; i < hi; i++) { if (!rowOf.has(F.ch[i])) continue; const b = Math.min(nb - 1, Math.floor((F.times[i] - S.t0) / bw)); bins[b]++; }
  for (let b = 0; b < nb; b++) bins[b] /= bw;
  const ymax = Math.max(1e-9, ...bins), yt = niceTicks(0, ymax, 2), ytop = yt[yt.length - 1] >= ymax ? yt[yt.length - 1] : ymax;
  cr.textAlign = "right"; cr.textBaseline = "middle"; cr.fillStyle = C.muted; cr.font = `13px ${C.font}`;
  for (const v of yt) { const y = Math.round(TR + phR - v / ytop * phR) + .5; cr.strokeStyle = C.grid; cr.lineWidth = 1; cr.beginPath(); cr.moveTo(RL, y); cr.lineTo(RL + pw, y); cr.stroke(); cr.fillText(fmt(v, v < 10 ? 1 : 0), RL - 6, y); }
  cr.save(); cr.translate(10, TR + phR / 2); cr.rotate(-Math.PI / 2); cr.textAlign = "center"; cr.fillText("spikes/s", 0, 0); cr.restore();
  cr.fillStyle = C.accent; const bpx = pw / nb;
  for (let b = 0; b < nb; b++) if (bins[b] > 0) { const h = bins[b] / ytop * phR; cr.fillRect(RL + b * bpx + (bpx > 3 ? .5 : 0), TR + phR - h, Math.max(1, bpx - (bpx > 3 ? 1 : 0)), h); }
  hit.rate = { nb, bw, bins, pw };
  // raster
  const cv = $("raster");
  const wantH = Math.round(Math.min(1400, Math.max(innerWidth <= 600 ? 300 : 420, rows.length * 8 + 40))) + "px";
  if (cv.style.height !== wantH) cv.style.height = wantH;
  const { ctx, H } = setup(cv), T = 4, B = 30, ph = H - T - B, rh = ph / Math.max(1, rows.length);
  let lastWell = null, wellY = -1e9;
  ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.font = `13px ${C.font}`;
  rows.forEach((c, r) => {
    const ch = F.channels[c], y = T + r * rh, first = ch.well !== lastWell;
    if (c === S.sel) { ctx.fillStyle = C["accent-wash"]; ctx.fillRect(RL, y, pw, rh); }
    if (first) {
      if (lastWell !== null) { ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, Math.round(y) + .5); ctx.lineTo(RL + pw, Math.round(y) + .5); ctx.stroke(); }
      lastWell = ch.well;
    }
    if (rh >= 10) { ctx.fillStyle = c === S.sel ? C.ink : C.muted; ctx.fillText(ch.label, RL - 6, y + rh / 2); }
    else if (first) { ctx.fillStyle = C["ink-2"]; ctx.textBaseline = "top"; ctx.fillText(ch.well, RL - 6, y + 2); ctx.textBaseline = "middle"; wellY = y; }
    else if (c === S.sel && y - wellY > 14) { ctx.fillStyle = C.ink; ctx.fillText(ch.label, RL - 6, y + rh / 2); }
  });
  const tickH = Math.max(1, rh - (rh > 5 ? 2 : 0)), tw = Math.max(1, Math.min(3, pw / (span * F.fs)));
  ctx.save(); ctx.beginPath(); ctx.rect(RL, T, pw, ph); ctx.clip();
  ctx.fillStyle = C["ink-2"]; ctx.globalAlpha = .85;
  for (let i = lo; i < hi; i++) { const c = F.ch[i], r = rowOf.get(c); if (r === undefined || c === S.sel) continue; ctx.fillRect(Math.floor(fx(F.times[i])), T + r * rh + (rh - tickH) / 2, tw, tickH); }
  ctx.globalAlpha = 1;
  if (rowOf.has(S.sel)) {
    ctx.fillStyle = C.accent; const r = rowOf.get(S.sel), idx = F.perCh[S.sel];
    for (let k = lowerBound(Array.from(idx, i => F.times[i]), S.t0); k < idx.length && F.times[idx[k]] <= S.t1; k++) ctx.fillRect(Math.floor(fx(F.times[idx[k]])), T + r * rh + (rh - tickH) / 2, tw, tickH);
  }
  ctx.restore();
  ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(RL, T + ph + .5); ctx.lineTo(RL + pw, T + ph + .5); ctx.stroke();
  ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const v of niceTicks(S.t0, S.t1, Math.max(2, Math.floor(pw / 110)))) { const x = fx(v); if (x >= RL - 1 && x <= RL + pw + 1) ctx.fillText(timeLabel(v, span), x, T + ph + 7); }
  hit.raster = { T, ph, rh, rows, pw, fx };
  // toolbar state
  const nSpk = rows.reduce((s, c) => s + F.counts[c], 0), inWin = bins.reduce((s, v) => s + v * bw, 0);
  $("rInfo").textContent = `${rows.length} electrodes · ${fmt(Math.round(inWin), 0)} spikes in window`;
  $("rReset").disabled = S.t0 <= 0 && S.t1 >= F.duration;
  for (const [id, v] of [["rFrom", S.t0], ["rTo", S.t1]]) { const el = $(id); if (document.activeElement !== el) { el.value = +v.toFixed(4); el.removeAttribute("aria-invalid"); } }
  $("rasterSub").textContent = `Every spike of every ${$("rRows").value === "all" ? "recorded electrode" : "electrode with spikes"}${$("rWell").value === "*" ? "" : " of well " + $("rWell").value}, grouped by well · top: spikes/s summed over the rows shown (bins of ${bw < 1 ? fmt(bw * 1000, bw < 0.01 ? 2 : 0) + " ms" : fmt(bw, 2) + " s"}) · drag to zoom · click a row to select its electrode`;
  void nSpk;
}
function fillWellSelect() {
  const sel = $("rWell"), wells = [...F.recordedWells].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0) || parseInt(a.slice(1)) - parseInt(b.slice(1)));
  sel.innerHTML = `<option value="*">All wells</option>` + wells.map(w => `<option value="${w}">${w}${F.wells[w] && F.wells[w].what ? " · " + esc(F.wells[w].what) : ""}</option>`).join("");
}
{
  const wrap = $("rWrap"), br = $("rBrush"); let d = null;
  const px = e => e.clientX - wrap.getBoundingClientRect().left;
  const tOf = x => S.t0 + Math.min(Math.max((x - RL) / hit.raster.pw, 0), 1) * (S.t1 - S.t0);
  wrap.addEventListener("pointerdown", e => { if (!F || e.button !== 0) return; d = { x: px(e) }; wrap.setPointerCapture(e.pointerId); e.preventDefault(); });
  wrap.addEventListener("pointermove", e => {
    if (!F) return;
    if (d) { const x = px(e), a = Math.max(RL, Math.min(d.x, x)), b = Math.min(RL + hit.raster.pw, Math.max(d.x, x)); if (Math.abs(x - d.x) > 4) { hideTip(); Object.assign(br.style, { display: "block", left: a + "px", width: (b - a) + "px" }); } return; }
    const rc = $("raster").getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top, g = hit.raster;
    if (x < RL || x > RL + g.pw) return hideTip();
    if (y < 0) { // over the rate strip
      const b = Math.floor((x - RL) / (g.pw / hit.rate.nb)); if (b < 0 || b >= hit.rate.nb) return hideTip();
      const t = S.t0 + b * hit.rate.bw; return showTip(e, `<b>${timeLabel(t, S.t1 - S.t0)} – ${timeLabel(t + hit.rate.bw, S.t1 - S.t0)}</b><br>${fmt(hit.rate.bins[b], 1)} spikes/s over ${g.rows.length} electrodes`);
    }
    const r = Math.floor((y - g.T) / g.rh); if (r < 0 || r >= g.rows.length) return hideTip();
    const c = g.rows[r], t = tOf(x - 0 + (wrap.getBoundingClientRect().left - rc.left)), idx = F.perCh[c];
    const a = lowerBound(Array.from(idx, i => F.times[i]), S.t0), b = lowerBound(Array.from(idx, i => F.times[i]), S.t1 + 1e-12);
    showTip(e, `<b>${F.channels[c].label}</b>${F.wells[F.channels[c].well] && F.wells[F.channels[c].well].what ? " · " + esc(F.wells[F.channels[c].well].what) : ""} · ${timeLabel(t, S.t1 - S.t0)}<br>${fmt(b - a, 0)} spikes in window (${fmt((b - a) / (S.t1 - S.t0), 2)} Hz)`);
  });
  const end = (e, cancel) => {
    if (!d) return; const x = px(e), x0 = d.x; d = null; br.style.display = "none"; if (cancel || !F) return;
    if (Math.abs(x - x0) > 4) return setWindow(tOf(Math.min(x, x0)), tOf(Math.max(x, x0)));
    const rc = $("raster").getBoundingClientRect(), y = e.clientY - rc.top, g = hit.raster, r = Math.floor((y - g.T) / g.rh);
    if (y >= 0 && r >= 0 && r < g.rows.length) select(g.rows[r]);
  };
  wrap.addEventListener("pointerup", e => end(e, false)); wrap.addEventListener("pointercancel", e => end(e, true));
  wrap.addEventListener("mouseleave", hideTip);
  const shift = f => { const s = S.t1 - S.t0; let a = S.t0 + f * s; a = Math.max(0, Math.min(a, F.duration - s)); setWindow(a, a + s); };
  $("rLeft").addEventListener("click", () => F && shift(-.5));
  $("rRight").addEventListener("click", () => F && shift(.5));
  $("rOut").addEventListener("click", () => { if (!F) return; const m = (S.t0 + S.t1) / 2, s = (S.t1 - S.t0) * 2; setWindow(m - s / 2, m + s / 2); });
  $("rReset").addEventListener("click", () => F && setWindow(0, F.duration));
  const apply = () => {
    if (!F) return; const a = parseTime($("rFrom").value), b = parseTime($("rTo").value);
    $("rFrom").setAttribute("aria-invalid", String(!Number.isFinite(a))); $("rTo").setAttribute("aria-invalid", String(!Number.isFinite(b)));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return;
    $("rFrom").blur(); $("rTo").blur(); setWindow(Math.min(a, b), Math.max(a, b));
  };
  for (const id of ["rFrom", "rTo"]) {
    $(id).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); apply(); } else if (e.key === "Escape") { e.target.blur(); drawRaster(); } });
    $(id).addEventListener("change", apply);
  }
  $("rWell").addEventListener("change", () => F && drawRaster());
  $("rRows").addEventListener("change", () => F && drawRaster());
}

/* =====================================================================
 * Waveforms per electrode (spikes in the raster's time window)
 * Samples are drawn exactly as stored in the file: straight lines between
 * recorded samples, no interpolation, filtering or smoothing. Alignment only
 * shifts whole samples.
 * ===================================================================== */
function windowSpikes(c) { // spikes of electrode c inside [S.t0, S.t1]
  const idx = F.perCh[c], t = F.times; let lo = 0, hi = idx.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[idx[m]] < S.t0) lo = m + 1; else hi = m; }
  let e = lo; hi = idx.length; while (e < hi) { const m = (e + hi) >> 1; if (t[idx[m]] <= S.t1) e = m + 1; else hi = m; }
  return idx.subarray(lo, e);
}
function pickSpikes(idx, max) { if (idx.length <= max) return Array.from(idx); const out = [], step = idx.length / max; for (let k = 0; k < max; k++) out.push(idx[Math.floor(k * step)]); return out; }
const WF = { cache: null };
function wfSettings() { return { n: $("wfN").value === "all" ? Infinity : +$("wfN").value, mode: $("wfAlign").value, view: $("wfView").value, shared: $("wfScale").value === "shared" }; }
function wfWell() { const v = $("wfWell").value; return v === "sel" ? (S.sel >= 0 ? F.channels[S.sel].well : null) : v; }

function drawWaveforms() {
  if (folded("wfCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const st0 = wfSettings(), well = wfWell();
  const chans = F.channels.filter(ch => ch.well === well);
  // per-electrode stats (grid: up to 60 spikes each; detail: the chosen number)
  const per = new Map();
  for (const ch of chans) if (F.recorded.has(ch.i)) { const idx = windowSpikes(ch.i); per.set(ch.i, { all: idx.length, st: waveStats(F, pickSpikes(idx, 60), st0.mode) }); }
  const selIdx = S.sel >= 0 ? windowSpikes(S.sel) : new Int32Array(0);
  const det = S.sel >= 0 ? waveStats(F, pickSpikes(selIdx, st0.view === "density" ? Infinity : st0.n), st0.mode) : null;
  // shared amplitude range: robust (0.2–99.8 %) over the shown spikes of the well
  let pooled = [];
  for (const { st } of per.values()) if (st) for (const w of st.waves) for (let k = 0; k < w.length; k += 2) pooled.push(w[k]);
  pooled.sort((a, b) => a - b);
  const q = p => pooled.length ? pooled[Math.min(pooled.length - 1, Math.floor(p * pooled.length))] : 0;
  const gm = Math.max(10, Math.abs(q(.002)), Math.abs(q(.998))) * 1.1;
  WF.cache = { per, det, gm, well, chans };
  drawWaveDetail(det, selIdx.length, st0);
  drawWaveGrid(st0);
  const span = `${timeLabel(S.t0, S.t1 - S.t0)} – ${timeLabel(S.t1, S.t1 - S.t0)}`;
  $("wfSub").textContent = `Spikes in the raster window (${span}) · samples drawn as recorded (straight lines between samples, no smoothing)${st0.view === "density" ? " · density: every spike, normalised per time column (darker = more spikes at that voltage at that instant)" : ""} · time 0 = ${{ trig: "threshold crossing (as stored by the detector)", neg: "most negative sample", pos: "most positive sample", abs: "largest absolute sample" }[st0.mode]}`;
}

function drawWaveDetail(st, nAll, set) {
  const cv = $("wfMain"), { ctx, W, H } = setup(cv); hit.wf = null;
  if (S.sel < 0 || !st) { $("wfStats").innerHTML = ""; ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText(S.sel < 0 ? "Select an electrode" : "No spikes in this window", W / 2, H / 2); return; }
  const c = S.sel, ms = j => (j + st.lagMin) / F.fs * 1000;
  const sh = set.shared ? WF.cache.gm : null;
  let lo, hi;
  if (sh) { lo = -sh; hi = sh; }
  else { const v = []; for (const w of st.waves) for (const x of w) v.push(x); v.sort((a, b) => a - b); lo = v[Math.floor(v.length * .002)]; hi = v[Math.min(v.length - 1, Math.floor(v.length * .998))]; const p = (hi - lo) * .1 || 5; lo -= p; hi += p; }
  const thr = F.thrMult[c] * F.medNoise[c];
  lo = Math.min(lo, -thr * 1.1); hi = Math.max(hi, thr * 1.1);
  const Lm = 52, Rm = 12, Tm = 10, Bm = 34, pw = W - Lm - Rm, ph = H - Tm - Bm;
  const x0 = ms(0), x1 = ms(st.mean.length - 1), fx = t => Lm + (t - x0) / (x1 - x0) * pw, fy = v => Tm + ph - (v - lo) / (hi - lo) * ph;
  ctx.font = `13px ${C.font}`; ctx.fillStyle = C.muted; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const v of niceTicks(lo, hi, 6)) { const y = Math.round(fy(v)) + .5; ctx.strokeStyle = v === 0 ? C.axis : C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Lm, y); ctx.lineTo(Lm + pw, y); ctx.stroke(); ctx.fillText(fmt(v, 0), Lm - 6, y); }
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const v of niceTicks(x0, x1, 7)) ctx.fillText(fmt(v, 2), fx(v), Tm + ph + 6);
  ctx.fillText("ms from time 0", Lm + pw / 2, H - 13);
  ctx.save(); ctx.translate(12, Tm + ph / 2); ctx.rotate(-Math.PI / 2); ctx.fillText("µV", 0, 0); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(Lm, Tm, pw, ph); ctx.clip();
  if (set.view === "density") { // 2-D histogram of every sample of every spike
    const gx = Math.max(1, Math.floor(pw / 3)), gy = Math.max(1, Math.floor(ph / 3)), G = new Float64Array(gx * gy);
    st.waves.forEach((w, qq) => { for (let k = 0; k < w.length - 1; k++) { // rasterise each straight segment between consecutive samples
      const xa = fx(ms(k - st.al[qq] - st.lagMin)), xb = fx(ms(k + 1 - st.al[qq] - st.lagMin)), ya = fy(w[k]), yb = fy(w[k + 1]);
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya)) / 2));
      for (let s = 0; s < steps; s++) { const f = s / steps, X = Math.floor((xa + (xb - xa) * f - Lm) / 3), Y = Math.floor((ya + (yb - ya) * f - Tm) / 3); if (X >= 0 && X < gx && Y >= 0 && Y < gy) G[Y * gx + X]++; }
    } });
    // normalise each time column (share of the spikes at each voltage at that instant), colour up to the 98th percentile
    for (let X = 0; X < gx; X++) { let sum = 0; for (let Y = 0; Y < gy; Y++) sum += G[Y * gx + X]; if (sum) for (let Y = 0; Y < gy; Y++) G[Y * gx + X] /= sum; }
    const nz = Array.from(G).filter(v => v > 0).sort((a, b) => a - b), cap = nz.length ? nz[Math.floor(nz.length * .98)] : 1;
    for (let Y = 0; Y < gy; Y++) for (let X = 0; X < gx; X++) { const v = G[Y * gx + X]; if (!v) continue; ctx.fillStyle = seqColor(.04 + .96 * Math.sqrt(Math.min(1, v / cap))); ctx.fillRect(Lm + X * 3, Tm + Y * 3, 3, 3); }
  } else {
    ctx.strokeStyle = C["ink-2"]; ctx.lineWidth = 1; ctx.globalAlpha = Math.max(.05, Math.min(.5, 8 / st.n));
    st.waves.forEach((w, qq) => { ctx.beginPath(); for (let k = 0; k < w.length; k++) { const X = fx(ms(k - st.al[qq] - st.lagMin)), Y = fy(w[k]); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); } ctx.stroke(); });
    ctx.globalAlpha = 1;
  }
  // detection threshold (± threshold multiplier × noise SD, median over the electrode's spikes) and time 0, on top of the spikes
  ctx.strokeStyle = C.critical; ctx.globalAlpha = .85; ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
  for (const v of [-thr, thr]) { ctx.beginPath(); ctx.moveTo(Lm, Math.round(fy(v))); ctx.lineTo(Lm + pw, Math.round(fy(v))); ctx.stroke(); }
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.strokeStyle = C.axis; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(Math.round(fx(0)) + .5, Tm); ctx.lineTo(Math.round(fx(0)) + .5, Tm + ph); ctx.stroke(); ctx.setLineDash([]);
  // mean ± SD over the spikes (lags covered by at least half of them)
  ctx.fillStyle = C.mean; ctx.globalAlpha = .16; ctx.beginPath(); let started = false;
  const okJ = []; for (let j = 0; j < st.mean.length; j++) if (st.ok[j]) okJ.push(j);
  okJ.forEach(j => { const X = fx(ms(j)), Y = fy(st.mean[j] + st.sd[j]); started ? ctx.lineTo(X, Y) : (ctx.moveTo(X, Y), started = true); });
  [...okJ].reverse().forEach(j => ctx.lineTo(fx(ms(j)), fy(st.mean[j] - st.sd[j]))); ctx.fill(); ctx.globalAlpha = 1;
  ctx.strokeStyle = C.mean; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.beginPath(); okJ.forEach((j, q) => { const X = fx(ms(j)), Y = fy(st.mean[j]); q ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.stroke();
  ctx.fillStyle = C.mean; okJ.forEach(j => { ctx.beginPath(); ctx.arc(fx(ms(j)), fy(st.mean[j]), 3, 0, 2 * Math.PI); ctx.fill(); });     // one dot per recorded sample
  ctx.restore();
  hit.wf = { fx, ms, okJ, st, Lm, pw };
  const m = waveMeasures(F, st, c), ch = F.channels[c];
  $("wfStats").innerHTML = [
    ["Electrode", `${ch.label}${F.wells[ch.well] && F.wells[ch.well].what ? " · " + esc(F.wells[ch.well].what) : ""}`],
    ["Spikes", `${fmt(nAll, 0)} in window${st.n < nAll ? ` (${fmt(st.n, 0)} drawn and averaged)` : ""}`],
    ["Mean waveform", `trough ${fmt(m.trough, 1)} µV · peak ${fmt(m.peak, 1)} µV · peak-to-peak ${fmt(m.ptp, 1)} µV`],
    ["Trough to next peak", `${fmt(m.troughToPeakMs, 2)} ms`, "wfTtp"],
    ["Noise SD (detector)", `${fmt(m.noise, 2)} µV · threshold ±${fmt(thr, 1)} µV (${fmt(F.thrMult[c], 1)} × SD)`, "wfNoise"],
    ["Signal-to-noise", `${fmt(m.snr, 1)} (peak-to-peak / noise SD)`, "wfSnr"],
  ].map(([k, v, i]) => `<div><span>${esc(k)}${i ? ` <button class="ib" data-info="${i}" aria-label="About ${esc(k)}">i</button>` : ""}</span><b>${v}</b></div>`).join("");
}

function drawWaveGrid(set) {
  const cv = $("wfGrid"), { per, gm, well, chans } = WF.cache, { ER, EC } = F.geo;
  const Wc = cv.clientWidth, g = 4, cw = (Wc - g * (EC - 1)) / EC, chh = Math.max(34, Math.min(110, cw * .75));
  cv.style.height = Math.round(ER * chh + g * (ER - 1)) + "px";
  const { ctx } = setup(cv); hit.wg = [];
  $("wfGridTitle").textContent = well ? `Well ${well}${F.wells[well] && F.wells[well].what ? " · " + F.wells[well].what : ""} · ${EC}×${ER} electrodes` : "";
  ctx.font = `12px ${C.font}`;
  for (const ch of chans) {
    const x = (ch.ec - 1) * (cw + g), y = (ch.er - 1) * (chh + g), d = per.get(ch.i), sel = ch.i === S.sel;
    ctx.lineWidth = sel ? 2 : 1; ctx.strokeStyle = sel ? C.ink : C.grid; ctx.fillStyle = C.surface;
    ctx.beginPath(); ctx.roundRect(x + .5, y + .5, cw - 1, chh - 1, 5); ctx.fill(); ctx.stroke();
    hit.wg.push({ x, y, w: cw, h: chh, c: ch.i, d });
    ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.fillStyle = sel ? C.ink : C.muted; if (cw > 28) ctx.fillText(`${ch.ec}${ch.er}`, x + 4, y + 3);
    if (!d) { if (cw > 60) { ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("not recorded", x + cw / 2, y + chh / 2); } continue; }
    if (!d.st) { if (cw > 50) { ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("no spikes", x + cw / 2, y + chh / 2); } continue; }
    { const lab = `n=${fmt(d.all, 0)}`; if (cw > 28 && ctx.measureText(`${ch.ec}${ch.er}`).width + ctx.measureText(lab).width + 14 <= cw) { ctx.textAlign = "right"; ctx.fillText(lab, x + cw - 4, y + 3); } } // spike count only where it fits beside the name
    const st = d.st, T = 16, B = 3, px = 3, ph = chh - T - B, pw = cw - 2 * px;
    const m = set.shared ? gm : Math.max(5, ...st.waves.map(w => Math.max(...w.map(Math.abs)))) * 1.1;
    const L = st.mean.length, fx = j => x + px + j / (L - 1) * pw, fy = v => y + T + ph / 2 - v / m * ph / 2;
    ctx.save(); ctx.beginPath(); ctx.rect(x + 1, y + T, cw - 2, ph); ctx.clip();
    ctx.strokeStyle = C["ink-2"]; ctx.lineWidth = 1; ctx.globalAlpha = Math.max(.06, Math.min(.4, 5 / st.n));
    st.waves.forEach((w, q) => { ctx.beginPath(); for (let k = 0; k < w.length; k++) { const X = fx(k - st.al[q] - st.lagMin), Y = fy(w[k]); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); } ctx.stroke(); });
    ctx.globalAlpha = 1; ctx.strokeStyle = C.mean; ctx.lineWidth = 2; ctx.beginPath(); let s0 = false;
    for (let j = 0; j < L; j++) { if (!st.ok[j]) continue; const X = fx(j), Y = fy(st.mean[j]); s0 ? ctx.lineTo(X, Y) : (ctx.moveTo(X, Y), s0 = true); }
    ctx.stroke(); ctx.restore();
  }
}
function fillWaveWellSelect() {
  const wells = [...F.recordedWells].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0) || parseInt(a.slice(1)) - parseInt(b.slice(1)));
  $("wfWell").innerHTML = `<option value="sel">Well of the selected electrode</option>` + wells.map(w => `<option value="${w}">${w}${F.wells[w] && F.wells[w].what ? " · " + esc(F.wells[w].what) : ""}</option>`).join("");
}
{
  for (const id of ["wfN", "wfAlign", "wfView", "wfScale", "wfWell"]) $(id).addEventListener("change", () => F && drawWaveforms());
  const grid = $("wfGrid");
  const gh = e => { const r = grid.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return (hit.wg || []).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); };
  grid.addEventListener("mousemove", e => {
    const h = gh(e); if (!h) return hideTip(); const ch = F.channels[h.c];
    if (!h.d) return showTip(e, `<b>${ch.label}</b><br>not recorded`);
    if (!h.d.st) return showTip(e, `<b>${ch.label}</b><br>no spikes in this window`);
    const m = waveMeasures(F, h.d.st, h.c);
    showTip(e, `<b>${ch.label}</b> · ${fmt(h.d.all, 0)} spikes in window${h.d.st.n < h.d.all ? ` (${h.d.st.n} drawn)` : ""}<br>mean peak-to-peak ${fmt(m.ptp, 1)} µV · SNR ${fmt(m.snr, 1)}<br>click to select`);
  });
  grid.addEventListener("mouseleave", hideTip);
  grid.addEventListener("click", e => { const h = gh(e); if (h && h.d) select(h.c); });
  $("wfMain").addEventListener("mousemove", e => {
    const h = hit.wf; if (!h) return; const x = e.clientX - $("wfMain").getBoundingClientRect().left; if (x < h.Lm || x > h.Lm + h.pw) return hideTip();
    let best = -1, bd = 1e9; for (const j of h.okJ) { const d = Math.abs(h.fx(h.ms(j)) - x); if (d < bd) { bd = d; best = j; } }
    if (best < 0) return hideTip();
    showTip(e, `<b>${fmt(h.ms(best), 3)} ms</b> (sample ${best + h.st.lagMin >= 0 ? "+" : ""}${best + h.st.lagMin})<br>mean ${fmt(h.st.mean[best], 2)} µV · SD ${fmt(h.st.sd[best], 2)} µV`);
  });
  $("wfMain").addEventListener("mouseleave", hideTip);
}

/* =====================================================================
 * Activity replay
 * Activity of an electrode at time t = number of its spikes with
 * t - Δ < spike time <= t (causal window of width Δ). A plain count:
 * no kernel, no smoothing. The plate map shows it during replay.
 * ===================================================================== */
const P = { active: false, playing: false, t: 0, speed: 1, win: 0.1, raf: 0, last: 0, counts: null, N: 1 };
function replayScale() { // fixed colour scale for the whole replay: 99th percentile of non-zero window counts over the recording
  const tmp = new Int32Array(F.channels.length), vals = [], K = 2000;
  for (let k = 1; k <= K; k++) { windowCounts(F, k / K * F.duration, P.win, tmp); for (const c of F.recorded) if (tmp[c]) vals.push(tmp[c]); }
  vals.sort((a, b) => a - b);
  P.N = Math.max(1, vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * .99))] : 1);
}
const fmtClock = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(3).padStart(6, "0")}`; };
const fmtWin = s => s >= 1 ? fmt(s, 2) + " s" : fmt(s * 1000, 0) + " ms";

function drawTimeline() { // population spike rate over the whole recording (all recorded electrodes)
  if (folded("mapCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const cv = $("tl"), { ctx, W, H } = setup(cv), pw = W - RL - RR, T = 4, B = 18, ph = H - T - B;
  const nb = Math.max(20, Math.min(1200, Math.floor(pw / 2))), bw = F.duration / nb, bins = new Float64Array(nb);
  for (let i = 0; i < F.n; i++) bins[Math.min(nb - 1, Math.floor(F.times[i] / bw))]++;
  for (let b = 0; b < nb; b++) bins[b] /= bw;
  const mx = Math.max(1e-9, ...bins);
  ctx.fillStyle = C.accent; ctx.globalAlpha = .8; const bpx = pw / nb;
  for (let b = 0; b < nb; b++) if (bins[b]) { const h = bins[b] / mx * ph; ctx.fillRect(RL + b * bpx, T + ph - h, Math.max(1, bpx - (bpx > 3 ? 1 : 0)), h); }
  ctx.globalAlpha = 1; ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(RL, T + ph + .5); ctx.lineTo(RL + pw, T + ph + .5); ctx.stroke();
  ctx.fillStyle = C.muted; ctx.font = `13px ${C.font}`; ctx.textAlign = "right"; ctx.textBaseline = "top"; ctx.fillText(`${fmt(mx, 0)}/s`, RL - 6, T);
  ctx.textAlign = "center";
  for (const v of niceTicks(0, F.duration, Math.max(3, Math.floor(pw / 90)))) ctx.fillText(fmtTime(v), RL + v / F.duration * pw, T + ph + 4);
  hit.tl = { pw, T, ph, nb, bw, bins };
  drawPlayheads();
}
function drawPlayheads() {
  for (const [id, g, map] of [["tlPH", hit.tl, t => RL + t / F.duration * hit.tl.pw], ["rPH", hit.raster, t => RL + (t - S.t0) / (S.t1 - S.t0) * hit.raster.pw]]) {
    const cv = $(id), { ctx, H } = setup(cv); if (!g || !P.active) continue;
    const x = map(P.t); if (x < RL - 1 || x > RL + g.pw + 1) continue;
    const bottom = id === "rPH" ? H - 30 : g.T + g.ph;
    ctx.fillStyle = C.ink; ctx.fillRect(Math.round(x) - 1, 0, 2, bottom);
    ctx.beginPath(); ctx.moveTo(x - 5, 0); ctx.lineTo(x + 5, 0); ctx.lineTo(x, 7); ctx.fill();
  }
}
function renderReplay() {
  if (!F) return;
  if (!P.counts || P.counts.length !== F.channels.length) P.counts = new Int32Array(F.channels.length);
  const n = windowCounts(F, P.t, P.win, P.counts);
  $("clock").textContent = `${fmtClock(P.t)} / ${fmtClock(F.duration)}`;
  $("replayInfo").textContent = P.active ? `${fmt(n, 0)} spikes on the plate in the last ${fmtWin(P.win)}` : "";
  $("playBtn").textContent = P.playing ? "❚❚ Pause" : "▶ Play"; $("stopBtn").disabled = !P.active;
  // keep the playhead inside the raster window (playing or seeking): move the window, keeping its length
  if (P.active && (P.t > S.t1 || P.t < S.t0) && S.t1 - S.t0 < F.duration) { const s = S.t1 - S.t0, a = Math.max(0, Math.min(P.t, F.duration - s)); setWindow(a, a + s); }
  drawPlate(); drawPlayheads();
}
function tick(now) {
  const dt = Math.min(.25, (now - P.last) / 1000); P.last = now;
  P.t = Math.min(F.duration, P.t + dt * P.speed);
  if (P.t >= F.duration) P.playing = false;
  renderReplay();
  if (P.playing) P.raf = requestAnimationFrame(tick);
}
function play() { if (!F) return; if (P.t >= F.duration) P.t = 0; P.active = true; P.playing = true; P.last = performance.now(); cancelAnimationFrame(P.raf); P.raf = requestAnimationFrame(tick); renderReplay(); }
function pause() { P.playing = false; cancelAnimationFrame(P.raf); renderReplay(); }
function stopReplay() { P.playing = false; P.active = false; P.t = 0; cancelAnimationFrame(P.raf); if (F) renderReplay(); }
function seek(t) { P.t = Math.min(Math.max(0, t), F.duration); P.active = true; renderReplay(); }
{
  $("playBtn").addEventListener("click", e => { P.playing ? pause() : play(); e.currentTarget.blur(); });
  $("stopBtn").addEventListener("click", e => { stopReplay(); e.currentTarget.blur(); });
  $("speedSel").addEventListener("change", e => { P.speed = +e.target.value; e.target.blur(); });
  $("winSel").addEventListener("change", e => { P.win = +e.target.value; e.target.blur(); if (F) { replayScale(); renderReplay(); } });
  const tl = $("tl"); let drag = false;
  const tOf = e => Math.min(Math.max((e.clientX - tl.getBoundingClientRect().left - RL) / hit.tl.pw, 0), 1) * F.duration;
  tl.addEventListener("pointerdown", e => { if (!F || e.button !== 0) return; drag = true; tl.setPointerCapture(e.pointerId); seek(tOf(e)); });
  tl.addEventListener("pointermove", e => {
    if (!F || !hit.tl) return; const t = tOf(e);
    if (drag) { hideTip(); return seek(t); }
    const b = Math.min(hit.tl.nb - 1, Math.floor(t / hit.tl.bw));
    showTip(e, `<b>${fmtClock(t)}</b><br>${fmt(hit.tl.bins[b], 0)} spikes/s on the plate · click to move the playhead`);
  });
  tl.addEventListener("pointerup", () => { drag = false; }); tl.addEventListener("pointercancel", () => { drag = false; });
  tl.addEventListener("mouseleave", hideTip);
  document.addEventListener("keydown", e => {
    if (!F || folded("mapCard") || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName) || e.target === $("plate")) return; // the replay is hidden while its panel is collapsed
    if (e.code === "Space") { e.preventDefault(); P.playing ? pause() : play(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); seek(P.t + (e.shiftKey ? 10 : 1) * P.win * (e.key === "ArrowRight" ? 1 : -1)); }
  });
}

/* =====================================================================
 * Firing statistics panel
 * ===================================================================== */
const FS = { prm: null, a: 0, T: 1, el: [], wells: [], sort: { key: "well", dir: 1 } };
function fsParams() {
  const num = (id, def, lo) => { const v = parseFloat($(id).value); return Number.isFinite(v) && v >= lo ? v : def; };
  return { activePerMin: num("fsActive", 5, 0), fanoBin: num("fsBin", 1, 0.001), shortIsi: num("fsShort", 1.5, 0) / 1000,
    minIsi: Math.round(num("fsMinIsi", 20, 2)), acgW: num("fsAcgW", 100, 1) / 1000, acgB: num("fsAcgB", 1, 0.08) / 1000,
    burstIsi: num("nbBIsi", 100, 1) / 1000, burstMinSpikes: Math.round(num("nbBMin", 5, 2)) };   // single-electrode bursts: the burst-grouping settings of Network bursts
}
function periodTimes(c) { return timesIn(F, c, FS.a, FS.a + FS.T); } // spike times of electrode c inside the analysis period
function timesIn(R, c, a, b) { // spike times of electrode c of recording R in [a, b], as Float64Array
  const idx = R.perCh[c], t = R.times; let lo = 0, hi = idx.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[idx[m]] < a) lo = m + 1; else hi = m; }
  let e = lo; hi = idx.length; while (e < hi) { const m = (e + hi) >> 1; if (t[idx[m]] <= b) e = m + 1; else hi = m; }
  return Float64Array.from(idx.subarray(lo, e), i => t[i]);
}
// Analysis period: a rule (whole recording, first or last N minutes, from – to, raster window) applied to each recording's duration.
// The rule is part of the tab's controls, so each recording keeps its own; "Apply to all open recordings" copies it to every tab.
const PER_IDS = ["fsPeriod", "fsPerMin", "fsFrom", "fsTo"];
const perCtrl = () => Object.fromEntries(PER_IDS.map(id => [id, $(id).value]));
function periodRule(c) { // the rule as text, from control values (live or stored per tab)
  const v = c.fsPeriod; return v === "first" || v === "last" ? `${v} ${c.fsPerMin} min` : v === "custom" ? `${c.fsFrom} – ${c.fsTo}` : v;
}
function periodOf(c, dur, win) { // { a, T, note } of the rule c in a recording of duration dur (s); win: the raster window { t0, t1 }
  const v = c.fsPeriod, m = parseFloat(c.fsPerMin) * 60; let a = 0, b = dur, note = "";
  if (v === "window") { a = win.t0; b = win.t1; }
  else if (v === "first" || v === "last") { if (m > 0) { if (v === "first") b = Math.min(dur, m); else a = Math.max(0, dur - m); if (m > dur) note = `the recording lasts ${fmtTime(dur)}, less than ${fmt(m / 60, 2)} min: whole recording used`; } }
  else if (v === "custom") { const x = parseTime(c.fsFrom), y = parseTime(c.fsTo);
    if (!(x >= 0 && y > x)) note = "from – to is not a valid period: whole recording used";
    else if (x >= dur) note = `the recording ends at ${fmtTime(dur)}, before the period starts: whole recording used`;
    else { a = x; b = Math.min(y, dur); if (y > dur) note = `the recording ends at ${fmtTime(dur)}: period cut there`; } }
  return { a, T: b - a, note };
}
function periodLabel(fs = FS, v = $("fsPeriod").value) { // the period in words, for the panel subtitles
  const span = `${timeLabel(fs.a, fs.T)} – ${timeLabel(fs.a + fs.T, fs.T)}`;
  return v === "window" ? `raster window ${span}` : v === "all" ? `whole recording (${fmtTime(fs.T)})` : `period ${span} (${fmtTime(fs.T)})`;
}
function computeStats() {
  FS.prm = fsParams();
  const v = $("fsPeriod").value; $("fsCard").querySelector(".fsper-min").hidden = !(v === "first" || v === "last"); $("fsCard").querySelector(".fsper-custom").hidden = v !== "custom";
  const per = periodOf(perCtrl(), F.duration, S); FS.a = per.a; FS.T = per.T; FS.note = per.note;
  FS.el = [];
  for (const c of F.rows) FS.el[c] = electrodeStats(periodTimes(c), FS.a, FS.T, FS.prm);
  // per well: summaries over active electrodes
  const byWell = new Map();
  for (const c of F.rows) { const w = F.channels[c].well; if (!byWell.has(w)) byWell.set(w, []); byWell.get(w).push(c); }
  FS.wells = [...byWell.entries()].map(([w, cs]) => {
    const act = cs.filter(c => FS.el[c].active), tot = cs.reduce((s, c) => s + FS.el[c].N, 0);
    const sum = key => { const v = act.map(c => FS.el[c][key]).filter(Number.isFinite); if (!v.length) return { n: 0 };
      const mu = v.reduce((s, x) => s + x, 0) / v.length; return { n: v.length, med: quantileSorted(Float64Array.from(v).sort(), .5), mean: mu, sd: sampleSD(v, mu) }; };
    return { well: w, treat: F.wells[w] && F.wells[w].what || "", recorded: cs.length, active: act.length, wellRate: tot / FS.T,
      rate: sum("rate"), cv: sum("cv"), cv2: sum("cv2"), lv: sum("lv"), medIsi: sum("medIsi"), fano: sum("fano"),
      burstRate: sum("burstRate"), burstDur: sum("burstDur"), burstIbi: sum("burstIbi"), randomPct: sum("randomPct") };
  }).sort((p, q) => (p.treat || "~").localeCompare(q.treat || "~") || p.well.localeCompare(q.well, undefined, { numeric: true }));
}
const EL_COLS = [
  ["label", "Electrode", null], ["well", "Well", null], ["treat", "Treatment", null], ["active", "Active", "active"], ["N", "Spikes", "rate"],
  ["rate", "Rate (Hz)", "rate"], ["fano", "Fano", "fano"], ["medIsi", "Median ISI (ms)", "isi"], ["meanIsi", "Mean ISI (ms)", "isi"],
  ["cv", "CV", "cv"], ["cv2", "CV2", "cv2"], ["lv", "LV", "lv"], ["shortPct", "ISI < limit (%)", "short"],
  ["burstRate", "Bursts/min", "bursts"], ["burstDur", "Burst duration (ms)", "bursts"], ["burstIbi", "Burst interval (s)", "bursts"], ["randomPct", "Random spikes (%)", "bursts"]];
function elValue(c, k) {
  const ch = F.channels[c], s = FS.el[c];
  if (k === "label") return ch.label; if (k === "well") return ch.well; if (k === "treat") return F.wells[ch.well] && F.wells[ch.well].what || "";
  if (k === "active") return s.active ? 1 : 0; if (k === "medIsi" || k === "meanIsi" || k === "burstDur") return s[k] * 1000; return s[k];
}
function drawStatsTable() {
  const only = $("fsOnlyActive").checked, { key, dir } = FS.sort;
  const rows = F.rows.filter(c => !only || FS.el[c].active || c === S.sel);
  const ord = c => { const ch = F.channels[c]; return ch.wr * 1e6 + ch.wc * 1e4 + ch.er * 100 + ch.ec; };
  rows.sort((p, q) => {
    if (key === "label" || key === "well") return (ord(p) - ord(q)) * dir;
    const A = elValue(p, key), B = elValue(q, key);
    if (typeof A === "string") return A.localeCompare(B) * dir || ord(p) - ord(q);
    const an = Number.isFinite(A), bn = Number.isFinite(B); if (!an || !bn) return an === bn ? ord(p) - ord(q) : an ? -1 : 1; // missing values last
    return (A - B) * dir || ord(p) - ord(q);
  });
  const d = { rate: 3, fano: 2, medIsi: 1, meanIsi: 1, cv: 2, cv2: 2, lv: 2, shortPct: 2, N: 0, burstRate: 2, burstDur: 0, burstIbi: 2, randomPct: 1 };
  $("fsTable").tHead.innerHTML = "<tr>" + EL_COLS.map(([k, t, info]) => `<th data-k="${k}" class="${["label", "well", "treat"].includes(k) ? "" : "n"}">${t}${key === k ? (dir > 0 ? " ▲" : " ▼") : ""}${info ? ` <button class="ib" data-info="${info}" aria-label="About ${t}">i</button>` : ""}</th>`).join("") + "</tr>";
  $("fsTable").tBodies[0].innerHTML = rows.map(c => {
    const s = FS.el[c];
    return `<tr data-c="${c}" class="${c === S.sel ? "sel" : ""}${s.active ? "" : " inactive"}">` + EL_COLS.map(([k]) => {
      const v = elValue(c, k);
      if (k === "active") return `<td class="n">${v ? "yes" : "no"}</td>`;
      if (typeof v === "string") return `<td>${esc(v)}</td>`;
      return `<td class="n">${fmt(v, d[k])}</td>`;
    }).join("") + "</tr>";
  }).join("");
  $("fsCount").textContent = `${rows.length} electrodes · ${F.rows.filter(c => FS.el[c].active).length} active of ${F.rows.length} recorded`;
}
function drawWellTable() {
  const mode = $("fsSummary").value, cell = (o, dd) => !o.n ? "–" : mode === "median" ? fmt(o.med, dd) : `${fmt(o.mean, dd)} ± ${fmt(o.sd, dd)}`;
  const ms = o => o.n ? { ...o, med: o.med * 1000, mean: o.mean * 1000, sd: o.sd * 1000 } : o;
  $("fsWells").tHead.innerHTML = `<tr><th>Treatment</th><th>Well</th><th class="n">Active / recorded <button class="ib" data-info="active" aria-label="About active">i</button></th><th class="n">Well rate (spikes/s) <button class="ib" data-info="wellrate" aria-label="About well rate">i</button></th>`
    + [["Rate (Hz)", "rate"], ["CV", "cv"], ["CV2", "cv2"], ["LV", "lv"], ["Median ISI (ms)", "isi"], ["Fano", "fano"], ["Bursts/min", "bursts"], ["Burst duration (ms)", "bursts"], ["Burst interval (s)", "bursts"], ["Random spikes (%)", "bursts"]]
      .map(([t, i]) => `<th class="n">${t} <button class="ib" data-info="${i}" aria-label="About ${t}">i</button></th>`).join("") + "</tr>";
  let last = null;
  $("fsWells").tBodies[0].innerHTML = FS.wells.map(w => {
    const first = w.treat !== last; last = w.treat;
    return `<tr class="${first ? "grp" : ""}"><td>${first ? esc(w.treat || "no treatment") : ""}</td><td>${w.well}</td><td class="n">${w.active} / ${w.recorded}</td><td class="n">${fmt(w.wellRate, 2)}</td>`
      + `<td class="n">${cell(w.rate, 3)}</td><td class="n">${cell(w.cv, 2)}</td><td class="n">${cell(w.cv2, 2)}</td><td class="n">${cell(w.lv, 2)}</td><td class="n">${cell(ms(w.medIsi), 1)}</td><td class="n">${cell(w.fano, 2)}</td>`
      + `<td class="n">${cell(w.burstRate, 2)}</td><td class="n">${cell(ms(w.burstDur), 0)}</td><td class="n">${cell(w.burstIbi, 2)}</td><td class="n">${cell(w.randomPct, 1)}</td></tr>`;
  }).join("");
  $("fsWellNote").textContent = `${mode === "median" ? "Median" : "Mean ± SD"} over the active electrodes of each well. Electrodes in a well are not independent samples: compare treatments across wells.`;
}

/* ---------- charts of the selected electrode ---------- */
function axesFrame(ctx, W, H, o) { // o: x0,x1,y0,y1, xTicks, yTicks, xFmt, yFmt, xLabel, yLabel, logX
  const L = 52, R = 10, T = 8, B = 34, pw = W - L - R, ph = H - T - B;
  const lx = v => Math.log10(v), fx = o.logX ? v => L + (lx(v) - lx(o.x0)) / (lx(o.x1) - lx(o.x0)) * pw : v => L + (v - o.x0) / (o.x1 - o.x0) * pw;
  const fy = v => T + ph - (v - o.y0) / (o.y1 - o.y0) * ph;
  ctx.font = `13px ${C.font}`; ctx.fillStyle = C.muted; ctx.lineWidth = 1;
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const v of o.yTicks) { const y = Math.round(fy(v)) + .5; ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(o.yFmt(v), L - 6, y); }
  ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(L, T + ph + .5); ctx.lineTo(L + pw, T + ph + .5); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const v of o.xTicks) { const x = fx(v); if (x >= L - 1 && x <= L + pw + 1) ctx.fillText(o.xFmt(v), x, T + ph + 5); }
  ctx.fillText(o.xLabel, L + pw / 2, H - 13);
  ctx.save(); ctx.translate(11, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "middle"; ctx.fillText(o.yLabel, 0, 0); ctx.restore();
  return { L, T, pw, ph, fx, fy };
}
function drawStatCharts() {
  if (folded("fsCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const c = S.sel, t = c >= 0 ? periodTimes(c) : new Float64Array(0), prm = FS.prm, s = c >= 0 ? FS.el[c] : null;
  $("fsSel").textContent = c >= 0 ? `${F.channels[c].label} · ${fmt(t.length, 0)} spikes in the period` : "";
  // 1. rate over time
  { const cv = $("fsRate"), { ctx, W, H } = setup(cv); hit.fsRate = null;
    const n = binCounts(t, FS.a, FS.T, prm.fanoBin), K = n.length;
    if (!K) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("Period shorter than one bin", W / 2, H / 2); }
    else {
      const r = Array.from(n, v => v / prm.fanoBin), mx = Math.max(1e-9, ...r, s.rate) * 1.05, yt = niceTicks(0, mx, 4);
      const f = axesFrame(ctx, W, H, { x0: FS.a, x1: FS.a + K * prm.fanoBin, y0: 0, y1: Math.max(mx, yt[yt.length - 1]), xTicks: niceTicks(FS.a, FS.a + K * prm.fanoBin, 6), yTicks: yt, xFmt: v => timeLabel(v, FS.T), yFmt: v => fmt(v, 1), xLabel: "time", yLabel: "spikes/s" });
      ctx.fillStyle = C.accent; const bp = f.pw / K;
      for (let k = 0; k < K; k++) if (r[k]) { const y = f.fy(r[k]); ctx.fillRect(f.L + k * bp + (bp > 3 ? .5 : 0), y, Math.max(1, bp - (bp > 3 ? 1 : 0)), f.T + f.ph - y); }
      ctx.strokeStyle = C.ink; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(f.L, f.fy(s.rate)); ctx.lineTo(f.L + f.pw, f.fy(s.rate)); ctx.stroke(); ctx.setLineDash([]);
      hit.fsRate = { f, K, bp, r };
    }
  }
  // 2. log-ISI histogram
  { const cv = $("fsIsi"), { ctx, W, H } = setup(cv); hit.fsIsi = null;
    const ih = isiHistogram(t, 10, 1e-4, 100);
    if (!ih.n) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("Fewer than two spikes", W / 2, H / 2); }
    else {
      const mx = Math.max(...ih.h) * 100 * 1.08 || 1, yt = niceTicks(0, mx, 4);
      const f = axesFrame(ctx, W, H, { x0: 1e-4, x1: 100, y0: 0, y1: Math.max(mx, yt[yt.length - 1]), logX: true, xTicks: [1e-4, 1e-3, 1e-2, 1e-1, 1, 10, 100], yTicks: yt,
        xFmt: v => v < 1e-3 ? "0.1 ms" : v < 1 ? fmt(v * 1000, 0) + " ms" : fmt(v, 0) + " s", yFmt: v => fmt(v, 1), xLabel: "inter-spike interval (log scale)", yLabel: "% of ISIs" });
      if (F.minIsiAll > 1e-4 && Number.isFinite(F.minIsiAll)) { ctx.fillStyle = C.empty; ctx.fillRect(f.L, f.T, f.fx(F.minIsiAll) - f.L, f.ph); }
      ctx.fillStyle = C.accent;
      for (let k = 0; k < ih.nb; k++) if (ih.h[k]) { const x0 = f.fx(ih.edge(k)), x1 = f.fx(ih.edge(k + 1)), y = f.fy(ih.h[k] * 100); ctx.fillRect(x0 + .5, y, Math.max(1, x1 - x0 - 1), f.T + f.ph - y); }
      ctx.strokeStyle = C.critical; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; const xs = f.fx(prm.shortIsi);
      if (prm.shortIsi > 1e-4) { ctx.beginPath(); ctx.moveTo(xs, f.T); ctx.lineTo(xs, f.T + f.ph); ctx.stroke(); } ctx.setLineDash([]);
      hit.fsIsi = { f, ih };
    }
  }
  // 3. autocorrelogram
  { const cv = $("fsAcg"), { ctx, W, H } = setup(cv); hit.fsAcg = null;
    if (t.length < 2) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("Fewer than two spikes", W / 2, H / 2); }
    else {
      const a = autocorrelogram(t, prm.acgW, prm.acgB), mx = Math.max(...a.c, s.rate) * 1.08 || 1, yt = niceTicks(0, mx, 4), Wms = prm.acgW * 1000;
      const f = axesFrame(ctx, W, H, { x0: -Wms, x1: Wms, y0: 0, y1: Math.max(mx, yt[yt.length - 1]), xTicks: niceTicks(-Wms, Wms, 8), yTicks: yt, xFmt: v => fmt(v, 0), yFmt: v => fmt(v, 1), xLabel: "lag (ms)", yLabel: "spikes/s" });
      const dm = F.minIsiAll * 1000; if (Number.isFinite(dm) && dm > 0 && dm < Wms) { ctx.fillStyle = C.empty; ctx.fillRect(f.fx(-dm), f.T, f.fx(dm) - f.fx(-dm), f.ph); }
      ctx.fillStyle = C.accent; const bms = prm.acgB * 1000;
      for (let k = 0; k < 2 * a.K; k++) if (a.c[k]) { const x0 = f.fx((k - a.K) * bms), x1 = f.fx((k - a.K + 1) * bms), y = f.fy(a.c[k]); ctx.fillRect(x0 + (x1 - x0 > 3 ? .5 : 0), y, Math.max(1, x1 - x0 - (x1 - x0 > 3 ? 1 : 0)), f.T + f.ph - y); }
      ctx.strokeStyle = C.ink; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(f.L, f.fy(s.rate)); ctx.lineTo(f.L + f.pw, f.fy(s.rate)); ctx.stroke(); ctx.setLineDash([]);
      hit.fsAcg = { f, a, bms };
    }
  }
  // headline numbers of the selected electrode
  $("fsSelStats").innerHTML = !s ? "" : [["Rate", `${fmt(s.rate, 3)} Hz`, "rate"], ["Active", s.active ? "yes" : "no", "active"], ["Fano", fmt(s.fano, 2), "fano"], ["Median ISI", `${fmt(s.medIsi * 1000, 1)} ms`, "isi"],
    ["CV", fmt(s.cv, 2), "cv"], ["CV2", fmt(s.cv2, 2), "cv2"], ["LV", fmt(s.lv, 2), "lv"], [`ISI < ${fmt(prm.shortIsi * 1000, 1)} ms`, `${fmt(s.shortPct, 2)} %`, "short"],
    ["Bursts", `${fmt(s.burstRate, 2)} /min`, "bursts"], ["Burst duration", `${fmt(s.burstDur * 1000, 0)} ms`, "bursts"], ["Burst interval", `${fmt(s.burstIbi, 2)} s`, "bursts"], ["Random spikes", `${fmt(s.randomPct, 1)} %`, "bursts"]]
    .map(([k, v, i]) => `<div><span>${k} <button class="ib" data-info="${i}" aria-label="About ${k}">i</button></span><b>${v}</b></div>`).join("")
    + (s.nIsi < prm.minIsi ? `<div style="grid-column:1/-1"><span>ISI statistics need at least ${prm.minIsi} intervals; this electrode has ${s.nIsi}.</span></div>` : "");
}
function drawStats() {
  computeStats(); drawStatsTable(); drawWellTable(); drawStatCharts();
  const dm = F.minIsiAll * 1000, post = F.header.NumSamplesPerBlock - (F.n ? F.trig[0] : 0);
  $("fsDead").innerHTML = Number.isFinite(dm) ? `<b>Detector limit:</b> the shortest interval between two spikes of the same electrode in this file is ${fmt(dm, 2)} ms`
    + (F.overlap === "false" && dm >= post / F.fs * 1000 * 0.99 ? ` — just over the ${fmt(post / F.fs * 1000, 2)} ms that each cut-out lasts after the threshold crossing, and the detector settings say "Allow Sample Overlap: false". The detector cannot register a new spike before the previous cut-out ends, so intervals below ${fmt(dm, 2)} ms, the short-ISI percentage and the empty centre of the autocorrelogram reflect the detector, not the neurons.` : ".")
    + ` <button class="ib" data-info="dead" aria-label="About the detector limit">i</button>` : "";
  const p = periodLabel();
  $("fsPerNote").textContent = FS.note ? "Note: " + FS.note : "";
  $("fsSub").textContent = `Per electrode over the ${p} · active: ≥ ${fmt(FS.prm.activePerMin, 2)} spikes/min · rate bins and Fano factor: ${fmt(FS.prm.fanoBin, 3)} s · ISI statistics from ≥ ${FS.prm.minIsi} intervals · bursts: ≥ ${FS.prm.burstMinSpikes} spikes with every interval ≤ ${fmt(FS.prm.burstIsi * 1000, 0)} ms (the burst-grouping settings of Network bursts) · click a row to select the electrode · click i for definitions`;
  if (["fano", "cv", "cv2", "lv", "medIsi", "shortPct"].includes($("plateMetric").value)) { hit.plateKey = null; drawPlate(); }
  computeNB(); drawNB();
}

/* ---------- info panels: the definitions (INFO) are in js/info.js ---------- */
function showInfo(key) {
  const [title, html] = INFO[key]; $("infoTitle").innerHTML = title; $("infoBody").innerHTML = html; hideTip(); $("infoDlg").showModal();
}
{
  document.addEventListener("click", e => { const b = e.target.closest(".ib"); if (b) { e.preventDefault(); e.stopPropagation(); showInfo(b.dataset.info); } }, true);
  $("infoClose").addEventListener("click", () => $("infoDlg").close());
  $("infoDlg").addEventListener("click", e => { if (e.target === $("infoDlg")) $("infoDlg").close(); });
  for (const id of ["fsActive", "fsBin", "fsShort", "fsMinIsi", "fsAcgW", "fsAcgB", "fsPeriod", "fsPerMin"]) $(id).addEventListener("change", () => F && drawStats());
  for (const id of ["fsFrom", "fsTo"]) $(id).addEventListener("change", e => { const ok = parseTime(e.target.value) >= 0; e.target.toggleAttribute("aria-invalid", !ok); if (F) drawStats(); });
  $("fsPerAll").addEventListener("click", () => { // the same period rule in every open recording, each recomputed
    if (!F) return; const vals = perCtrl(), back = CUR, rule = periodRule(vals); saveTab();
    for (const t of TABS) { if (t.id === back) continue; Object.assign(t.st.ctrl, vals); CUR = t.id; installTab(t); computeStats(); computeNB(); saveTab(); }
    CUR = back; F = null; activate(back);
    $("fsPerNote").textContent = (FS.note ? "Note: " + FS.note + ". " : "") + `Period “${rule === "all" ? "whole recording" : rule === "window" ? "raster window" : rule}” set in all ${TABS.length} open recording${TABS.length > 1 ? "s" : ""}.`;
  });
  $("fsSummary").addEventListener("change", () => F && drawWellTable());
  $("fsOnlyActive").addEventListener("change", () => F && drawStatsTable());
  $("fsTable").addEventListener("click", e => {
    const th = e.target.closest("th[data-k]"); if (th) { const k = th.dataset.k; FS.sort = { key: k, dir: FS.sort.key === k ? -FS.sort.dir : (["label", "well", "treat"].includes(k) ? 1 : -1) }; return drawStatsTable(); }
    const tr = e.target.closest("tr[data-c]"); if (tr) select(+tr.dataset.c);
  });
  const hov = (id, fn) => { $(id).addEventListener("mousemove", e => { const r = e.target.getBoundingClientRect(), html = fn(e.clientX - r.left, e.clientY - r.top); html ? showTip(e, html) : hideTip(); }); $(id).addEventListener("mouseleave", hideTip); };
  hov("fsRate", x => { const h = hit.fsRate; if (!h) return null; const k = Math.floor((x - h.f.L) / h.bp); if (k < 0 || k >= h.K) return null; const a = FS.a + k * FS.prm.fanoBin;
    return `<b>${timeLabel(a, FS.T)} – ${timeLabel(a + FS.prm.fanoBin, FS.T)}</b><br>${fmt(h.r[k] * FS.prm.fanoBin, 0)} spikes · ${fmt(h.r[k], 2)} spikes/s`; });
  hov("fsIsi", x => { const h = hit.fsIsi; if (!h) return null; for (let k = 0; k < h.ih.nb; k++) { const x0 = h.f.fx(h.ih.edge(k)), x1 = h.f.fx(h.ih.edge(k + 1)); if (x >= x0 && x < x1) { const f = v => v < 1 ? fmt(v * 1000, v < 0.01 ? 2 : 1) + " ms" : fmt(v, 2) + " s";
      return `<b>${f(h.ih.edge(k))} – ${f(h.ih.edge(k + 1))}</b><br>${fmt(h.ih.h[k] * 100, 2)} % of ISIs (${fmt(Math.round(h.ih.h[k] * h.ih.n), 0)})`; } } return null; });
  hov("fsAcg", x => { const h = hit.fsAcg; if (!h) return null; const k = Math.floor((x - h.f.L) / h.f.pw * 2 * h.a.K); if (k < 0 || k >= 2 * h.a.K) return null; const l0 = (k - h.a.K) * h.bms;
    return `<b>${fmt(l0, 1)} to ${fmt(l0 + h.bms, 1)} ms</b><br>${fmt(h.a.c[k], 2)} spikes/s`; });
  const csv = (name, header, rows) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([[header, ...rows].join("\n")], { type: "text/csv" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const base = () => F.name.replace(/\.spk$/i, "");
  const num = (v, d) => Number.isFinite(v) ? v.toFixed(d) : "";
  $("fsCsvEl").addEventListener("click", () => {
    if (!F) return; const p = FS.prm;
    csv(`${base()}_electrode_stats.csv`, `electrode,well,treatment,active,spikes,period_start_s,period_s,rate_hz,fano,median_isi_ms,mean_isi_ms,cv,cv2,lv,isi_below_${p.shortIsi * 1000}ms_pct,n_isi,bursts,bursts_per_min,burst_duration_ms,burst_interval_s,spikes_per_burst,random_spikes_pct`,
      F.rows.map(c => { const s = FS.el[c], ch = F.channels[c], tr = F.wells[ch.well] && F.wells[ch.well].what || "";
        return [ch.label, ch.well, `"${tr.replace(/"/g, '""')}"`, s.active ? 1 : 0, s.N, num(FS.a, 6), num(FS.T, 6), num(s.rate, 6), num(s.fano, 6), num(s.medIsi * 1000, 6), num(s.meanIsi * 1000, 6), num(s.cv, 6), num(s.cv2, 6), num(s.lv, 6), num(s.shortPct, 6), s.nIsi, s.bursts, num(s.burstRate, 6), num(s.burstDur * 1000, 6), num(s.burstIbi, 6), num(s.burstSpikes, 6), num(s.randomPct, 6)].join(","); }));
  });
  $("fsCsvWell").addEventListener("click", () => {
    if (!F) return; const keys = ["rate", "cv", "cv2", "lv", "medIsi", "fano", "burstRate", "burstDur", "burstIbi", "randomPct"];
    csv(`${base()}_well_stats.csv`, "well,treatment,active,recorded,well_rate_spikes_per_s," + keys.flatMap(k => [`${k}_median`, `${k}_mean`, `${k}_sd`, `${k}_n`]).join(","),
      FS.wells.map(w => [w.well, `"${w.treat.replace(/"/g, '""')}"`, w.active, w.recorded, num(w.wellRate, 6), ...keys.flatMap(k => { const o = w[k], f = k === "medIsi" || k === "burstDur" ? 1000 : 1; return [num(o.med * f, 6), num(o.mean * f, 6), num(o.sd * f, 6), o.n]; })].join(",")));
  });
}

/* =====================================================================
 * Network bursts panel
 * ===================================================================== */

const NB = { prm: null, res: new Map(), well: null, v0: 0, v1: 1, key: "", hit: null, ov: null, hist: null };
const NB_NAME = { isin: "ISI<sub>N</sub>", group: "Burst grouping", recruit: "Recruitment" };
const NB_SHORT = { isin: "ISI_N", group: "Grouping", recruit: "Recruit." };
const NB_COL = { isin: "nb1", group: "nb2", recruit: "nb3" };
function nbParams() {
  const num = (id, def, lo) => { const v = parseFloat($(id).value); return Number.isFinite(v) && v >= lo ? v : def; };
  return { minEl: Math.round(num("nbMinEl", 3, 1)), isinN: Math.round(num("nbN", 10, 2)), isinThr: num("nbThr", 25, 0.1) / 1000, isinMinSpikes: Math.round(num("nbMinSp", 10, 1)),
    burstIsi: num("nbBIsi", 100, 1) / 1000, burstMinSpikes: Math.round(num("nbBMin", 5, 2)), onsetGap: num("nbGap", 100, 1) / 1000, groupPct: Math.min(100, num("nbGPct", 20, 0)),
    recBin: num("nbBin", 50, 1) / 1000, recPct: Math.min(100, num("nbRPct", 25, 0)), prBin: num("nbPrBin", 10, 0.5) / 1000, prSmooth: Math.round(num("nbPrSm", 5, 1)) };
}
const wellOrder = (a, b) => a.charCodeAt(0) - b.charCodeAt(0) || parseInt(a.slice(1)) - parseInt(b.slice(1));
function computeNB() {
  NB.prm = nbParams(); NB.res = new Map();
  for (const w of [...F.recordedWells].sort(wellOrder)) {
    const trains = F.rows.filter(c => F.channels[c].well === w && FS.el[c].active).sort((p, q) => p - q).map(c => ({ c, t: periodTimes(c) }));
    const r = nbWell(trains, FS.a, FS.T, NB.prm);
    r.trains = trains; r.rec = nbRecruitment(trains, FS.a, FS.T, NB.prm.recBin); r.recReq = nbRequired(NB.prm.recPct, trains.length, NB.prm.minEl);
    r.groupReq = nbRequired(NB.prm.groupPct, trains.length, NB.prm.minEl); r.isinD = nbIsinValues(r.s, NB.prm.isinN);
    r.shape = {}; for (const m of NB_METHODS) r.shape[m] = nbProfile(r.s, FS.a, FS.T, r.bursts[m], { bin: NB.prm.prBin, smooth: NB.prm.prSmooth, half: nbProfileHalf(r.bursts[m]) });
    NB.res.set(w, r);
  }
  const sel = $("nbWell"), wells = [...NB.res.keys()];
  if (!NB.res.has(NB.well)) { NB.well = wells.reduce((b, w) => !b || NB.res.get(w).active > NB.res.get(b).active ? w : b, null); }
  sel.innerHTML = wells.map(w => `<option value="${w}"${w === NB.well ? " selected" : ""}>${w}${F.wells[w] && F.wells[w].what ? " · " + esc(F.wells[w].what) : ""} · ${NB.res.get(w).active} active</option>`).join("");
  const key = `${FS.a}|${FS.T}`; if (key !== NB.key) { NB.key = key; NB.v0 = FS.a; NB.v1 = FS.a + Math.min(FS.T, 60); }
}
function drawNB() {
  if (!NB.prm) return;
  const r = NB.res.get(NB.well), p = NB.prm;
  const per = periodLabel();
  $("nbSub").innerHTML = !r ? "" : `Well ${NB.well}: ${r.active} active electrodes (≥ ${fmt(FS.prm.activePerMin, 2)} spikes/min), ${fmt(r.spikes, 0)} spikes in the ${per}. Period and active threshold are those of Firing statistics. `
    + `Required electrodes: grouping ≥ ${r.groupReq}, recruitment ≥ ${r.recReq}, ISI<sub>N</sub> ≥ ${p.minEl}.`;
  drawNbTimeline(); drawNbOverview(); drawNbHist(); drawNbAgree(); drawNbShape(); drawNbTable(); drawCR();
}
// Average network-burst shape of the well shown, for the method chosen (computed for every method in computeNB)
function drawNbShape() {
  if (folded("nbCard")) return;
  const r = NB.res.get(NB.well), m = $("nbPrM").value, cv = $("nbShape"), { ctx, W, H } = setup(cv); NB.shp = null;
  const pr = r && r.shape[m], p = NB.prm, ms = v => v * 1000;
  $("nbShapeSub").innerHTML = !pr ? "" : `${NB_NAME[m]} network bursts of well ${NB.well}: the pooled spikes of its ${r.active} active electrodes counted in ${fmt(ms(p.prBin), 1)} ms bins, smoothed over ${p.prSmooth} bin${p.prSmooth > 1 ? "s" : ""}, `
    + `each network burst aligned on its peak, averaged over ±${fmt(pr.lag[pr.lag.length - 1], 2)} s and scaled so that 0 is the level between bursts and 1 the peak. Rise and decay are measured between the 10 % and 90 % crossings.`;
  const empty = msg => { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText(msg, W / 2, H / 2); };
  const st = (k, v, i) => `<div><span>${k}${i ? ` <button class="ib" data-info="${i}" aria-label="About ${k}">i</button>` : ""}</span><b>${v}</b></div>`, fd = (v, d = 0) => Number.isFinite(v) ? (Math.abs(v) >= 1 ? fmt(v, 2) + " s" : fmt(v * 1000, d) + " ms") : "–";
  if (!pr || !pr.n) { empty(r ? `No ${NB_NAME[m].replace(/<\/?sub>/g, "")} network bursts in this well` : ""); $("nbShapeStats").innerHTML = ""; return; }
  const fin = Array.from(pr.norm).filter(Number.isFinite), lo = Math.min(0, ...fin), half = pr.lag[pr.lag.length - 1], sc = half >= 2 ? 1 : 1000, unit = sc === 1 ? "s" : "ms";
  const y0 = Math.floor(lo * 10) / 10, f = axesFrame(ctx, W, H, { x0: -half * sc, x1: half * sc, y0, y1: 1.05, xTicks: niceTicks(-half * sc, half * sc, 8), yTicks: niceTicks(y0, 1, 5),
    xFmt: v => fmt(v, sc === 1 ? 1 : 0), yFmt: v => fmt(v, 1), xLabel: `time from the peak (${unit})`, yLabel: "normalised activity" });
  ctx.strokeStyle = C.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
  for (const v of [.1, .9]) { const y = Math.round(f.fy(v)) + .5; ctx.beginPath(); ctx.moveTo(f.L, y); ctx.lineTo(f.L + f.pw, y); ctx.stroke(); }
  ctx.setLineDash([]); ctx.strokeStyle = C.axis; const x0 = Math.round(f.fx(0)) + .5; ctx.beginPath(); ctx.moveTo(x0, f.T); ctx.lineTo(x0, f.T + f.ph); ctx.stroke();
  ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath(); let on = false;
  pr.lag.forEach((t, j) => { const v = pr.norm[j]; if (!Number.isFinite(v)) { on = false; return; } const x = f.fx(t * sc), y = f.fy(v); on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; }); ctx.stroke();
  const curve = (fit, span, dir) => { if (!fit || !Number.isFinite(fit.tau)) return; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
    for (let k = 0; k <= 60; k++) { const t = span[0] + (span[1] - span[0]) * k / 60, x = f.fx(t * sc), y = f.fy(fit.A * Math.exp(dir * (t - fit.t0) / fit.tau)); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); ctx.setLineDash([]); };
  curve(pr.rise, pr.riseIdx, 1); curve(pr.decay, pr.decayIdx, -1);
  NB.shp = { f, pr, sc, unit };
  const tau = x => !x || !Number.isFinite(x.tau) ? "–" : `${fd(x.tau, 1)} (r² ${fmt(x.r2, 2)})`;
  $("nbShapeStats").innerHTML = st("Network bursts averaged", fmt(pr.n, 0)) + st("Peak of the average", `${fmt(pr.peakRate, 0)} spikes/s`) + st("Level between bursts", `${fmt(pr.base, 0)} spikes/s`)
    + st("Rise 10 → 90 %", fd(pr.rise1090), "nbShape") + st("τ rise", tau(pr.rise), "nbShape") + st("Decay 90 → 10 %", fd(pr.decay9010), "nbShape") + st("τ decay", tau(pr.decay), "nbShape")
    + (!Number.isFinite(pr.rise1090) || !Number.isFinite(pr.decay9010) ? `<div style="grid-column:1/-1"><span>The average does not cross 10 % and 90 % on both sides of the peak within the window: the events are too short for the bin, or sit inside larger bursts. Try a smaller bin or another method.</span></div>` : "")
    + (pr.rise && pr.rise.r2 < .8 || pr.decay && pr.decay.r2 < .8 ? `<div style="grid-column:1/-1"><span>r² below 0.8: the exponential describes this side poorly; prefer the 10–90 % time.</span></div>` : "");
}
function nbSetView(a, b) {
  const lo = FS.a, hi = FS.a + FS.T, span = Math.min(Math.max(b - a, 2 / F.fs), hi - lo);
  NB.v0 = Math.max(lo, Math.min(a, hi - span)); NB.v1 = NB.v0 + span; drawNbTimeline(); drawNbOverview();
}
function drawNbTimeline() {
  if (folded("nbCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const r = NB.res.get(NB.well), cv = $("nbTl"); NB.hit = null; if (!r) return;
  const A = r.active, rowH = A ? Math.max(3, Math.min(8, Math.floor(260 / A))) : 0, TOP = 64, G = 10, LANE = 18;
  const yR = TOP + G, yL = yR + A * rowH + G, H = yL + 3 * LANE + 26;
  cv.style.height = H + "px"; const { ctx, W } = setup(cv);
  const L = RL, pw = W - RL - RR, v0 = NB.v0, v1 = NB.v1, span = v1 - v0, fx = t => L + (t - v0) / span * pw;
  for (const [id, v] of [["nbFrom", v0], ["nbTo", v1]]) { const el = $(id); if (document.activeElement !== el) { el.value = +v.toFixed(4); el.removeAttribute("aria-invalid"); } }
  // grid and time axis
  const ticks = niceTicks(v0, v1, 8); ctx.font = `13px ${C.font}`; ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const v of ticks) { const x = Math.round(fx(v)) + .5; ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, yL + 3 * LANE); ctx.stroke(); ctx.fillStyle = C.muted; ctx.fillText(timeLabel(v, span), x, yL + 3 * LANE + 7); }
  // 1. electrodes firing per recruitment bin (one bar per bin, or the largest bin under each pixel column)
  const b = NB.prm.recBin, K = r.rec.length, k0 = Math.max(0, Math.floor((v0 - FS.a) / b)), k1 = Math.min(K - 1, Math.floor((v1 - FS.a) / b));
  const fy = n => TOP - (A ? n / A : 0) * (TOP - 4);
  ctx.fillStyle = C.accent; const bpx = pw * b / span;
  if (bpx >= 2) { for (let k = k0; k <= k1; k++) if (r.rec[k]) { const x0 = Math.max(L, fx(FS.a + k * b)), x1 = Math.min(L + pw, fx(FS.a + (k + 1) * b)); if (x1 > x0) ctx.fillRect(x0 + (bpx > 4 ? .5 : 0), fy(r.rec[k]), Math.max(1, x1 - x0 - (bpx > 4 ? 1 : 0)), TOP - fy(r.rec[k])); } }
  else { const col = new Int32Array(Math.ceil(pw) + 1); for (let k = k0; k <= k1; k++) { const x = Math.floor(fx(FS.a + (k + .5) * b) - L); if (x >= 0 && x < col.length && r.rec[k] > col[x]) col[x] = r.rec[k]; }
    for (let x = 0; x < col.length; x++) if (col[x]) ctx.fillRect(L + x, fy(col[x]), 1, TOP - fy(col[x])); }
  ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(L, TOP + .5); ctx.lineTo(L + pw, TOP + .5); ctx.stroke();
  ctx.strokeStyle = C.nb3; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(L, Math.round(fy(r.recReq)) + .5); ctx.lineTo(L + pw, Math.round(fy(r.recReq)) + .5); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
  ctx.fillStyle = C.muted; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  ctx.fillText(String(A), L - 6, fy(A) + 4); ctx.fillText("0", L - 6, TOP - 4); ctx.fillStyle = C.nb3; ctx.fillText(String(r.recReq), L - 6, fy(r.recReq));
  // 2. raster of the well's active electrodes
  ctx.fillStyle = C["ink-2"];
  r.trains.forEach((x, row) => { const y = yR + row * rowH; for (let i = lowerBound(x.t, v0); i < x.t.length && x.t[i] <= v1; i++) ctx.fillRect(Math.floor(fx(x.t[i])), y, 1, Math.max(1, rowH - 1)); });
  ctx.fillStyle = C.muted; ctx.textAlign = "right"; ctx.fillText(`${A} el.`, L - 6, yR + A * rowH / 2);
  // 3. one lane of network bursts per method
  const boxes = [];
  NB_METHODS.forEach((m, li) => {
    const y = yL + li * LANE; ctx.fillStyle = C.muted; ctx.textAlign = "right"; ctx.fillText(NB_SHORT[m], L - 6, y + LANE / 2);
    ctx.fillStyle = C.empty; ctx.fillRect(L, y + 3, pw, LANE - 6);
    ctx.fillStyle = C[NB_COL[m]];
    r.bursts[m].forEach((nb, i) => { if (nb.end < v0 || nb.start > v1) return; const x0 = Math.max(L, fx(nb.start)), x1 = Math.min(L + pw, Math.max(fx(nb.end), fx(nb.start) + 2));
      ctx.fillRect(x0, y + 3, Math.max(2, x1 - x0), LANE - 6); boxes.push({ m, i, x0: x0 - 2, x1: Math.max(x1, x0 + 2) + 2, y0: y, y1: y + LANE }); });
  });
  NB.hit = { L, pw, fx, TOP, yR, yL, rowH, LANE, A, boxes, v0, span };
  const vis = NB_METHODS.map(m => r.bursts[m].filter(nb => nb.end >= v0 && nb.start <= v1).length);
  $("nbInfo").textContent = `${timeLabel(v0, span)} – ${timeLabel(v1, span)} · in view: ${vis.map((n, i) => `${NB_SHORT[NB_METHODS[i]]} ${n}`).join(", ")}`;
}
function drawNbOverview() {
  if (folded("nbCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const r = NB.res.get(NB.well), cv = $("nbOv"), { ctx, W, H } = setup(cv); NB.ov = null; if (!r) return;
  const L = RL, pw = W - RL - RR, col = new Float64Array(Math.max(1, Math.floor(pw))), dt = FS.T / col.length;
  for (const v of r.s) { const x = Math.floor((v - FS.a) / dt); if (x >= 0 && x < col.length) col[x]++; }
  let mx = 0; for (const v of col) if (v > mx) mx = v; mx = mx || 1;
  ctx.fillStyle = C.accent; for (let x = 0; x < col.length; x++) if (col[x]) { const h = Math.max(1, Math.sqrt(col[x] / mx) * (H - 4)); ctx.fillRect(L + x, H - h, 1, h); }
  ctx.fillStyle = C.muted; ctx.font = `13px ${C.font}`; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText("overview", L - 6, H / 2);
  const x0 = L + (NB.v0 - FS.a) / FS.T * pw, x1 = L + (NB.v1 - FS.a) / FS.T * pw;
  ctx.fillStyle = C["accent-wash"]; ctx.fillRect(x0, 0, Math.max(2, x1 - x0), H); ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + .5, .5, Math.max(2, x1 - x0) - 1, H - 1);
  NB.ov = { L, pw, dt, col };
}
function drawNbHist() {
  if (folded("nbCard")) return; // collapsed panel: its canvases have no size; drawn when it is opened again
  const r = NB.res.get(NB.well), cv = $("nbHist"), { ctx, W, H } = setup(cv); NB.hist = null; if (!r) return;
  const ih = nbIsinHist(r.isinD, 10, 1e-4, 100);
  if (!ih.n) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText(`Fewer than N = ${NB.prm.isinN} spikes`, W / 2, H / 2); return; }
  const mx = Math.max(...ih.h) / ih.n * 100 * 1.08 || 1, yt = niceTicks(0, mx, 4);
  const f = axesFrame(ctx, W, H, { x0: 1e-4, x1: 100, y0: 0, y1: Math.max(mx, yt[yt.length - 1]), logX: true, xTicks: [1e-4, 1e-3, 1e-2, 1e-1, 1, 10, 100], yTicks: yt,
    xFmt: v => v < 1e-3 ? "0.1 ms" : v < 1 ? fmt(v * 1000, 0) + " ms" : fmt(v, 0) + " s", yFmt: v => fmt(v, 1), xLabel: `ISI_N = s(i+${NB.prm.isinN - 1}) − s(i), log scale`, yLabel: "% of windows" });
  ctx.fillStyle = C.accent;
  for (let k = 0; k < ih.nb; k++) if (ih.h[k]) { const x0 = f.fx(ih.edge(k)), x1 = f.fx(ih.edge(k + 1)), y = f.fy(ih.h[k] / ih.n * 100); ctx.fillRect(x0 + .5, y, Math.max(1, x1 - x0 - 1), f.T + f.ph - y); }
  const xs = f.fx(NB.prm.isinThr); if (NB.prm.isinThr > 1e-4 && NB.prm.isinThr < 100) { ctx.strokeStyle = C.nb1; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(xs, f.T); ctx.lineTo(xs, f.T + f.ph); ctx.stroke(); ctx.setLineDash([]); }
  NB.hist = { f, ih };
}
function drawNbAgree() {
  const r = NB.res.get(NB.well); if (!r) { $("nbAgree").innerHTML = ""; return; }
  $("nbAgree").innerHTML = `<thead><tr><th>Network bursts of ↓ overlapping →</th><th class="n">n</th>${NB_METHODS.map(m => `<th class="n">${NB_NAME[m]}</th>`).join("")}</tr></thead><tbody>`
    + NB_METHODS.map(x => `<tr><td><span class="sw" style="background:var(--${NB_COL[x]});display:inline-block;vertical-align:-1px;margin-right:6px"></span>${NB_NAME[x]}</td><td class="n">${r.summary[x].n}</td>`
      + NB_METHODS.map(y => `<td class="n">${x === y ? "—" : Number.isFinite(r.agreement[x][y]) ? fmt(r.agreement[x][y], 1) + " %" : "–"}</td>`).join("") + "</tr>").join("") + "</tbody>";
}
function drawNbTable() {
  const cols = [["n", "Network bursts", 0, 1], ["perMin", "per min", 2, 1], ["durMedian", "Median duration (ms)", 0, 1000], ["durMean", "Mean duration (ms)", 0, 1000], ["ibiMean", "Mean interval (s)", 2, 1],
    ["ibiCv", "Interval CV", 2, 1], ["spikesMedian", "Median spikes", 0, 1], ["electrodesMedian", "Median electrodes", 1, 1], ["pctSpikes", "Spikes in NBs (%)", 1, 1],
    ["rise1090", "Rise 10–90 % (ms)", 0, 1000, true], ["decay9010", "Decay 90–10 % (ms)", 0, 1000, true], ["tauRise", "τ rise (ms)", 0, 1000, true], ["tauDecay", "τ decay (ms)", 0, 1000, true]];
  const val = (r, m, k, sh) => { if (!sh) return r.summary[m][k]; const p = r.shape[m]; return k === "tauRise" ? (p.rise ? p.rise.tau : NaN) : k === "tauDecay" ? (p.decay ? p.decay.tau : NaN) : p[k]; };
  $("nbTable").tHead.innerHTML = `<tr><th>Treatment</th><th>Well</th><th class="n">Active</th><th>Method</th>${cols.map(c => `<th class="n">${c[1]}</th>`).join("")}</tr>`;
  const wells = [...NB.res.keys()].sort((a, b) => ((F.wells[a] && F.wells[a].what) || "~").localeCompare((F.wells[b] && F.wells[b].what) || "~") || wellOrder(a, b));
  $("nbTable").tBodies[0].innerHTML = wells.map(w => { const r = NB.res.get(w), tr = F.wells[w] && F.wells[w].what || "no treatment";
    return NB_METHODS.map((m, i) => `<tr data-w="${w}" class="${i === 0 ? "grp" : ""}${w === NB.well ? " sel" : ""}${r.active ? "" : " inactive"}" style="cursor:pointer">`
      + `<td>${i === 0 ? esc(tr) : ""}</td><td>${i === 0 ? w : ""}</td><td class="n">${i === 0 ? r.active : ""}</td><td><span class="sw" style="background:var(--${NB_COL[m]});display:inline-block;vertical-align:-1px;margin-right:6px"></span>${NB_NAME[m]}</td>`
      + cols.map(([k, , d, f, sh]) => `<td class="n">${fmt(val(r, m, k, sh) * f, d)}</td>`).join("") + "</tr>").join(""); }).join("");
}
function nbTip(m, i) {
  const r = NB.res.get(NB.well), b = r.bursts[m][i];
  return `<b>${NB_NAME[m]} · network burst ${i + 1} of ${r.bursts[m].length}</b><br>${fmt(b.start, 3)} – ${fmt(b.end, 3)} s · ${fmt(b.duration * 1000, 1)} ms<br>${fmt(b.spikes, 0)} spikes on ${b.electrodes} of ${r.active} electrodes`;
}
{
  for (const id of ["nbMinEl", "nbN", "nbThr", "nbMinSp", "nbGap", "nbGPct", "nbBin", "nbRPct"]) $(id).addEventListener("change", () => { if (F) { computeNB(); drawNB(); } });
  for (const id of ["nbBIsi", "nbBMin"]) $(id).addEventListener("change", () => F && drawStats());
  for (const id of ["nbPrBin", "nbPrSm"]) $(id).addEventListener("change", () => { if (F) { computeNB(); drawNB(); } });
  $("nbPrM").addEventListener("change", () => F && drawNbShape());
  $("nbShape").addEventListener("mousemove", e => { const h = NB.shp; if (!h) return hideTip(); const rc = e.target.getBoundingClientRect(), x = e.clientX - rc.left;
    const t = ((x - h.f.L) / h.f.pw * 2 - 1) * h.pr.lag[h.pr.lag.length - 1], j = Math.round(t / (h.pr.lag[1] - h.pr.lag[0])) + (h.pr.lag.length - 1) / 2;
    if (j < 0 || j >= h.pr.lag.length) return hideTip(); showTip(e, `<b>${fmt(h.pr.lag[j] * h.sc, h.sc === 1 ? 2 : 0)} ${h.unit} from the peak</b><br>${fmt(h.pr.norm[j], 3)} of the peak · ${fmt(h.pr.rate[j], 0)} spikes/s`); });
  $("nbShape").addEventListener("mouseleave", hideTip);   // also the single-electrode bursts of Firing statistics
  $("nbWell").addEventListener("change", e => { NB.well = e.target.value; drawNB(); });
  $("nbValley").addEventListener("click", () => {
    const r = NB.res.get(NB.well); if (!r) return; const ih = nbIsinHist(r.isinD, 10, 1e-4, 100), v = nbValley(ih.h, 1e-4, 10);
    if (!Number.isFinite(v)) { $("nbValley").title = "No valley found in the histogram"; return; }
    $("nbThr").value = +(v * 1000).toPrecision(6); computeNB(); drawNB();
  });
  const apply = () => { if (!F) return; const a = parseTime($("nbFrom").value), b = parseTime($("nbTo").value);
    $("nbFrom").setAttribute("aria-invalid", String(!Number.isFinite(a))); $("nbTo").setAttribute("aria-invalid", String(!Number.isFinite(b)));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return; $("nbFrom").blur(); $("nbTo").blur(); nbSetView(Math.min(a, b), Math.max(a, b)); };
  for (const id of ["nbFrom", "nbTo"]) { $(id).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); apply(); } }); $(id).addEventListener("change", apply); }
  $("nbPrev").addEventListener("click", () => F && nbSetView(NB.v0 - (NB.v1 - NB.v0), NB.v0));
  $("nbNext").addEventListener("click", () => F && nbSetView(NB.v1, NB.v1 + (NB.v1 - NB.v0)));
  $("nbWhole").addEventListener("click", () => F && nbSetView(FS.a, FS.a + FS.T));
  const tl = $("nbTl"), pos = e => { const rc = tl.getBoundingClientRect(); return [e.clientX - rc.left, e.clientY - rc.top]; };
  const boxAt = (x, y) => NB.hit && NB.hit.boxes.find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y < b.y1);
  tl.addEventListener("mousemove", e => {
    const h = NB.hit; if (!h) return hideTip(); const [x, y] = pos(e), bx = boxAt(x, y); if (bx) return showTip(e, nbTip(bx.m, bx.i));
    if (x < h.L || x > h.L + h.pw) return hideTip(); const t = h.v0 + (x - h.L) / h.pw * h.span, r = NB.res.get(NB.well);
    if (y <= h.TOP) { const k = Math.floor((t - FS.a) / NB.prm.recBin); if (k < 0 || k >= r.rec.length) return hideTip(); const a = FS.a + k * NB.prm.recBin;
      return showTip(e, `<b>${fmt(a, 3)} – ${fmt(a + NB.prm.recBin, 3)} s</b><br>${r.rec[k]} of ${h.A} electrodes fire (threshold ${r.recReq})`); }
    if (y >= h.yR && y < h.yR + h.A * h.rowH) { const row = Math.floor((y - h.yR) / h.rowH), c = r.trains[row].c; return showTip(e, `<b>${F.channels[c].label}</b> · ${fmt(t, 3)} s<br>${fmt(r.trains[row].t.length, 0)} spikes in the period`); }
    hideTip();
  });
  tl.addEventListener("mouseleave", hideTip);
  tl.addEventListener("click", e => { const [x, y] = pos(e), bx = boxAt(x, y); if (!bx) return; const b = NB.res.get(NB.well).bursts[bx.m][bx.i], w = Math.max(1, 3 * b.duration), c = (b.start + b.end) / 2; nbSetView(c - w / 2, c + w / 2); });
  const ov = $("nbOv"); let drag = null;
  const tOf = x => FS.a + Math.min(Math.max((x - NB.ov.L) / NB.ov.pw, 0), 1) * FS.T, ox = e => e.clientX - ov.getBoundingClientRect().left;
  ov.addEventListener("pointerdown", e => { if (!F || !NB.ov || e.button !== 0) return; drag = { x: ox(e) }; ov.setPointerCapture(e.pointerId); e.preventDefault(); });
  ov.addEventListener("pointermove", e => { if (!drag) { if (NB.ov) { const x = ox(e), k = Math.floor((x - NB.ov.L)); if (k >= 0 && k < NB.ov.col.length) showTip(e, `<b>${fmtTime(tOf(x))}</b><br>${fmt(NB.ov.col[k] / NB.ov.dt, 0)} spikes/s in the well · drag to choose the view`); else hideTip(); } return; }
    const x = ox(e); if (Math.abs(x - drag.x) > 3) { const a = tOf(Math.min(drag.x, x)), b = tOf(Math.max(drag.x, x)); NB.v0 = a; NB.v1 = b; drawNbOverview(); } });
  ov.addEventListener("pointerup", e => { if (!drag) return; const x = ox(e), d = drag; drag = null;
    if (Math.abs(x - d.x) <= 3) { const s = NB.v1 - NB.v0, c = tOf(x); nbSetView(c - s / 2, c + s / 2); } else nbSetView(tOf(Math.min(d.x, x)), tOf(Math.max(d.x, x))); });
  ov.addEventListener("mouseleave", hideTip);
  $("nbHist").addEventListener("mousemove", e => { const h = NB.hist; if (!h) return; const x = e.clientX - e.target.getBoundingClientRect().left;
    for (let k = 0; k < h.ih.nb; k++) { const x0 = h.f.fx(h.ih.edge(k)), x1 = h.f.fx(h.ih.edge(k + 1)); if (x >= x0 && x < x1) { const f = v => v < 1 ? fmt(v * 1000, v < 0.01 ? 2 : 1) + " ms" : fmt(v, 2) + " s";
      return showTip(e, `<b>${f(h.ih.edge(k))} – ${f(h.ih.edge(k + 1))}</b><br>${fmt(h.ih.h[k] / h.ih.n * 100, 2)} % of windows (${fmt(h.ih.h[k], 0)})`); } } hideTip(); });
  $("nbHist").addEventListener("mouseleave", hideTip);
  $("nbTable").addEventListener("click", e => { const tr = e.target.closest("tr[data-w]"); if (tr && tr.dataset.w !== NB.well) { NB.well = tr.dataset.w; $("nbWell").value = NB.well; drawNB(); } });
  const csv = (name, rows) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const prmLine = () => { const p = NB.prm; return `# period ${FS.a}-${FS.a + FS.T} s; active >= ${FS.prm.activePerMin} spikes/min; electrodes >= ${p.minEl}; ISI_N: N=${p.isinN}, ISI_N <= ${p.isinThr * 1000} ms, spikes >= ${p.isinMinSpikes}; `
    + `grouping: burst ISI <= ${p.burstIsi * 1000} ms, spikes per burst >= ${p.burstMinSpikes}, onset gap <= ${p.onsetGap * 1000} ms, electrodes >= ${p.groupPct} % of active; recruitment: bin ${p.recBin * 1000} ms, electrodes >= ${p.recPct} % of active; shape: bin ${p.prBin * 1000} ms, smoothing ${p.prSmooth} bins`; };
  const q = s => `"${String(s).replace(/"/g, '""')}"`, num = (v, d) => Number.isFinite(v) ? v.toFixed(d) : "";
  $("nbCsv").addEventListener("click", () => { if (!F || !NB.prm) return; const rows = [prmLine(), "well,treatment,method,index,start_s,end_s,duration_ms,spikes,electrodes"];
    for (const [w, r] of NB.res) for (const m of NB_METHODS) r.bursts[m].forEach((b, i) => rows.push([w, q(F.wells[w] && F.wells[w].what || ""), m, i + 1, b.start.toFixed(6), b.end.toFixed(6), (b.duration * 1000).toFixed(3), b.spikes, b.electrodes].join(",")));
    csv(`${F.name.replace(/\.spk$/i, "")}_network_bursts.csv`, rows); });
  $("nbCsvSum").addEventListener("click", () => { if (!F || !NB.prm) return; const rows = [prmLine(), "well,treatment,method,active,n,per_min,dur_median_ms,dur_mean_ms,ibi_mean_s,ibi_cv,spikes_median,electrodes_median,pct_spikes,shape_n,shape_peak_spikes_per_s,shape_base_spikes_per_s,rise_10_90_ms,decay_90_10_ms,tau_rise_ms,tau_rise_r2,tau_decay_ms,tau_decay_r2"];
    for (const [w, r] of NB.res) for (const m of NB_METHODS) { const s = r.summary[m], h = r.shape[m], rs = h.rise || {}, dc = h.decay || {};
      rows.push([w, q(F.wells[w] && F.wells[w].what || ""), m, r.active, s.n, num(s.perMin, 6), num(s.durMedian * 1000, 6), num(s.durMean * 1000, 6), num(s.ibiMean, 6), num(s.ibiCv, 6), num(s.spikesMedian, 6), num(s.electrodesMedian, 6), num(s.pctSpikes, 6),
        h.n, num(h.peakRate, 4), num(h.base, 4), num(h.rise1090 * 1000, 4), num(h.decay9010 * 1000, 4), num(rs.tau * 1000, 4), num(rs.r2, 4), num(dc.tau * 1000, 4), num(dc.r2, 4)].join(",")); }
    csv(`${F.name.replace(/\.spk$/i, "")}_network_burst_summary.csv`, rows); });
}

/* =====================================================================
 * Correlation between electrodes (STTC). The analysis is in js/analysis.js (CR block). It can take a few
 * seconds per recording, so it runs in the background, a slice at a time, and only when it is shown:
 * the tab on show (panel open) or the recordings selected in the Multi-recording analysis.
 * ===================================================================== */
const CR = { well: null, mat: null, sc: null };   // well shown; hover targets of the matrix and of the scatter plot
const CRQ = { timer: 0 };
const CR_EXCL = { all: "all spikes", isin: "spikes outside ISI_N network bursts", group: "spikes outside burst-grouping network bursts", recruit: "spikes outside recruitment network bursts" };
function crParamsOf(ctrl) { // controls (as stored per tab) -> parameters in s
  const num = (v, def, lo) => { const x = parseFloat(v); return Number.isFinite(x) && x >= lo ? x : def; };
  return { dt: num(ctrl.crDt, 10, 0.1) / 1000, jitter: num(ctrl.crJit, 50, 1) / 1000, nSur: Math.min(999, Math.round(num(ctrl.crSur, 19, 0))), seed: 1,
    ccW: num(ctrl.crCcW, 150, 1) / 1000, ccB: num(ctrl.crCcB, 5, 0.1) / 1000,
    excl: ["isin", "group", "recruit"].includes(ctrl.crSpikes) ? ctrl.crSpikes : "all" };
}
function tabView(t) { // recording, analysis state and controls of tab t (the live ones for the tab on show)
  return t.id === CUR ? { R: F, fs: FS, nb: NB, ctrl: ctrlSnap() } : { R: t.F, fs: t.st.FS, nb: t.st.NB, ctrl: t.st.ctrl };
}
function crState(t) { // the correlation of tab t for its current parameters; a new computation starts when they changed
  const v = tabView(t), p = crParamsOf(v.ctrl);
  const key = JSON.stringify([v.fs.a, v.fs.T, v.fs.prm && v.fs.prm.activePerMin, p, p.excl === "all" ? 0 : v.nb.prm]);
  if (!t.cr || t.cr.key !== key) {
    const wells = [];   // inputs taken now: a later change starts another computation
    for (const w of [...v.R.recordedWells].sort(wellOrder)) {
      const cs = v.R.rows.filter(c => v.R.channels[c].well === w && v.fs.el[c] && v.fs.el[c].active).sort((x, y) => x - y), nb = v.nb.res && v.nb.res.get(w);
      wells.push({ w, trains: cs.map(c => ({ c, t: timesIn(v.R, c, v.fs.a, v.fs.a + v.fs.T) })), pos: cs.map(c => [v.R.channels[c].er, v.R.channels[c].ec]),
        ex: p.excl === "all" || !nb ? [] : nb.bursts[p.excl].map(b => [b.start, b.end]) });
    }
    t.cr = { key, p, a: v.fs.a, T: v.fs.T, res: new Map(), wells, k: 0, gen: null, frac: 0, done: !wells.length };
    crPump();
  }
  return t.cr;
}
function crPump() { // advance the pending computations, ~40 ms at a time: the tab on show first, then the compared recordings
  if (CRQ.timer) return;
  CRQ.timer = setTimeout(() => {
    CRQ.timer = 0;
    const order = [TABS.find(t => t.id === CUR), ...TABS.filter(t => CMP.sel.has(t.id) && CUR === "cmp")].filter(Boolean);
    const t = order.find(t => t.cr && !t.cr.done); if (!t) return;
    const s = t.cr, t0 = performance.now();
    while (!s.done && performance.now() - t0 < 40) {
      if (!s.gen) { const x = s.wells[s.k]; s.gen = crWellSteps(x.trains, x.pos, s.a, s.T, s.p, x.ex); }
      const r = s.gen.next();
      if (r.done) { s.res.set(s.wells[s.k].w, r.value); s.gen = null; s.k++; s.frac = s.k / s.wells.length; if (s.k >= s.wells.length) { s.done = true; s.wells = null; } }
      else s.frac = (s.k + r.value) / s.wells.length;
    }
    if (t.id === CUR) drawCR(); else if (CUR === "cmp") { if (s.done) drawCmp(); else crCmpProgress(); }
    crPump();
  }, 0);
}
function drawCR() {
  if (!F || !NB.prm || folded("crCard")) return; // collapsed panel: nothing computed or drawn until it is opened
  const t = TABS.find(t => t.id === CUR); if (!t) return;
  const s = crState(t), wells = [...F.recordedWells].sort(wellOrder), act = w => F.rows.filter(c => F.channels[c].well === w && FS.el[c] && FS.el[c].active).length;
  if (!wells.includes(CR.well)) CR.well = NB.well && wells.includes(NB.well) ? NB.well : wells[0] || null;
  $("crWell").innerHTML = wells.map(w => `<option value="${w}"${w === CR.well ? " selected" : ""}>${w}${F.wells[w] && F.wells[w].what ? " · " + esc(F.wells[w].what) : ""} · ${act(w)} active</option>`).join("");
  const per = periodLabel();
  if (!s.done) {
    $("crSub").textContent = `Computing the STTC of every pair of active electrodes and of ${s.p.nSur} jittered surrogates… ${Math.round(100 * s.frac)} %`;
    for (const id of ["crMat", "crDist"]) { const { ctx, W, H } = setup($(id)); ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("Computing…", W / 2, H / 2); }
    CR.mat = CR.sc = null; $("crTable").tBodies[0].innerHTML = ""; return;
  }
  const r = s.res.get(CR.well), p = s.p;
  $("crSub").innerHTML = !r ? "" : `Well ${CR.well}: ${r.n} active electrodes, ${r.summary.pairs} pairs, ${CR_EXCL[p.excl]}, in the ${per}. `
    + `STTC window ±${fmt(p.dt * 1000, 2)} ms; cross-correlation ±${fmt(p.ccW * 1000, 0)} ms in ${fmt(p.ccB * 1000, 1)} ms bins (C_peak). ${p.nSur ? `A pair is <b>correlated</b> when its STTC is larger than the STTC of each of ${p.nSur} surrogates: copies of the two spike trains with every spike moved at random by up to ±${fmt(p.jitter * 1000, 1)} ms (p ≤ ${fmt(1 / (p.nSur + 1), 3)}).` : "No surrogates: significance not tested."} `
    + `Period and active electrodes are those of Firing statistics; distances in electrode spacings.`;
  drawCrCharts(); drawCrTable(s);
}
function crOrder(r) { // the well's electrodes in plate order (row, then column): positions in the matrix
  const ix = r.electrodes.map((c, i) => i).sort((x, y) => { const A = F.channels[r.electrodes[x]], B = F.channels[r.electrodes[y]]; return A.er - B.er || A.ec - B.ec; });
  const at = new Int32Array(ix.length); ix.forEach((i, k) => at[i] = k); return { ix, at };
}
function drawCrCharts() {
  if (!F || folded("crCard")) return;
  const t = TABS.find(t => t.id === CUR); if (!t || !t.cr || !t.cr.done) return;
  const r = t.cr.res.get(CR.well); CR.mat = CR.sc = null;
  // 1. matrix: upper right STTC (fixed scale 0–1), lower left correlated pairs; rows and columns in plate order
  { const cv = $("crMat"), w = cv.clientWidth, n = r ? r.n : 0, L = 44, T = 8, side = Math.max(120, Math.min(w - L - 8, 520)); cv.style.height = (T + side + 40) + "px";
    const { ctx, W, H } = setup(cv);
    if (n < 2) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText(n ? "Only one active electrode: no pairs" : "No active electrodes in this well", W / 2, H / 2); }
    else {
      const vk = $("crMatV").value === "cpeak" ? "cpeak" : "sttc", fin = r.pairs.map(q => q[vk]).filter(Number.isFinite);
      const hi = $("crScale").value === "well" || vk === "cpeak" ? Math.max(1e-9, ...fin) : 1, col = v => seqColor(0.08 + 0.92 * Math.min(1, Math.max(0, v / hi)));
      CR.hi = hi; CR.vk = vk;
      const { ix, at } = crOrder(r), cs = side / n, x0 = L + Math.max(0, (W - L - 8 - side) / 2), lab = k => { const ch = F.channels[r.electrodes[ix[k]]]; return `${ch.ec}${ch.er}`; };
      ctx.fillStyle = C.grid; for (let k = 0; k < n; k++) ctx.fillRect(x0 + k * cs, T + k * cs, cs, cs);
      for (const q of r.pairs) {
        const u = Math.min(at[q.i], at[q.j]), v = Math.max(at[q.i], at[q.j]), g = cs > 6 ? 1 : 0;
        ctx.fillStyle = Number.isFinite(q[vk]) ? col(q[vk]) : C.empty; ctx.fillRect(x0 + v * cs, T + u * cs, cs - g, cs - g);   // row u < column v: upper right
        ctx.fillStyle = q.sig ? C["ink-2"] : C.empty; ctx.fillRect(x0 + u * cs, T + v * cs, cs - g, cs - g);                                                              // mirrored: lower left
      }
      const sk = S.sel >= 0 ? r.electrodes.indexOf(S.sel) : -1;
      if (sk >= 0) { const k = at[sk]; ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + .5, T + k * cs + .5, side - 1, cs - 1); ctx.strokeRect(x0 + k * cs + .5, T + .5, cs - 1, side - 1); }
      ctx.font = `12px ${C.font}`; ctx.fillStyle = C.muted; const every = Math.max(1, Math.ceil(13 / cs));
      ctx.textAlign = "right"; ctx.textBaseline = "middle"; for (let k = 0; k < n; k += every) ctx.fillText(lab(k), x0 - 4, T + (k + .5) * cs);
      ctx.textAlign = "center"; ctx.textBaseline = "top"; for (let k = 0; k < n; k += every) ctx.fillText(lab(k), x0 + (k + .5) * cs, T + side + 4);
      ctx.fillText(`electrode of well ${CR.well} (column, row), plate order`, x0 + side / 2, T + side + 22);
      CR.mat = { x0, T, cs, n, ix, at, r };
    }
    const ramp = `linear-gradient(90deg,${[0, .25, .5, .75, 1].map(f => seqColor(.08 + .92 * f)).join(",")})`;
    const isC = CR.vk === "cpeak"; $("crMatTitle").textContent = isC ? "C_peak of every pair" : "STTC of every pair";
    $("crLegend").innerHTML = `<span>upper right: ${isC ? "C_peak" : "STTC"}</span><span>${isC ? "0" : "≤ 0"}</span><span class="ramp" style="background:${ramp}"></span><span>${CR.hi === 1 || !CR.hi ? "1" : fmt(CR.hi, 3) + " (largest)"}</span>`
      + `<span>lower left: <span class="sw" style="background:var(--ink-2)"></span> correlated <span class="sw" style="background:var(--empty)"></span> not correlated (STTC test)</span><span style="color:var(--muted)">click a cell to select its row's electrode</span>`;
  }
  // 2. STTC against distance; pairs of the selected electrode ringed
  { const cv = $("crDist"), { ctx, W, H } = setup(cv), ok = r ? r.pairs.filter(q => Number.isFinite(q.sttc)) : [];
    if (!ok.length) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("No pairs with a defined STTC", W / 2, H / 2); }
    else {
      const dmax = Math.ceil(Math.max(...ok.map(q => q.dist))) + .5, vmin = Math.min(0, ...ok.map(q => q.sttc)), y0 = Math.floor(vmin * 10) / 10, y1 = Math.min(1, Math.ceil((Math.max(...ok.map(q => q.sttc)) + .02) * 10) / 10);
      const f = axesFrame(ctx, W, H, { x0: 0, x1: dmax, y0, y1, xTicks: niceTicks(0, dmax, 8), yTicks: niceTicks(y0, y1, 6), xFmt: v => fmt(v, 1), yFmt: v => fmt(v, 1), xLabel: "distance between the electrodes (electrode spacings)", yLabel: "STTC" });
      const jx = q => ((q.a * 7919 + q.b * 104729) % 1000 / 1000 - .5) * 0.3, pts = [];   // fixed horizontal spread: pairs at the same distance stay apart
      for (const sig of [false, true]) for (const q of ok) { if (q.sig !== sig) continue; const x = f.fx(q.dist + jx(q)), y = f.fy(q.sttc);
        ctx.globalAlpha = sig ? 1 : .55; ctx.fillStyle = sig ? C.accent : C.muted; ctx.beginPath(); ctx.arc(x, y, 3, 0, 2 * Math.PI); ctx.fill(); pts.push({ x, y, q }); }
      ctx.globalAlpha = 1;
      const sel = ok.filter(q => q.a === S.sel || q.b === S.sel); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
      for (const q of sel) { ctx.beginPath(); ctx.arc(f.fx(q.dist + jx(q)), f.fy(q.sttc), 5, 0, 2 * Math.PI); ctx.stroke(); }
      const md = crByDistance(ok); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); md.forEach((m, i) => { const x = f.fx(m.d), y = f.fy(m.median); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      for (const m of md) { ctx.beginPath(); ctx.arc(f.fx(m.d), f.fy(m.median), 4.5, 0, 2 * Math.PI); ctx.fillStyle = C.ink; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.surface; ctx.stroke(); }
      CR.sc = { pts, md, f };
    }
  }
}
function crPairTip(q) {
  const A = F.channels[q.a].label, B = F.channels[q.b].label;
  return `<b>${A} – ${B}</b><br>STTC ${fmt(q.sttc, 3)}${Number.isFinite(q.nullMax) ? ` · largest surrogate ${fmt(q.nullMax, 3)}` : ""}<br>${q.sig ? "correlated" : "not correlated"} · distance ${fmt(q.dist, 2)} spacings`
    + (Number.isFinite(q.cpeak) ? `<br>C_peak ${fmt(q.cpeak, 4)} at ${fmt(q.cpeakLag * 1000, 1)} ms (${B} after ${A} when positive)` : "");
}
function drawCrTable(s) {
  const cols = [["pairs", "Pairs", 0], ["median", "Median STTC", 3], ["mean", "Mean STTC", 3], ["pctSig", "Correlated pairs (%)", 1], ["near", "Neighbours: median STTC", 3], ["far", "≥ 4 spacings: median STTC", 3],
    ["cpeakMean", "Mean C_peak", 4], ["cpeakMedian", "Median C_peak", 4]];
  $("crTable").tHead.innerHTML = `<tr><th>Treatment</th><th>Well</th><th class="n">Active</th>${cols.map(c => `<th class="n">${c[1]}</th>`).join("")}</tr>`;
  const wells = [...s.res.keys()].sort((a, b) => ((F.wells[a] && F.wells[a].what) || "~").localeCompare((F.wells[b] && F.wells[b].what) || "~") || wellOrder(a, b));
  let last = null;
  $("crTable").tBodies[0].innerHTML = wells.map(w => { const r = s.res.get(w), tr = F.wells[w] && F.wells[w].what || "no treatment", first = tr !== last; last = tr;
    return `<tr data-w="${w}" class="${first ? "grp" : ""}${w === CR.well ? " sel" : ""}${r.n > 1 ? "" : " inactive"}" style="cursor:pointer"><td>${first ? esc(tr) : ""}</td><td>${w}</td><td class="n">${r.n}</td>`
      + cols.map(([k, , d]) => `<td class="n">${fmt(r.summary[k], d)}</td>`).join("") + "</tr>"; }).join("");
}
{
  for (const id of ["crDt", "crSpikes", "crJit", "crSur", "crCcW", "crCcB"]) $(id).addEventListener("change", () => F && drawCR());
  for (const id of ["crScale", "crMatV"]) $(id).addEventListener("change", () => F && drawCrCharts());
  $("crWell").addEventListener("change", e => { CR.well = e.target.value; drawCR(); });
  $("crTable").addEventListener("click", e => { const tr = e.target.closest("tr[data-w]"); if (tr && tr.dataset.w !== CR.well) { CR.well = tr.dataset.w; drawCR(); } });
  const pos = (e, cv) => { const rc = cv.getBoundingClientRect(); return [e.clientX - rc.left, e.clientY - rc.top]; };
  const cellAt = (x, y) => { const m = CR.mat; if (!m) return null; const u = Math.floor((y - m.T) / m.cs), v = Math.floor((x - m.x0) / m.cs);
    if (u < 0 || v < 0 || u >= m.n || v >= m.n) return null; const i = m.ix[u], j = m.ix[v]; if (i === j) return { row: i };
    return { row: i, q: m.r.pairs.find(q => (q.i === i && q.j === j) || (q.i === j && q.j === i)) }; };
  $("crMat").addEventListener("mousemove", e => { const h = cellAt(...pos(e, $("crMat"))); if (!h) return hideTip(); if (!h.q) return showTip(e, `<b>${F.channels[CR.mat.r.electrodes[h.row]].label}</b>`); showTip(e, crPairTip(h.q)); });
  $("crMat").addEventListener("mouseleave", hideTip);
  $("crMat").addEventListener("click", e => { const h = cellAt(...pos(e, $("crMat"))); if (h) select(CR.mat.r.electrodes[h.row]); });
  $("crDist").addEventListener("mousemove", e => { const h = CR.sc; if (!h) return; const [x, y] = pos(e, $("crDist"));
    let best = null, bd = 8; for (const p of h.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (best) return showTip(e, crPairTip(best.q));
    const m = h.md.find(m => Math.hypot(h.f.fx(m.d) - x, h.f.fy(m.median) - y) < 8); m ? showTip(e, `<b>Distance ≈ ${m.d} spacing${m.d === 1 ? "" : "s"}</b><br>median STTC ${fmt(m.median, 3)} over ${m.n} pairs`) : hideTip(); });
  $("crDist").addEventListener("mouseleave", hideTip);
  $("crCsv").addEventListener("click", () => { const t = TABS.find(t => t.id === CUR); if (!F || !t || !t.cr || !t.cr.done) return; const p = t.cr.p;
    const rows = [`# period ${FS.a}-${FS.a + FS.T} s; active >= ${FS.prm.activePerMin} spikes/min; ${CR_EXCL[p.excl]}; STTC dt +-${p.dt * 1000} ms; ${p.nSur} surrogates, jitter +-${p.jitter * 1000} ms; cross-correlation +-${p.ccW * 1000} ms, bin ${p.ccB * 1000} ms, normalised by sqrt(Na*Nb); distance in electrode spacings`,
      "well,treatment,electrode_a,electrode_b,distance_spacings,sttc,surrogate_max,correlated,cpeak,cpeak_lag_ms"];
    for (const [w, r] of t.cr.res) for (const q of r.pairs) rows.push([w, `"${String(F.wells[w] && F.wells[w].what || "").replace(/"/g, '""')}"`, F.channels[q.a].label, F.channels[q.b].label, q.dist.toFixed(4),
      Number.isFinite(q.sttc) ? q.sttc.toFixed(6) : "", Number.isFinite(q.nullMax) ? q.nullMax.toFixed(6) : "", q.sig ? 1 : 0, Number.isFinite(q.cpeak) ? q.cpeak.toFixed(6) : "", Number.isFinite(q.cpeakLag) ? (q.cpeakLag * 1000).toFixed(2) : ""].join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" })); a.download = `${F.name.replace(/\.spk$/i, "")}_correlation_pairs.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
}

/* =====================================================================
 * Recording details
 * ===================================================================== */
function drawInfo() {
  const h = F.header, d = x => x ? x.toLocaleString() : "–";
  const blocks = [["File", [["Name", F.name], ["Size", fmt(F.size / 1048576, 1) + " MB"], ["Header version", F.version],
    ["Data set", `${h.Name} / ${h.DataSetName || ""} (${DATA_TYPES[h.DataType]})`], ["Experiment start", d(h.ExperimentStartTime)],
    ["Recording start", d(h.BlockVectorStartTime)], ["Duration", fmt(F.duration, 3) + " s"], ["Sampling frequency", fmt(h.SamplingFrequency, 1) + " Hz"],
    ["Voltage scale", h.VoltageScale.toExponential(6) + " V per sample unit"], ["Samples per spike", `${h.NumSamplesPerBlock} (${fmt(F.preTrigMs, 2)} ms before the threshold crossing)`]]],
    ["Metadata", Object.entries(F.meta)],
    ["Wells", F.wellNames.filter(w => F.wells[w]).map(w => { const t = F.wells[w]; return [w, `${t.what || "–"}${F.recordedWells.has(w) ? "" : " (not recorded)"}`]; })]];
  for (const s of F.settings) blocks.push([s.title, s.rows]);
  if (F.warnings.length) blocks.push(["Warnings", F.warnings.map(w => ["", w])]);
  $("info").innerHTML = blocks.filter(b => b[1].length).map(([t, rows]) => `<div><h4>${esc(t)}</h4><table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table></div>`).join("");
}

/* =====================================================================
 * Redraw, interaction, loading
 * ===================================================================== */
function drawAll() { if (!F) return; readColors(); hit.plateKey = null; computeStats(); drawTiles(); drawTimeline(); renderReplay(); drawSelection(); drawRaster(); drawWaveforms(); drawStats(); drawInfo(); drawPlayheads(); }

$("plate").tabIndex = 0;
$("plate").addEventListener("mousemove", e => { if (!F) return; const h = plateHit(e); h.el ? showTip(e, electrodeTip(h.el.c)) : h.well ? showTip(e, wellTip(h.well.name)) : hideTip(); });
$("plate").addEventListener("mouseleave", hideTip);
$("plate").addEventListener("click", e => { if (!F) return; const h = plateHit(e); if (h.el) select(h.el.c); });
$("plate").addEventListener("keydown", e => {
  if (!F || S.sel < 0) return;
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (k) { e.preventDefault(); moveSel(...k); }
});
$("plateMetric").addEventListener("change", () => F && drawPlate());
$("themeBtn").addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "light" : "dark"; redraw();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => redraw());
new ResizeObserver(([e]) => document.documentElement.style.setProperty("--topbar-h", Math.ceil(e.target.getBoundingClientRect().height) + "px")).observe(document.querySelector(".topbar"));
function redrawCharts() { if (F) { hit.plateKey = null; drawTimeline(); drawPlate(); drawRaster(); drawWaveforms(); drawPlayheads(); if (FS.prm) drawStatCharts(); if (NB.prm) { drawNbTimeline(); drawNbOverview(); drawNbHist(); drawNbShape(); } drawCR(); } }
let resizeT; new ResizeObserver(() => { clearTimeout(resizeT); resizeT = setTimeout(redrawCharts, 80); }).observe($("mapCard"));

/* ---------- collapsible panels (plate map and below); the choice applies to every tab and is remembered in this browser ---------- */
const COLL_CARDS = ["mapCard", "wfCard", "fsCard", "nbCard", "crCard"], COLL_KEY = "meaPipeline.collapsed";
const collSaved = (() => { try { return new Set(JSON.parse(localStorage.getItem(COLL_KEY) || "[]").filter(id => COLL_CARDS.includes(id))); } catch (e) { return new Set(); } })();
function setCollapsed(id, on) {
  const card = $(id), b = card.querySelector(".coll");
  card.classList.toggle("collapsed", on); b.setAttribute("aria-expanded", String(!on)); b.title = on ? "Show this panel" : "Hide this panel";
  if (on && id === "mapCard" && P.playing) pause(); // no replay running out of sight
  on ? collSaved.add(id) : collSaved.delete(id);
  try { localStorage.setItem(COLL_KEY, JSON.stringify([...collSaved])); } catch (e) {}
}
for (const id of COLL_CARDS) {
  const card = $(id), h = card.querySelector(".toolbar h3"), b = document.createElement("button");
  b.className = "coll"; b.type = "button"; b.setAttribute("aria-label", "Show or hide " + h.textContent);
  b.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; h.before(b);
  const toggle = () => { const on = !card.classList.contains("collapsed"); setCollapsed(id, on); if (!on) requestAnimationFrame(redrawCharts); };
  b.addEventListener("click", toggle); h.classList.add("colltitle"); h.addEventListener("click", e => { if (!e.target.closest("button")) toggle(); });
  setCollapsed(id, collSaved.has(id));
}
function setAllCollapsed(on) { for (const id of COLL_CARDS) setCollapsed(id, on); collButtons(); if (!on) requestAnimationFrame(redrawCharts); }
function collButtons() { const n = COLL_CARDS.filter(id => $(id).classList.contains("collapsed")).length; $("collAll").disabled = n === COLL_CARDS.length; $("expAll").disabled = n === 0; }
$("collAll").addEventListener("click", () => setAllCollapsed(true));
$("expAll").addEventListener("click", () => setAllCollapsed(false));
for (const id of COLL_CARDS) $(id).querySelector(".coll").addEventListener("click", collButtons);
for (const id of COLL_CARDS) $(id).querySelector(".colltitle").addEventListener("click", collButtons);
collButtons();

/* =====================================================================
 * Tabs: one tab per recording (labelled with its file name), and the Multi-recording analysis tab (id "cmp").
 * The analysis panels are a single set of controls and canvases. Switching
 * tab stores the state and control values of the recording on show and
 * restores those of the other one, so each tab keeps its own parameters.
 * ===================================================================== */
const TABS = [];                 // { id, key, title, F, st, ms }
let CUR = null, tabSeq = 0;      // active tab: a tab id, "cmp", or null (nothing open)
const CTRL_IDS = [...document.querySelectorAll("#app input[id], #app select[id]")].map(x => x.id);
const DYN_SEL = ["rWell", "wfWell", "nbWell", "crWell"];   // their options depend on the recording
const ctrlSnap = () => Object.fromEntries(CTRL_IDS.map(id => { const x = $(id); return [id, x.type === "checkbox" ? x.checked : x.value]; }));
const CTRL_DEFAULT = ctrlSnap();
// controls that change the network bursts or the correlation, with their labels (the Multi-recording analysis tab lists the ones that differ from the defaults)
const NB_CTRL = [["fsPeriod", "period"], ["fsActive", "active ≥ (spikes/min)"], ["nbMinEl", "electrodes ≥ m"], ["nbN", "N"], ["nbThr", "ISI_N ≤ (ms)"], ["nbMinSp", "ISI_N spikes ≥"],
  ["nbBIsi", "burst ISI ≤ (ms)"], ["nbBMin", "spikes per burst ≥"], ["nbGap", "onset gap τ ≤ (ms)"], ["nbGPct", "grouping electrodes ≥ (%)"], ["nbBin", "recruitment bin (ms)"], ["nbRPct", "recruitment electrodes ≥ (%)"],
  ["crDt", "STTC ±Δt (ms)"], ["crSpikes", "correlation spikes"], ["crJit", "jitter ± (ms)"], ["crSur", "surrogates"], ["crCcW", "cross-correlation ± (ms)"], ["crCcB", "cross-correlation bin (ms)"],
  ["nbPrBin", "shape bin (ms)"], ["nbPrSm", "shape smoothing (bins)"]];
const fileKey = f => `${f.name}|${f.size}|${f.lastModified}`;
const sameBytes = (a, b) => { // two files with identical contents (a copy of a recording, or the same file picked again from another folder)
  if (a.byteLength !== b.byteLength) return false;
  const n = a.byteLength >> 2, x = new Int32Array(a, 0, n), y = new Int32Array(b, 0, n);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false;
  const p = new Uint8Array(a), q = new Uint8Array(b); for (let i = n << 2; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
};

function freshState(R) {
  let best = -1; for (const c of R.recorded) if (best < 0 || R.counts[c] > R.counts[best]) best = c;
  return { S: { sel: best, t0: 0, t1: R.duration }, P: { t: 0, active: false, speed: +CTRL_DEFAULT.speedSel, win: +CTRL_DEFAULT.winSel },
    FS: { prm: null, a: 0, T: R.duration, sort: { key: "well", dir: 1 } }, NB: { prm: null, res: new Map(), well: null, v0: 0, v1: 1, key: "" }, ctrl: { ...CTRL_DEFAULT } };
}
function saveTab() { // the globals and controls -> the active tab
  const t = TABS.find(t => t.id === CUR); if (!t || !F) return;
  if (P.playing) pause();
  t.st = { S: { ...S }, P: { t: P.t, active: P.active, speed: P.speed, win: P.win }, FS: { prm: FS.prm, a: FS.a, T: FS.T, sort: { ...FS.sort }, el: FS.el, wells: FS.wells },
    NB: { prm: NB.prm, res: NB.res, well: NB.well, v0: NB.v0, v1: NB.v1, key: NB.key }, crWell: CR.well, ctrl: ctrlSnap() };
}
function installTab(t) { // a tab -> the globals and controls (no drawing)
  const st = t.st; F = t.F;
  for (const id of CTRL_IDS) if (!DYN_SEL.includes(id) && id in st.ctrl) { const x = $(id); if (x.type === "checkbox") x.checked = st.ctrl[id]; else x.value = st.ctrl[id]; }
  Object.assign(S, st.S);
  fillWellSelect(); fillWaveWellSelect();
  for (const id of ["rWell", "wfWell"]) if ([...$(id).options].some(o => o.value === st.ctrl[id])) $(id).value = st.ctrl[id];
  cancelAnimationFrame(P.raf); Object.assign(P, st.P, { playing: false, counts: null }); replayScale();
  Object.assign(FS, { prm: st.FS.prm, a: st.FS.a, T: st.FS.T, sort: { ...st.FS.sort }, el: st.FS.el || [], wells: st.FS.wells || [] });
  Object.assign(NB, { prm: st.NB.prm, res: st.NB.res, well: st.NB.well, v0: st.NB.v0, v1: st.NB.v1, key: st.NB.key }); CR.well = st.crWell || null;
  WF.cache = null; hit.plateKey = null;
}
function activate(id) {
  if (id !== CUR) saveTab();
  hideTip(); CUR = id;
  const t = TABS.find(t => t.id === id);
  $("drop").hidden = !!t || id === "cmp" || id === "figs"; $("app").hidden = !t; $("cmp").hidden = id !== "cmp"; $("figs").hidden = id !== "figs";
  if (t) { installTab(t); $("fname").textContent = t.F.name; drawAll(); }
  else {
    if (P.playing) pause(); cancelAnimationFrame(P.raf); F = null;
    $("fname").textContent = id === "cmp" ? `Multi-recording analysis · ${CMP.sel.size} of ${TABS.length} recordings selected` : "No file loaded";
    if (id === "cmp") drawCmp();
    if (id === "figs") drawFigs();
  }
  renderTabs();
}
function renderTabs() {
  const tab = (id, label, title, close) => `<div class="tab${id === CUR ? " on" : ""}"><button role="tab" id="tab-${id}" aria-selected="${id === CUR}" data-tab="${id}" title="${esc(title)}">${label}</button>`
    + (close ? `<button class="x" data-close="${id}" aria-label="Close ${esc(title)}" title="Close this tab">×</button>` : "") + `</div>`;
  // two halves: the recordings on the left, the Multi-recording analysis on the right (each with its own colour)
  // beside the caption, a menu of every open recording (handy when the tabs no longer fit)
  const short = s => s.length <= 26 ? s : s.slice(0, 12) + "…" + s.slice(-12);
  const cur = TABS.find(t => t.id === CUR);
  const menu = TABS.length ? `<button type="button" class="tabmenu" id="tabMenu" aria-haspopup="listbox" aria-expanded="false" aria-label="Go to an open recording" title="${esc(cur ? cur.title : "Go to an open recording")}">`
    + `<span>${esc(cur ? short(cur.title) : `${TABS.length} open…`)}</span><svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : "";
  // caption and menu stay in place; only the tabs scroll. Long names are shortened in the middle, keeping the
  // start and the end (where "(2)", "(3)" tell copies apart); the full names are in the tooltips and in the open menu.
  $("tabs").innerHTML = `<div class="tabgrp rec" role="presentation"><span class="tabcap">Recordings</span>${menu}<div class="tabscroll" role="presentation">`
    + (TABS.length ? TABS.map(t => tab(t.id, esc(short(t.title)), t.title, true)).join("") : `<span class="tabnone">none open</span>`) + `</div></div>`
    + `<div class="tabgrp multi" role="presentation"><span class="tabcap">Comparison</span>`
    + tab("cmp", `Multi-recording analysis${CMP.sel.size ? ` (${CMP.sel.size})` : ""}`, "Compare the analyses of several recordings", false) + `</div>`
    + (!FIGURES_ON ? "" : `<div class="tabgrp figs" role="presentation">` + tab("figs", `Figures${typeof FIGS !== "undefined" && FIGS.length ? ` (${FIGS.length})` : ""}`, "Charts added with ＋ Figure, with their legends and results, ready to download", false) + `</div>`);
}
function closeTab(id) {
  const i = TABS.findIndex(t => t.id === id); if (i < 0) return;
  if (CUR === id) { if (P.playing) pause(); cancelAnimationFrame(P.raf); F = null; CUR = null; }
  TABS.splice(i, 1); cmpDeselect(id);
  if (CUR === null) activate(TABS.length ? TABS[Math.min(i, TABS.length - 1)].id : null);
  else { renderTabs(); if (CUR === "cmp") activate("cmp"); }
}
const redraw = () => CUR === "cmp" ? drawCmp() : drawAll();

// Read the files one after the other. A new file gets its own tab, analysed with the default parameters;
// a file already open (same name, size and date) is not read again. show: go to the last tab, else stay.
let openNoteT = 0;
async function openFiles(files, show) {
  files = [...files].filter(f => f); if (!files.length) return [];
  $("err").textContent = "";
  const back = CUR, out = [], errs = [], again = [];
  for (const file of files) {
    // a file that is already open is not read again: its tab is shown instead
    let known = TABS.find(t => t.key === fileKey(file)); if (known) { out.push(known); again.push(known); continue; }
    $("fname").textContent = `Reading ${file.name}…`; await new Promise(r => setTimeout(r, 0));
    try {
      const buf = await file.arrayBuffer(), t0 = performance.now();
      known = TABS.find(t => t.F.size === file.size && sameBytes(t.F.dv.buffer, buf)); // same contents, other date or name
      if (known) { out.push(known); again.push(known); continue; }
      const R = parseSpk(buf); R.name = file.name; R.size = file.size; prepare(R);
      const n = TABS.filter(t => t.F.name === R.name).length;
      const t = { id: "t" + ++tabSeq, key: fileKey(file), title: n ? `${R.name} (${n + 1})` : R.name, F: R, st: freshState(R) };
      saveTab(); CUR = t.id; TABS.push(t);
      installTab(t); computeStats(); computeNB(); saveTab();
      t.ms = Math.round(performance.now() - t0); out.push(t);
    } catch (e) { console.error(e); errs.push(`Could not read ${file.name}: ${e.message}`); }
  }
  for (const t of out) cmpSelect(t.id, true);
  if (errs.length) $("err").textContent = errs.join("\n") + (TABS.length ? "\nThe recordings already open are unchanged." : "");
  const target = show && out.length ? out[out.length - 1].id : (back === null && out.length ? out[out.length - 1].id : back);
  activate(target);
  clearTimeout(openNoteT); $("openNote").textContent = !again.length ? "" : again.length === 1 ? `${again[0].title} is already open${show && target === again[0].id ? ": showing its tab" : ""}. It was not read again.` : `${again.length} of these files are already open; they were not read again.`;
  if (again.length) openNoteT = setTimeout(() => { $("openNote").textContent = ""; }, 8000);
  return out;
}

/* ---------- Multi-recording analysis (tab id "cmp") ---------- */
const CMP_MAX = 8;
const CMP_AXIS = { isin: "ISI_N", group: "Burst grouping", recruit: "Recruitment" };                               // categorical colours available
const CMP = { sel: new Map(), hit: [], confirm: false, busy: null };          // selected tab id -> colour index (0..7), kept while selected
function cmpSelect(id, quiet) {
  if (CMP.sel.has(id)) return true;
  const used = new Set(CMP.sel.values()); let k = 0; while (used.has(k)) k++;
  if (k >= CMP_MAX) { if (!quiet) $("cmpNote").textContent = `At most ${CMP_MAX} recordings can be compared at once: unselect one first.`; return false; }
  CMP.sel.set(id, k); return true;
}
function cmpDeselect(id) { CMP.sel.delete(id); }
// What the comparison measures, per method. Each is computed from the tab's network bursts (period T of that tab).
const CMP_MEAS = [
  { k: "n", id: "cmpMeasN", name: "Count", axis: "count", unit: "", d: 0, tip: v => `${fmt(v, 0)} network bursts` },
  { k: "rate", id: "cmpMeasR", name: "Rate (per min)", axis: "per min", unit: "/min", d: 2, tip: v => `${fmt(v, 2)} network bursts per minute` },
  { k: "dur", id: "cmpMeasD", name: "Median duration (ms)", axis: "median ms", unit: "ms", d: 1, tip: v => `median duration ${fmt(v, 1)} ms` }];
function cmpValues(t, well) { return nbCompare(t.st.NB.res, t.st.FS.T, well); }
function cmpChanged(t) { // parameters of this tab that differ from the defaults
  const c = t.st.ctrl, per = periodRule(c) !== periodRule(CTRL_DEFAULT) ? [`period: ${timeLabel(t.st.FS.a, t.st.FS.T)} – ${timeLabel(t.st.FS.a + t.st.FS.T, t.st.FS.T)}`] : [];
  return per.concat(NB_CTRL.filter(([id]) => id !== "fsPeriod" && String(c[id]) !== String(CTRL_DEFAULT[id])).map(([id, l]) => `${l} ${c[id]}`));
}
// analysis parameters reset by "Re-analyse with the default parameters": Firing statistics and Network bursts settings,
// not the view controls (well shown, time view, table options)
const ANALYSIS_IDS = CTRL_IDS.filter(id => /^(fs|nb|cr)/.test(id) && !["nbWell", "crWell", "crScale", "crMatV", "nbPrM", "nbFrom", "nbTo", "fsOnlyActive", "fsSummary"].includes(id));
const nbSignature = t => JSON.stringify([periodRule(t.st.ctrl), ...NB_CTRL.filter(([id]) => id !== "fsPeriod").map(([id]) => String(t.st.ctrl[id]))]);
function drawCmpWarn(sel) { // warning when the selected recordings were not all analysed with the default parameters
  const box = $("cmpWarn"), odd = sel.filter(t => cmpChanged(t).length);
  if (!odd.length || CMP.busy) { box.hidden = !CMP.busy; if (CMP.busy) box.innerHTML = `<b>Re-analysing…</b> ${esc(CMP.busy)}`; return; }
  const differ = new Set(sel.map(nbSignature)).size > 1, names = odd.map(t => `<b>${esc(t.title)}</b>`).join(", ");
  box.hidden = false;
  box.innerHTML = `<span class="wicon" aria-hidden="true">⚠</span><div><p><b>${differ ? "The selected recordings were not analysed with the same parameters" : "The selected recordings were not analysed with the default parameters"}.</b> `
    + `${differ ? "Network bursts and correlations depend on these parameters, so differences between the recordings may come from the settings rather than from the cultures." : "They share the same settings, so they can be compared with each other, but not with results obtained with the defaults."} `
    + `Changed in: ${names} (details under each recording below).</p>`
    + (CMP.confirm
      ? `<p>This sets the Firing statistics, Network bursts and Correlation parameters of all ${TABS.length} open recording${TABS.length > 1 ? "s" : ""} back to the defaults and recomputes them. The parameters changed in their tabs are lost; the view and the selected electrode are kept.</p>`
        + `<div class="toolbar"><button id="cmpRedoYes" class="primary">Re-analyse all with the defaults</button><button id="cmpRedoNo">Cancel</button></div>`
      : `<div class="toolbar"><button id="cmpRedo">Re-analyse all recordings with the default parameters…</button><span style="color:var(--muted)">or keep the current parameters</span></div>`)
    + `</div>`;
}
async function reanalyseDefaults() {
  const back = CUR; CMP.confirm = false;
  for (const [k, t] of TABS.entries()) {
    CMP.busy = `${k + 1} of ${TABS.length}: ${t.title}`; drawCmpWarn([]); await new Promise(r => setTimeout(r, 0));
    for (const id of ANALYSIS_IDS) t.st.ctrl[id] = CTRL_DEFAULT[id];
    CUR = t.id; installTab(t); computeStats(); computeNB(); saveTab();
  }
  CMP.busy = null; CUR = back; F = null; activate(back);
}
function niceCeil(v) { if (!(v > 0)) return 1; const e = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= v * (1 - 1e-12)) return m * e; return 10 * e; }
function drawCmp() {
  readColors(); $("cmpNote").textContent = "";
  for (const id of [...CMP.sel.keys()]) if (!TABS.some(t => t.id === id)) CMP.sel.delete(id);
  const sel = TABS.filter(t => CMP.sel.has(t.id)).sort((a, b) => CMP.sel.get(a.id) - CMP.sel.get(b.id));
  // recordings
  $("cmpSub").innerHTML = TABS.length ? `${sel.length} of ${TABS.length} open recording${TABS.length > 1 ? "s" : ""} selected (at most ${CMP_MAX}). Tick a recording to add it to the plot; each uses the parameters of its own tab.`
    : `No recording is open. Add .spk files: each one is analysed with the default parameters and gets its own tab.`;
  $("cmpList").innerHTML = TABS.map(t => {
    const on = CMP.sel.has(t.id), ch = cmpChanged(t), nw = t.F.recordedWells.size;
    return `<div class="cmprow"><label><input type="checkbox" data-cmp="${t.id}"${on ? " checked" : ""}> <span class="sw" style="background:${on ? `var(--cat-${CMP.sel.get(t.id) + 1})` : "transparent"}"></span> <span class="nm">${esc(t.title)}</span></label>`
      + `<span class="meta">${fmtTime(t.F.duration)} · ${nw} well${nw === 1 ? "" : "s"} · ${ch.length ? "changed: " + esc(ch.join(", ")) : "default parameters"}</span><span class="grow"></span>`
      + `<button data-go="${t.id}" title="Show its tab">Open tab</button></div>`;
  }).join("");
  drawCmpWarn(sel);
  // wells: all wells recorded in the selected recordings
  const ws = $("cmpWell"), prev = ws.value || "*", wells = [...new Set(sel.flatMap(t => [...t.F.recordedWells]))].sort(wellOrder);
  ws.innerHTML = `<option value="*">All wells (sum)</option>` + wells.map(w => `<option value="${w}">${w}</option>`).join("");
  ws.value = prev === "*" || wells.includes(prev) ? prev : "*";
  const well = ws.value, rows = sel.map(t => ({ t, k: CMP.sel.get(t.id), v: cmpValues(t, well) }));
  const meths = NB_METHODS.filter(m => $({ isin: "cmpMethI", group: "cmpMethG", recruit: "cmpMethR" }[m]).checked);   // methods shown in the plot and table
  const meas = CMP_MEAS.filter(q => $(q.id).checked), axes = meas.flatMap(q => meths.map(m => ({ q, m })));
  const nbAxes = axes.map(a => ({ l1: CMP_AXIS[a.m], l2: a.q.axis, col: C[{ n: "meas-n", rate: "meas-r", dur: "meas-d" }[a.q.k]], grp: a.q.k,
    val: r => r.v[a.m][a.q.k], title: `${NB_NAME[a.m]} · ${a.q.name.toLowerCase()}`, tip: a.q.tip }));
  CMP.hit = drawSpider("cmpSpider", rows, nbAxes, $("cmpScale").value, !meths.length ? "Tick at least one method" : "Tick at least one measure");
  CMP.well = well;
  drawCmpFiring(sel, well);
  drawCmpCorr(sel, well);
  drawCmpBase(sel, well);
  // table: one column per axis, grouped by measure
  const tb = $("cmpTable"), nc = 3 + axes.length;
  tb.innerHTML = `<thead><tr><th rowspan="2">Recording</th><th rowspan="2" class="n">Period</th><th rowspan="2" class="n">Active electrodes</th>${meas.map(q => `<th colspan="${meths.length}" class="grp m-${q.k}">${q.name}</th>`).join("")}</tr>`
    + `<tr>${axes.map(a => `<th class="n">${NB_NAME[a.m]}</th>`).join("")}</tr></thead><tbody>`
    + (rows.length ? rows.map(({ t, k, v }) => {
      const res = t.st.NB.res, act = well === "*" ? [...res.values()].reduce((s, r) => s + r.active, 0) : res.has(well) ? res.get(well).active : NaN;
      return `<tr><td><span class="sw" style="background:var(--cat-${k + 1})"></span> ${esc(t.title)}</td><td class="n">${fmtTime(t.st.FS.T)}</td><td class="n">${fmt(act, 0)}</td>`
        + axes.map(a => `<td class="n">${fmt(v[a.m][a.q.k], a.q.d)}</td>`).join("") + `</tr>`; }).join("")
      : `<tr><td colspan="${nc}" style="color:var(--muted)">No recording selected</td></tr>`) + `</tbody>`;
  $("cmpNote").textContent = !rows.length ? "" : `In the analysis period of each recording, ${well === "*" ? "over all its wells (counts summed, durations of all network bursts pooled)" : "in well " + well}. `
    + `Rate = 60 · count / period. Duration = end − start of each network burst; median, with no value when there are none.`;
}
// Spider plot: one axis per entry of axes ({ l1, l2, col, grp, val(row), title, tip(v) }), one outline per row (recording).
// Each axis runs from 0 to the round number at or above its largest value ("measure": shared by the axes of one grp). Returns the hover targets.
// Firing per recording: network firing rate, mean electrode firing rate and active electrodes (period and threshold of each tab)
const FIRING_AXES = [
  { k: "net", l1: "Network firing rate", l2: "spikes/s", d: 1, tip: v => `${fmt(v, 1)} spikes/s` },
  { k: "mean", l1: "Mean electrode rate", l2: "Hz, active electrodes", d: 2, tip: v => `${fmt(v, 2)} Hz` },
  { k: "active", l1: "Active electrodes", l2: "count", d: 0, tip: v => `${fmt(v, 0)} electrodes` }];
function drawCmpFiring(sel, well) {
  const rows = sel.map(t => ({ t, k: CMP.sel.get(t.id), f: firingCompare(t.F, t.st.FS.el, t.st.FS.T, well) }));
  const axes = FIRING_AXES.map(a => ({ ...a, grp: a.k, val: r => r.f[a.k], title: a.l1.toLowerCase() }));
  CMP.hitF = drawSpider("cmpSpiderF", rows, axes, "axis", "");
  const th = (rows.length ? rows : []).map(({ t, k, f }) => `<tr><td><span class="sw" style="background:var(--cat-${k + 1})"></span> ${esc(t.title)}</td><td class="n">${fmtTime(t.st.FS.T)}</td>`
    + `<td class="n">${fmt(f.net, 1)}</td><td class="n">${fmt(f.mean, 2)}${Number.isFinite(f.sd) ? ` ± ${fmt(f.sd, 2)}` : ""}</td><td class="n">${fmt(f.active, 0)} / ${f.recorded}</td><td class="n">${fmt(t.st.FS.prm ? t.st.FS.prm.activePerMin : NaN, 2)}</td></tr>`).join("");
  $("cmpTableF").innerHTML = `<thead><tr><th>Recording</th><th class="n">Period</th><th class="n">Network firing rate (spikes/s)</th><th class="n">Mean electrode rate (Hz, mean ± SD)</th><th class="n">Active / recorded electrodes</th><th class="n">Active ≥ (spikes/min)</th></tr></thead><tbody>`
    + (th || `<tr><td colspan="6" style="color:var(--muted)">No recording selected</td></tr>`) + `</tbody>`;
  $("cmpNoteF").textContent = !rows.length ? "" : `${well === "*" ? "Over all recorded wells of each recording (spikes and electrodes pooled)" : "In well " + well}, over the Firing statistics period of each recording. `
    + `Network firing rate = all spikes of the recorded electrodes / period. Mean electrode rate: mean of the active electrodes' rates (± sample SD); active: rate ≥ the threshold of that recording's tab.`;
}
// Correlation per recording: median STTC, correlated pairs and median STTC of neighbouring electrodes (parameters of each tab)
const CORR_AXES = [
  { k: "median", l1: "Median STTC", l2: "all pairs", d: 3, tip: v => `median STTC ${fmt(v, 3)}` },
  { k: "pctSig", l1: "Correlated pairs", l2: "% of pairs", d: 1, tip: v => `${fmt(v, 1)} % of pairs correlated` },
  { k: "near", l1: "Neighbours' STTC", l2: "≤ 1.5 spacings", d: 3, tip: v => `median STTC of neighbours ${fmt(v, 3)}` }];
function crCmpProgress() {
  const busy = TABS.filter(t => CMP.sel.has(t.id) && t.cr && !t.cr.done);
  if (busy.length) $("cmpNoteC").textContent = `Computing the correlation of ${busy.map(t => `${t.title} (${Math.round(100 * t.cr.frac)} %)`).join(", ")}…`;
}
function drawCmpCorr(sel, well) {
  const all = sel.map(t => ({ t, k: CMP.sel.get(t.id), s: crState(t) })), rows = all.filter(x => x.s.done).map(x => ({ ...x, f: corrCompare(x.s.res, well) }));
  const axes = CORR_AXES.map(a => ({ ...a, grp: a.k, val: r => Math.max(0, r.f[a.k]), title: a.l1.toLowerCase() }));   // a negative median is drawn at the centre
  if (!rows.length && all.length) { const { ctx, W, H } = setup($("cmpSpiderC")); ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("Computing the correlation…", W / 2, H / 2); CMP.hitC = []; }
  else CMP.hitC = drawSpider("cmpSpiderC", rows, axes, "axis", "");
  const lab = { all: "all", isin: "outside ISI_N NBs", group: "outside grouping NBs", recruit: "outside recruitment NBs" };
  const th = all.map(({ t, k, s }) => { const f = s.done ? corrCompare(s.res, well) : null, c = (v, d) => f ? fmt(v, d) : "…";
    return `<tr><td><span class="sw" style="background:var(--cat-${k + 1})"></span> ${esc(t.title)}</td><td class="n">${fmtTime(s.T)}</td><td class="n">${c(f && f.active, 0)}</td><td class="n">${c(f && f.pairs, 0)}</td>`
      + `<td class="n">${c(f && f.median, 3)}</td><td class="n">${c(f && f.pctSig, 1)}</td><td class="n">${c(f && f.near, 3)}</td><td class="n">${c(f && f.far, 3)}</td>`
      + `<td class="n">±${fmt(s.p.dt * 1000, 2)} ms</td><td>${lab[s.p.excl]}</td><td class="n">${s.p.nSur} · ±${fmt(s.p.jitter * 1000, 1)} ms</td></tr>`; }).join("");
  $("cmpTableC").innerHTML = `<thead><tr><th>Recording</th><th class="n">Period</th><th class="n">Active electrodes</th><th class="n">Pairs</th><th class="n">Median STTC</th><th class="n">Correlated pairs (%)</th>`
    + `<th class="n">Neighbours: median STTC</th><th class="n">≥ 4 spacings: median STTC</th><th class="n">STTC window</th><th>Spikes</th><th class="n">Surrogates · jitter</th></tr></thead><tbody>`
    + (th || `<tr><td colspan="11" style="color:var(--muted)">No recording selected</td></tr>`) + `</tbody>`;
  $("cmpNoteC").textContent = !all.length ? "" : `${well === "*" ? "Pairs of every recorded well pooled (pairs are only formed within a well)" : "In well " + well}, with the Correlation parameters, period and active electrodes of each recording's tab. `
    + `Neighbours: pairs at most 1.5 electrode spacings apart (diagonals included). Compare wells, not pairs: the pairs of one well are not independent.`;
  crCmpProgress();
}
// Change from a baseline recording: each measure of each well of each selected recording divided by the same measure of the same
// well in the baseline (well by well: the well is the unit). Firing and single-electrode bursts: mean over the well's active electrodes.
const BASE_MEAS = [
  { k: "active", s: "Active el.", name: "Active electrodes", d: 0, f: (b) => b.fw && b.fw.active },
  { k: "mfr", s: "Mean rate", name: "Mean firing rate (Hz)", d: 2, f: b => b.fw && b.fw.rate.mean },
  { k: "wellRate", s: "Well rate", name: "Well firing rate (spikes/s)", d: 1, f: b => b.fw && b.fw.wellRate },
  { k: "burstRate", s: "Bursts/min", name: "Bursts per electrode (/min)", d: 2, f: b => b.fw && b.fw.burstRate.mean },
  { k: "burstDur", s: "Burst dur.", name: "Burst duration (ms)", d: 0, f: b => b.fw && b.fw.burstDur.mean * 1000 },
  { k: "randomPct", s: "Random spikes", name: "Random spikes (%)", d: 1, f: b => b.fw && b.fw.randomPct.mean },
  { k: "nbRate", s: "NB rate", name: "Network bursts (/min)", d: 2, f: b => b.nb && b.nb.summary[b.m].perMin },
  { k: "nbDur", s: "NB duration", name: "Network-burst duration (ms, median)", d: 0, f: b => b.nb && b.nb.summary[b.m].durMedian * 1000 },
  { k: "nbPct", s: "Spikes in NBs", name: "Spikes in network bursts (%)", d: 1, f: b => b.nb && b.nb.summary[b.m].pctSpikes },
  { k: "rise", s: "NB rise", name: "Network-burst rise 10–90 % (ms)", d: 0, f: b => b.nb && b.nb.shape[b.m].rise1090 * 1000 },
  { k: "decay", s: "NB decay", name: "Network-burst decay 90–10 % (ms)", d: 0, f: b => b.nb && b.nb.shape[b.m].decay9010 * 1000 },
  { k: "sttc", s: "Median STTC", name: "Median STTC", d: 3, f: b => b.cr && b.cr.summary.median, cr: true },
  { k: "pctSig", s: "Correlated pairs", name: "Correlated pairs (%)", d: 1, f: b => b.cr && b.cr.summary.pctSig, cr: true },
  { k: "cpeak", s: "Mean C_peak", name: "Mean C_peak", d: 4, f: b => b.cr && b.cr.summary.cpeakMean, cr: true }];
function cmpBaseRows(sel, well) { // [{ t, k, w, vals: {meas: value}, ratio: {meas: value / baseline} }], baseline first
  const base = sel.find(t => t.id === CMP.base) || sel[0]; if (!base) return { base: null, rows: [] };
  CMP.base = base.id;
  const m = $("cmpBaseM").value, order = [base, ...sel.filter(t => t !== base)];
  const vals = (t, w) => { const v = tabView(t), cs = crState(t), b = { fw: (v.fs.wells || []).find(x => x.well === w), nb: v.nb.res && v.nb.res.get(w), cr: cs.done ? cs.res.get(w) : null, m };
    return Object.fromEntries(BASE_MEAS.map(q => { const x = q.f(b); return [q.k, x == null ? (q.cr && !cs.done ? undefined : NaN) : x]; })); };
  const wells = well === "*" ? [...base.F.recordedWells].sort(wellOrder) : base.F.recordedWells.has(well) ? [well] : [];
  const rows = [];
  for (const w of wells) { const bv = vals(base, w);
    for (const t of order) { if (!t.F.recordedWells.has(w)) continue; const v = t === base ? bv : vals(t, w);
      rows.push({ t, k: CMP.sel.get(t.id), w, base: t === base, vals: v, ratio: Object.fromEntries(BASE_MEAS.map(q => [q.k, t === base ? 1 : v[q.k] / bv[q.k]])) }); } }
  return { base, rows };
}
function cmpShortNames(sel) { // id -> the part of the file name that differs between the selected recordings (tokens split on "_")
  const tok = t => t.title.replace(/\.spk$/i, "").replace(/(\(\d+\))+$/, "").split("_"), T = sel.map(tok), n = Math.min(...T.map(x => x.length));
  let p = 0; while (p < n && T.every(x => x[p] === T[0][p])) p++;
  let q = 0; while (q < n - p && T.every(x => x[x.length - 1 - q] === T[0][T[0].length - 1 - q])) q++;
  return new Map(sel.map((t, i) => [t.id, T[i].slice(p, T[i].length - q).join("_") || T[i].slice(Math.max(0, p - 1), p).join("_") || t.title]));
}
function drawCmpBase(sel, well) {
  const bs = $("cmpBaseSel"); bs.innerHTML = sel.map(t => `<option value="${t.id}"${t.id === CMP.base ? " selected" : ""}>${esc(t.title)}</option>`).join("");
  const { base, rows } = cmpBaseRows(sel, well); if (base) bs.value = base.id;
  const m = $("cmpBaseM").value, cv = $("cmpBaseDots"), { ctx, W, H } = setup(cv); CMP.hitB = [];
  const pers = [...new Set(sel.map(t => fmtTime(tabView(t).fs.T)))];
  $("cmpBaseSub").innerHTML = !base ? "" : `Each measure of each well divided by the same measure of the same well in the baseline, <b>${esc(base.title)}</b> (1 = no change; log scale). `
    + `One dot per well and recording, in the recording's colour. Firing and burst measures are means over the well's active electrodes; network bursts are those of ${NB_NAME[m]}. `
    + (pers.length > 1 ? `<b>The analysis periods differ in length (${pers.join(", ")}):</b> use the same period rule in every recording (Firing statistics › Analysis period › Apply to all) so that the values are comparable. ` : `Analysis period: ${pers[0] || "–"} in every recording. `)
    + `With one well per condition this is a description, not a statistical test.`;
  const others = rows.filter(r => !r.base), meas = BASE_MEAS.filter(q => others.some(r => Number.isFinite(r.ratio[q.k]) && r.ratio[q.k] > 0));
  if (!base || sel.length < 2) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText(sel.length ? "Tick a second recording to compare it with the baseline" : "Tick two or more recordings above", W / 2, H / 2); }
  else if (!meas.length) { ctx.fillStyle = C.muted; ctx.textAlign = "center"; ctx.fillText("No measure can be compared: the baseline has no value or zero in these wells", W / 2, H / 2); }
  else {
    const lg = others.flatMap(r => meas.map(q => Math.log2(r.ratio[q.k]))).filter(Number.isFinite), lim = Math.min(5, Math.max(1, Math.ceil(Math.max(...lg.map(Math.abs)))));
    const L = 60, Rm = 12, T = 10, B = 96, pw = W - L - Rm, ph = H - T - B, fy = v => T + ph / 2 - Math.max(-lim, Math.min(lim, v)) / lim * ph / 2, colW = pw / meas.length;
    ctx.font = `13px ${C.font}`; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let e = -lim; e <= lim; e++) { const y = Math.round(fy(e)) + .5; ctx.strokeStyle = e === 0 ? C.axis : C.grid; ctx.lineWidth = e === 0 ? 1.5 : 1; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.fillText(e === 0 ? "1" : e > 0 ? `×${2 ** e}` : `÷${2 ** -e}`, L - 6, y); }
    ctx.save(); ctx.translate(12, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center"; ctx.fillText("value / baseline (log scale)", 0, 0); ctx.restore();
    const recs = sel.filter(t => t !== base), step = Math.min(14, colW * .7 / Math.max(1, recs.length));
    meas.forEach((q, i) => {
      const cx = L + (i + .5) * colW;
      if (i) { ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(Math.round(L + i * colW) + .5, T); ctx.lineTo(Math.round(L + i * colW) + .5, T + ph); ctx.stroke(); }
      ctx.save(); ctx.translate(cx, T + ph + 8); ctx.rotate(-Math.PI / 5); ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillStyle = C["ink-2"]; ctx.font = `12px ${C.font}`;
      ctx.fillText(q.s, 0, 0); ctx.restore();
      for (const r of others) { const v = r.ratio[q.k]; if (!(Number.isFinite(v) && v > 0)) continue;
        const ri = recs.indexOf(r.t), x = cx + (ri - (recs.length - 1) / 2) * step, l2 = Math.log2(v), y = fy(l2), out = Math.abs(l2) > lim;
        ctx.fillStyle = css(`--cat-${r.k + 1}`); ctx.beginPath();
        if (out) { const d = l2 > 0 ? -1 : 1; ctx.moveTo(x, y + d * 6); ctx.lineTo(x - 5, y - d * 2); ctx.lineTo(x + 5, y - d * 2); ctx.closePath(); } else ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
        ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.surface; ctx.stroke(); CMP.hitB.push({ x, y, r, q }); }
    });
  }
  $("cmpBaseLegend").innerHTML = !base ? "" : sel.map(t => `<span><span class="sw" style="background:var(--cat-${CMP.sel.get(t.id) + 1});border-radius:50%"></span> ${esc(t.title)}${t === base ? " (baseline)" : ""}</span>`).join("")
    + `<span style="color:var(--muted)">▲▼ beyond the scale · hover a dot for its values</span>`;
  // table: one row per measure, one column per recording and well
  const cell = (r, q) => { const v = r.vals[q.k]; if (v === undefined) return `<td class="n">…</td>`; const x = r.ratio[q.k];
    return `<td class="n">${fmt(v, q.d)}${r.base ? "" : `<small>${Number.isFinite(x) ? "×" + fmt(x, x < 10 ? 2 : 1) : "–"}</small>`}</td>`; };
  const nm = cmpShortNames(sel);
  $("cmpBaseTable").innerHTML = !rows.length ? "" : `<thead><tr><th>Measure</th>${rows.map(r => `<th class="n" title="${esc(r.t.title)}"><span class="sw" style="background:var(--cat-${r.k + 1})"></span> ${esc(nm.get(r.t.id))} · ${r.w}${r.base ? " (baseline)" : ""}</th>`).join("")}</tr></thead><tbody>`
    + BASE_MEAS.map(q => `<tr><td>${q.name}</td>${rows.map(r => cell(r, q)).join("")}</tr>`).join("") + `</tbody>`;
  CMP.baseRows = rows;
}
function drawSpider(id, rows, axes, scale, noAxes) {
  const cv = $(id), { ctx, W, H } = setup(cv), n = axes.length, hits = [];
  ctx.textAlign = "center"; ctx.fillStyle = C.muted;
  if (!rows.length) { ctx.fillText("Tick one or more recordings above", W / 2, H / 2); return hits; }
  if (!n) { ctx.fillText(noAxes, W / 2, H / 2); return hits; }
  const ang = k => -Math.PI / 2 + k * 2 * Math.PI / n;
  // radius: as large as the canvas allows while every side label stays inside it (labels measured in their own fonts)
  const lw = a => { ctx.font = `600 14px ${C.font}`; let w = ctx.measureText(a.l1 || "").width; ctx.font = `13px ${C.font}`; return Math.max(w, ctx.measureText(a.l2 || "").width, ctx.measureText("0 – 0000").width); };
  let R = Math.min(W / 2 - 100, H / 2 - 62);
  axes.forEach((a, k) => { const dx = Math.abs(Math.cos(ang(k))); if (dx >= 0.2) R = Math.min(R, (W / 2 - 14 - lw(a)) / dx); });
  R = Math.max(20, R);
  const cx = W / 2, cy = H / 2 + 4, pt = (k, f) => [cx + Math.cos(ang(k)) * R * f, cy + Math.sin(ang(k)) * R * f];
  const maxOf = a => Math.max(0, ...rows.map(r => a.val(r)).filter(Number.isFinite));
  // outer ring of an axis: the round number at or above its largest value; "measure": shared by the methods of one measure
  const top = axes.map(a => niceCeil(scale === "measure" ? Math.max(...axes.filter(b => b.grp === a.grp).map(maxOf)) : maxOf(a)));
  ctx.lineWidth = 1; ctx.strokeStyle = C.grid;
  for (const f of [0.25, 0.5, 0.75, 1]) { ctx.beginPath(); for (let k = 0; k < n; k++) { const [x, y] = pt(k, f); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } if (n > 2) ctx.closePath(); ctx.stroke(); }
  ctx.strokeStyle = C.axis; for (let k = 0; k < n; k++) { const [x, y] = pt(k, 1); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke(); }
  // axis labels: method, measure, range (text ink, not series colours)
  axes.forEach((a, k) => {
    const [x, y] = pt(k, 1), an = ang(k), dx = Math.cos(an), dy = Math.sin(an);
    ctx.textAlign = Math.abs(dx) < 0.2 ? "center" : dx > 0 ? "left" : "right";
    const mc = a.col || C.ink; // label colour: the measure group (never a recording's colour)
    const lines = [[`600 14px ${C.font}`, mc, a.l1], [`13px ${C.font}`, a.col || C["ink-2"], a.l2], [`13px ${C.font}`, C.muted, `0 – ${fmt(top[k], 2)}`]].filter(l => l[2]);
    const lh = 16, h = lines.length * lh, lx = x + dx * 10, y0 = y + dy * 10 + (dy < -0.3 ? -h : dy > 0.3 ? 0 : -h / 2);
    ctx.textBaseline = "top"; lines.forEach(([f, c, s], i) => { ctx.font = f; ctx.fillStyle = c; ctx.fillText(s, lx, y0 + i * lh); });
  });
  // one outline per recording through its points (2 px, light fill), ringed markers; a missing value is left out
  for (const r of rows) {
    const col = css(`--cat-${r.k + 1}`);
    const P2 = axes.map((a, k) => { const v = a.val(r); return Number.isFinite(v) ? pt(k, v / top[k]) : null; }), ok = P2.filter(Boolean);
    if (ok.length > 1) {
      ctx.beginPath(); ok.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); if (ok.length > 2) ctx.closePath();
      if (ok.length > 2) { ctx.globalAlpha = 0.10; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.strokeStyle = col; ctx.stroke();
    }
    P2.forEach((p, k) => { if (!p) return; ctx.beginPath(); ctx.arc(p[0], p[1], 4.5, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.surface; ctx.stroke();
      hits.push({ x: p[0], y: p[1], r, a: axes[k], k }); });
  }
  return hits;
}
{
  $("tabs").addEventListener("click", e => {
    const x = e.target.closest("[data-close]"); if (x) return closeTab(x.dataset.close);
    const b = e.target.closest("[data-tab]"); if (b && b.dataset.tab !== CUR) activate(b.dataset.tab);
  });
  // menu of the open recordings: a list under the button, as wide as the longest full name (up to the window)
  const list = document.createElement("ul"); list.id = "tabMenuList"; list.className = "tabmenulist"; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Open recordings"); list.hidden = true; document.body.append(list);
  const menuClose = focusBtn => { if (list.hidden) return; list.hidden = true; const b = $("tabMenu"); if (b) { b.setAttribute("aria-expanded", "false"); if (focusBtn) b.focus(); } };
  const menuPick = id => { menuClose(false); if (id !== CUR) activate(id); const b = $("tab-" + id); if (b) { const sc = b.closest(".tabscroll"); sc.scrollLeft += b.parentNode.getBoundingClientRect().left - sc.getBoundingClientRect().left - 4; } $("tabMenu") && $("tabMenu").focus(); };
  const menuOpen = () => {
    const b = $("tabMenu"); if (!b) return; const r = b.getBoundingClientRect();
    list.innerHTML = TABS.map(t => `<li role="option" tabindex="-1" data-id="${t.id}" aria-selected="${t.id === CUR}">${esc(t.title)}</li>`).join("");
    list.style.left = r.left + "px"; list.style.top = (r.bottom + 4) + "px"; list.style.minWidth = r.width + "px"; list.hidden = false; b.setAttribute("aria-expanded", "true");
    const over = list.getBoundingClientRect().right - (innerWidth - 8); if (over > 0) list.style.left = Math.max(8, r.left - over) + "px";
    (list.querySelector('[aria-selected="true"]') || list.firstElementChild).focus();
  };
  $("tabs").addEventListener("click", e => { if (e.target.closest("#tabMenu")) { list.hidden ? menuOpen() : menuClose(true); } });
  $("tabs").addEventListener("keydown", e => { if (e.target.closest("#tabMenu") && ["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); menuOpen(); } });
  list.addEventListener("click", e => { const li = e.target.closest("li[data-id]"); if (li) menuPick(li.dataset.id); });
  list.addEventListener("keydown", e => {
    const li = e.target.closest("li"); if (!li) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling; if (n) n.focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); (e.key === "Home" ? list.firstElementChild : list.lastElementChild).focus(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); menuPick(li.dataset.id); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); menuClose(true); }
  });
  document.addEventListener("pointerdown", e => { if (!list.hidden && !e.target.closest("#tabMenuList, #tabMenu")) menuClose(false); });
  addEventListener("resize", () => menuClose(false)); addEventListener("scroll", () => menuClose(false), { passive: true });
  // menu of the page sections (sticky header): scrolls to a panel, opening it first if it is folded
  const SECTIONS = [["mapCard", "Activity replay, plate map and spike raster"], ["replayCard", "Activity replay", 1], ["plateCard", "Plate map", 1], ["rasterCard", "Spike raster", 1],
    ["wfCard", "Waveforms per electrode"], ["fsCard", "Firing statistics"], ["nbCard", "Network bursts"], ["crCard", "Correlation between electrodes"], ["infoCard", "Recording details"]];
  const sec = document.createElement("ul"); sec.id = "secMenuList"; sec.className = "tabmenulist"; sec.setAttribute("role", "listbox"); sec.setAttribute("aria-label", "Page sections"); sec.hidden = true; document.body.append(sec);
  const headBottom = () => $("appHead").getBoundingClientRect().bottom;
  const secNow = () => { // the section at the top of the view, under the sticky header
    let cur = SECTIONS[0][0]; const y = headBottom() + 12;
    for (const [id] of SECTIONS) { const r = $(id).getBoundingClientRect(); if (r.height && r.top <= y) cur = id; }
    return cur;
  };
  const secClose = focusBtn => { if (sec.hidden) return; sec.hidden = true; $("secMenu").setAttribute("aria-expanded", "false"); if (focusBtn) $("secMenu").focus(); };
  const secGo = id => {
    secClose(false); const el = $(id), card = el.closest(".card");
    if (card.id === "infoCard") card.open = true;
    else if (card.classList.contains("collapsed")) { setCollapsed(card.id, false); collButtons(); redrawCharts(); }
    requestAnimationFrame(() => {
      window.scrollTo({ top: Math.max(0, scrollY + el.getBoundingClientRect().top - headBottom() - 10), behavior: "smooth" });
      const t = el.querySelector("h3, summary"); if (t) { t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); }
    });
  };
  const secOpen = () => {
    const b = $("secMenu"), r = b.getBoundingClientRect(), now = secNow();
    sec.innerHTML = SECTIONS.map(([id, label, part]) => `<li role="option" tabindex="-1" data-id="${id}"${part ? ' class="sub"' : ""} aria-selected="${id === now}">${label}${$(id).closest(".card").classList.contains("collapsed") ? ' <span style="color:var(--muted)">(folded)</span>' : ""}</li>`).join("");
    sec.hidden = false; sec.style.top = (r.bottom + 4) + "px"; sec.style.left = Math.max(8, Math.min(r.left, innerWidth - 8 - sec.offsetWidth)) + "px"; b.setAttribute("aria-expanded", "true");
    (sec.querySelector('[aria-selected="true"]') || sec.firstElementChild).focus({ preventScroll: true });
  };
  $("secMenu").addEventListener("click", () => sec.hidden ? secOpen() : secClose(true));
  $("secMenu").addEventListener("keydown", e => { if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); secOpen(); } });
  sec.addEventListener("click", e => { const li = e.target.closest("li[data-id]"); if (li) secGo(li.dataset.id); });
  sec.addEventListener("keydown", e => {
    const li = e.target.closest("li"); if (!li) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling; if (n) n.focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); (e.key === "Home" ? sec.firstElementChild : sec.lastElementChild).focus(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); secGo(li.dataset.id); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); secClose(true); }
  });
  document.addEventListener("pointerdown", e => { if (!sec.hidden && !e.target.closest("#secMenuList, #secMenu")) secClose(false); });
  addEventListener("resize", () => secClose(false)); addEventListener("scroll", () => secClose(false), { passive: true });
  $("tabs").addEventListener("keydown", e => { // arrow keys move between tabs
    const b = e.target.closest("[data-tab]"); if (!b || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const ids = [...TABS.map(t => t.id), "cmp", ...(FIGURES_ON ? ["figs"] : [])], i = ids.indexOf(b.dataset.tab), j = (i + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
    e.preventDefault(); activate(ids[j]); $("tab-" + ids[j]).focus();
  });
  $("cmpList").addEventListener("change", e => {
    const c = e.target.closest("[data-cmp]"); if (!c) return;
    if (c.checked) { if (!cmpSelect(c.dataset.cmp)) { c.checked = false; return; } } else cmpDeselect(c.dataset.cmp);
    activate("cmp");
  });
  $("cmpList").addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) activate(b.dataset.go); });
  $("cmpWarn").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b || CMP.busy) return;
    if (b.id === "cmpRedo") { CMP.confirm = true; drawCmp(); $("cmpRedoNo").focus(); }
    else if (b.id === "cmpRedoNo") { CMP.confirm = false; drawCmp(); }
    else if (b.id === "cmpRedoYes") reanalyseDefaults();
  });
  $("cmpIn").addEventListener("change", e => { const fs = [...e.target.files]; e.target.value = ""; openFiles(fs, false); });
  for (const id of ["cmpWell", "cmpScale", "cmpMeasN", "cmpMeasR", "cmpMeasD", "cmpMethI", "cmpMethG", "cmpMethR"]) $(id).addEventListener("change", drawCmp);
  $("cmpBaseSel").addEventListener("change", e => { CMP.base = e.target.value; drawCmp(); });
  $("cmpBaseM").addEventListener("change", drawCmp);
  $("cmpBaseDots").addEventListener("mousemove", e => { const [x, y, zs] = zoomXY($("cmpBaseDots"), e); if (zm.cmpBaseDots.dragging()) return;
    let best = null, bd = 9 / zs; for (const h of CMP.hitB || []) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
    if (!best) return hideTip(); const { r, q } = best, b = (CMP.baseRows || []).find(z => z.base && z.w === r.w);
    showTip(e, `<b>${esc(r.t.title)} · well ${r.w}</b><br>${q.name}: ${fmt(r.vals[q.k], q.d)}<br>baseline: ${b ? fmt(b.vals[q.k], q.d) : "–"} · ×${fmt(r.ratio[q.k], 3)}`); });
  $("cmpBaseDots").addEventListener("mouseleave", hideTip);
  $("cmpBaseCsv").addEventListener("click", () => { const rows = CMP.baseRows || []; if (!rows.length) return; const b = rows.find(r => r.base), q = x => `"${String(x).replace(/"/g, '""')}"`;
    const out = [`# baseline: ${b ? b.t.title : ""}; network bursts: ${$("cmpBaseM").value}; firing and bursts: mean over the active electrodes of each well`, "recording,well,period_start_s,period_s,measure,value,baseline_value,ratio"];
    for (const r of rows) { const fs = tabView(r.t).fs, bv = rows.find(z => z.base && z.w === r.w); for (const m of BASE_MEAS) { const v = r.vals[m.k], x = r.ratio[m.k], c = bv ? bv.vals[m.k] : NaN;
      out.push([q(r.t.title), r.w, fs.a.toFixed(3), fs.T.toFixed(3), q(m.name), Number.isFinite(v) ? v : "", Number.isFinite(c) ? c : "", Number.isFinite(x) ? x : ""].join(",")); } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([out.join("\n")], { type: "text/csv" })); a.download = "change_from_baseline.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
  const zm = {}; for (const id of ["cmpSpider", "cmpSpiderF", "cmpSpiderC", "cmpBaseDots"]) zm[id] = makeZoomable($(id), () => { if (CUR === "cmp") drawCmp(); });
  for (const [id, key] of [["cmpSpider", "hit"], ["cmpSpiderF", "hitF"], ["cmpSpiderC", "hitC"]]) {
    const sp = $(id);
    sp.addEventListener("mousemove", e => {
      const [x, y, zs] = zoomXY(sp, e), H = CMP[key] || []; if (zm[id].dragging()) return;
      let best = null, bd = 12 / zs; for (const h of H) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
      if (!best) return hideTip();
      const same = H.filter(h => h.k === best.k && Math.hypot(h.x - best.x, h.y - best.y) < 1);   // coincident points
      const a = best.a; showTip(e, `<b>${a.title}</b> · ${CMP.well === "*" ? "all wells" : "well " + CMP.well}<br>` + same.map(h => `${esc(h.r.t.title)}: ${a.tip(a.val(h.r))}`).join("<br>"));
    });
    sp.addEventListener("mouseleave", hideTip);
  }
  let rz; new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { if (CUR === "cmp") drawCmp(); }, 80); }).observe($("cmpSpider"));
}

$("fileIn").addEventListener("change", e => { const fs = [...e.target.files]; e.target.value = ""; openFiles(fs, CUR !== "cmp"); });
["dragover", "dragenter"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $("drop").classList.add("over"); }));
["dragleave", "drop"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $("drop").classList.remove("over"); }));
document.addEventListener("drop", e => { const fs = [...e.dataTransfer.files]; if (fs.length) openFiles(fs, CUR !== "cmp"); });
renderTabs();
