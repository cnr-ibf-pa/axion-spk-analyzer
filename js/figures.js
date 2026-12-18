"use strict";
/* MEA pipeline: the Figures tab (tab id "figs").
 * "+ Figure" in a panel's title bar adds one of its charts to the tab. The chart is drawn again on a white
 * background at 3× screen resolution, and its legend and the results shown in the panel are copied as they
 * are at that moment. In the tab each figure has an editable title and notes; the image is composed from
 * these parts (title, recording, chart, legend, results, notes) and can be downloaded as PNG, or all the
 * figures at once as a ZIP file with a text file of their titles, results and notes.
 * Figures are kept in memory only: they are lost when the page is closed or reloaded (the page warns).
 * Loaded after js/mea_pipeline.js, whose functions and state it uses. */

const FIGS = [];                 // { id, title, rec, when, chart (canvas), w, h (CSS px), legend, results, notes, showRes, url }
let figSeq = 0;
const FIG_SCALE = 3;             // pixels per CSS pixel of the saved images
const figTxt = el => (el ? el.innerText || el.textContent || "" : "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const figHead = el => { if (!el) return ""; const c = el.cloneNode(true); c.querySelectorAll("button, .ib").forEach(b => b.remove()); c.querySelectorAll("sub").forEach(b => { b.textContent = "_" + b.textContent; }); return c.textContent.replace(/\s+/g, " ").trim(); };
const figH4 = id => figHead($(id).closest("div").querySelector("h4"));
const figLegendOf = id => { const n = $(id).nextElementSibling; return n && n.classList.contains("legend") ? n : null; };
function figTable(el) { // a results table as lines: "first cell: header value · header value …"
  if (!el) return [];
  const head = [...el.querySelectorAll("thead th")].map(th => figHead(th));
  return [...el.querySelectorAll("tbody tr")].map(tr => {
    const td = [...tr.children].map(c => figHead(c)); if (!td.length) return "";
    return td[0] + ": " + td.slice(1).map((v, i) => (head[i + 1] ? head[i + 1] + " " : "") + v).filter(s => s.trim()).join(" · ");
  }).filter(Boolean);
}
// results text without the page's how-to hints ("click an electrode…", "drag to zoom…")
const FIG_HINT = /\b(click|clicks|drag|dragging|hover|tap|tick|press|arrow keys|scroll)\b/i;
const figClean = s => String(s || "").split("\n").map(l => l.split(/ · |(?<=\.) (?=[A-Z])/).filter(seg => !FIG_HINT.test(seg)).join(" · ").replace(/\. · /g, ". ").trim()).filter(Boolean).join("\n");
const figRec = () => F ? F.name : "";
const figSel = () => (F && S.sel >= 0 && F.channels[S.sel] ? F.channels[S.sel].label : "selected electrode");

// The charts that can be added, per panel: canvases (stacked as on the page), legend (an element, or items) and results
const FIG_SRC = {
  mapCard: [
    { name: "Spike rate over the whole recording", cv: ["tl"], legend: () => [[{ sw: { bg: C.accent } }, { t: "spikes/s across the plate" }]],
      res: () => [`${fmt(F.n, 0)} spikes in ${fmtTime(F.duration)} · ${fmt(F.n / F.duration, 1)} spikes/s across the plate`] },
    { name: () => figHead($("plateTitle")), cv: ["plate"], legend: () => $("plateLegend"), res: () => [figTxt($("plateSub"))] },
    { name: "Spike raster", cv: ["rate", "raster"], res: () => [figTxt($("rasterSub")), `Window ${$("rFrom").value} – ${$("rTo").value} s · ${figTxt($("rInfo"))}`] }],
  wfCard: [
    { name: () => "Waveforms · electrode " + figSel(), cv: ["wfMain"], legend: () => figLegendOf("wfMain"),
      res: () => [figTxt($("wfSub")), ...[...$("wfStats").children].map(d => figHead(d.children[0]) + ": " + figHead(d.children[1]))] },
    { name: () => figHead($("wfGridTitle")) || "Waveforms of the well", cv: ["wfGrid"],
      legend: () => [[{ sw: { bg: C["ink-2"], op: .5 } }, { t: "spikes (up to 60 per electrode)" }], [{ sw: { bg: C.mean, h: 4 } }, { t: "mean" }]], res: () => [figTxt($("wfSub"))] }],
  fsCard: ["fsRate", "fsIsi", "fsAcg"].map(id => ({ name: () => figH4(id) + " · " + figTxt($("fsSel")), cv: [id], legend: () => figLegendOf(id), res: () => [figTxt($("fsSub"))] })),
  nbCard: [
    { name: "Network bursts: electrodes firing, raster and bursts per method", cv: ["nbTl"], legend: () => figLegendOf("nbTl"),
      res: () => [figTxt($("nbSub")), `View ${$("nbFrom").value} – ${$("nbTo").value} s`] },
    { name: () => figH4("nbHist"), cv: ["nbHist"], legend: () => figLegendOf("nbHist"), res: () => [figTxt($("nbSub"))] }],
  crCard: [
    { name: () => figH4("crMat"), cv: ["crMat"], legend: () => $("crLegend"), res: () => [figTxt($("crSub"))] },
    { name: () => figH4("crDist"), cv: ["crDist"], legend: () => figLegendOf("crDist"), res: () => [figTxt($("crSub"))] }],
  cmpCard: [["cmpSpider", "cmpTable", "cmpNote"], ["cmpSpiderF", "cmpTableF", "cmpNoteF"], ["cmpSpiderC", "cmpTableC", "cmpNoteC"]].map(([cv, tb, nt]) => ({
    name: () => figH4(cv), cv: [cv], cmp: true,
    legend: () => [...CMP.sel].map(([id, k]) => { const t = TABS.find(t => t.id === id); return t ? [{ sw: { bg: css(`--cat-${k + 1}`) } }, { t: t.title }] : null; }).filter(Boolean),
    res: () => [figTxt($("cmpSub")), "Wells: " + ($("cmpWell").selectedOptions[0] || {}).textContent, ...figTable($(tb)), figTxt($(nt))] }))
};

// legend element -> entries of parts: { t: text } or { sw: { bg, grad, op, w, h, r, bc } }, colours resolved now
function figLegendItems(el) {
  const swatch = n => {
    const cs = getComputedStyle(n), r = n.getBoundingClientRect(), ramp = n.classList.contains("ramp");
    const grad = cs.backgroundImage.match(/rgba?\([^)]*\)/g) || [];
    return { sw: { bg: cs.backgroundColor, grad: grad.length > 1 ? grad : null, op: +cs.opacity, w: r.width || (ramp ? 120 : 12), h: r.height || (ramp ? 10 : 12),
      r: cs.borderRadius.endsWith("%") ? (r.height || 12) / 2 : parseFloat(cs.borderTopLeftRadius) || 0, bc: parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : null } };
  };
  const parts = node => { // a node's text and swatches, in order (the node itself may be a swatch or a colour ramp)
    if (node.nodeType === 3) { const t = node.textContent.replace(/\s+/g, " ").trim(); return t ? [{ t }] : []; }
    if (node.nodeType !== 1 || node.matches("button, .ib")) return [];
    if (node.classList.contains("sw") || node.classList.contains("ramp")) return [swatch(node)];
    return [...node.childNodes].flatMap(parts);
  };
  return [...el.children].map(parts).filter(p => p.length);
}

function figDark() { const d = document.documentElement.dataset.theme; return d ? d === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; }
function figRedraw() { readColors(); if (CUR === "cmp") drawCmp(); else redrawCharts(); }

// Draw the chart again on the light theme at FIG_SCALE, copy it with its legend and results, then restore the page
function figCapture(src) {
  const root = document.documentElement, theme = root.dataset.theme, dark = figDark();
  let fig = null;
  FIG_DPR = FIG_SCALE; if (dark) root.dataset.theme = "light";
  try {
    figRedraw();
    const cvs = src.cv.map(id => $(id)).filter(c => c && c.width && c.clientWidth);
    if (!cvs.length) return null;
    const rs = cvs.map(c => c.getBoundingClientRect()), x0 = Math.min(...rs.map(r => r.left)), y0 = Math.min(...rs.map(r => r.top));
    const w = Math.max(...rs.map(r => r.right)) - x0, h = Math.max(...rs.map(r => r.bottom)) - y0;
    const chart = document.createElement("canvas"); chart.width = Math.round(w * FIG_SCALE); chart.height = Math.round(h * FIG_SCALE);
    const g = chart.getContext("2d"); cvs.forEach((c, i) => g.drawImage(c, (rs[i].left - x0) * FIG_SCALE, (rs[i].top - y0) * FIG_SCALE, rs[i].width * FIG_SCALE, rs[i].height * FIG_SCALE));
    const lg = src.legend ? src.legend() : null;
    const name = typeof src.name === "function" ? src.name() : src.name;
    fig = { id: "f" + ++figSeq, title: name, rec: src.cmp ? `Multi-recording analysis · ${CMP.sel.size} recordings` : figRec(), when: new Date(),
      chart, w, h, legend: !lg ? [] : Array.isArray(lg) ? lg : figLegendItems(lg), results: src.res ? src.res().map(figClean).filter(Boolean) : [],
      notes: "", showRes: true, url: null, ink: css("--ink"), ink2: css("--ink-2"), muted: css("--muted"), font: css("--font") };
  } finally {
    FIG_DPR = 0; if (dark) { if (theme) root.dataset.theme = theme; else delete root.dataset.theme; }
    figRedraw();
  }
  return fig;
}

// Compose the image: title, recording and date, chart, legend, results, notes
function figCompose(f) {
  const pad = 24, W = Math.max(560, Math.round(f.w)) + 2 * pad, cw = W - 2 * pad, font = f.font || "system-ui, sans-serif";
  const cv = document.createElement("canvas"), g = cv.getContext("2d");
  const wrap = (text, size, weight) => { // lines of text that fit the width
    g.font = `${weight || ""} ${size}px ${font}`; const out = [];
    for (const para of String(text).split("\n")) {
      let line = ""; for (const word of para.split(" ")) { const t = line ? line + " " + word : word; if (g.measureText(t).width > cw && line) { out.push(line); line = word; } else line = t; }
      out.push(line);
    }
    return out;
  };
  const blocks = []; // { lines, size, weight, color, gap }
  blocks.push({ lines: wrap(f.title || "Figure", 18, 600), size: 18, weight: 600, color: f.ink, gap: 4 });
  blocks.push({ lines: wrap(`${f.rec}${f.rec ? " · " : ""}${f.when.toLocaleString()}`, 13), size: 13, color: f.muted, gap: 12 });
  // legend layout (entries flow in rows)
  g.font = `13px ${font}`;
  const ents = f.legend.map(parts => { const ws = parts.map(p => p.t ? g.measureText(p.t).width : Math.max(12, p.sw.w || 12)); return { parts, ws, w: ws.reduce((a, b) => a + b, 0) + 6 * (parts.length - 1) }; });
  const rows = []; let row = [], rw = 0;
  for (const e of ents) { if (row.length && rw + 16 + e.w > cw) { rows.push(row); row = []; rw = 0; } rw += (row.length ? 16 : 0) + e.w; row.push(e); }
  if (row.length) rows.push(row);
  const tail = [];
  if (f.showRes && f.results.length) tail.push({ lines: f.results.flatMap(r => wrap(r, 12.5)), size: 12.5, color: f.ink2, gap: 4 });
  if (f.notes.trim()) tail.push({ lines: wrap(f.notes.trim(), 13), size: 13, color: f.ink, gap: 0 });
  const lh = s => Math.round(s * 1.4);
  let H = pad; for (const b of blocks) H += b.lines.length * lh(b.size) + b.gap;
  H += f.h + (rows.length ? 10 + rows.length * 22 : 0);
  for (const b of tail) H += 12 + b.lines.length * lh(b.size) + b.gap;
  H += pad;
  cv.width = Math.round(W * FIG_SCALE); cv.height = Math.round(H * FIG_SCALE); g.scale(FIG_SCALE, FIG_SCALE);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H); g.textBaseline = "top";
  let y = pad;
  const text = b => { g.font = `${b.weight || ""} ${b.size}px ${font}`; g.fillStyle = b.color; for (const l of b.lines) { g.fillText(l, pad, y + (lh(b.size) - b.size) / 2); y += lh(b.size); } y += b.gap; };
  for (const b of blocks) text(b);
  g.drawImage(f.chart, pad, y, f.w, f.h); y += f.h;
  if (rows.length) {
    y += 10; g.font = `13px ${font}`; g.textBaseline = "middle";
    for (const r of rows) {
      let x = pad; const cy = y + 11;
      for (const e of r) {
        e.parts.forEach((p, i) => {
          if (p.t) { g.fillStyle = f.ink2; g.fillText(p.t, x, cy); }
          else {
            const s = p.sw, w = Math.max(12, s.w || 12), h = Math.min(14, s.h || 12), top = cy - h / 2;
            g.save(); g.globalAlpha = s.op == null ? 1 : s.op;
            if (s.grad) { const gr = g.createLinearGradient(x, 0, x + w, 0); s.grad.forEach((c, k) => gr.addColorStop(k / (s.grad.length - 1), c)); g.fillStyle = gr; }
            else g.fillStyle = s.bg;
            g.beginPath(); g.roundRect ? g.roundRect(x, top, w, h, Math.min(s.r || 0, h / 2)) : g.rect(x, top, w, h); g.fill();
            if (s.bc) { g.globalAlpha = 1; g.strokeStyle = s.bc; g.lineWidth = 1; g.stroke(); }
            g.restore();
          }
          x += e.ws[i] + 6;
        });
        x += 10;
      }
      y += 22;
    }
    g.textBaseline = "top";
  }
  for (const b of tail) { y += 12; text(b); }
  return cv;
}

const figBlob = f => new Promise(res => figCompose(f).toBlob(res, "image/png"));
const figSlug = s => (s || "figure").normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "figure";
const figFile = (f, i) => `${String(i + 1).padStart(2, "0")}_${figSlug(f.title)}.png`;
function figSave(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
async function figPreview(f) { const b = await figBlob(f); if (f.url) URL.revokeObjectURL(f.url); f.url = URL.createObjectURL(b); const img = document.querySelector(`.figitem[data-id="${f.id}"] img`); if (img) img.src = f.url; }

// ZIP (stored, no compression: PNG is already compressed); crc32 is the one of js/spk_reader.js
function zipBlob(files) { // [{ name, data: Uint8Array }]
  const enc = new TextEncoder(), now = new Date(), parts = [], cen = [];
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data, 0, f.data.length), n = f.data.length, h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, n, 4], [22, n, 4], [26, nm.length, 2], [28, 0, 2]].forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, n, 4], [24, n, 4], [28, nm.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, s]) => s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    parts.push(h, nm, f.data); cen.push(c, nm); off += 30 + nm.length + n;
  }
  const size = cen.reduce((a, p) => a + p.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e], { type: "application/zip" });
}

/* ---------- raster of all open recordings (made in the Figures tab) ----------
 * One block per open recording, in tab order, stacked on a shared time axis: the same time window of each
 * recording, from A to B seconds (chosen by the user, 0 to 1 min by default). Each block has the recording name, a spikes/s strip
 * and the raster, its rows grouped by well as in the Spike raster panel. */
const figWellSort = (a, b) => a.charCodeAt(0) - b.charCodeAt(0) || parseInt(a.slice(1)) - parseInt(b.slice(1));
function figRasterFill() {
  const sel = $("figRWell"), old = sel.value, wells = [...new Set(TABS.flatMap(t => [...t.F.recordedWells]))].sort(figWellSort);
  sel.innerHTML = `<option value="*">All wells</option>` + wells.map(w => `<option value="${w}">${w}</option>`).join("");
  if ([...sel.options].some(o => o.value === old)) sel.value = old;
  $("figRAdd").disabled = !TABS.length;
  const dmax = Math.max(0, ...TABS.map(t => t.F.duration));
  $("figRInfo").textContent = TABS.length ? `${TABS.length} recording${TABS.length > 1 ? "s" : ""} open · longest ${fmtTime(dmax)}` : "Open one or more recordings first";
}
function figRasterMake(A, B, well, all) {
  const D = B - A, root = document.documentElement, theme = root.dataset.theme, dark = figDark();
  if (dark) root.dataset.theme = "light";
  let K;
  try { readColors(); K = { ...C }; } finally { if (dark) { if (theme) root.dataset.theme = theme; else delete root.dataset.theme; } readColors(); }
  const W = 900, L = 70, R = 18, pw = W - L - R, fx = t => L + (t - A) / D * pw, HEAD = 22, RATE = 34, GAP = 6, AXIS = 26, SEP = 18;
  const blocks = TABS.map(t => {
    const F = t.F, end = Math.max(A, Math.min(B, F.duration)), lo = lowerBound(F.times, A), hi = end > A ? lowerBound(F.times, end + 1e-12) : lo, n = new Int32Array(F.channels.length);
    for (let i = lo; i < hi; i++) n[F.ch[i]]++;
    const rows = F.rows.filter(c => (well === "*" || F.channels[c].well === well) && (all || n[c] > 0));
    const rh = rows.length ? Math.max(1, Math.min(10, 360 / rows.length)) : 0;
    let spk = 0; for (const c of rows) spk += n[c];
    return { t, F, end, lo, hi, rows, rh, n, spk, h: HEAD + RATE + GAP + Math.max(rows.length * rh, 18) + AXIS };
  });
  const H = blocks.reduce((s, b) => s + b.h, 0) + SEP * (blocks.length - 1);
  const chart = document.createElement("canvas"); chart.width = W * FIG_SCALE; chart.height = Math.round(H * FIG_SCALE);
  const g = chart.getContext("2d"); g.scale(FIG_SCALE, FIG_SCALE); g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  const ticks = niceTicks(A, B, Math.max(2, Math.floor(pw / 110)));
  let y0 = 0;
  for (const b of blocks) {
    const { F, rows, rh, n } = b;
    g.textBaseline = "top"; g.textAlign = "left"; g.fillStyle = K.ink; g.font = `600 13px ${K.font}`;
    g.fillText(b.t.title + (b.end < B ? ` (recording ends at ${fmtTime(b.t.F.duration)})` : ""), 0, y0 + 3);
    // spikes/s strip (rows shown only)
    const keep = new Uint8Array(F.channels.length); for (const c of rows) keep[c] = 1;
    const nb = Math.max(10, Math.min(300, Math.floor(pw / 3))), bw = D / nb, bins = new Float64Array(nb);
    for (let i = b.lo; i < b.hi; i++) if (keep[F.ch[i]]) bins[Math.min(nb - 1, Math.floor((F.times[i] - A) / bw))]++;
    for (let k = 0; k < nb; k++) bins[k] /= bw;
    const ry = y0 + HEAD, ymax = Math.max(1e-9, ...bins), yt = niceTicks(0, ymax, 2), ytop = Math.max(ymax, yt[yt.length - 1]);
    g.font = `11px ${K.font}`; g.textAlign = "right"; g.textBaseline = "middle";
    for (const v of yt) { const y = Math.round(ry + RATE - v / ytop * RATE) + .5; g.strokeStyle = K.grid; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke(); g.fillStyle = K.muted; g.fillText(fmt(v, v < 10 ? 1 : 0), L - 6, y); }
    g.save(); g.translate(12, ry + RATE / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.fillStyle = K.muted; g.fillText("spikes/s", 0, 0); g.restore();
    g.fillStyle = K.accent; const bpx = pw / nb;
    for (let k = 0; k < nb; k++) if (bins[k] > 0) { const h = bins[k] / ytop * RATE; g.fillRect(L + k * bpx + .25, ry + RATE - h, Math.max(.6, bpx - .5), h); }
    // raster
    const T = ry + RATE + GAP, ph = Math.max(rows.length * rh, 18);
    if (!rows.length) { g.fillStyle = K.muted; g.textAlign = "left"; g.font = `12px ${K.font}`; g.fillText("No electrode with spikes in this time" + (well === "*" ? "" : " in well " + well), L + 6, T + 9); }
    let lastWell = null, wellY = -1e9; g.font = `11px ${K.font}`; g.textAlign = "right";
    rows.forEach((c, r) => {
      const ch = F.channels[c], y = T + r * rh, first = ch.well !== lastWell;
      if (first && lastWell !== null) { g.strokeStyle = K.axis; g.lineWidth = .75; g.beginPath(); g.moveTo(0, y); g.lineTo(L + pw, y); g.stroke(); }
      if (rh >= 9) { g.fillStyle = K.muted; g.textBaseline = "middle"; g.fillText(ch.label, L - 6, y + rh / 2); }
      else if (first) { const ly = Math.max(y + 1, wellY + 12); g.fillStyle = K["ink-2"]; g.textBaseline = "top"; g.fillText(ch.well, L - 6, ly); wellY = ly; } // pushed down below the previous well's label if that well has few rows
      if (first) lastWell = ch.well;
    });
    const rowOf = new Int32Array(F.channels.length).fill(-1); rows.forEach((c, r) => { rowOf[c] = r; });
    const tickH = Math.max(.6, rh - (rh > 4 ? 1.5 : 0)), tw = Math.max(.6, Math.min(2, pw / (D * F.fs)));
    g.fillStyle = K["ink-2"]; g.globalAlpha = .9;
    for (let i = b.lo; i < b.hi; i++) { const r = rowOf[F.ch[i]]; if (r >= 0) g.fillRect(fx(F.times[i]), T + r * rh + (rh - tickH) / 2, tw, tickH); }
    g.globalAlpha = 1;
    if (b.end < B) { g.fillStyle = K.grid; g.globalAlpha = .5; g.fillRect(fx(b.end), ry, L + pw - fx(b.end), RATE + GAP + ph); g.globalAlpha = 1; }
    // time axis
    const ay = T + ph; g.strokeStyle = K.axis; g.lineWidth = 1; g.beginPath(); g.moveTo(L, ay + .5); g.lineTo(L + pw, ay + .5); g.stroke();
    g.fillStyle = K.muted; g.textAlign = "center"; g.textBaseline = "top"; g.font = `11px ${K.font}`;
    for (const v of ticks) { const x = fx(v); if (x < L - 1 || x > L + pw + 1) continue; g.beginPath(); g.moveTo(x, ay); g.lineTo(x, ay + 4); g.stroke(); g.fillText(B >= 120 && D >= 2 ? fmtTime(v) : timeLabel(v, D), x, ay + 7); } // m:ss past 2 min, as in the title
    b.y = y0; y0 += b.h + SEP;
  }
  const win = `${fmtTime(A)} – ${fmtTime(B)}`;
  return { id: "f" + ++figSeq, title: `Spike raster · ${win} of each recording${well === "*" ? "" : " · well " + well}`,
    rec: `${blocks.length} open recording${blocks.length > 1 ? "s" : ""}`, when: new Date(), chart, w: W, h: H,
    legend: [[{ sw: { bg: K["ink-2"], w: 3, h: 12 } }, { t: "spike" }], [{ sw: { bg: K.accent } }, { t: "spikes/s summed over the rows shown" }]],
    results: [`From ${fmtTime(A)} to ${fmtTime(B)} (${fmt(D, 2)} s) of each recording · rows: ${all ? "all recorded electrodes" : "electrodes with spikes in that time"}${well === "*" ? ", all wells" : ", well " + well}, grouped by well`,
      ...blocks.map(b => `${b.t.title}: ${b.rows.length} electrodes · ${fmt(b.spk, 0)} spikes in ${fmtTime(b.end - A)}${b.end < B ? " (the recording ends at " + fmtTime(b.t.F.duration) + ")" : ""} · ${b.end > A ? fmt(b.spk / (b.end - A), 1) + " spikes/s" : "no data in this window"}`)],
    notes: "", showRes: true, url: null, ink: K.ink, ink2: K["ink-2"], muted: K.muted, font: K.font };
}

/* ---------- the tab ---------- */
function drawFigs() {
  $("fname").textContent = `Figures · ${FIGS.length} added`;
  $("figZip").disabled = $("figClear").disabled = !FIGS.length;
  figRasterFill();
  const list = $("figList");
  if (!FIGS.length) { list.innerHTML = `<p class="figempty">No figures yet. Open a recording and use <b>＋ Figure</b> in the title bar of a panel (or of the Multi-recording analysis) to add one of its charts here, or make a raster of all open recordings above.</p>`; return; }
  list.innerHTML = FIGS.map((f, i) => `<figure class="figitem" data-id="${f.id}">
    <div class="figimg"><img alt="${esc(f.title)}" ${f.url ? `src="${f.url}"` : ""}></div>
    <figcaption>
      <div class="figno">Figure ${i + 1}</div>
      <label>Title <input type="text" data-k="title" value="${esc(f.title)}"></label>
      <label>Notes (added under the image) <textarea data-k="notes" rows="3" placeholder="e.g. conditions, what to look at">${esc(f.notes)}</textarea></label>
      <label class="chk"><input type="checkbox" data-k="showRes"${f.showRes ? " checked" : ""}> Results in the image</label>
      <details class="figres"><summary>Results copied from the panel (${f.results.length} lines)</summary><pre>${esc(f.results.join("\n"))}</pre></details>
      <div class="figbtns"><button type="button" data-act="png">Download PNG</button><button type="button" data-act="up" ${i ? "" : "disabled"} aria-label="Move up">↑</button><button type="button" data-act="down" ${i < FIGS.length - 1 ? "" : "disabled"} aria-label="Move down">↓</button><button type="button" data-act="del">Remove</button></div>
    </figcaption></figure>`).join("");
  for (const f of FIGS) if (!f.url) figPreview(f);
}
function figAdd(src, card) {
  if (card.classList.contains("collapsed")) { setCollapsed(card.id, false); collButtons(); redrawCharts(); }
  const f = figCapture(src); if (!f) return false;
  FIGS.push(f); figPreview(f); renderTabs(); return true;
}
{
  // "+ Figure" menu in the title bar of each panel
  const menu = document.createElement("ul"); menu.id = "figMenuList"; menu.className = "tabmenulist"; menu.setAttribute("role", "menu"); menu.hidden = true; document.body.append(menu);
  let cur = null;
  const close = focus => { if (menu.hidden) return; menu.hidden = true; if (cur) { cur.btn.setAttribute("aria-expanded", "false"); if (focus) cur.btn.focus(); } cur = null; };
  const open = (btn, key, card) => {
    cur = { btn, key, card }; const r = btn.getBoundingClientRect();
    menu.innerHTML = FIG_SRC[key].map((s, i) => `<li role="menuitem" tabindex="-1" data-i="${i}">${esc(typeof s.name === "function" ? (() => { try { return s.name(); } catch (e) { return "Chart"; } })() : s.name)}</li>`).join("");
    menu.hidden = false; menu.style.top = (r.bottom + 4) + "px"; menu.style.left = Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - 8 - menu.offsetWidth)) + "px";
    btn.setAttribute("aria-expanded", "true"); menu.firstElementChild.focus({ preventScroll: true });
  };
  const pick = i => {
    const { btn, key, card } = cur; close(false);
    const ok = figAdd(FIG_SRC[key][i], card);
    const old = btn.dataset.label; btn.textContent = ok ? `Added ✓ (${FIGS.length})` : "Nothing to add"; btn.classList.add("done");
    setTimeout(() => { btn.textContent = old; btn.classList.remove("done"); }, 1600); btn.focus();
  };
  for (const key of Object.keys(FIG_SRC)) {
    const card = key === "cmpCard" ? $("cmp").querySelector(".card") : $(key), bar = card.querySelector(".toolbar");
    const b = document.createElement("button"); b.type = "button"; b.className = "figbtn"; b.dataset.label = "＋ Figure"; b.textContent = "＋ Figure";
    b.title = "Add one of this panel's charts, with its legend and results, to the Figures tab"; b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
    bar.querySelector("h3").after(b); // beside the panel title, in every panel
    b.addEventListener("click", e => { e.stopPropagation(); menu.hidden || cur.btn !== b ? (close(false), open(b, key, card)) : close(true); });
    b.addEventListener("keydown", e => { if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); open(b, key, card); } });
  }
  menu.addEventListener("click", e => { const li = e.target.closest("li[data-i]"); if (li) pick(+li.dataset.i); });
  menu.addEventListener("keydown", e => {
    const li = e.target.closest("li"); if (!li) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling; if (n) n.focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); (e.key === "Home" ? menu.firstElementChild : menu.lastElementChild).focus(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(+li.dataset.i); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(true); }
  });
  document.addEventListener("pointerdown", e => { if (!menu.hidden && !e.target.closest("#figMenuList, .figbtn")) close(false); });
  addEventListener("resize", () => close(false)); addEventListener("scroll", () => close(false), { passive: true });

  // the tab's own controls
  const list = $("figList"); let t = null;
  const figOf = el => FIGS.find(f => f.id === el.closest(".figitem").dataset.id);
  list.addEventListener("input", e => {
    const k = e.target.dataset.k; if (!k) return; const f = figOf(e.target);
    f[k] = k === "showRes" ? e.target.checked : e.target.value;
    if (k === "title") e.target.closest(".figitem").querySelector("img").alt = f.title;
    clearTimeout(t); t = setTimeout(() => figPreview(f), 250);
  });
  list.addEventListener("click", async e => {
    const b = e.target.closest("[data-act]"); if (!b) return; const f = figOf(b), i = FIGS.indexOf(f);
    if (b.dataset.act === "png") figSave(await figBlob(f), figFile(f, i));
    else if (b.dataset.act === "del") { if (f.url) URL.revokeObjectURL(f.url); FIGS.splice(i, 1); drawFigs(); renderTabs(); }
    else { const j = i + (b.dataset.act === "up" ? -1 : 1); [FIGS[i], FIGS[j]] = [FIGS[j], FIGS[i]]; drawFigs(); }
  });
  $("figZip").addEventListener("click", async () => {
    const b = $("figZip"), old = b.textContent; b.disabled = true; b.textContent = "Preparing…";
    try {
      const files = [];
      for (const [i, f] of FIGS.entries()) files.push({ name: figFile(f, i), data: new Uint8Array(await (await figBlob(f)).arrayBuffer()) });
      const txt = FIGS.map((f, i) => [`Figure ${i + 1}: ${f.title}`, `File: ${figFile(f, i)}`, `Recording: ${f.rec}`, `Added: ${f.when.toLocaleString()}`, ...(f.results.length ? ["Results:", ...f.results.map(r => "  " + r.replace(/\n/g, "\n  "))] : []), ...(f.notes.trim() ? ["Notes:", "  " + f.notes.trim().replace(/\n/g, "\n  ")] : [])].join("\n")).join("\n\n");
      files.push({ name: "figures.txt", data: new TextEncoder().encode(txt + "\n") });
      const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
      figSave(zipBlob(files), `mea_figures_${stamp}.zip`);
    } finally { b.textContent = old; b.disabled = !FIGS.length; }
  });
  for (const id of ["figRFrom", "figRTo"]) $(id).addEventListener("input", e => { if (e.target.hasAttribute("aria-invalid")) { e.target.removeAttribute("aria-invalid"); figRasterFill(); } });
  for (const id of ["figRFrom", "figRTo"]) $(id).addEventListener("keydown", e => { if (e.key === "Enter") $("figRAdd").click(); });
  $("figRAdd").addEventListener("click", () => {
    const fa = $("figRFrom"), fb = $("figRTo"), a = parseTime(fa.value), b = parseTime(fb.value);
    const bad = !(a >= 0) ? fa : !(b > a) ? fb : null;
    fa.toggleAttribute("aria-invalid", bad === fa); fb.toggleAttribute("aria-invalid", bad === fb);
    if (bad) { $("figRInfo").textContent = bad === fa ? "Enter the start time: seconds (30) or m:ss (0:30)" : "The end time must be after the start time"; bad.focus(); return; }
    if (!TABS.length) return;
    const f = figRasterMake(a, b, $("figRWell").value, $("figRRows").value === "all");
    FIGS.push(f); drawFigs(); renderTabs();
    $("figRInfo").textContent = `Added as figure ${FIGS.length}`;
  });
  $("figClear").addEventListener("click", () => {
    if (!FIGS.length || !confirm(`Remove all ${FIGS.length} figures? This cannot be undone.`)) return;
    for (const f of FIGS) if (f.url) URL.revokeObjectURL(f.url);
    FIGS.length = 0; drawFigs(); renderTabs();
  });
  addEventListener("beforeunload", e => { if (FIGS.length) { e.preventDefault(); e.returnValue = ""; } }); // figures live only in this page
}
